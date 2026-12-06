// Turnstile Select experiment: wraps Twenty's integration globalSetup and records
// which repo files ran while the app booted. Those files are linked to every test.
import { appendFileSync, mkdirSync } from 'node:fs';
import inspector from 'node:inspector';
import path from 'node:path';

import setup from '../integration/utils/setup-test';

export default async (globalConfig: unknown, projectConfig: any) => {
  const dir = process.env.TURNSTILE_SELECT_COVERAGE_DIR;
  if (!dir) return setup(globalConfig, projectConfig);
  const session = new inspector.Session();
  session.connect();
  const post = (method: string, params: object = {}) =>
    new Promise<any>((resolve, reject) =>
      session.post(method as any, params as any, (err: any, res: any) => (err ? reject(err) : resolve(res))),
    );
  await post('Profiler.enable');
  await post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
  const started = Date.now();
  await setup(globalConfig, projectConfig);
  const { result } = await post('Profiler.takePreciseCoverage');
  const root = process.env.GITHUB_WORKSPACE ?? process.cwd();
  const ran = new Set<string>();
  const loaded = new Set<string>();
  for (const script of result) {
    let file: string = script.url;
    if (file.startsWith('file://')) file = new URL(file).pathname;
    if (!file.startsWith(root) || file.includes('/node_modules/')) continue;
    const rel = path.relative(root, file);
    loaded.add(rel);
    if (script.functions.some((f: any) => f.ranges.some((r: any) => r.count > 0))) ran.add(rel);
  }
  mkdirSync(dir, { recursive: true });
  appendFileSync(
    path.join(dir, `global-setup-${process.pid}.jsonl`),
    JSON.stringify({ kind: 'global-setup', ms: Date.now() - started, sources: [...ran].sort(), loaded: [...loaded].sort() }) + '\n',
  );
  session.disconnect();
};
