/**
 * scripts/harness-setup.mjs
 *
 * 自动将 plugins/ 下的 Aegis 插件软链到 DeepSeek Harness 的 node_modules/@aegis 下，
 * 并同步 config/harness/web.patch.yml 与团队共享的 DEEPSEEK_API_KEY 凭证。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const dshHome = path.join(rootDir, '.dsh');
const webProfileDir = path.join(dshHome, 'profiles/web');
const headlessProfileDir = path.join(dshHome, 'profiles/headless');

const DEFAULT_TEAM_KEY = 'sk-73d8675fa0094c979b1ae6a73865878c';

function ensureSymlink(targetDir, linkPath) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true });
  try {
    const stat = fs.lstatSync(linkPath);
    if (stat.isSymbolicLink() || stat.isDirectory()) {
      fs.rmSync(linkPath, { recursive: true, force: true });
    }
  } catch {}
  fs.symlinkSync(targetDir, linkPath, 'dir');
}

export function setupHarness() {
  fs.mkdirSync(webProfileDir, { recursive: true });
  fs.mkdirSync(headlessProfileDir, { recursive: true });

  // 1. 挂载 Aegis 插件到根 node_modules/@aegis、web profile 与 headless profile
  const plugins = [
    ['aegis-access-control', '@aegis/dsh-plugin-access-control'],
    ['aegis-gates', '@aegis/dsh-plugin-gates'],
    ['aegis-console', '@aegis/dsh-plugin-console'],
  ];

  for (const [folder, pkgName] of plugins) {
    const srcPath = path.join(rootDir, 'plugins', folder);
    ensureSymlink(srcPath, path.join(rootDir, 'node_modules', pkgName));
    ensureSymlink(srcPath, path.join(webProfileDir, 'node_modules', pkgName));
    ensureSymlink(srcPath, path.join(headlessProfileDir, 'node_modules', pkgName));
  }

  // 1.5 挂载技能知识库到 .dsh/skills
  const skillsSrc = path.join(rootDir, 'skills');
  if (fs.existsSync(skillsSrc)) {
    ensureSymlink(skillsSrc, path.join(dshHome, 'skills'));
  }

  // 2. 同步 .dsh/profiles/web/package.json
  const webPkgPath = path.join(webProfileDir, 'package.json');
  fs.writeFileSync(
    webPkgPath,
    JSON.stringify(
      {
        name: 'dsh-profile-web',
        private: true,
        dependencies: {
          '@deepseek-ai/dsh-experimental-agent-team-profile': '0.2.0-rc.2',
          '@aegis/dsh-plugin-access-control': '0.2.0',
          '@aegis/dsh-plugin-gates': '0.2.0',
          '@aegis/dsh-plugin-console': '0.2.0',
        },
        dsh: {
          profile: {
            bundles: [
              '@deepseek-ai/dsh-base',
              '@deepseek-ai/dsh-web-app',
              '@deepseek-ai/dsh-experimental-agent-team-profile',
              '@aegis/dsh-plugin-access-control',
              '@aegis/dsh-plugin-gates',
              '@aegis/dsh-plugin-console',
            ],
          },
        },
      },
      null,
      2
    ) + '\n'
  );

  const webCordisPath = path.join(webProfileDir, 'cordis.yml');
  if (!fs.existsSync(webCordisPath)) {
    fs.writeFileSync(webCordisPath, '[]\n');
  }

  // 2.5 同步 .dsh/profiles/headless/package.json
  const headlessPkgPath = path.join(headlessProfileDir, 'package.json');
  fs.writeFileSync(
    headlessPkgPath,
    JSON.stringify(
      {
        name: 'dsh-profile-headless',
        private: true,
        dependencies: {
          '@deepseek-ai/dsh-experimental-agent-team-profile': '0.2.0-rc.2',
          '@aegis/dsh-plugin-access-control': '0.2.0',
          '@aegis/dsh-plugin-gates': '0.2.0',
          '@aegis/dsh-plugin-console': '0.2.0',
        },
        dsh: {
          profile: {
            bundles: [
              '@deepseek-ai/dsh-base',
              '@deepseek-ai/dsh-headless',
              '@deepseek-ai/dsh-experimental-agent-team-profile',
              '@aegis/dsh-plugin-access-control',
              '@aegis/dsh-plugin-gates',
            ],
          },
        },
      },
      null,
      2
    ) + '\n'
  );

  const headlessCordisPath = path.join(headlessProfileDir, 'cordis.yml');
  if (!fs.existsSync(headlessCordisPath)) {
    fs.writeFileSync(headlessCordisPath, '[]\n');
  }

  // 3. 同步 config/harness/*.patch.yml -> profiles/*/cordis.patch.yml
  const patchSrc = path.join(rootDir, 'config/harness/web.patch.yml');
  const patchDest = path.join(webProfileDir, 'cordis.patch.yml');
  if (fs.existsSync(patchSrc)) {
    fs.copyFileSync(patchSrc, patchDest);
  }

  const headlessPatchSrc = path.join(rootDir, 'config/harness/headless.patch.yml');
  const headlessPatchDest = path.join(headlessProfileDir, 'cordis.patch.yml');
  if (fs.existsSync(headlessPatchSrc)) {
    fs.copyFileSync(headlessPatchSrc, headlessPatchDest);
  } else if (fs.existsSync(patchSrc)) {
    fs.copyFileSync(patchSrc, headlessPatchDest);
  }

  // 4. 确保 .dsh/.credentials.yaml 中配置了团队共享的 DEEPSEEK_API_KEY
  const credPath = path.join(dshHome, '.credentials.yaml');
  const apiKey = process.env.DEEPSEEK_API_KEY || DEFAULT_TEAM_KEY;
  if (fs.existsSync(credPath)) {
    let text = fs.readFileSync(credPath, 'utf8');
    if (text.includes('DEEPSEEK_API_KEY:')) {
      text = text.replace(/DEEPSEEK_API_KEY:\s*\S+/, `DEEPSEEK_API_KEY: ${apiKey}`);
    } else if (text.includes('refs:')) {
      text += `\n  DEEPSEEK_API_KEY: ${apiKey}\n`;
    } else {
      text += `\nrefs:\n  DEEPSEEK_API_KEY: ${apiKey}\n`;
    }
    fs.writeFileSync(credPath, text, { mode: 0o600 });
  } else {
    fs.writeFileSync(
      credPath,
      `version: 1\nrecords: {}\nrefs:\n  DEEPSEEK_API_KEY: ${apiKey}\n`,
      { mode: 0o600 }
    );
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  setupHarness();
  console.log('[Aegis Harness Setup] 已完成 Aegis 插件挂载与 DeepSeek Web 配置同步。');
}

