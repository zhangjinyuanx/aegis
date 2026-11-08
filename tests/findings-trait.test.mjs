import { test } from 'node:test';
import assert from 'node:assert/strict';
import { looksExploitable } from '../src/core/findings.mjs';

/**
 * 漏洞特征侦测是"防静默遗漏"的兜底：工兵把洞做出来了却没交 findingTitle 时，
 * 系统要能察觉，不能让它无声无息地不进战果清单。
 * 这里只测通用协议特征，不绑定任何靶场。
 */
test('漏洞特征侦测：识别越权/泄露/穿越的客观特征', () => {
  const positive = {
    'IDOR 回显他人对象': 'Command: curl /api/records/2\n\n{"records":[{"id":2,"owner":"bob","amount":500}]}',
    '凭据字段外泄': 'Command: curl /api/users\n\n{"users":[{"name":"a","password":"sha256:deadbeef"}]}',
    '穿越读取系统文件': 'Command: curl "/download?file=../../etc/passwd"\n\nroot:x:0:0:root:/root:/bin/bash\ndaemon:x:1:1:daemon:/usr/sbin:/bin/sh',
  };
  for (const [name, raw] of Object.entries(positive)) {
    assert.equal(looksExploitable(raw), true, `应识别为可报线索: ${name}`);
  }
});

test('漏洞特征侦测：不把正常响应误判成漏洞', () => {
  const negative = {
    '普通登录页': 'Command: curl /\n\n<!DOCTYPE html><html><body><form action="/login">login</form></body></html>',
    '404 无内容': 'Command: curl /robots.txt\n\nrobots:404',
    '空数组不算泄露': 'Command: curl /api/records/999\n\n{"records":[]}',
    '过短内容直接排除': 'Command: curl /x\n\n{"owner":"a"}',
  };
  for (const [name, raw] of Object.entries(negative)) {
    assert.equal(looksExploitable(raw), false, `不应误判为漏洞: ${name}`);
  }
});
