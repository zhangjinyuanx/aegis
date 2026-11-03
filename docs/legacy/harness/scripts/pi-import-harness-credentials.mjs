// One-time local migration. Do not print credential payloads or overwrite Pi auth.
import { access, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { credentialKey, credentialRef } from '@deepseek-ai/dsh-credentials';
import { agentDir, setupPi } from './pi-setup.mjs';

await setupPi({ quiet: true });
const authPath = join(agentDir, 'auth.json');
let exists = false;
try { await access(authPath); exists = true; }
catch (error) { if (error.code !== 'ENOENT') throw error; }
if (exists) {
  console.log('Pi auth.json already exists; nothing was overwritten.');
} else {
  const { ctx, shutdown } = await runProfile({ profile: 'chatgpt-login',
    environment: loadLayeredEnv('aegis-pi-credential-migration'), patchFiles: [], args: [] });
  try {
    const auth = {};
    const record = await ctx.credentials.readRecord(credentialKey('llm-pi-ai', 'openai-codex'));
    if (record?.kind === 'grant' && record.payload?.type === 'oauth') auth['openai-codex'] = record.payload;
    const apiKey = await ctx.credentials.resolve(credentialRef('DEEPSEEK_API_KEY'));
    if (apiKey?.value) auth.deepseek = { type: 'api_key', key: apiKey.value };
    if (Object.keys(auth).length) {
      await writeFile(authPath, JSON.stringify(auth, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
      console.log(`Imported local credentials for: ${Object.keys(auth).join(', ')}. No credential values were printed.`);
    } else console.log('No compatible saved credentials found. Use login:chatgpt or DEEPSEEK_API_KEY.');
  } finally { await shutdown.shutdown(0); }
}
