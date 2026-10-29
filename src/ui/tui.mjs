import {
  visibleWidth,
  truncateToWidth,
  wrapTextWithAnsi,
  parseKey,
} from '@earendil-works/pi-tui';
import { executeUiCommand } from './commands.mjs';
import { generateRunReport } from '../report/generator.mjs';

const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  magenta: '\x1b[35m',
  blue: '\x1b[34m',
  white: '\x1b[37m',
  bgBlue: '\x1b[44m',
  bgYellow: '\x1b[43m\x1b[30m',
  bgRed: '\x1b[41m\x1b[37m',
  bgSelected: '\x1b[48;5;237m',
  clearScreen: '\x1b[2J\x1b[H',
  altScreenOn: '\x1b[?1049h\x1b[?25l',
  altScreenOff: '\x1b[?25h\x1b[?1049l',
};

function padRightVisible(str, targetWidth) {
  const truncated = truncateToWidth(str || '', Math.max(0, targetWidth), '…');
  const w = visibleWidth(truncated);
  if (w >= targetWidth) return truncated;
  return truncated + ' '.repeat(targetWidth - w);
}

function drawBox(title, lines, width, height, { focused = false, borderColor = ANSI.dim } = {}) {
  const innerW = Math.max(2, width - 2);
  const innerH = Math.max(1, height - 2);
  const bColor = focused ? ANSI.cyan + ANSI.bold : borderColor;
  const reset = ANSI.reset;

  const clippedTitle = truncateToWidth(title, Math.max(2, innerW - 4), '…');
  const titleBadge = focused ? ` ${ANSI.cyan}${ANSI.bold}${clippedTitle}${reset} ` : ` ${ANSI.bold}${clippedTitle}${reset} `;
  const titleW = visibleWidth(titleBadge);
  const dashCount = Math.max(0, innerW - titleW - 1);
  const top = `${bColor}┌─${reset}${titleBadge}${bColor}${'─'.repeat(dashCount)}┐${reset}`;

  const body = [];
  for (let i = 0; i < innerH; i++) {
    const rawLine = lines[i] ?? '';
    const padded = padRightVisible(rawLine, innerW);
    body.push(`${bColor}│${reset}${padded}${bColor}│${reset}`);
  }

  const bottom = `${bColor}└${'─'.repeat(innerW)}┘${reset}`;
  return [top, ...body, bottom];
}

export class AegisTuiApp {
  constructor({ store, controller }) {
    this.store = store;
    this.controller = controller;
    this.activePane = 1; // 1 = Steps, 2 = Task Board, 3 = Blackboard
    this.viewMode = 'MAIN'; // MAIN | EVIDENCE_MODAL | REPORT
    this.modalEvidenceId = null;
    this.selectedIndex = { 1: 0, 2: 0, 3: 0 };
    this.reportScroll = 0;
    this.modalScroll = 0;
    this.inputBuffer = '';
    this.isZoomed = false; // Toggle full-screen single-pane zoom
    this.headerMode = 'COMPACT'; // COMPACT (1-line) | HIDDEN (0-line) | DETAILED (full 4-line box)
    this.statusMessage = '就绪：直接输入安全任务并回车，或输入 /start 运行完整 DeepSeek 协同取证，输入 /fault 演示防幻觉与停滞介入';
    this._running = false;
    this._renderTimer = null;
    this._quitPromiseResolve = null;
  }

  setActivePane(pane) {
    this.activePane = pane;
    this.render();
  }

  cycleHeaderMode() {
    if (this.headerMode === 'COMPACT') {
      this.headerMode = 'HIDDEN';
      this.setStatusMessage('已隐藏顶部 Header (按 h 展开详细元数据)');
    } else if (this.headerMode === 'HIDDEN') {
      this.headerMode = 'DETAILED';
      this.setStatusMessage('已展开完整详细 Header 盒 (按 h 恢复 1 行极简条)');
    } else {
      this.headerMode = 'COMPACT';
      this.setStatusMessage('已恢复 1 行极简 Header 状态条 (按 h 切换)');
    }
    this.render();
  }

  setViewMode(mode) {
    this.viewMode = mode;
    this.render();
  }

  setStatusMessage(msg) {
    this.statusMessage = msg;
    this.render();
  }

  openEvidenceModal(evidenceId) {
    this.modalEvidenceId = evidenceId;
    this.modalScroll = 0;
    this.viewMode = 'EVIDENCE_MODAL';
    this.render();
  }

  async start({ initialPrompt = '', exitOnComplete = false } = {}) {
    this._running = true;
    const isTTY = Boolean(process.stdout.isTTY && process.stdin.isTTY);

    if (isTTY) {
      process.stdout.write(ANSI.altScreenOn);
      process.stdin.setRawMode(true);
      process.stdin.resume();
      process.stdin.on('data', this._onStdinData);
      process.stdout.on('resize', this._onResize);
    }

    this.store.on('change', this._onStoreChange);
    this._renderTimer = setInterval(() => this.render(), 1000);
    if (this._renderTimer.unref) this._renderTimer.unref();

    this.render();

    if (initialPrompt) {
      this.setStatusMessage(`自动执行初始任务: "${initialPrompt}"`);
      const runPromise = this.controller.startInvestigation(initialPrompt);
      if (exitOnComplete) {
        await runPromise;
        this.render();
        await this.quit();
        return;
      }
    }

    if (!isTTY && !exitOnComplete) {
      // Non-TTY fallback: run default investigation and exit
      await this.controller.startInvestigation(initialPrompt);
      this.render();
      await this.quit();
      return;
    }

    await new Promise(resolve => {
      this._quitPromiseResolve = resolve;
    });
  }

  _onStoreChange = () => {
    this.render();
  };

  _onResize = () => {
    this.render();
  };

  _onStdinData = async chunk => {
    if (!this._running) return;
    const raw = chunk.toString('utf8');
    const key = parseKey(raw) || raw;

    // Global Ctrl+C / Ctrl+P
    if (raw === '\x03') {
      if (this.store.state.status === 'RUNNING') {
        this.controller.cancelRun();
        this.setStatusMessage('已按 Ctrl+C 停止当前任务并生成阶段性报告 (再按一次 Ctrl+C 或输入 /quit 退出界面)');
        return;
      }
      await this.quit();
      return;
    }
    if (raw === '\x10') { // Ctrl+P
      this.controller.pauseRun();
      this.setStatusMessage('已按 Ctrl+P 暂停当前运行并保存快照');
      return;
    }

    // Modal or Report navigation
    if (this.viewMode === 'EVIDENCE_MODAL') {
      if (key === 'escape' || raw === 'x' || raw === 'q' || raw === '\r' || raw === '\n') {
        this.viewMode = 'MAIN';
        this.modalEvidenceId = null;
        this.render();
        return;
      }
      if (key === 'up' || raw === 'k') {
        this.modalScroll = Math.max(0, this.modalScroll - 1);
        this.render();
        return;
      }
      if (key === 'down' || raw === 'j') {
        this.modalScroll += 1;
        this.render();
        return;
      }
      return;
    }

    if (this.viewMode === 'REPORT' && this.inputBuffer.length === 0) {
      if (key === 'escape' || raw === 'q') {
        this.viewMode = 'MAIN';
        this.setStatusMessage('已返回三区域主看板');
        return;
      }
      if (key === 'up' || raw === 'k') {
        this.reportScroll = Math.max(0, this.reportScroll - 1);
        this.render();
        return;
      }
      if (key === 'down' || raw === 'j') {
        this.reportScroll += 1;
        this.render();
        return;
      }
    }

    // Pane switching: Alt+1 / Alt+2 / Alt+3 or Tab or 1/2/3 when inputBuffer is empty
    if (raw === '\x1b1' || key === 'alt+1' || (raw === '1' && this.inputBuffer.length === 0)) {
      this.setActivePane(1);
      return;
    }
    if (raw === '\x1b2' || key === 'alt+2' || (raw === '2' && this.inputBuffer.length === 0)) {
      this.setActivePane(2);
      return;
    }
    if (raw === '\x1b3' || key === 'alt+3' || (raw === '3' && this.inputBuffer.length === 0)) {
      this.setActivePane(3);
      return;
    }
    if (raw === '\t' && this.inputBuffer.length === 0) {
      this.setActivePane((this.activePane % 3) + 1);
      return;
    }

    // Toggle zoom (maximize current active pane) with 'z' when inputBuffer is empty
    if ((raw === 'z' || raw === 'Z') && this.inputBuffer.length === 0) {
      this.isZoomed = !this.isZoomed;
      this.setStatusMessage(this.isZoomed ? '已进入当前区域全屏模式 (按 z 恢复并列看板)' : '已恢复并列看板');
      this.render();
      return;
    }

    // Toggle header display mode (Compact -> Hidden -> Detailed) with 'h' when inputBuffer is empty
    if ((raw === 'h' || raw === 'H') && this.inputBuffer.length === 0) {
      this.cycleHeaderMode();
      return;
    }

    // Up/Down navigation in active pane
    if (key === 'up' || (raw === 'k' && this.inputBuffer.length === 0)) {
      this._moveSelection(-1);
      return;
    }
    if (key === 'down' || (raw === 'j' && this.inputBuffer.length === 0)) {
      this._moveSelection(1);
      return;
    }

    // Enter key
    if (raw === '\r' || raw === '\n' || key === 'enter') {
      if (this.inputBuffer.trim().length > 0) {
        const cmd = this.inputBuffer;
        this.inputBuffer = '';
        this.render();
        await executeUiCommand(cmd, {
          store: this.store,
          controller: this.controller,
          ui: this,
        });
      } else {
        this._activateSelectedRow();
      }
      return;
    }

    // Backspace
    if (raw === '\x7f' || raw === '\b' || key === 'backspace') {
      const chars = Array.from(this.inputBuffer);
      chars.pop();
      this.inputBuffer = chars.join('');
      this.render();
      return;
    }

    // Escape clears input buffer or returns to MAIN view
    if (key === 'escape' || raw === '\x1b') {
      if (this.inputBuffer.length > 0) {
        this.inputBuffer = '';
      } else if (this.viewMode !== 'MAIN') {
        this.viewMode = 'MAIN';
      }
      this.render();
      return;
    }

    // Printable character input
    if (raw >= ' ' && !raw.startsWith('\x1b')) {
      this.inputBuffer += raw;
      this.render();
    }
  };

  _getSelectableRows(pane) {
    const { state } = this.store;
    if (pane === 1) {
      const items = [];
      for (const s of state.steps) {
        for (const item of s.items) {
          items.push(item);
        }
      }
      return items;
    }
    if (pane === 2) {
      return state.tasks;
    }
    if (pane === 3) {
      const bb = state.blackboard;
      const rows = [];
      for (const f of bb.findings) {
        rows.push({ kind: 'finding', id: f.id, evidenceId: f.evidenceIds?.[0] || null, data: f });
      }
      for (const o of bb.observations) {
        rows.push({ kind: 'observation', id: o.id, evidenceId: o.evidenceIds?.[0] || null, data: o });
      }
      for (const h of bb.hypotheses) {
        rows.push({ kind: 'hypothesis', id: h.id, evidenceId: h.evidenceIds?.[0] || null, data: h });
      }
      for (const e of bb.evidence) {
        rows.push({ kind: 'evidence', id: e.id, evidenceId: e.id, data: e });
      }
      for (const r of bb.reviews) {
        rows.push({ kind: 'review', id: r.id, evidenceId: r.evidenceIds?.[0] || null, data: r });
      }
      return rows;
    }
    return [];
  }

  _moveSelection(delta) {
    const rows = this._getSelectableRows(this.activePane);
    if (rows.length === 0) return;
    const cur = this.selectedIndex[this.activePane] || 0;
    const next = Math.max(0, Math.min(rows.length - 1, cur + delta));
    this.selectedIndex[this.activePane] = next;
    this.render();
  }

  _activateSelectedRow() {
    const rows = this._getSelectableRows(this.activePane);
    if (rows.length === 0) return;
    const idx = Math.min(rows.length - 1, this.selectedIndex[this.activePane] || 0);
    const selected = rows[idx];
    if (!selected) return;

    if (this.activePane === 1) {
      if (selected.evidenceId && selected.expanded) {
        this.openEvidenceModal(selected.evidenceId);
        return;
      }
      selected.expanded = !selected.expanded;
      if (selected.evidenceId && selected.expanded) {
        this.setStatusMessage(`已展开步骤详情 (再次按 Enter 打开原始证据文件 [${selected.evidenceId}])`);
      }
      this.render();
      return;
    }

    if (this.activePane === 2) {
      const evId = selected.outputEvidenceIds?.[0];
      if (evId) {
        this.openEvidenceModal(evId);
      } else {
        this.setStatusMessage(`任务 ${selected.id} (${selected.role}) 当前状态: ${selected.status} — 尚未生成证据文件`);
      }
      return;
    }

    if (this.activePane === 3) {
      if (selected.evidenceId) {
        this.openEvidenceModal(selected.evidenceId);
      } else {
        this.setStatusMessage(`条目 [${selected.id}] 未绑定原始证据文件 (如未验证假设 H# 或拒止记录 R#)`);
      }
    }
  }

  _renderHeader(cols) {
    const { state } = this.store;
    const m = state.metrics;
    const bb = state.blackboard;
    const verifiedCount = state.tasks.filter(t => t.status === 'VERIFIED').length;
    const runningStep = state.steps.find(s => s.status === 'RUNNING') || state.steps.filter(s => s.status === 'DONE').pop() || state.steps[0];

    const statusBadge = state.status === 'RUNNING'
      ? `${ANSI.green}${ANSI.bold}● 运行中${ANSI.reset}`
      : state.status === 'COMPLETED'
      ? `${ANSI.cyan}${ANSI.bold}✓ 已完成${ANSI.reset}`
      : state.status === 'PAUSED'
      ? `${ANSI.yellow}${ANSI.bold}⏸ 已暂停${ANSI.reset}`
      : state.status === 'CANCELLED'
      ? `${ANSI.red}${ANSI.bold}■ 已停止${ANSI.reset}`
      : `${ANSI.dim}○ 待命${ANSI.reset}`;

    // 1. Hidden mode: 0 lines (only show alert strip if active)
    if (this.headerMode === 'HIDDEN') {
      if (state.bannerAlert) {
        const alertColor = state.bannerAlert.level === 'ERROR' ? ANSI.bgRed : ANSI.bgYellow;
        return [padRightVisible(` ${alertColor} [!] 预警: ${state.bannerAlert.message} ${ANSI.reset}`, cols)];
      }
      return [];
    }

    // 2. Compact mode (Default): 1 clean borderless status line, never truncated!
    if (this.headerMode === 'COMPACT') {
      const shortId = state.runId.length > 20 ? `${state.runId.slice(0, 15)}…` : state.runId;
      const statusText = ` ${ANSI.bold}${ANSI.cyan}Aegis${ANSI.reset} │ ${ANSI.dim}${shortId}${ANSI.reset} │ ${statusBadge} ${ANSI.dim}(${this.store.formatElapsed()})${ANSI.reset} │ 任务: ${ANSI.bold}${verifiedCount}/${state.tasks.length}${ANSI.reset} │ 成果: ${ANSI.bold}F:${bb.findings.length} O:${bb.observations.length} H:${bb.hypotheses.length} E:${bb.evidence.length}${ANSI.reset} │ ${ANSI.dim}$${m.costUsd.toFixed(4)}${ANSI.reset} │ ${ANSI.dim}[h]详情${ANSI.reset}`;
      const lines = [padRightVisible(statusText, cols)];
      if (state.bannerAlert) {
        const alertColor = state.bannerAlert.level === 'ERROR' ? ANSI.bgRed : ANSI.bgYellow;
        lines.unshift(padRightVisible(` ${alertColor} [!] 异常预警: ${state.bannerAlert.message} ${ANSI.reset}`, cols));
      }
      return lines;
    }

    // 3. Detailed mode: full 4-line boxed layout
    const line1 = ` ${ANSI.bold}${ANSI.cyan}Aegis 安全协同控制台${ANSI.reset} │ 运行号: ${ANSI.bold}${state.runId}${ANSI.reset} │ 耗时: ${this.store.formatElapsed()} │ 模型: ${state.modelLabel} │ 调用: ${m.modelCalls}次 ($${m.costUsd.toFixed(4)})`;
    const line2 = ` 当前阶段: ${ANSI.bold}${runningStep?.title || '待命'}${ANSI.reset} │ 状态: ${statusBadge} │ 任务: ${verifiedCount}/${state.tasks.length} 验收完成 │ 黑板: E(${bb.evidence.length}) O(${bb.observations.length}) H(${bb.hypotheses.length}) F(${bb.findings.length}) R(${bb.reviews.length}) │ 按 h 恢复极简`;

    const lines = [line1, line2];
    if (state.bannerAlert) {
      const alertColor = state.bannerAlert.level === 'ERROR' ? ANSI.bgRed : ANSI.bgYellow;
      lines.push(` ${alertColor} [!] 异常预警：${state.bannerAlert.message} ${ANSI.reset}`);
    }
    return drawBox('Aegis 运行总览 (Header 详细视图 — 按 h 折叠为 1 行极简条)', lines, cols, lines.length + 2, { borderColor: ANSI.cyan });
  }

  _renderStepsPane(width, height, { customTitle = null } = {}) {
    const { state } = this.store;
    const innerW = Math.max(10, width - 4);
    const lines = [];
    const allItems = this._getSelectableRows(1);
    const selectedIdx = Math.min(Math.max(0, allItems.length - 1), this.selectedIndex[1] || 0);
    const selectedItem = allItems[selectedIdx];

    for (const step of state.steps) {
      const icon = step.status === 'DONE'
        ? `${ANSI.green}[✓]${ANSI.reset}`
        : step.status === 'RUNNING'
        ? `${ANSI.yellow}[▶]${ANSI.reset}`
        : step.status === 'WARN' || step.status === 'FAILED'
        ? `${ANSI.red}[!]${ANSI.reset}`
        : `${ANSI.dim}[ ]${ANSI.reset}`;

      const titleStyle = step.status === 'RUNNING' ? ANSI.bold + ANSI.yellow : step.status === 'DONE' ? ANSI.bold : ANSI.dim;
      lines.push(` ${icon} ${titleStyle}${step.title}${ANSI.reset}`);

      for (const item of step.items) {
        const isSelected = this.activePane === 1 && selectedItem && selectedItem.id === item.id;
        const prefix = isSelected ? `${ANSI.cyan}❯${ANSI.reset}` : ' ';
        const rowBg = isSelected ? ANSI.bgSelected : '';
        const itemColor = item.status === 'WARN' || item.status === 'FAILED'
          ? ANSI.red
          : item.status === 'RUNNING'
          ? ANSI.yellow
          : item.status === 'INFO'
          ? ANSI.cyan
          : ANSI.green;

        const foldHint = item.collapsible ? (item.expanded ? ' ▾' : ' ▸') : '';
        const mainText = `  ${prefix} ${rowBg}${itemColor}${item.text}${foldHint}${ANSI.reset}`;
        const wrapped = wrapTextWithAnsi(mainText, innerW);
        for (const wLine of wrapped) {
          lines.push(wLine);
        }

        if (item.expanded && item.detail) {
          const detailLines = String(item.detail).split('\n');
          for (const dLine of detailLines) {
            lines.push(`      ${ANSI.dim}│ ${truncateToWidth(dLine, innerW - 8)}${ANSI.reset}`);
          }
          if (item.evidenceId) {
            lines.push(`      ${ANSI.cyan}└─ 按 Enter 弹出原始证据文件 [${item.evidenceId}] 查看窗${ANSI.reset}`);
          }
        }
      }
    }

    if (allItems.length === 0) {
      lines.push('');
      lines.push(` ${ANSI.dim}尚未开始执行步骤。${ANSI.reset}`);
      lines.push(` ${ANSI.dim}在底部输入框输入安全目标并回车，或输入 /start 即可启动。${ANSI.reset}`);
    }

    // Auto-scroll to keep bottom/recent steps visible when overflowing
    const maxBodyLines = Math.max(1, height - 2);
    const visibleLines = lines.length > maxBodyLines
      ? lines.slice(lines.length - maxBodyLines)
      : lines;

    return drawBox(customTitle || '[1] 执行步骤区 (Steps)', visibleLines, width, height, {
      focused: this.activePane === 1,
    });
  }

  _renderTaskBoardPane(width, height, { customTitle = null } = {}) {
    const { state } = this.store;
    const lines = [];
    const header = ` ${ANSI.bold}编号  负责角色          依赖    当前状态(三态监控)     准入 / 准出          进展与产出证据${ANSI.reset}`;
    lines.push(header);
    lines.push(` ${ANSI.dim}${'─'.repeat(Math.max(4, width - 4))}${ANSI.reset}`);

    const selectedIdx = Math.min(Math.max(0, state.tasks.length - 1), this.selectedIndex[2] || 0);

    if (state.tasks.length === 0) {
      lines.push(` ${ANSI.dim}(暂无拆解任务 — 启动任务后 Lead 将在此生成 T1..Tn 协同看板)${ANSI.reset}`);
    } else {
      state.tasks.forEach((t, idx) => {
        const isSelected = this.activePane === 2 && idx === selectedIdx;
        const pointer = isSelected ? `${ANSI.cyan}❯${ANSI.reset}` : ' ';
        const bg = isSelected ? ANSI.bgSelected : '';

        const idCol = padRightVisible(t.id, 5);
        const roleCol = padRightVisible(t.role, 16);
        const depCol = padRightVisible(t.dependsOn?.length ? t.dependsOn.join(',') : '无', 6);

        let statusStr = t.status;
        if (t.status === 'VERIFIED') statusStr = `${ANSI.green}✓ 已验收完成${ANSI.reset}`;
        else if (t.status === 'TOOL_RUNNING') statusStr = `${ANSI.yellow}▶ 工具运行中${ANSI.reset}`;
        else if (t.status === 'WAITING_DEPS') statusStr = `${ANSI.cyan}⏸ 等待依赖${ANSI.reset}`;
        else if (t.status === 'POSSIBLE_STALL') statusStr = `${ANSI.red}${ANSI.bold}⚠ 疑似停滞${ANSI.reset}`;
        else if (t.status === 'PENDING_ACCEPTANCE') statusStr = `${ANSI.magenta}⏳ 待准出验收${ANSI.reset}`;
        else if (t.status === 'PAUSED') statusStr = `${ANSI.yellow}⏸ 已暂停${ANSI.reset}`;
        else if (t.status === 'REJECTED' || t.status === 'FAILED') statusStr = `${ANSI.red}✗ 已打回/失败${ANSI.reset}`;
        else if (t.status === 'TIMEOUT_STOP') statusStr = `${ANSI.red}■ 超时/人工停止${ANSI.reset}`;
        else statusStr = `${ANSI.dim}${t.status}${ANSI.reset}`;

        const statusCol = padRightVisible(statusStr, 18);

        const admStr = t.admission === 'PASSED' ? `${ANSI.green}✓通过${ANSI.reset}` : t.admission === 'REJECTED' ? `${ANSI.red}✗拒绝${ANSI.reset}` : `${ANSI.dim}待审${ANSI.reset}`;
        const accStr = t.acceptance === 'PASSED' ? `${ANSI.green}✓通过${ANSI.reset}` : t.acceptance === 'REJECTED' ? `${ANSI.red}✗打回${ANSI.reset}` : t.acceptance === 'VERIFYING' ? `${ANSI.yellow}复核中${ANSI.reset}` : `${ANSI.dim}待验${ANSI.reset}`;
        const gateCol = padRightVisible(`${admStr} / ${accStr}`, 19);

        const evSuffix = t.outputEvidenceIds?.length ? ` [${t.outputEvidenceIds.join(',')}]` : '';
        const progCol = `${t.progress}${evSuffix}`;

        lines.push(`${pointer}${bg}${idCol} ${roleCol}  ${depCol}  ${statusCol}   ${gateCol}  ${progCol}${ANSI.reset}`);
      });
    }

    return drawBox(customTitle || '[2] 任务板 (Task Board — 准入/准出双门禁与三态监控)', lines, width, height, {
      focused: this.activePane === 2,
    });
  }

  _renderBlackboardPane(width, height, { customTitle = null } = {}) {
    const { bb } = { bb: this.store.state.blackboard };
    const lines = [];
    const rows = this._getSelectableRows(3);
    const selectedIdx = Math.min(Math.max(0, rows.length - 1), this.selectedIndex[3] || 0);
    let rowCursor = 0;

    const formatRow = (labelText, evidenceId) => {
      const idx = rowCursor++;
      const isSelected = this.activePane === 3 && idx === selectedIdx;
      const pointer = isSelected ? `${ANSI.cyan}❯${ANSI.reset}` : ' ';
      const bg = isSelected ? ANSI.bgSelected : '';
      const hint = isSelected && evidenceId ? ` ${ANSI.cyan}[Enter 查看 ${evidenceId}]${ANSI.reset}` : '';
      return ` ${pointer} ${bg}${labelText}${hint}${ANSI.reset}`;
    };

    // 1. Confirmed Findings (F#)
    lines.push(` ${ANSI.bold}${ANSI.green}● 已确认结论 (Findings — 经 Verifier 复核通过)${ANSI.reset}`);
    if (bb.findings.length === 0) {
      lines.push(`   ${ANSI.dim}(暂无已通过双重复核的结论)${ANSI.reset}`);
    } else {
      for (const f of bb.findings) {
        lines.push(formatRow(
          `${ANSI.green}[${f.id}] [${f.severity}]${ANSI.reset} ${f.title} — 证据: ${ANSI.bold}${(f.evidenceIds || []).join(' + ')}${ANSI.reset}`,
          f.evidenceIds?.[0]
        ));
      }
    }

    // 2. Objective Observations (O#)
    lines.push(` ${ANSI.bold}${ANSI.cyan}● 客观观察 (Observations — 绑定真实工具输出)${ANSI.reset}`);
    if (bb.observations.length === 0) {
      lines.push(`   ${ANSI.dim}(暂无客观观察记录)${ANSI.reset}`);
    } else {
      for (const o of bb.observations) {
        lines.push(formatRow(
          `${ANSI.cyan}[${o.id}]${ANSI.reset} ${o.text} — 证据: ${ANSI.bold}${(o.evidenceIds || []).join(', ')}${ANSI.reset}`,
          o.evidenceIds?.[0]
        ));
      }
    }

    // 3. Unverified Hypotheses (H#)
    lines.push(` ${ANSI.bold}${ANSI.yellow}● 待验证假设 (Hypotheses — 尚未证实，严禁混入结论)${ANSI.reset}`);
    if (bb.hypotheses.length === 0) {
      lines.push(`   ${ANSI.dim}(暂无待验假设)${ANSI.reset}`);
    } else {
      for (const h of bb.hypotheses) {
        const badge = h.status === 'CONFIRMED' ? `${ANSI.green}[已验证]${ANSI.reset}` : `${ANSI.yellow}[待验证]${ANSI.reset}`;
        lines.push(formatRow(
          `${ANSI.yellow}[${h.id}]${ANSI.reset} ${badge} ${h.text} (置信度:${h.confidence})`,
          h.evidenceIds?.[0]
        ));
      }
    }

    // 4. Raw Evidence (E#) & Reviews (R#)
    const pinnedCount = lines.length;
    lines.push(` ${ANSI.bold}${ANSI.magenta}● 原始证据文件 (E#) 与 审查记录 (R#)${ANSI.reset}`);
    const tailLines = [];
    if (bb.evidence.length === 0 && bb.reviews.length === 0) {
      tailLines.push(`   ${ANSI.dim}(暂无原始证据文件与审查记录)${ANSI.reset}`);
    } else {
      for (const e of bb.evidence) {
        const vTag = e.verified ? `${ANSI.green}✓已复核${ANSI.reset}` : `${ANSI.yellow}待复核${ANSI.reset}`;
        tailLines.push(formatRow(
          `${ANSI.magenta}[${e.id}]${ANSI.reset} (${e.role}/${e.tool}) ${e.relPath} (${e.bytes}B, ${vTag}) — ${e.summary}`,
          e.id
        ));
      }
      for (const r of bb.reviews) {
        const rColor = r.verdict === 'PASS' ? ANSI.green : ANSI.red;
        tailLines.push(formatRow(
          `${rColor}[${r.id} ${r.stage}:${r.verdict}]${ANSI.reset} ${r.reason}`,
          r.evidenceIds?.[0]
        ));
      }
    }

    const maxBodyLines = Math.max(1, height - 2);
    const remainingForTail = Math.max(1, maxBodyLines - pinnedCount - 1);
    const visibleTail = tailLines.length > remainingForTail
      ? tailLines.slice(0, remainingForTail)
      : tailLines;
    const visibleLines = [...lines, ...visibleTail].slice(0, maxBodyLines);

    return drawBox(customTitle || '[3] 证据黑板 (Evidence Blackboard — E#/O#/H#/F#/R# 分层隔离)', visibleLines, width, height, {
      focused: this.activePane === 3,
    });
  }

  _renderEvidenceModal(cols, bodyHeight) {
    const ev = this.store.readEvidenceContent(this.modalEvidenceId || 'E1');
    const lines = [];
    if (!ev) {
      lines.push(` ${ANSI.red}未找到证据编号 ${this.modalEvidenceId}${ANSI.reset}`);
    } else {
      lines.push(` ${ANSI.bold}证据编号:${ANSI.reset} ${ANSI.magenta}${ANSI.bold}${ev.id}${ANSI.reset}   │ ${ANSI.bold}采集角色:${ANSI.reset} ${ev.role} (任务 ${ev.taskId || '-'})   │ ${ANSI.bold}工具:${ANSI.reset} ${ev.tool}`);
      lines.push(` ${ANSI.bold}文件路径:${ANSI.reset} ${ANSI.cyan}${ev.relPath}${ANSI.reset} (${ev.bytes} bytes)`);
      lines.push(` ${ANSI.bold}SHA-256 :${ANSI.reset} ${ev.sha256}`);
      lines.push(` ${ANSI.bold}复核状态:${ANSI.reset} ${ev.verified ? `${ANSI.green}✓ 已通过 Verifier 独立重放复核${ANSI.reset}` : `${ANSI.yellow}⏳ 待 Verifier 独立复核${ANSI.reset}`}`);
      lines.push(` ${ANSI.dim}${'─'.repeat(Math.max(4, cols - 4))}${ANSI.reset}`);

      const rawLines = (ev.raw || '').split('\n');
      const visibleRaw = rawLines.slice(this.modalScroll);
      for (const rLine of visibleRaw) {
        lines.push(`   ${rLine}`);
      }
    }
    return drawBox(
      `原始证据查看器 [${this.modalEvidenceId}] (↑/↓ 滚动，按 Enter / Esc / x 关闭返回看板)`,
      lines,
      cols,
      bodyHeight,
      { focused: true, borderColor: ANSI.magenta }
    );
  }

  _renderReportView(cols, bodyHeight) {
    if (!this.store.state.reportMarkdown) {
      generateRunReport(this.store);
    }
    const rawLines = (this.store.state.reportMarkdown || '').split('\n');
    const visible = rawLines.slice(this.reportScroll).map(line => {
      if (line.startsWith('# ')) return ` ${ANSI.bold}${ANSI.cyan}${line}${ANSI.reset}`;
      if (line.startsWith('## ')) return ` ${ANSI.bold}${ANSI.yellow}${line}${ANSI.reset}`;
      if (line.startsWith('### ')) return ` ${ANSI.bold}${ANSI.green}${line}${ANSI.reset}`;
      return ` ${line}`;
    });

    return drawBox(
      `Aegis 最终安全分析报告 (runs/${this.store.runId}/report.md — ↑/↓ 滚动，按 Esc 或输入 /steps 返回看板)`,
      visible,
      cols,
      bodyHeight,
      { focused: true, borderColor: ANSI.green }
    );
  }

  _renderFooter(cols, { compact = false } = {}) {
    const promptLine = ` ${ANSI.bold}${ANSI.cyan}Aegis >${ANSI.reset} ${this.inputBuffer}${ANSI.cyan}█${ANSI.reset}`;
    if (compact) {
      const helpLine = ` ${ANSI.dim}Tab/1/2/3 切标签 │ z 还原/全屏 │ Enter 查看 E# │ /start /fault /steer /pause /report /q${ANSI.reset}`;
      return drawBox('控制栏', [promptLine, helpLine], cols, 4, { borderColor: ANSI.cyan });
    }
    const helpLine = ` ${ANSI.dim}快捷键: [Tab / Alt+1/2/3] 切换区域 │ [z] 全屏/还原当前区 │ [↑/↓] 选择条目 │ [Enter] 展开详情/查看 E# │ 命令: /start /fault /steer /pause /report /quit${ANSI.reset}`;
    const statusLine = ` ${ANSI.yellow}提示:${ANSI.reset} ${this.statusMessage}`;
    return drawBox('交互输入与控制栏 (Bottom Input Bar)', [statusLine, promptLine, helpLine], cols, 5, {
      borderColor: ANSI.cyan,
    });
  }

  render() {
    if (!this._running) return;
    const cols = Math.max(76, process.stdout.columns || 120);
    const rows = Math.max(20, process.stdout.rows || 36);
    const isTightVertical = rows < 28;
    const isCompact = cols < 105 || isTightVertical || this.isZoomed;

    const headerLines = this._renderHeader(cols);
    const footerLines = this._renderFooter(cols, { compact: isTightVertical });
    const bodyHeight = Math.max(10, rows - headerLines.length - footerLines.length);

    let bodyLines = [];
    if (this.viewMode === 'EVIDENCE_MODAL') {
      bodyLines = this._renderEvidenceModal(cols, bodyHeight);
    } else if (this.viewMode === 'REPORT') {
      bodyLines = this._renderReportView(cols, bodyHeight);
    } else if (isCompact) {
      // Adaptive Tabbed Single-Pane Mode: gives 100% width and full height to the active pane!
      const tabBadge = (num, name) => {
        const active = this.activePane === num;
        return active ? `${ANSI.cyan}${ANSI.bold}[ ${num}.${name} ● ]${ANSI.reset}` : `${ANSI.dim}[ ${num}.${name} ]${ANSI.reset}`;
      };
      const title = `${tabBadge(1, '执行步骤')}  ${tabBadge(2, '任务板')}  ${tabBadge(3, '证据黑板')}  ${ANSI.dim}(Tab/1/2/3 切换 | z 还原分栏)${ANSI.reset}`;

      if (this.activePane === 1) {
        bodyLines = this._renderStepsPane(cols, bodyHeight, { customTitle: title });
      } else if (this.activePane === 2) {
        bodyLines = this._renderTaskBoardPane(cols, bodyHeight, { customTitle: title });
      } else {
        bodyLines = this._renderBlackboardPane(cols, bodyHeight, { customTitle: title });
      }
    } else {
      // Standard 3-Pane Side-by-Side Mode on spacious terminals
      const leftWidth = Math.max(36, Math.floor(cols * 0.43));
      const rightWidth = cols - leftWidth;
      const topRightHeight = Math.max(6, Math.floor(bodyHeight * 0.42));
      const bottomRightHeight = bodyHeight - topRightHeight;

      const leftBox = this._renderStepsPane(leftWidth, bodyHeight);
      const topRightBox = this._renderTaskBoardPane(rightWidth, topRightHeight);
      const bottomRightBox = this._renderBlackboardPane(rightWidth, bottomRightHeight);
      const rightCombined = [...topRightBox, ...bottomRightBox];

      for (let i = 0; i < bodyHeight; i++) {
        const l = leftBox[i] || ' '.repeat(leftWidth);
        const r = rightCombined[i] || ' '.repeat(rightWidth);
        bodyLines.push(`${l}${r}`);
      }
    }

    const screen = [...headerLines, ...bodyLines, ...footerLines].join('\n');
    if (process.stdout.isTTY) {
      process.stdout.write(ANSI.clearScreen + screen);
    }
  }

  /**
   * Renders a static snapshot string (used for CLI verification or non-TTY snapshot output).
   */
  renderSnapshotString({ cols = 124, rows = 36 } = {}) {
    const prevRunning = this._running;
    this._running = true;
    const isTightVertical = rows < 28;
    const isCompact = cols < 105 || isTightVertical || this.isZoomed;

    const headerLines = this._renderHeader(cols);
    const footerLines = this._renderFooter(cols, { compact: isTightVertical });
    const bodyHeight = Math.max(10, rows - headerLines.length - footerLines.length);

    let bodyLines = [];
    if (isCompact) {
      const tabBadge = (num, name) => (this.activePane === num ? `[ ${num}.${name} ● ]` : `[ ${num}.${name} ]`);
      const title = `${tabBadge(1, '执行步骤')}  ${tabBadge(2, '任务板')}  ${tabBadge(3, '证据黑板')}  (Tab/1/2/3 切换 | z 还原分栏)`;
      if (this.activePane === 1) bodyLines = this._renderStepsPane(cols, bodyHeight, { customTitle: title });
      else if (this.activePane === 2) bodyLines = this._renderTaskBoardPane(cols, bodyHeight, { customTitle: title });
      else bodyLines = this._renderBlackboardPane(cols, bodyHeight, { customTitle: title });
    } else {
      const leftWidth = Math.floor(cols * 0.43);
      const rightWidth = cols - leftWidth;
      const topRightHeight = Math.floor(bodyHeight * 0.42);
      const bottomRightHeight = bodyHeight - topRightHeight;

      const leftBox = this._renderStepsPane(leftWidth, bodyHeight);
      const topRightBox = this._renderTaskBoardPane(rightWidth, topRightHeight);
      const bottomRightBox = this._renderBlackboardPane(rightWidth, bottomRightHeight);
      const rightCombined = [...topRightBox, ...bottomRightBox];

      for (let i = 0; i < bodyHeight; i++) {
        bodyLines.push(`${leftBox[i] || ''}${rightCombined[i] || ''}`);
      }
    }
    this._running = prevRunning;
    return [...headerLines, ...bodyLines, ...footerLines].join('\n');
  }

  async quit() {
    if (!this._running) return;
    this._running = false;
    if (this._renderTimer) {
      clearInterval(this._renderTimer);
      this._renderTimer = null;
    }
    this.store.off('change', this._onStoreChange);

    if (process.stdout.isTTY && process.stdin.isTTY) {
      process.stdin.off('data', this._onStdinData);
      process.stdout.off('resize', this._onResize);
      try {
        process.stdin.setRawMode(false);
        process.stdin.pause();
      } catch {}
      process.stdout.write(ANSI.altScreenOff);
    }

    await this.controller.shutdown();
    if (this._quitPromiseResolve) {
      this._quitPromiseResolve();
    }
  }
}
