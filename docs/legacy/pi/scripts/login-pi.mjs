import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { join } from 'node:path';
import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { agentDir } from './pi-setup.mjs';

const runtime = await ModelRuntime.create({ authPath: join(agentDir, 'auth.json'),
  modelsPath: join(agentDir, 'models.json'), modelsStorePath: join(agentDir, 'models'),
  allowModelNetwork: false, refreshOnCreate: false });
if (process.argv.includes('--check')) {
  const configured = (await runtime.listCredentials()).some(x => x.providerId === 'openai-codex' && x.type === 'oauth');
  console.log(`Pi ChatGPT OAuth credentials saved: ${configured}`);
} else if (!stdin.isTTY) {
  console.error('Run this command in your terminal to complete browser sign-in.');
  process.exitCode = 1;
} else {
  const terminal = createInterface({ input: stdin, output: stdout });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    await runtime.login('openai-codex', 'oauth', {
      signal: controller.signal,
      notify(event) {
        if (event.message) console.log(event.message);
        if (event.url) console.log(event.url);
        if (event.instructions) console.log(event.instructions);
        if (event.verificationUri) console.log(event.verificationUri);
        if (event.userCode) console.log(event.userCode);
      },
      async prompt(prompt) {
        if (prompt.type === 'select') {
          for (const [i, option] of prompt.options.entries()) console.log(`${i + 1}. ${option.label}`);
          const answer = await terminal.question(`${prompt.message}\n> `, { signal: prompt.signal });
          const selected = prompt.options[Number(answer || '1') - 1];
          if (!selected) throw new Error('Invalid selection');
          return selected.id;
        }
        return terminal.question(`${prompt.message}\n> `, { signal: prompt.signal });
      },
    });
    console.log('ChatGPT sign-in saved in the project-local Pi credential store.');
  } catch {
    console.error('Sign-in did not complete. Retry from your terminal.');
    process.exitCode = 1;
  } finally {
    process.removeListener('SIGINT', cancel);
    terminal.close();
  }
}
