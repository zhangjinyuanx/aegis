// Use the configured DeepSeek credential without copying it into baseline files.
import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { credentialRef } from '@deepseek-ai/dsh-credentials';

const root = process.cwd();
const python = join(root, '.runtime/nyuctf-baseline/venv/bin/python');
await access(python);
const args = process.argv.slice(2);
if (args.some(arg => arg === '--api-key' || arg.startsWith('--api-key='))) {
  throw new Error('Use the DeepSeek credential configured in Harness; do not pass API keys in arguments.');
}
let childEnv = { ...process.env };
if (!args.includes('--help') && !args.includes('-h') && !args.includes('--check')) {
  const { ctx, shutdown } = await runProfile({
    profile: 'chatgpt-login', environment: loadLayeredEnv('aegis-nyu-baseline'),
    patchFiles: [], args: [],
  });
  try {
    const credential = await ctx.credentials.resolve(credentialRef('DEEPSEEK_API_KEY'));
    if (!credential) throw new Error('DeepSeek API key is not configured in Harness.');
    childEnv.DEEPSEEK_API_KEY = credential.value;
  } finally {
    await shutdown.shutdown(0);
  }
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
