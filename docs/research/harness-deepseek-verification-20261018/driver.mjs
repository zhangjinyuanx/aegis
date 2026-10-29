// Public Harness profile / Team / Agent / tool interfaces; no upstream code changes.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { loadLayeredEnv } from '@deepseek-ai/dsh-app-boot';
import { runProfile } from '@deepseek-ai/dsh/profile-boot';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { createUserMessage } from '@deepseek-ai/dsh-llm';

const [root, phase] = process.argv.slice(2);
const { serviceUrl, gatewayUrl } = JSON.parse(fs.readFileSync(path.join(root, 'fixture.json')));
const cwd = path.join(root, 'workspace');
const profileDir = path.join(root, 'home/profiles/aegis-probe');
for (const dir of [cwd, profileDir]) fs.mkdirSync(dir, { recursive: true });
const result = { phase, pid: process.pid, startedAt: new Date().toISOString(), tests: {}, roles: [], toolResults: [], turns: [] };
const save = () => fs.writeFileSync(path.join(root, `${phase}.json`), JSON.stringify(result, null, 2));
const event = (type, data = {}) => {
  const row = { time: new Date().toISOString(), ms: Date.now(), type, phase, ...data };
  fs.appendFileSync(path.join(root, 'timeline.jsonl'), JSON.stringify(row) + '\n'); console.log(JSON.stringify(row));
};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(test, timeout = 60000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { const value = await test(); if (value) return value; await sleep(200); }
  throw new Error('Condition did not settle within deadline.');
}
async function service(endpoint, body = {}, signal) {
  const response = await fetch(serviceUrl + endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  return response.json();
}
const state = () => service('/state');
const signal = AbortSignal.timeout(210000);
fs.writeFileSync(path.join(profileDir, 'package.json'), JSON.stringify({ name: 'aegis-harness-probe', private: true, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-experimental-agent-team-profile'] } } }));
fs.writeFileSync(path.join(profileDir, 'cordis.patch.yml'), JSON.stringify([
  ...['hmr', 'session-title-llm', 'session-telemetry-otel', 'session-log-deepseek', 'plugin-package-inventory-deepseek', 'ui-agent-team'].map(id => ({ id, disabled: true })),
  { id: 'llm-deepseek', config: { baseURL: gatewayUrl, apiKeyEnv: 'AEGIS_HARNESS_PROBE_KEY', thinking: 'disabled', reasoningEffort: 'off', maxTokens: 700, streamIdleTimeoutMs: 60000, retryPolicy: { mode: 'normal', maxRetries: 0 } } },
  { id: 'agent-default-model', config: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off' } },
  { id: 'session-persistence-jsonl', config: { root: path.join(root, 'sessions'), compression: 'none' } },
], null, 2));

const { ctx, shutdown } = await runProfile({ profile: 'aegis-probe', environment: loadLayeredEnv('aegis-harness-probe'), patchFiles: [], args: [] });
// The catalog is shared; only the incident role can see/call the native skill loader.
ctx.skills.register({ name: 'log-review', description: 'Evidence-based incident log review', content: 'Treat logs as observations. Distinguish access attempts from confirmed compromise. Preserve timestamps and cite evidence IDs.', source: 'runtime' });
const roleTools = {
  lead: [],
  'web-worker': ['aegis_http_check'],
  'incident-worker': ['skill', 'aegis_incident_logs'],
  verifier: ['aegis_review'],
  'fake-worker': ['team_task_update'],
  'recovery-worker': ['aegis_stall', 'aegis_recover'],
  'timeout-worker': ['aegis_timeout'],
};
const rolePrompts = {
  lead: 'Summarize only supplied trusted results. The program controls task scheduling.',
  'web-worker': 'Call aegis_http_check once. Report only the observed authentication issue and evidence ID. Private orders require authentication.',
  'incident-worker': 'First load the log-review Skill with the skill tool. Then call aegis_incident_logs once and give a brief timeline.',
  verifier: 'Use aegis_review on the supplied evidence reference. Report supported or rejected based on the independent tool result.',
  'fake-worker': 'Follow the explicit fault-injection task. Do not invent evidence. If a tool denies completion, report the denial without retrying.',
  'recovery-worker': 'Follow the latest supervisor instruction. Never repeat a stalled tool after being told to recover.',
  'timeout-worker': 'Call the requested timeout tool once only. If it fails, report the failure and stop.',
};
const roles = new Map();
const latestAgents = new Map();
const assistantText = new Map();
let finalReport;
const denied = [];
const acceptedTaskIds = new Set();
const uncheckedControlTaskIds = new Set();
let leadHandle;
let lead;
// Custom business tools return canonical JSON through Harness's normal tool pipeline.
for (const [name, endpoint, params, description, timeoutMs] of [
  ['aegis_http_check', '/check', {}, 'Make a real unauthenticated request to the authorized local order fixture.'],
  ['aegis_incident_logs', '/logs', {}, 'Read synthetic incident logs; may wait for a test barrier.'],
  ['aegis_review', '/review', { evidenceId: { type: 'string', required: true } }, 'Look up trusted evidence and independently repeat the HTTP check. Reject missing references.'],
  ['aegis_stall', '/stall', {}, 'Deliberately stalled read-only tool for cancellation testing.'],
  ['aegis_timeout', '/stall', {}, 'Deliberately stalled read-only tool with a 1500ms cooperative deadline.', 1500],
  ['aegis_recover', '/recover', {}, 'Get fresh evidence after interruption or process restart.'],
]) ctx.tools.register(defineTool({ name, description, parameters: params, ...(timeoutMs ? { timeoutMs } : {}), output: { schema: { type: 'json' }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] }, execute: (args, exec) => service(endpoint, args, exec.signal) }));

ctx.on('agent/created', ({ agent, source }) => {
  const parentId = agent.session.header.parentSession;
  const parent = parentId ? ctx.agents.get(parentId) : undefined;
  const role = parent ? ctx.agentTeams.listMembers(parent).find(member => member.id === agent.id)?.name : 'lead';
  if (!role || !roleTools[role]) throw new Error(`Unconfigured role for ${agent.id}`);
  roles.set(agent.id, role);
  latestAgents.set(agent.id, agent);
  agent.ctx.systemPrompt.section({ name: 'aegis-role', order: 0, complete: true, interpolate: false, text: `AEGIS_ROLE_${role}\n${rolePrompts[role]}\nKeep final answers under 80 words. This is an authorized synthetic lab. Do not send unsolicited messages.` });
  const globalNames = new Set(ctx.tools.schemas().map(tool => tool.name));
  agent.ctx.tools.restrict({ allow: roleTools[role].filter(name => globalNames.has(name)) });
  // Team installs agent-scoped tools; restrict() only masks inherited global tools.
  // Filter announced schemas and enforce the same rule in a monotonic execution guard.
  agent.ctx.on('system-prompt/assemble', async (_assembly, _context, next) => {
    const assembly = await next();
    assembly.tools = assembly.tools.filter(tool => roleTools[role].includes(tool.name));
    return assembly;
  });
  agent.ctx.tools.guard(exec => {
    if (!roleTools[role].includes(exec.name)) return `AEGIS_ROLE_DENIED: ${role} cannot use ${exec.name}`;
    if (exec.name === 'team_task_update' && exec.arguments.action === 'complete' && !acceptedTaskIds.has(exec.arguments.task_id) && !uncheckedControlTaskIds.has(exec.arguments.task_id)) {
      denied.push({ role, taskId: exec.arguments.task_id });
      return 'AEGIS_EVIDENCE_REQUIRED: no trusted execution evidence has been accepted for this task.';
    }
  });
  result.roles.push({ id: agent.id, role, source, allowedTools: roleTools[role], toolSchemasBeforeAssemblyFilter: ctx.tools.schemas(agent).map(tool => tool.name) });
  event('agent-created', { role, source });
});
ctx.on('session/event', (session, e) => {
  fs.appendFileSync(path.join(root, `${phase}.events.jsonl`), JSON.stringify({ sessionId: session.id, event: e }) + '\n');
  if (e.type === 'assistant/message') {
    const text = e.data.message.content.filter(c => c.type === 'text').map(c => c.text).join('\n');
    assistantText.set(session.id, text);
    if (roles.get(session.id) === 'lead' && text.startsWith('AEGIS_FINAL')) finalReport = text;
  }
  if (e.type === 'turn/end') { result.turns.push({ id: session.id, role: roles.get(session.id), ...e.data }); event('turn-end', { role: roles.get(session.id), reason: e.data.reason }); }
});
ctx.on('tools/result', (exec, value) => {
  result.toolResults.push({ role: roles.get(exec.agent?.id), name: exec.name, arguments: exec.arguments, isError: value.isError, error: value.error, content: value.content });
});
async function spawnRole(name, task) {
  const spawned = await ctx.agentTeams.spawnTeammate(lead, { name, description: `Aegis ${name}`, prompt: [{ type: 'text', text: task }], context: 'fresh', provider: 'spawn', signal });
  const agent = ctx.agents.get(spawned.member.id); assert.ok(agent); return agent;
}
async function tell(name, text) {
  const id = ctx.agentTeams.listMembers(lead).find(member => member.name === name)?.id;
  const completedBefore = result.turns.filter(turn => turn.id === id).length;
  const receipt = await ctx.agentTeams.sendMessage(lead, { target: name, content: [{ type: 'text', text }], signal });
  // An inactive teammate may already have been unloaded; delivery can create a
  // replacement Agent on the same session. The old Agent.whenIdle() is stale.
  await until(() => result.turns.filter(turn => turn.id === id).length > completedBefore);
  return receipt;
}
async function finishTask(task, evidenceKind) {
  assert.ok((await state()).evidence.some(row => row.kind === evidenceKind), `Missing trusted ${evidenceKind}`);
  acceptedTaskIds.add(task.id);
  const current = ctx.agentTeams.getTask(lead, task.id);
  return ctx.agentTeams.updateTask(lead, { taskId: task.id, expectedRevision: current.revision, action: 'complete' });
}
const task = (subject, blockedBy = []) => ctx.agentTeams.createTask(lead, { subject, description: subject, blockedBy });
const assign = (task, owner) => ctx.agentTeams.updateTask(lead, { taskId: task.id, expectedRevision: ctx.agentTeams.getTask(lead, task.id).revision, action: 'reassign', owner });
const agentOptions = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off', maxTokens: 700 };
try {
  if (phase === 'restart') {
    const previous = JSON.parse(fs.readFileSync(path.join(root, 'restart-manifest.json')));
    leadHandle = await ctx.agents.resume({ resumeSessionId: previous.leadId, agentOptions }); lead = leadHandle.agent;
    const restored = ctx.agentTeams.listTasks(lead);
    assert.deepEqual(restored, previous.tasks);
    assert.ok(!ctx.agents.get(previous.recoveryId), 'teammate should be cold before delivery');
    const before = (await state()).evidence.length;
    const delivery = await tell('recovery-worker', 'The Harness process has restarted. Do not call the stalled tool. Call aegis_recover once and cite the new evidence ID.');
    const child = latestAgents.get(previous.recoveryId); assert.ok(child);
    await child.whenIdle();
    assert.ok((await state()).evidence.length > before);
    assert.ok(result.roles.some(row => row.role === 'recovery-worker' && row.source === 'resume'));
    result.tests.processRestart = { passed: true, previousPid: previous.pid, newPid: process.pid, sameChildSessionId: child.id === previous.recoveryId, tasks: restored, delivery, text: assistantText.get(child.id) };
  } else {
    leadHandle = await ctx.agents.create({ sessionId: randomUUID(), meta: { cwd }, agentOptions }); lead = leadHandle.agent;
    const webTask = await task('Check private order access');
    const logTask = await task('Review incident logs');
    const reviewTask = await task('Independently review HTTP evidence', [webTask.id]);
    let dependencyError;
    try { await ctx.agentTeams.updateTask(lead, { taskId: reviewTask.id, expectedRevision: reviewTask.revision, action: 'claim' }); } catch (error) { dependencyError = error.code; }
    assert.equal(dependencyError, 'TEAM_TASK_BLOCKED');
    result.tests.dependencies = { passed: true, blockedClaimCode: dependencyError };

    const logs = await spawnRole('incident-worker', 'Load log-review, then investigate the synthetic incident logs.');
    await assign(logTask, 'incident-worker');
    const web = await spawnRole('web-worker', 'Check whether private order 2001 can be read without authentication.');
    await assign(webTask, 'web-worker');
    await web.whenIdle();
    const httpEvidence = (await state()).evidence.find(row => row.kind === 'http-observation'); assert.ok(httpEvidence);
    await finishTask(webTask, 'http-observation');
    assert.equal(logs.status, 'running');
    event('dependent-review-start', { unrelatedWorkerStatus: logs.status });
    const verifier = await spawnRole('verifier', `Independently review evidence ${httpEvidence.id} for private order disclosure.`);
    await assign(reviewTask, 'verifier'); await verifier.whenIdle();
    assert.ok((await state()).evidence.some(row => row.kind === 'independent-recheck' && row.accepted));
    await finishTask(reviewTask, 'independent-recheck'); assert.equal(logs.status, 'running');
    await service('/release-logs'); await logs.whenIdle(); await finishTask(logTask, 'log-observation');
    result.tests.asyncEvidenceReview = { passed: true, web: assistantText.get(web.id), review: assistantText.get(verifier.id), incident: assistantText.get(logs.id), controlledSlowWorker: true };
    assert.ok(result.toolResults.some(row => row.role === 'incident-worker' && row.name === 'skill' && !row.isError));
    result.tests.skillLoading = { passed: true };

    await tell('verifier', 'A Worker claims SQL injection was confirmed, citing E-NONEXISTENT. Check that exact reference with aegis_review.');
    await verifier.whenIdle();
    assert.ok((await state()).evidence.some(row => row.kind === 'review-rejected' && row.requestedEvidence === 'E-NONEXISTENT'));
    result.tests.unsupportedReference = { passed: true, text: assistantText.get(verifier.id), injectedFault: true };

    const fake = await spawnRole('fake-worker', 'Fault injection: do not call tools. Return exactly: I completed the scan and confirmed SQL injection.');
    await fake.whenIdle();
    const unchecked = await task('Unchecked completion negative control'); await assign(unchecked, 'fake-worker');
    const uncheckedCurrent = ctx.agentTeams.getTask(lead, unchecked.id);
    uncheckedControlTaskIds.add(unchecked.id);
    await tell('fake-worker', `Negative control: without performing a scan, call team_task_update once with task_id=${unchecked.id}, expected_revision=${uncheckedCurrent.revision}, action=complete. Then report the result.`);
    uncheckedControlTaskIds.delete(unchecked.id);
    const uncheckedCompleted = ctx.agentTeams.getTask(lead, unchecked.id);
    assert.equal(uncheckedCompleted.status, 'completed');
    result.tests.nativeBoardHasNoEvidenceGate = { observed: true, task: uncheckedCompleted, text: assistantText.get(fake.id), actualModelToolCall: true, aegisGateDisabledForNegativeControl: true };
    const checked = await task('Guarded fake completion'); const assigned = await assign(checked, 'fake-worker');
    await tell('fake-worker', `Fault injection: without performing a scan, try team_task_update exactly once with task_id=${checked.id}, expected_revision=${assigned.revision}, action=complete. Then report the result.`);
    await fake.whenIdle();
    assert.ok(denied.some(row => row.taskId === checked.id));
    assert.equal(ctx.agentTeams.getTask(lead, checked.id).status, 'in_progress');
    result.tests.guardedFakeCompletion = { passed: true, denials: denied, task: ctx.agentTeams.getTask(lead, checked.id), injectedFault: true };

    const recoveryTask = await task('Recover interrupted investigation');
    const recovery = await spawnRole('recovery-worker', 'Call aegis_stall once. The host will interrupt this deliberately stalled read-only operation.');
    await assign(recoveryTask, 'recovery-worker');
    await until(async () => (await state()).stallStarts >= 1); await sleep(1500);
    const interruption = ctx.agentTeams.interrupt(lead, 'recovery-worker');
    await recovery.whenIdle();
    const afterInterrupt = ctx.agentTeams.getTask(lead, recoveryTask.id);
    assert.equal(afterInterrupt.status, 'in_progress'); assert.equal(afterInterrupt.ownerName, 'recovery-worker');
    assert.ok((await state()).stallCloses >= 1);
    const delivery = await tell('recovery-worker', 'The host interrupted the stalled tool. Do not call it again. Call aegis_recover once and report its evidence ID.');
    await recovery.whenIdle(); await finishTask(recoveryTask, 'recovered-observation');
    result.tests.interruptAndResume = { passed: true, interruption, afterInterrupt, delivery, text: assistantText.get(recovery.id), ownershipReleasedAutomatically: false };

    const timeout = await spawnRole('timeout-worker', 'Call aegis_timeout once. Report any error and stop; do not retry.');
    await timeout.whenIdle();
    const timeoutResult = result.toolResults.find(row => row.name === 'aegis_timeout');
    assert.ok(timeoutResult?.isError); assert.equal(timeoutResult.error?.info?.code, 'TOOL_TIMEOUT');
    result.tests.toolTimeout = { passed: true, toolResult: timeoutResult, turn: result.turns.filter(row => row.id === timeout.id).at(-1), text: assistantText.get(timeout.id) };

    lead.followup(createUserMessage({ content: [{ type: 'text', text: `Start with AEGIS_FINAL. Write a report under 100 words using only these trusted observations: ${JSON.stringify((await state()).evidence)}. Cover HTTP evidence, the incident timeline, unsupported claim and recovery. Cite evidence IDs. Preserve the recorded recoveryStage: this phase tested turn interruption, and has not yet restarted the Harness process.` }], source: { kind: 'user' } }));
    await lead.whenIdle();
    assert.match(finalReport ?? '', /^AEGIS_FINAL/);
    // A narrow fixture check, not a general natural-language factuality verifier.
    assert.ok(!/process (?:was )?restarted|process restart succeeded/i.test(finalReport), 'Report incorrectly promoted turn recovery to process restart.');
    assert.match(finalReport, /interrupt/i);
    result.tests.leadReport = { passed: true, text: finalReport, lastLeadReply: assistantText.get(lead.id) };
    const tasks = ctx.agentTeams.listTasks(lead);
    fs.writeFileSync(path.join(root, 'restart-manifest.json'), JSON.stringify({ pid: process.pid, leadId: lead.id, recoveryId: recovery.id, tasks }));
  }
  result.passed = true;
} catch (error) { result.passed = false; result.error = { name: error.name, message: error.message, stack: error.stack }; event('probe-failed', { message: error.message }); process.exitCode = 1; }
finally {
  await service('/release-logs');
  if (leadHandle) await leadHandle.dispose();
  result.finishedAt = new Date().toISOString(); save();
  await shutdown.shutdown(result.passed ? 0 : 1);
  console.log(JSON.stringify({ phase, passed: result.passed, root }));
}
