import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { credentialKey } from '@deepseek-ai/dsh-credentials';

const checkOnly = process.argv.includes('--check');
if (!checkOnly && !stdin.isTTY) {
  console.error('请在自己的交互式终端运行此命令，以完成浏览器授权。');
  process.exit(1);
}
const profile = 'chatgpt-login';
const profileDir = join(process.env.DSH_HOME, 'profiles', profile);
await mkdir(profileDir, { recursive: true });
try {
  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'aegis-chatgpt-login', private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base'] } },
  }, null, 2) + '\n', { flag: 'wx' });
} catch (error) {
  if (error.code !== 'EEXIST') throw error;
}
const { ctx, shutdown } = await runProfile({
  profile, environment: loadLayeredEnv('aegis-chatgpt-login'),
  patchFiles: [], args: [],
});
let terminal;
let exitCode = 0;
try {
  const key = credentialKey('llm-pi-ai', 'openai-codex');
  const flow = ctx.authorization.describe(key);
  if (!flow?.methods.some(method => method.id === 'oauth')) {
    throw new Error('当前 Harness 没有注册 OpenAI Codex OAuth 登录流程。');
  }
  if (checkOnly) {
    console.log('OpenAI Codex OAuth 登录流程可用；检查未发起登录。');
    const record = await ctx.credentials.describeRecord(key);
    console.log(`ChatGPT 凭证已保存：${record.configured && record.kind === 'grant'}`);
  } else {
    terminal = createInterface({ input: stdin, output: stdout });
    console.log('在浏览器中打开下面的链接，登录你的 ChatGPT 账号。');
    console.log('如出现回调地址／授权码提示，请粘贴到本终端，不要发到聊天中。');
    const outcome = await ctx.authorization.begin({
      key, method: 'oauth',
      interaction: {
        notify(notice) {
          if (notice.message) console.log(notice.message);
          if (notice.url) console.log(notice.url);
          if (notice.code) console.log(notice.code);
        },
        async prompt(prompt) {
          if (prompt.kind === 'text') {
            return terminal.question(`${prompt.message}\n> `, { signal: prompt.signal });
          }
          if (prompt.kind === 'select') {
            console.log(prompt.message);
            for (const [index, option] of prompt.options.entries()) {
              console.log(`${index + 1}. ${option.label}`);
              if (option.description) console.log(`   ${option.description}`);
            }
            while (true) {
              const answer = (await terminal.question('输入序号（回车选择 1）：', {
                signal: prompt.signal,
              })).trim();
              const option = answer === '' ? prompt.options[0]
                : /^[1-9]\d*$/.test(answer) ? prompt.options[Number(answer) - 1]
                : prompt.options.find(candidate => candidate.id === answer);
              if (option) return option.id;
              console.log('请选择列表中的有效序号。');
            }
          }
          throw new Error(`不支持的授权提示类型：${prompt.kind}`);
        },
      },
    });
    if (outcome.status === 'authorized') {
      console.log('登录成功，凭证已由 Harness 保存。');
      console.log('在网页模型设置中添加 openai-codex，API key 留空，然后选择该提供方的模型。');
    } else {
      console.log('登录已取消。');
      exitCode = 1;
    }
  }
} catch (error) {
  console.error('登录未完成：', error.message);
  exitCode = 1;
} finally {
  terminal?.close();
  await shutdown.shutdown(exitCode);
}
