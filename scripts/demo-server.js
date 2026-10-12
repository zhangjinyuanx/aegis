import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

const page = readFileSync(new URL('../fixtures/index.html', import.meta.url));
const server = createServer((req, res) => {
  if (req.url !== '/' || req.method !== 'GET') {
    res.writeHead(404).end('Not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(page);
});
server.on('error', (error) => {
  console.error(`演示服务启动失败：${error.message}`);
  process.exitCode = 1;
});
server.listen(8788, '127.0.0.1', () => console.log('演示服务：http://127.0.0.1:8788/'));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close());
}
