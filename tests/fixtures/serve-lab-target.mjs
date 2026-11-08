#!/usr/bin/env node
// 独立进程承载靶场：aegis_exec 用 execFileSync 阻塞式跑 curl，
// 若靶场与本进程共享事件循环，真实 HTTP 请求会自己把自己饿死。
//
// 用法: node serve-lab-target.mjs [--log <requestLogPath>]
// 启动后向 stdout 打一行 JSON: {"targetUrl","port","requestLogPath"}
import { startLabTarget } from '../fixtures/lab-server.mjs';

const argv = process.argv.slice(2);
const logIdx = argv.indexOf('--log');
const requestLogPath = logIdx >= 0 ? argv[logIdx + 1] : null;

const lab = await startLabTarget({ requestLogPath });
process.stdout.write(
  JSON.stringify({ targetUrl: lab.targetUrl, port: lab.port, requestLogPath }) + '\n'
);

const shutdown = async () => { await lab.close(); process.exit(0); };
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// 父进程消失（测试崩溃）时自动退出，避免僵尸靶场
process.on('disconnect', shutdown);
