import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
mkdirSync(resolve(root, 'runs'), { recursive: true });
const directory = mkdtempSync(resolve(root, 'runs/demo-'));
const child = spawn('pi', [
  '--offline', '--no-session', '--no-extensions', '--no-skills', '--no-prompt-templates',
  '--no-context-files', '--no-builtin-tools', '--extension', resolve(root, 'extensions/aegis-demo.js'),
  ...process.argv.slice(2), '-p', '--', '检查本地演示服务，告诉我 HTTP 响应状态和页面标题。',
], { cwd: root, env: { ...process.env, AEGIS_RUN_DIR: directory }, stdio: 'inherit' });
let forced = false;
const timer = setTimeout(() => { forced = true; child.kill('SIGTERM'); }, 135000);
const killTimer = setTimeout(() => child.kill('SIGKILL'), 140000);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', (error) => console.error(`无法启动 Pi：${error.message}`));
child.on('close', (code) => {
  clearTimeout(timer);
  clearTimeout(killTimer);
  const files = readdirSync(directory).filter((name) => name.endsWith('.jsonl'));
  let completed = false;
  try {
    const events = files.flatMap((name) => readFileSync(resolve(directory, name), 'utf8').trim().split('\n').map(JSON.parse));
    completed = events.at(-1)?.type === 'end' && events.at(-1)?.status === 'completed';
  } catch { /* Partial logs from an interrupted process are not success. */ }
  process.exitCode = code === 0 && completed && !forced ? 0 : 1;
  console.error(`Aegis ${process.exitCode === 0 ? '完成' : '失败或中止'}；记录目录：${directory}`);
});
