import path from 'node:path';
import { AegisStateStore } from './state/store.mjs';
import { AegisController } from './core/controller.mjs';
import { reconcileBeforeResume } from './core/monitor.mjs';
import { AegisTuiApp } from './ui/tui.mjs';
import { root as aegisRoot, agentDir as defaultAgentDir } from '../scripts/pi-setup.mjs';

function parseArgs(argv) {
  const args = argv.slice(2);
  let resumePath = null;
  let runId = null;
  let exitOnComplete = false;
  let printSnapshot = false;
  const promptParts = [];

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--resume' && args[i + 1]) {
      resumePath = args[++i];
    } else if (a === '--run-id' && args[i + 1]) {
      runId = args[++i];
    } else if (a === '--exit-on-complete' || a === '--batch') {
      exitOnComplete = true;
    } else if (a === '--snapshot') {
      printSnapshot = true;
      exitOnComplete = true;
    } else if (!a.startsWith('--')) {
      promptParts.push(a);
    }
  }

  return {
    resumePath,
    runId,
    exitOnComplete,
    printSnapshot,
    initialPrompt: promptParts.join(' ').trim(),
  };
}

async function main() {
  const opts = parseArgs(process.argv);

  let store;
  if (opts.resumePath) {
    store = AegisStateStore.loadFromRunDir(path.resolve(aegisRoot, opts.resumePath));
  } else {
    store = new AegisStateStore({ rootDir: aegisRoot, runId: opts.runId });
  }

  const controller = new AegisController({
    store,
    rootDir: aegisRoot,
    agentDir: defaultAgentDir,
  });

  await controller.init();

  if (opts.resumePath) {
    const check = reconcileBeforeResume(store);
    store.addStepItem('S4', {
      text: `▶ [从 ${opts.resumePath} 恢复] ${check.summary}`,
      status: 'INFO',
    });
  }

  const ui = new AegisTuiApp({ store, controller });

  await ui.start({
    initialPrompt: opts.initialPrompt,
    exitOnComplete: opts.exitOnComplete,
  });

  if (['FAILED','CANCELLED'].includes(store.state.status)) process.exitCode = 1;

  if (opts.printSnapshot) {
    console.log(ui.renderSnapshotString({ cols: 124, rows: 36 }));
    console.log(`\n[Aegis Run Artifacts]: runs/${store.runId}/report.md | runs/${store.runId}/result.json | runs/${store.runId}/blackboard.jsonl`);
  }
}

main().catch(err => {
  console.error('Aegis fatal error:', err);
  process.exitCode = 1;
});

