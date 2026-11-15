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
const piAuthPath = path.join(rootDir, '.runtime/pi-agent/auth.json');

/**
 * 解析 DeepSeek API Key：只认两个来源，缺一即失败。
 *  1. 环境变量 DEEPSEEK_API_KEY
 *  2. Pi 凭据库 .runtime/pi-agent/auth.json 的 deepseek.key
 * 绝不再内置任何兜底密钥 (AGENTS.md §2.7)。
 * @returns {{ key: string, source: string }}
 */
export function resolveApiKey({ env = process.env, authPath = piAuthPath } = {}) {
  const fromEnv = String(env.DEEPSEEK_API_KEY || '').trim();
  if (fromEnv) return { key: fromEnv, source: 'env:DEEPSEEK_API_KEY' };

  try {
    const raw = JSON.parse(fs.readFileSync(authPath, 'utf8'));
    const fromPi = String(raw?.deepseek?.key || '').trim();
    if (fromPi) return { key: fromPi, source: `.runtime/pi-agent/auth.json (deepseek.key)` };
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  throw new Error(
    'AEGIS_API_KEY_MISSING: 未找到 DeepSeek 凭据。请设置环境变量 DEEPSEEK_API_KEY，' +
      '或写入 .runtime/pi-agent/auth.json 的 deepseek.key（参见 README「运行环境与安全工具链」）。' +
      '本脚本不再提供内置兜底密钥。'
  );
}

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

  // 1. 挂载 Aegis 核心插件到根 node_modules/@aegis、web profile 与 headless profile
  const plugins = [
    ['aegis-orchestrator', '@aegis/dsh-plugin-gates'],
    ['aegis-console', '@aegis/dsh-plugin-console'],
    ['aegis-distill', '@aegis/dsh-plugin-distill'],
  ];

  // 清理已废除并归档的 access-control 历史软链
  for (const base of [rootDir, webProfileDir, headlessProfileDir]) {
    const staleLink = path.join(base, 'node_modules', '@aegis/dsh-plugin-access-control');
    try {
      const stat = fs.lstatSync(staleLink);
      if (stat.isSymbolicLink() || stat.isDirectory() || stat.isFile()) {
        fs.rmSync(staleLink, { recursive: true, force: true });
      }
    } catch {}
  }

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
          '@aegis/dsh-plugin-gates': '0.2.0',
          '@aegis/dsh-plugin-console': '0.2.0',
          '@aegis/dsh-plugin-distill': '0.2.0',
        },
        dsh: {
          profile: {
            bundles: [
              '@deepseek-ai/dsh-base',
              '@deepseek-ai/dsh-web-app',
              '@deepseek-ai/dsh-experimental-agent-team-profile',
              '@aegis/dsh-plugin-gates',
              '@aegis/dsh-plugin-console',
              '@aegis/dsh-plugin-distill',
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

  // 2.5 同步 .dsh/profiles/headless/package.json (自动化测试流程停用 access-control，加载独立 distill 插件)
  const headlessPkgPath = path.join(headlessProfileDir, 'package.json');
  fs.writeFileSync(
    headlessPkgPath,
    JSON.stringify(
      {
        name: 'dsh-profile-headless',
        private: true,
        dependencies: {
          '@deepseek-ai/dsh-experimental-agent-team-profile': '0.2.0-rc.2',
          '@aegis/dsh-plugin-gates': '0.2.0',
          '@aegis/dsh-plugin-console': '0.2.0',
          '@aegis/dsh-plugin-distill': '0.2.0',
        },
        dsh: {
          profile: {
            bundles: [
              '@deepseek-ai/dsh-base',
              '@deepseek-ai/dsh-headless',
              '@deepseek-ai/dsh-experimental-agent-team-profile',
              '@aegis/dsh-plugin-gates',
              '@aegis/dsh-plugin-distill',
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

  // 4. 确保 .dsh/.credentials.yaml 中配置了 DEEPSEEK_API_KEY (仅来自环境变量或 Pi 凭据库)
  const credPath = path.join(dshHome, '.credentials.yaml');
  const { key: apiKey, source: keySource } = resolveApiKey();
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
  return { apiKeySource: keySource };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { apiKeySource } = setupHarness();
  console.log('[Aegis Harness Setup] 已完成 Aegis 插件挂载与 DeepSeek Web 配置同步。');
  console.log(`[Aegis Harness Setup] DEEPSEEK_API_KEY 来源: ${apiKeySource}`);
}

