// Use the configured DeepSeek credential without copying it into baseline files.
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { agentDir } from './pi-setup.mjs';

const root = process.cwd();
const python = join(root, '.runtime/nyuctf-baseline/venv/bin/python');
await access(python);
const args = process.argv.slice(2);
if (args.some(arg => arg === '--api-key' || arg.startsWith('--api-key='))) {
  throw new Error('Use Pi credentials or DEEPSEEK_API_KEY; do not pass API keys in arguments.');
}
let childEnv = { ...process.env };
if (!args.includes('--help') && !args.includes('-h') && !args.includes('--check')) {
  const runtime = await ModelRuntime.create({ authPath: join(agentDir, 'auth.json'),
    modelsPath: join(agentDir, 'models.json'), modelsStorePath: join(agentDir, 'models'),
    allowModelNetwork: false, refreshOnCreate: false });
  const credential = await runtime.getAuth('deepseek');
  if (!credential?.auth.apiKey) throw new Error('Configure DeepSeek in Pi or set DEEPSEEK_API_KEY.');
  childEnv.DEEPSEEK_API_KEY = credential.auth.apiKey;
}
const child = spawn(python, [join(root, 'scripts/nyu-baseline.py'), ...args], {
  cwd: root, env: childEnv, stdio: 'inherit',
});
childEnv = undefined;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}
child.on('error', () => { console.error('Could not launch baseline Python.'); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 130 : 1); });
