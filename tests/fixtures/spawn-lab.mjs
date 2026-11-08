import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const helperPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'serve-lab-target.mjs');

/**
 * 起一个独立进程的 headless 靶场，返回真实 targetUrl。
 * 必须独立进程：调度器用 execFileSync 跑阻塞 curl，同进程服务器会互相饿死。
 *
 * @param {object} t node:test 的 TestContext（可省略，省略则由调用方自行收尾）
 * @param {{ requestLogPath?: string }} [options] requestLogPath 给出时靶场逐请求落真值日志
 */
export async function spawnLabTarget(t, { requestLogPath = null } = {}) {
  const args = [helperPath];
  if (requestLogPath) args.push('--log', requestLogPath);

  const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });

  const info = await new Promise((resolve, reject) => {
    let buf = '';
    let stderr = '';
    const timer = setTimeout(() => reject(new Error('靶场启动超时')), 15000);
    child.stdout.on('data', (d) => {
      buf += d.toString();
      const textLine = buf.split('\n')[0];
      if (textLine && textLine.startsWith('{')) {
        clearTimeout(timer);
        try { resolve(JSON.parse(textLine)); } catch (e) { reject(e); }
      }
    });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error('靶场进程退出: ' + code + ' ' + stderr)); });
  });

  const stop = async () => {
    child.kill('SIGTERM');
    await new Promise((r) => { child.on('exit', r); setTimeout(r, 3000); });
  };

  if (t?.after) t.after(stop);

  return { targetUrl: info.targetUrl, port: info.port, requestLogPath: info.requestLogPath, stop };
}
