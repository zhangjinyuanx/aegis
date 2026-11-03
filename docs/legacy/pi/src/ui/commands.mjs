/**
 * Command parser & dispatcher for the unified Aegis TUI bottom input bar.
 * Supports both natural language task submission and slash control commands.
 */
export async function executeUiCommand(rawInput, { store, controller, ui }) {
  const input = (rawInput || '').trim();
  if (!input) return { handled: true };

  if (!input.startsWith('/')) {
    // Natural language input: start investigation if IDLE/COMPLETED, or send follow-up to Lead
    ui.setStatusMessage(`已提交任务给 Lead: "${input}"`);
    controller.startInvestigation(input);
    return { handled: true };
  }

  const [cmd, ...rest] = input.split(/\s+/);
  const argStr = rest.join(' ').trim();

  switch (cmd.toLowerCase()) {
    case '/start':
    case '/run': {
      ui.setStatusMessage('正在启动协同取证流水线 (DeepSeek API)...');
      controller.startInvestigation(argStr);
      return { handled: true };
    }

    case '/steps':
    case '/1': {
      ui.setActivePane(1);
      ui.setViewMode('MAIN');
      ui.setStatusMessage('已切换焦点至 [1] 执行步骤区 (Steps)');
      return { handled: true };
    }

    case '/header':
    case '/h': {
      ui.cycleHeaderMode();
      return { handled: true };
    }

    case '/zoom':
    case '/z': {
      ui.isZoomed = !ui.isZoomed;
      ui.render();
      ui.setStatusMessage(ui.isZoomed ? '已进入当前区域全屏模式 (按 z 或输入 /z 恢复三区域并列)' : '已恢复三区域并列看板');
      return { handled: true };
    }

    case '/board':
    case '/tasks':
    case '/2': {
      ui.setActivePane(2);
      ui.setViewMode('MAIN');
      ui.setStatusMessage('已切换焦点至 [2] 任务板 (Task Board)');
      return { handled: true };
    }

    case '/blackboard':
    case '/bb':
    case '/3': {
      ui.setActivePane(3);
      ui.setViewMode('MAIN');
      ui.setStatusMessage('已切换焦点至 [3] 证据黑板 (Evidence Blackboard)');
      return { handled: true };
    }

    case '/evidence':
    case '/ev': {
      const evId = (rest[0] || 'E1').toUpperCase();
      const ev = store.readEvidenceContent(evId);
      if (!ev) {
        ui.setStatusMessage(`未找到证据编号 ${evId} (当前可用: ${store.state.blackboard.evidence.map(e => e.id).join(', ') || '无'})`);
      } else {
        ui.openEvidenceModal(evId);
        ui.setStatusMessage(`正在查看原始证据文件 [${evId}] (${ev.relPath})`);
      }
      return { handled: true };
    }

    case '/steer': {
      const targetTaskId = (rest[0] || 'T2').toUpperCase();
      const instruction = rest.slice(1).join(' ').trim() || '跳过慢速探测，仅验证 /api/orders/2002';
      ui.setStatusMessage(`正在向 ${targetTaskId} 发送人工引导: "${instruction}"...`);
      const res = await controller.steerTask(targetTaskId, instruction);
      ui.setStatusMessage(res.message);
      return { handled: true };
    }

    case '/pause': {
      controller.pauseRun();
      ui.setStatusMessage(`已暂停运行并保存状态至 runs/${store.runId}/`);
      return { handled: true };
    }

    case '/resume': {
      const res = controller.resumeRun();
      ui.setStatusMessage(`已恢复运行: ${res.check.summary}`);
      return { handled: true };
    }

    case '/cancel':
    case '/stop': {
      controller.cancelRun();
      ui.setViewMode('REPORT');
      ui.setStatusMessage(`已停止运行并生成阶段性报告 runs/${store.runId}/report.md`);
      return { handled: true };
    }

    case '/report': {
      if (!store.state.reportMarkdown) {
        const { generateRunReport } = await import('../report/generator.mjs');
        generateRunReport(store);
      }
      ui.setViewMode(ui.viewMode === 'REPORT' ? 'MAIN' : 'REPORT');
      ui.setStatusMessage(ui.viewMode === 'REPORT' ? '已打开最终安全分析报告视图 (按 Esc 返回三区域看板)' : '已返回三区域主看板');
      return { handled: true };
    }

    case '/fault':
    case '/stall-demo': {
      ui.setStatusMessage('正在注入异常演练：虚假完成拦截 + E-NONEXISTENT 伪造引用拦截 + T2 疑似停滞预警...');
      await controller.runGuardrailAndStallDemo();
      ui.setStatusMessage('已触发异常与防幻觉演练！可观察右上任务板与右下黑板，或输入 /steer T2 仅验证订单2002 解除停滞');
      return { handled: true };
    }

    case '/quit':
    case '/exit':
    case '/q': {
      await ui.quit();
      return { handled: true, quit: true };
    }

    case '/help': {
      ui.setStatusMessage('命令: 直接打字提问 | /evidence E1 | /steer T2 <说明> | /fault (防幻觉与停滞演练) | /pause | /resume | /cancel | /report | /quit');
      return { handled: true };
    }

    default: {
      ui.setStatusMessage(`未知命令 ${cmd}。输入 /help 查看支持的命令。`);
      return { handled: true };
    }
  }
}

