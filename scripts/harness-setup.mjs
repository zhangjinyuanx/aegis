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
const envFilePath = path.join(rootDir, '.env');

/**
 * 解析 DeepSeek API Key（单一真理源）：
 * 优先读取系统环境变量 DEEPSEEK_API_KEY，其次读取项目根目录 .env 文件。
 * @returns {{ key: string, source: string }}
 */
export function resolveApiKey({ env = process.env, envPath = envFilePath } = {}) {
  const fromEnv = String(env.DEEPSEEK_API_KEY || '').trim();
  if (fromEnv) return { key: fromEnv, source: '环境变量 (DEEPSEEK_API_KEY)' };

  try {
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const match = content.match(/^DEEPSEEK_API_KEY\s*=\s*(.+)$/m);
      if (match) {
        const fromFile = match[1].trim().replace(/^['"]|['"]$/g, '');
        if (fromFile) return { key: fromFile, source: '根目录 (.env)' };
      }
    }
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  throw new Error(
    'AEGIS_API_KEY_MISSING: 未找到 DeepSeek 凭据。请在项目根目录 .env 中写入 DEEPSEEK_API_KEY=sk-...，或设置环境变量。'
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

export function setupHarness({
  mode = process.env.AEGIS_MODE || 'full',
  dshHome = process.env.DSH_HOME || path.join(rootDir, '.dsh'),
  env = process.env,
} = {}) {
  const normMode = String(mode || 'full').trim().toLowerCase();
  if (!['vanilla', 'aegis', 'full'].includes(normMode)) {
    throw new Error(`AEGIS_INVALID_MODE: 不支持的 AEGIS_MODE="${mode}"（仅支持 vanilla | aegis | full）`);
  }
  const enableAegis = normMode !== 'vanilla';
  const enableSkills = normMode === 'full';

  const webProfileDir = path.join(dshHome, 'profiles/web');
  const headlessProfileDir = path.join(dshHome, 'profiles/headless');
  fs.mkdirSync(webProfileDir, { recursive: true });
  fs.mkdirSync(headlessProfileDir, { recursive: true });

  // 1. 按模式挂载或清理 Aegis 核心插件
  const plugins = [
    ['aegis-orchestrator', '@aegis/dsh-plugin-gates'],
    ['aegis-console', '@aegis/dsh-plugin-console'],
  ];

  // 清理已废除的历史插件软链 (access-control / distill)
  for (const base of [rootDir, webProfileDir, headlessProfileDir]) {
    for (const stalePkg of ['@aegis/dsh-plugin-access-control', '@aegis/dsh-plugin-distill']) {
      const staleLink = path.join(base, 'node_modules', stalePkg);
      try {
        const stat = fs.lstatSync(staleLink);
        if (stat.isSymbolicLink() || stat.isDirectory() || stat.isFile()) {
          fs.rmSync(staleLink, { recursive: true, force: true });
        }
      } catch {}
    }
  }

  for (const [folder, pkgName] of plugins) {
    const srcPath = path.join(rootDir, 'plugins', folder);
    if (enableAegis) {
      ensureSymlink(srcPath, path.join(rootDir, 'node_modules', pkgName));
      ensureSymlink(srcPath, path.join(webProfileDir, 'node_modules', pkgName));
      ensureSymlink(srcPath, path.join(headlessProfileDir, 'node_modules', pkgName));
    } else {
      for (const base of [webProfileDir, headlessProfileDir]) {
        const link = path.join(base, 'node_modules', pkgName);
        try { fs.rmSync(link, { recursive: true, force: true }); } catch {}
      }
    }
  }

  // 1.5 按模式挂载或物理移除 .dsh/skills（vanilla / aegis 物理移除确保 0 技能名/描述泄漏）
  const skillsSrc = path.join(rootDir, 'skills');
  const skillsLink = path.join(dshHome, 'skills');
  if (enableSkills && fs.existsSync(skillsSrc)) {
    ensureSymlink(skillsSrc, skillsLink);
  } else {
    try { fs.rmSync(skillsLink, { recursive: true, force: true }); } catch {}
  }

  // 2. 同步 profiles/web/package.json
  const webDeps = enableAegis
    ? {
        '@deepseek-ai/dsh-experimental-agent-team-profile': '0.2.0-rc.2',
        '@aegis/dsh-plugin-gates': '0.2.0',
        '@aegis/dsh-plugin-console': '0.2.0',
      }
    : {};
  const webBundles = enableAegis
    ? [
        '@deepseek-ai/dsh-base',
        '@deepseek-ai/dsh-web-app',
        '@deepseek-ai/dsh-experimental-agent-team-profile',
        '@aegis/dsh-plugin-gates',
        '@aegis/dsh-plugin-console',
      ]
    : ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'];

  const webPkgPath = path.join(webProfileDir, 'package.json');
  fs.writeFileSync(
    webPkgPath,
    JSON.stringify(
      {
        name: 'dsh-profile-web',
        private: true,
        dependencies: webDeps,
        dsh: { profile: { bundles: webBundles } },
      },
      null,
      2
    ) + '\n'
  );

  const webCordisPath = path.join(webProfileDir, 'cordis.yml');
  if (!fs.existsSync(webCordisPath)) {
    fs.writeFileSync(webCordisPath, '[]\n');
  }

  // 2.5 同步 profiles/headless/package.json
  const headlessDeps = enableAegis
    ? {
        '@deepseek-ai/dsh-experimental-agent-team-profile': '0.2.0-rc.2',
        '@aegis/dsh-plugin-gates': '0.2.0',
        '@aegis/dsh-plugin-console': '0.2.0',
      }
    : {};
  const headlessBundles = enableAegis
    ? [
        '@deepseek-ai/dsh-base',
        '@deepseek-ai/dsh-headless',
        '@deepseek-ai/dsh-experimental-agent-team-profile',
        '@aegis/dsh-plugin-gates',
      ]
    : ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-headless'];

  const headlessPkgPath = path.join(headlessProfileDir, 'package.json');
  fs.writeFileSync(
    headlessPkgPath,
    JSON.stringify(
      {
        name: 'dsh-profile-headless',
        private: true,
        dependencies: headlessDeps,
        dsh: { profile: { bundles: headlessBundles } },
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

  // 4. 确保 $DSH_HOME/.credentials.yaml 中配置了 DEEPSEEK_API_KEY
  const credPath = path.join(dshHome, '.credentials.yaml');
  const { key: apiKey, source: keySource } = resolveApiKey({ env });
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
  return { mode: normMode, dshHome, enableAegis, enableSkills, apiKeySource: keySource };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { mode, dshHome, apiKeySource } = setupHarness();
  console.log(`[Aegis Harness Setup] 模式: ${mode} | DSH_HOME: ${dshHome}`);
  console.log(`[Aegis Harness Setup] DEEPSEEK_API_KEY 来源: ${apiKeySource}`);
}

