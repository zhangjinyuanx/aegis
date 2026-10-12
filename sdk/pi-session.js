import {
  createAgentSession, DefaultResourceLoader, getAgentDir,
  ModelRuntime, SessionManager, SettingsManager,
} from '@earendil-works/pi-coding-agent';
import { join } from 'node:path';
import { EnvHttpProxyAgent, install, setGlobalDispatcher } from 'undici';
import { SYSTEM_PROMPT, TOOL } from './demo-task.js';

// The CLI initializes HTTP itself; an SDK host must do the same.
export function configureDemoHttp(cwd) {
  const saved = SettingsManager.create(cwd, getAgentDir());
  const fallback = saved.getGlobalSettings().httpProxy;
  const dispatcher = new EnvHttpProxyAgent({
    httpProxy: process.env.http_proxy || process.env.HTTP_PROXY || fallback,
    httpsProxy: process.env.https_proxy || process.env.HTTPS_PROXY || fallback,
    noProxy: [process.env.no_proxy ?? process.env.NO_PROXY ?? '', 'localhost', '127.0.0.1', '[::1]'].filter(Boolean).join(','),
    bodyTimeout: saved.getHttpIdleTimeoutMs(),
    headersTimeout: saved.getHttpIdleTimeoutMs(),
    allowH2: false, proxyTunnel: true,
    connect: { autoSelectFamilyAttemptTimeout: 2000 },
  });
  setGlobalDispatcher(dispatcher);
  install();
  return dispatcher;
}

// Only this module knows SDK configuration. The task controller stays ordinary JS.
export async function createDemoSession(tool, { cwd, provider, modelId, signal }) {
  const agentDir = getAgentDir();
  const saved = SettingsManager.create(cwd, agentDir);
  const selectedProvider = provider || saved.getDefaultProvider();
  const selectedModel = modelId || saved.getDefaultModel();
  if (!selectedProvider || !selectedModel) throw new Error('Configure a Pi default model or pass --provider and --model');

  // Reuse existing Pi login. Do not copy credentials into the project.
  const modelRuntime = await ModelRuntime.create({
    authPath: join(agentDir, 'auth.json'), modelsPath: join(agentDir, 'models.json'),
    allowModelNetwork: false, signal,
  });
  const model = modelRuntime.getModel(selectedProvider, selectedModel);
  if (!model) throw new Error(`Unknown model: ${selectedProvider}/${selectedModel}`);
  const settingsManager = SettingsManager.inMemory({
    compaction: { enabled: false }, retry: { enabled: false },
  });
  const resourceLoader = new DefaultResourceLoader({
    cwd, agentDir, settingsManager, systemPrompt: SYSTEM_PROMPT,
    noExtensions: true, noSkills: true, noPromptTemplates: true,
    noThemes: true, noContextFiles: true,
  });
  await resourceLoader.reload();
  signal?.throwIfAborted();
  const { session } = await createAgentSession({
    cwd, agentDir, model, modelRuntime, settingsManager, resourceLoader,
    sessionManager: SessionManager.inMemory(cwd),
    thinkingLevel: 'off', tools: [TOOL], customTools: [tool],
  });
  return session;
}
