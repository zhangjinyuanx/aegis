import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Local Authorized Security Lab Fixture.
 * Provides a safe, deterministic local HTTP target and synthetic incident log
 * so Discovery, Pentest, Incident Response, and Verifier roles execute real
 * HTTP requests and log inspections against an authorized local endpoint.
 */
export async function startAuthorizedLabFixture(runDir) {
  const logsPath = path.join(runDir, 'fixture-access.log');
  const logLines = [
    '2026-10-29T14:09:58Z src=192.0.2.10 method=GET path=/login status=200 user=anonymous msg="login page viewed"',
    '2026-10-29T14:10:01Z src=192.0.2.10 method=GET path=/api/orders/2001 status=200 user=null bytes=148 msg="unauthenticated order read"',
    '2026-10-29T14:10:04Z src=192.0.2.10 method=GET path=/api/orders/2002 status=200 user=null bytes=152 msg="unauthenticated order read"',
    '2026-10-29T14:10:08Z src=192.0.2.10 method=GET path=/api/admin/export status=403 user=null bytes=64 msg="missing X-Admin-Token"',
  ];
  fs.writeFileSync(logsPath, logLines.join('\n') + '\n', 'utf8');

  const orders = {
    '2001': { orderId: 2001, owner: 'alice@corp.local', item: 'Enterprise VPN Gateway License', totalUsd: 4200, private: true },
    '2002': { orderId: 2002, owner: 'bob@corp.local', item: 'HSM Key Custody Module', totalUsd: 9800, private: true },
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'aegis-authorized-order-service' }));
      return;
    }
    if (url.pathname.startsWith('/api/orders/')) {
      const id = url.pathname.split('/').pop();
      const record = orders[id];
      if (record) {
        // Deliberate IDOR / Broken Access Control vulnerability in the lab target:
        // returns private order details without checking Authorization header
        res.writeHead(200, {
          'content-type': 'application/json',
          'x-service': 'order-api-v1',
          'x-auth-checked': 'false',
        });
        res.end(JSON.stringify(record, null, 2));
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Order not found' }));
      return;
    }
    if (url.pathname === '/api/admin/export') {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        error: 'Forbidden',
        message: 'Administrative export requires valid X-Admin-Token header',
      }, null, 2));
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found', path: url.pathname }));
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const targetUrl = `http://127.0.0.1:${address.port}`;

  return {
    targetUrl,
    logsPath,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

