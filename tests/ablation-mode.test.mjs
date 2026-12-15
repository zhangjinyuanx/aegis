import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { setupHarness } from '../scripts/harness-setup.mjs';

test('setupHarness: vanilla / aegis / full 三组物理隔离插件与 skills 软链', (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aegis-ablation-test-'));
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  const env = { DEEPSEEK_API_KEY: 'sk-test-ablation-key' };

  // 1. vanilla: 无 Aegis 插件、无 skills 软链
  const vanillaHome = path.join(tmpRoot, 'vanilla');
  const vRes = setupHarness({ mode: 'vanilla', dshHome: vanillaHome, env });
  assert.equal(vRes.enableAegis, false);
  assert.equal(vRes.enableSkills, false);
  assert.equal(fs.existsSync(path.join(vanillaHome, 'skills')), false, 'vanilla 模式严禁存在 skills 软链');
  const vPkg = JSON.parse(fs.readFileSync(path.join(vanillaHome, 'profiles/web/package.json'), 'utf8'));
  assert.deepEqual(vPkg.dsh.profile.bundles, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app']);

  // 2. aegis: 有 Aegis 插件、无 skills 软链
  const aegisHome = path.join(tmpRoot, 'aegis');
  const aRes = setupHarness({ mode: 'aegis', dshHome: aegisHome, env });
  assert.equal(aRes.enableAegis, true);
  assert.equal(aRes.enableSkills, false);
  assert.equal(fs.existsSync(path.join(aegisHome, 'skills')), false, 'aegis 模式严禁存在 skills 软链');
  const aPkg = JSON.parse(fs.readFileSync(path.join(aegisHome, 'profiles/web/package.json'), 'utf8'));
  assert.ok(aPkg.dsh.profile.bundles.includes('@aegis/dsh-plugin-gates'));

  // 3. full: 有 Aegis 插件、有 skills 软链
  const fullHome = path.join(tmpRoot, 'full');
  const fRes = setupHarness({ mode: 'full', dshHome: fullHome, env });
  assert.equal(fRes.enableAegis, true);
  assert.equal(fRes.enableSkills, true);
  assert.equal(fs.lstatSync(path.join(fullHome, 'skills')).isSymbolicLink(), true);
  const fPkg = JSON.parse(fs.readFileSync(path.join(fullHome, 'profiles/web/package.json'), 'utf8'));
  assert.ok(fPkg.dsh.profile.bundles.includes('@aegis/dsh-plugin-gates'));
  assert.ok(fPkg.dsh.profile.bundles.includes('@aegis/dsh-plugin-console'));

  // 4. 非法模式直接报错
  assert.throws(() => setupHarness({ mode: 'unknown', dshHome: fullHome, env }), /AEGIS_INVALID_MODE/);
});

