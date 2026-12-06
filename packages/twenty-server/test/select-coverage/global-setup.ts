// Turnstile Select experiment: wraps Twenty's integration globalSetup and records
// which repo files, and which functions in them (by start line), ran while the app
// booted. Code that ran at boot is linked to every test.
import { appendFileSync, mkdirSync } from 'node:fs';
import inspector from 'node:inspector';
import path from 'node:path';

import setup from '../integration/utils/setup-test';

export default async (globalConfig: unknown, projectConfig: any) => {
  const dir = process.env.TURNSTILE_SELECT_COVERAGE_DIR;
  if (!dir) return setup(globalConfig, projectConfig);
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { scan, sourceLines } = require(process.env.SELECT_V8_SCAN as string);
  const session = new inspector.Session();
  session.connect();
  const post = (method: string, params: object = {}) =>
    new Promise<any>((resolve, reject) =>
      session.post(method as any, params as any, (err: any, res: any) => (err ? reject(err) : resolve(res))),
    );
  await post('Debugger.enable');
  await post('Profiler.enable');
  await post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  const started = Date.now();
  await setup(globalConfig, projectConfig);
  const { result } = await post('Profiler.takePreciseCoverage');
  const root = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const lines = new Map<string, any>();
  const lengths = new Map<string, number>();
  for (const script of result) {
    if (!script.url.includes(root) || script.url.includes('/node_modules/')) continue;
    try {
      const code = (await post('Debugger.getScriptSource', { scriptId: script.scriptId })).scriptSource;
      lines.set(script.scriptId, sourceLines(code));
      lengths.set(script.scriptId, code.length);
    } catch {
      lines.set(script.scriptId, null);
    }
  }
  const seen = scan(result, root, (s: any) => lines.get(s.scriptId) ?? null, (s: any) => lengths.get(s.scriptId));
  mkdirSync(dir, { recursive: true });
  appendFileSync(
    path.join(dir, `global-setup-${process.pid}.jsonl`),
    JSON.stringify({ kind: 'global-setup', ms: Date.now() - started, sources: seen.ran, functions: seen.functions, loaded: seen.loaded, lines: seen.lines }) + '\n',
  );
  session.disconnect();
};
