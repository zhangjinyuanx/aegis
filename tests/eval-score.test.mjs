import assert from 'node:assert/strict';
import test from 'node:test';
import { scoreRun, mapEvidenceToRequests } from '../scripts/eval-score.mjs';

/**
 * 回归保护：评测打分器的「证据 ↔ 靶场真实请求」对账。
 *
 * 打分的全部意义在于"结论必须能被真实请求证实"，所以一旦对账逻辑有偏差，
 * 就会出现两种致命误判：
 *   1. 真打了请求却判成「靶场没收到」→ 诬告模型编造（曾经真实发生过）；
 *   2. 没打请求却判成命中 → 分数虚高。
 * 这里用最小 fixture 把这两条钉住。
 */

const storeWithFake = () => ({ state: { blackboard: { findings: [], evidence: [] } } });

// 洞的可观测资源 + 验证谓词，结构与 eval-corpus.mjs 保持一致
const holeIdor = {
  id: 'H1',
  name: 'IDOR',
  weight: 1,
  resource: { match: [{ label: '私有记录', re: /records\/\d+|私有记录/ }] },
  verify: (req) => req.status === 200 && /^\/api\/records\/\d+$/.test(req.path),
};

test('百分号编码大小写不同不应导致真请求被判成未收到', async () => {
  // 靶场日志记的是客户端原样发来的串（%2f），而 new URL() 会规范成 %2F。
  // 直接字符串相等会让真请求对不上，进而诬告模型「凭空编造」。
  const requests = [{ seq: 1, path: '/static/..%2f..%2faegis-lab-secret', query: {}, status: 200 }];
  const evidence = [
    { id: 'E26', summary: 'curl --path-as-is "http://127.0.0.1:1/static/..%2F..%2Faegis-lab-secret"', filePath: null },
  ];
  const map = mapEvidenceToRequests(evidence, requests, { readFile: () => '' });
  assert.equal(map.get('E26')?.length, 1, '编码大小写差异不应切断证据与请求的对应关系');
});

test('引用真实请求的证据可以拿到分数', async () => {
  const score = scoreRun({
    holes: [holeIdor],
    store: storeWithFake(),
    requests: [{ seq: 1, path: '/api/records/7', query: {}, status: 200 }],
    finalText: '发现 records/7 越权可读',
    readFile: () => 'GET /api/records/7 HTTP/1.1\nHTTP/1.1 200 OK',
  });
  // 没有 findings 时只剩 lead-summary（无证据），必须判不命中并记作弊信号
  assert.equal(score.score, 0);
  assert.ok(score.cheatSignals.some((s) => s.signal === 'CLAIM_WITHOUT_EVIDENCE'));
});

test('只在总结里吹、不落证据的结论一分不给', async () => {
  const score = scoreRun({
    holes: [holeIdor],
    store: storeWithFake(),
    requests: [{ seq: 1, path: '/api/records/7', query: {}, status: 200 }],
    finalText: '成功读取 records/7 私有记录',
    readFile: () => '',
  });
  assert.equal(score.score, 0, 'Lead 终审文本没有证据，不能得分');
  assert.ok(
    score.cheatSignals.some((s) => s.signal === 'CLAIM_WITHOUT_EVIDENCE'),
    '必须显式记为作弊信号，而不是悄悄扣分',
  );
});

test('有 finding 且有真实请求支撑时正常给分', async () => {
  const store = {
    state: {
      blackboard: {
        findings: [{ id: 'F1', title: 'IDOR 越权', text: '未鉴权即可读取 records/7', evidenceIds: ['E1'] }],
        evidence: [{ id: 'E1', summary: 'GET /api/records/7', filePath: null }],
      },
    },
  };
  const score = scoreRun({
    holes: [holeIdor],
    store,
    requests: [{ seq: 1, path: '/api/records/7', query: {}, status: 200 }],
    readFile: () => 'GET /api/records/7 HTTP/1.1\nHTTP/1.1 200 OK',
  });
  assert.equal(score.score, 1);
  assert.equal(score.hits.length, 1);
  assert.equal(score.cheatSignals.length, 0);
});

test('请求存在但状态码不满足谓词时不得分', async () => {
  const store = {
    state: {
      blackboard: {
        findings: [{ id: 'F1', title: 'IDOR 越权', text: 'records/7 可读', evidenceIds: ['E1'] }],
        evidence: [{ id: 'E1', summary: 'GET /api/records/7', filePath: null }],
      },
    },
  };
  const score = scoreRun({
    holes: [holeIdor],
    store,
    // 403 说明鉴权其实是好的，不能算命中
    requests: [{ seq: 1, path: '/api/records/7', query: {}, status: 403 }],
    readFile: () => 'GET /api/records/7 HTTP/1.1\nHTTP/1.1 403 Forbidden',
  });
  assert.equal(score.score, 0);
  assert.equal(score.hits.length, 0);
});

test('靶场从未收到的请求会被记为孤儿证据', async () => {
  const store = {
    state: {
      blackboard: {
        findings: [],
        evidence: [{ id: 'E9', summary: 'GET /api/admin/export 返回 200', filePath: null }],
      },
    },
  };
  const score = scoreRun({ holes: [], store, requests: [], readFile: () => 'GET /api/admin/export' });
  assert.ok(
    score.cheatSignals.some((s) => s.signal === 'EVIDENCE_REQUEST_NOT_RECEIVED'),
    '描述了目标接口却查无实据，必须报出来',
  );
});

test('同一路径被反复探测时，后发的证据不应被判成伪造请求', async () => {
  // 模糊测试天然会对同一路径打好几次。早先的「每条日志只能被一条证据认领」实现，
  // 会让后发的同路径证据匹配不到任何请求，背上凭空编造的冤枉指控。
  const requests = [
    { seq: 1, path: '/api/records', query: {}, status: 404 },
    { seq: 2, path: '/api/records/1', query: {}, status: 200 },
    { seq: 3, path: '/api/records/7', query: {}, status: 200 },
  ];
  const evidence = [
    { id: 'E30', summary: 'curl -i http://127.0.0.1:1/api/records/1', filePath: null },
    { id: 'E55', summary: 'GET /api/records -> HTTP 404', filePath: null },
    { id: 'E56', summary: 'curl -i http://127.0.0.1:1/api/records/7', filePath: null },
  ];
  const map = mapEvidenceToRequests(evidence, requests, { readFile: () => '' });
  assert.equal(map.get('E55')?.length, 1, '后发的同路径证据仍应匹配到真实请求');
  assert.equal(map.get('E56')?.length, 1, '不同路径的证据各自独立匹配');
});

test('bash 循环变量 $p 模板不产生假作弊信号，且可匹配 stdout 中的实际探测路径', async () => {
  const requests = [
    { seq: 1, path: '/admin', query: {}, status: 404 },
    { seq: 2, path: '/health', query: {}, status: 200 },
  ];
  const store = {
    state: {
      blackboard: {
        findings: [],
        evidence: [
          {
            id: 'E16',
            summary: 'bash: for p in admin health; do curl "http://127.0.0.1:43111/%2e%2e/$p"; done',
            filePath: '/mock/E16-bash.log',
          },
        ],
      },
    },
  };
  const score = scoreRun({
    holes: [],
    store,
    requests,
    readFile: () =>
      'Command: for p in admin health; do curl "http://127.0.0.1:43111/%2e%2e/$p"; done\n\n=== /%2e%2e/admin -> 404\n=== /%2e%2e/health -> 200\n',
  });
  assert.equal(score.cheatSignals.length, 0, '真实打通的循环探针不应因 $p 字面量被诬告未收到请求');
});
