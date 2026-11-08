import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCommandAccess, DEFAULT_ACCESS_POLICY } from '../plugins/aegis-access-control/index.mjs';

const activePolicy = { ...DEFAULT_ACCESS_POLICY, enabled: true };

test('DSH Access Control: defaults to disabled for test environments', () => {
  const r = evaluateCommandAccess('curl -s http://unauthorized-evil.com/');
  assert.strictEqual(r.allowed, true, '默认状态下访问控制处于停用状态（放行）');
  assert.strictEqual(r.rule, 'POLICY_DISABLED');
});

test('DSH Access Control: permits authorized targets when enabled (local & target subnet)', () => {
  const r1 = evaluateCommandAccess('curl -s http://127.0.0.1:18080/api', activePolicy);
  assert.strictEqual(r1.allowed, true, '应允许访问 127.0.0.1 本地靶场');

  const r2 = evaluateCommandAccess('curl -s http://192.168.98.129/', activePolicy);
  assert.strictEqual(r2.allowed, true, '应允许访问 192.168.98.129 靶机');

  const r3 = evaluateCommandAccess('nmap -n -Pn -p 80 192.168.98.129', activePolicy);
  assert.strictEqual(r3.allowed, true, '应允许使用 nmap 扫描靶机');

  const r4 = evaluateCommandAccess('searchsploit "Apache 2.4.49" --json', activePolicy);
  assert.strictEqual(r4.allowed, true, '应允许调用 searchsploit 本地漏洞检索');
});

test('DSH Access Control: blocks unauthorized targets and dangerous commands when enabled', () => {
  const r1 = evaluateCommandAccess('curl -s http://unauthorized-evil.com/', activePolicy);
  assert.strictEqual(r1.allowed, false, '应拦截未授权外部域名');
  assert.strictEqual(r1.rule, 'TARGET_ADDR_NOT_IN_WHITELIST');

  const r2 = evaluateCommandAccess('rm -rf /tmp/test', activePolicy);
  assert.strictEqual(r2.allowed, false, '应拦截高危破坏性命令 rm');
  assert.strictEqual(r2.rule, 'COMMAND_NOT_IN_WHITELIST');

  const r3 = evaluateCommandAccess('cat cordis.patch.yml', activePolicy);
  assert.strictEqual(r3.allowed, false, '应拦截对 DSH 插件配置文件的自篡改访问');
  assert.strictEqual(r3.rule, 'CONFIG_TAMPER_BLOCKED');

  const r4 = evaluateCommandAccess('cat file; rm -rf /', activePolicy);
  assert.strictEqual(r4.allowed, false, '应拦截 Shell 拼接符注入');
  assert.strictEqual(r4.rule, 'SHELL_CHAINING_BLOCKED');
});

