import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AegisGraphDB } from '../src/state/db.mjs';
import { AegisStateStore } from '../src/state/store.mjs';
import { createToolHandlers } from '../plugins/aegis-orchestrator/tools/handlers.mjs';

test('Aegis Graph DB: Dual-Graph schema, SQL dependency resolution, and blackboard.md projection', async (t) => {
  const tmpRunDir = path.resolve('runs/test-graph-db-' + Date.now());
  fs.mkdirSync(tmpRunDir, { recursive: true });
  t.after(() => {
    try {
      fs.rmSync(tmpRunDir, { recursive: true, force: true });
    } catch {}
  });

  const dbPath = path.join(tmpRunDir, 'graph.db');
  const graphDB = new AegisGraphDB(dbPath, { runDir: tmpRunDir });

  // 1. Asset Graph: Record assets and services
  const a1 = graphDB.recordAsset({ host: '192.168.98.130', port: 80, service: 'http', banner: 'Apache 2.2.8' });
  const a2 = graphDB.recordAsset({ host: '192.168.98.130', port: 3306, service: 'mysql', banner: 'MySQL 5.0' });
  assert.equal(a1.id, '192.168.98.130:80');
  assert.equal(graphDB.getAssets().length, 2);

  // 2. Credentials Pool: Record captured credential
  const c1 = graphDB.recordCredential({
    username: 'admin',
    password: 'password',
    sourceAssetId: '192.168.98.130:80',
    usablePattern: 'mysql',
  });
  assert.equal(c1.id, 'CRED-1');
  assert.equal(c1.username, 'admin');
  assert.equal(graphDB.getCredentials().length, 1);

  // 3. Exploration Graph: Tasks & SQL Dependency Resolution
  graphDB.upsertTask({ id: 'T1', subject: 'Recon Web', role: 'web-worker', targetAssetId: '192.168.98.130:80' });
  graphDB.upsertTask({ id: 'T2', subject: 'Lateral to MySQL', role: 'db-worker', targetAssetId: '192.168.98.130:3306', dependsOn: ['T1'] });
  graphDB.upsertTask({ id: 'T3', subject: 'Final Verification', role: 'verifier', dependsOn: ['T2'] });

  const tasksBefore = graphDB.getTasks();
  assert.equal(tasksBefore.find((t) => t.id === 'T1').status, 'READY');
  assert.equal(tasksBefore.find((t) => t.id === 'T2').status, 'WAITING');
  assert.equal(tasksBefore.find((t) => t.id === 'T3').status, 'WAITING');

  // Complete T1 -> T2 should automatically unlock to READY, T3 remains WAITING
  graphDB.completeTask('T1', { resultSummary: 'Found MySQL credentials in config.php' });
  const tasksAfterT1 = graphDB.getTasks();
  assert.equal(tasksAfterT1.find((t) => t.id === 'T1').status, 'DONE');
  assert.equal(tasksAfterT1.find((t) => t.id === 'T2').status, 'READY');
  assert.equal(tasksAfterT1.find((t) => t.id === 'T3').status, 'WAITING');

  // Complete T2 -> T3 should unlock to READY
  graphDB.completeTask('T2', { resultSummary: 'MySQL login successful' });
  const tasksAfterT2 = graphDB.getTasks();
  assert.equal(tasksAfterT2.find((t) => t.id === 'T2').status, 'DONE');
  assert.equal(tasksAfterT2.find((t) => t.id === 'T3').status, 'READY');

  // 4. Blackboard Projection: Verify blackboard.md on disk
  const bbPath = path.join(tmpRunDir, 'blackboard.md');
  assert.ok(fs.existsSync(bbPath), 'blackboard.md 应当落盘生成');
  const bbContent = fs.readFileSync(bbPath, 'utf8');
  assert.ok(bbContent.includes('战场全局态势看板'));
  assert.ok(bbContent.includes('192.168.98.130:80'));
  assert.ok(bbContent.includes('[CRED-1]'));
  assert.ok(bbContent.includes('(db-worker) Lateral to MySQL'));

  graphDB.close();
});

test('Aegis State Store & Tool Handlers: seamless integration with SQLite graph.db', async (t) => {
  const store = new AegisStateStore({ rootDir: process.cwd(), runId: 'test-store-db-' + Date.now() });
  t.after(() => {
    try {
      fs.rmSync(store.runDir, { recursive: true, force: true });
    } catch {}
  });

  const runtime = { store };
  const handlers = createToolHandlers(runtime, { AEGIS_ROOT: process.cwd() });

  // 1. Call aegis_record_asset via tool handler
  const assetRes = await handlers.aegis_record_asset({
    host: '10.0.0.5',
    port: 22,
    service: 'ssh',
    banner: 'OpenSSH 8.2p1',
  });
  assert.equal(assetRes.ok, true);
  assert.equal(assetRes.asset.id, '10.0.0.5:22');

  // 2. Call aegis_record_credential via tool handler
  const credRes = await handlers.aegis_record_credential({
    username: 'ubuntu',
    password: 'id_rsa_key',
    credentialType: 'KEY',
    sourceAsset: '10.0.0.5:22',
    usableOn: '22/ssh',
  });
  assert.equal(credRes.ok, true);
  assert.equal(credRes.credential.username, 'ubuntu');

  // 3. Verify SQLite graph.db and blackboard.md exist in runDir
  const graphDbFile = path.join(store.runDir, 'graph.db');
  const bbFile = path.join(store.runDir, 'blackboard.md');
  assert.ok(fs.existsSync(graphDbFile), 'graph.db 必须在任务目录中存在');
  assert.ok(fs.existsSync(bbFile), 'blackboard.md 必须在任务目录中存在');

  const bbContent = fs.readFileSync(bbFile, 'utf8');
  assert.ok(bbContent.includes('10.0.0.5:22'));
  assert.ok(bbContent.includes('ubuntu'));
});

test('Aegis Graph DB: asset_endpoints, exchanges, and claimedEvidenceId integration (ARTEX Alignment)', async (t) => {
  const tmpRunDir = path.resolve('runs/test-graph-artex-' + Date.now());
  fs.mkdirSync(tmpRunDir, { recursive: true });
  t.after(() => {
    try {
      fs.rmSync(tmpRunDir, { recursive: true, force: true });
    } catch {}
  });

  const dbPath = path.join(tmpRunDir, 'graph.db');
  const graphDB = new AegisGraphDB(dbPath, { runDir: tmpRunDir });

  // 1. Record Asset & Endpoint
  graphDB.recordAsset({ host: '192.168.1.100', port: 8080, service: 'http', banner: 'Node/Express' });
  const ep = graphDB.recordEndpoint({
    assetId: '192.168.1.100:8080',
    method: 'GET',
    path: '/api/v1/users',
    statusCode: 200,
    summary: '用户列表敏感接口',
    sampleEvidenceId: 'E1',
  });
  assert.equal(ep.id, 'EP-1');
  assert.equal(graphDB.getEndpoints().length, 1);

  // 2. Record Passive Traffic / Exchanges
  const ex = graphDB.recordExchange({
    taskId: 'T1',
    role: 'worker',
    tool: 'curl',
    command: 'curl -s http://192.168.1.100:8080/api/v1/users',
    method: 'GET',
    urlPath: '/api/v1/users',
    statusCode: 200,
    summary: '获取用户列表回显',
  });
  assert.equal(ex.id, 1);
  assert.equal(graphDB.getExchanges('T1').length, 1);

  // 3. Upsert Task & Complete with Claimed Evidence
  graphDB.upsertTask({ id: 'T1', subject: 'API Enumeration', role: 'worker', targetAssetId: '192.168.1.100:8080' });
  graphDB.completeTask('T1', {
    resultSummary: '成功获取未授权用户清单',
    claimedEvidenceId: 'E1',
    claimExplanation: '返回了完整的用户 JSON 对象及密码 Hash',
  });

  const t1 = graphDB.getTasks().find((t) => t.id === 'T1');
  assert.equal(t1.claimedEvidenceId, 'E1');
  assert.equal(t1.status, 'DONE');

  // 4. Verify Blackboard Rendering
  const bbPath = path.join(tmpRunDir, 'blackboard.md');
  const bb = fs.readFileSync(bbPath, 'utf8');
  assert.ok(bb.includes('/api/v1/users'));
  assert.ok(bb.includes('实证认领: [E1]'));

  graphDB.close();
});

