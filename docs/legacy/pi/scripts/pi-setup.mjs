import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const agentDir = process.env.PI_CODING_AGENT_DIR || join(root, '.runtime/pi-agent');
process.env.PI_CODING_AGENT_DIR ||= agentDir;

export async function setupPi({ quiet = false } = {}) {
  await mkdir(agentDir, { recursive: true, mode: 0o700 });
  const defaults = JSON.parse(await readFile(join(root, 'config/pi/settings.json'), 'utf8'));
  const settingsPath = join(agentDir, 'settings.json');
  let saved = {};
  try { saved = JSON.parse(await readFile(settingsPath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const settings = {
    ...saved,
    ...defaults,
  };
  settings.extensions = [...new Set([...(saved.extensions || []), fileURLToPath(import.meta.resolve('pi-subagents'))])];
  settings.subagents = { ...saved.subagents, ...defaults.subagents,
    agentScanDirs: [...new Set([...(saved.subagents?.agentScanDirs || []), join(root, 'config/pi/agents')])],
  };
  const output = JSON.stringify(settings, null, 2) + '\n';
  if (JSON.stringify(saved, null, 2) + '\n' !== output) {
    await writeFile(settingsPath, output, { mode: 0o600 });
  }
  // Only seed user-editable context on the first setup.
  try { await writeFile(join(agentDir, 'AGENTS.md'), await readFile(join(root, 'config/pi/lead.md')), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  try { await writeFile(join(agentDir, 'models.json'), await readFile(join(root, 'config/pi/models.json')), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
  if (!quiet) console.log(`Pi configuration ready: ${agentDir}`);
  return settings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await setupPi({ quiet: process.argv.includes('--quiet') });
}
