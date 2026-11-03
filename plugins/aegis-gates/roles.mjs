import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROLE_ALLOWED_TOOLS = {
  'discovery-worker': ['aegis_http_inspect'],
  'log-worker': ['skill', 'aegis_log_inspect'],
  verifier: ['aegis_verify_claim', 'aegis_distill_knowledge'],
};

export function loadPrompt(relPath, fallback = '') {
  try {
    const fullPath = path.join(__dirname, 'prompts', relPath);
    if (fs.existsSync(fullPath)) return fs.readFileSync(fullPath, 'utf8').trim();
  } catch {}
  return fallback;
}

export function getRolePrompt(role) {
  if (role === 'discovery-worker') {
    return loadPrompt('roles/discovery-worker.md', '你是负责目标系统外部黑盒探测的取证员。');
  }
  if (role === 'log-worker') {
    return loadPrompt('roles/log-worker.md', '你是负责审计靶场运行日志的取证员。');
  }
  if (role === 'verifier') {
    return loadPrompt('roles/verifier.md', '你是 Aegis 独立复核员。');
  }
  return `你是角色 ${role}，请依据授权规范取证。`;
}

