import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { configureDemoHttp, createDemoSession } from '../sdk/pi-session.js';
import { runDemoTask } from '../sdk/demo-task.js';
import { normalizeTarget } from '../sdk/target.js';

const { values } = parseArgs({ options: { provider: { type: 'string' }, model: { type: 'string' }, target: { type: 'string' } } });
const target = values.target === undefined ? undefined : normalizeTarget(values.target);
const root = fileURLToPath(new URL('../', import.meta.url));
mkdirSync(join(root, 'runs'), { recursive: true, mode: 0o700 });
const directory = mkdtempSync(join(root, 'runs/sdk-'));
const id = randomUUID();
const path = join(directory, `${id}.jsonl`);
writeFileSync(path, '', { flag: 'wx', mode: 0o600 });
const record = (type, fields = {}) => appendFileSync(path,
  JSON.stringify({ run_id: id, time: new Date().toISOString(), type, ...fields }) + '\n');

const controller = new AbortController();
const cancel = () => controller.abort();
process.on('SIGINT', cancel);
process.on('SIGTERM', cancel);
console.error(`Aegis SDK 运行记录：${path}`);
const http = configureDemoHttp(root);
try {
  const result = await runDemoTask({
    createSession: (tool, signal) => createDemoSession(tool, {
      cwd: root, provider: values.provider, modelId: values.model, signal,
    }),
    record, signal: controller.signal, target,
  });
  if (result.result) {
    writeFileSync(join(directory, 'http-response.json'), JSON.stringify(result.result, null, 2), { mode: 0o600 });
    if (result.result.body !== undefined) writeFileSync(join(directory, 'page.html'), result.result.body, { mode: 0o600 });
  }
  if (result.summary) writeFileSync(join(directory, 'summary.md'), result.summary + '\n', { mode: 0o600 });
  if (result.summary) console.log(result.summary);
  console.error(`Aegis SDK ${result.status}${result.reason ? `：${result.reason}` : ''}`);
  process.exitCode = result.status === 'completed' ? 0 : 1;
} finally {
  process.off('SIGINT', cancel);
  process.off('SIGTERM', cancel);
  await http.destroy();
}
