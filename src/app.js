import {
  STATUSES,
  approvalBuckets,
  applyApprovalAction,
  canApprove,
  canCreateSurvey,
  canManageMaster,
  canPublish,
  canSubmitForApproval,
  canSubmitSurvey,
  canViewProcessDetail,
  canViewProcessLedger,
  computeDashboard,
  computeDashboardTodos,
  createApprovalTicket,
  ensureVersionRecords,
  emptyNode,
  emptySurvey,
  filterProcesses,
  isMasterEntryReferenced,
  publishProcess,
  roleLabel,
  statusClass,
  surveyToProcess,
  toProcessView,
  validateMasterEntry,
  validateSurvey,
} from './model.js';
import { loadApprovals, loadFilters, loadState, saveApprovals, saveFilters, saveState } from './storage.js';

const app = document.getElementById('app');
const drawer = document.getElementById('detailDrawer');
const drawerTitle = document.getElementById('detailTitle');
const drawerBody = document.getElementById('detailBody');
const roleSelect = document.getElementById('roleSelect');
const rolePermTag = document.getElementById('rolePermTag');
const toast = document.getElementById('toast');

const state = loadState();
state.approvals = Array.isArray(state.approvals) ? state.approvals : loadApprovals();
let filters = { ...loadFilters() };
let role = window.localStorage.getItem('bgt.role') || 'it';
let masterOpen = false;
let approvalTab = 'pending';
let selectedVersionId = '';
let draft = loadDraft() || emptySurvey({ surveyor: role === 'it' ? 'Mika' : '' });
let surveyErrors = { errors: {}, nodeErrors: (draft.nodes || []).map(() => ({})) };

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message, isError = false) {
  toast.textContent = message;
  toast.className = `toast${isError ? ' error' : ''}`;
  toast.hidden = false;
  window.clearTimeout(showToast.timer);
  showToast.timer = window.setTimeout(() => { toast.hidden = true; }, 2600);
}

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const [pathPart] = raw.split('?');
  const parts = pathPart.split('/').filter(Boolean);
  if (parts[0] === 'processes' && parts[1]) return { name: 'process-detail', processId: decodeURIComponent(parts[1]) };
  if (parts[0] === 'approvals') return { name: 'approvals' };
  if (parts[0] === 'versions') return { name: 'versions', processId: parts[1] ? decodeURIComponent(parts[1]) : '' };
  if (['dashboard', 'processes', 'survey'].includes(parts[0])) return { name: parts[0] };
  return { name: 'dashboard' };
}

function currentRoute() {
  return parseRoute().name;
}

function setRoute(route) {
  window.location.hash = `#/${route}`;
}

function setProcessDetailRoute(id) {
  window.location.hash = `#/processes/${encodeURIComponent(id)}`;
}

function updateRoleUi() {
  roleSelect.value = role;
  rolePermTag.textContent = canManageMaster(role)
    ? '权限：可查看/维护基础数据与台账'
    : canCreateSurvey(role)
      ? '权限：可查看台账/新建调研'
      : '权限：只读查看台账';
}

function badge(status) {
  return `<span class="badge b-${statusClass(status)}">${escapeHtml(status)}</span>`;
}

function options(items, selected, placeholder) {
  const head = `<option value="">${escapeHtml(placeholder)}</option>`;
  return head + items.map((item) => {
    const value = item.id || item.name;
    const label = item.name;
    return `<option value="${escapeHtml(value)}"${value === selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  }).join('');
}

function applyFilters(next) {
  filters = { ...filters, ...next };
  saveFilters(filters);
}

function persistDraft() {
  window.localStorage.setItem('bgt.survey.draft.v1', JSON.stringify(draft));
}

function loadDraft() {
  try {
    const raw = window.localStorage.getItem('bgt.survey.draft.v1');
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function resetSurveyErrors() {
  surveyErrors = { errors: {}, nodeErrors: (draft.nodes || []).map(() => ({})) };
}

function syncDraftFromForm() {
  const get = (id) => document.getElementById(id);
  if (!get('surveyDepartment')) return;
  draft.department = get('surveyDepartment').value;
  draft.positionId = get('surveyPosition').value;
  draft.name = get('surveyName').value;
  draft.ownerId = get('surveyOwner').value;
  draft.surveyor = get('surveySurveyor').value;
  draft.surveyDate = get('surveyDate').value;
  draft.goal = get('surveyGoal').value;
  draft.painPoints = get('surveyPain').value;
  const rows = Array.from(document.querySelectorAll('#nodeRows tr[data-node-index]'));
  draft.nodes = rows.map((row, index) => {
    const existing = draft.nodes[index] || emptyNode();
    const value = (field) => row.querySelector(`[data-node-field="${field}"]`)?.value ?? '';
    return { ...existing, name: value('name'), role: value('role'), input: value('input'), output: value('output'), sla: value('sla'), system: value('system') };
  });
  persistDraft();
}

function refreshSurveyPositions() {
  const positionSelect = document.getElementById('surveyPosition');
  const ownerSelect = document.getElementById('surveyOwner');
  if (!positionSelect || !ownerSelect) return;
  const positions = state.positions.filter((p) => !draft.department || p.department === draft.department);
  const owners = state.owners.filter((o) => !draft.department || o.department === draft.department);
  if (draft.positionId && !positions.some((p) => p.id === draft.positionId)) draft.positionId = '';
  if (draft.ownerId && !owners.some((o) => o.id === draft.ownerId)) draft.ownerId = '';
  positionSelect.innerHTML = options(positions, draft.positionId, '请选择岗位');
  ownerSelect.innerHTML = options(owners, draft.ownerId, '请选择流程负责人');
}

function focusFirstError(result) {
  const first = result.firstErrorField;
  if (!first) return;
  if (first.startsWith('node-')) {
    const index = Number(first.split('-')[1]);
    const row = document.querySelector(`#nodeRows tr[data-node-index="${index}"] [data-node-field]`);
    row?.focus();
    row?.scrollIntoView({ block: 'center' });
    return;
  }
  const fieldMap = { department:'surveyDepartment', positionId:'surveyPosition', name:'surveyName', ownerId:'surveyOwner', surveyor:'surveySurveyor', surveyDate:'surveyDate', goal:'surveyGoal', painPoints:'surveyPain' };
  const el = document.getElementById(fieldMap[first] || '');
  el?.focus();
  el?.scrollIntoView({ block: 'center' });
}

function actorName() {
  if (role === 'it') return draft.surveyor || 'IT调研员';
  if (role === 'owner') return (state.owners.find((o)=>o.id===draft.ownerId)?.name) || '流程负责人';
  return roleLabel(role);
}

function saveDraftRecord(status) {
  syncDraftFromForm();
  const result = status === '审批中' ? canSubmitSurvey(draft, state, state.processes) : validateSurvey(draft, state, state.processes);
  surveyErrors = result;
  if (status === '审批中' && !result.ok) {
    render();
    showToast(`提交失败：请补齐 ${result.missing.join('、')}`, true);
    focusFirstError(result);
    return;
  }
  if (status === '审批中' && !canSubmitForApproval(role)) {
    showToast('当前角色无权提交审批', true);
    return;
  }
  const existing = state.processes.find((p) => p.id === draft.id);
  const record = surveyToProcess({ ...draft, status }, existing);
  draft.id = record.id;
  draft.status = record.status;
  const idx = state.processes.findIndex((p) => p.id === record.id);
  if (idx >= 0) state.processes[idx] = record; else state.processes.unshift(record);
  if (status === '审批中') {
    const changeNote = window.prompt('请输入变更说明（提交审批必填）', record.goal || '') || '';
    if (!String(changeNote).trim()) {
      showToast('提交审批需填写变更说明', true);
      return;
    }
    const ticket = createApprovalTicket(record, actorName(), changeNote);
    state.approvals = [ticket, ...(state.approvals || []).filter((t) => !(t.processId === record.id && t.status === '审批中'))];
    saveApprovals(state.approvals);
  }
  saveState(state);
  persistDraft();
  resetSurveyErrors();
  render();
  showToast(status === '审批中' ? '已提交审批，已生成审批单' : '已保存草稿，可继续编辑');
}

function clearFilters() {
  filters = {};
  saveFilters(filters);
}

function approvalsHtml() {
  const user = actorName();
  const buckets = approvalBuckets(state.approvals, role, user);
  const list = approvalTab === 'mine' ? buckets.mine : approvalTab === 'handled' ? buckets.handled : buckets.pending;
  const tabBtn = (key, label, count) => `<button class="btn small ${approvalTab===key?'primary':''}" data-approval-tab="${key}">${label} (${count})</button>`;
  const rows = list.length ? list.map((t) => {
    const cur = t.nodes?.[t.currentNodeIndex] || t.nodes?.find(n=>n.status==='待审批');
    const process = state.processes.find(p=>p.id===t.processId);
    const canPublishNow = t.status==='已通过' && process?.pendingPublishTicketId===t.id && canPublish(role);
    let actions = '<span class="muted-note">-</span>';
    if (approvalTab==='pending' && t.status==='审批中' && canApprove(role)) {
      actions = `
      <input class="input" data-approval-comment="${t.id}" placeholder="审批意见（驳回必填）" style="min-width:180px">
      <button class="link" data-approval-action="通过" data-approval-id="${t.id}">通过</button>
      <button class="link danger" data-approval-action="驳回" data-approval-id="${t.id}">驳回</button>`;
    } else if (canPublishNow) {
      actions = `<button class="btn small primary" data-publish-ticket="${t.id}">发布生效</button>`;
    } else if (t.status==='已通过') {
      actions = `<span class="badge b-ok">已通过${process?.status==='已生效'?'·已发布':''}</span>`;
    }
    return `<tr>
      <td>${escapeHtml(t.processName)}<div class="muted-note">${escapeHtml(t.id)}</div></td>
      <td>${escapeHtml(t.department || '-')}</td>
      <td>${escapeHtml(t.submitter || '-')}</td>
      <td>${escapeHtml(t.submitTime || '-')}</td>
      <td>${escapeHtml(cur?.name || (t.status==='已通过'?'负责人确认发布':''))}</td>
      <td>${badge(t.status)}</td>
      <td>${escapeHtml(t.changeNote || '-')}</td>
      <td>${actions}</td>
    </tr>`;
  }).join('') : `<tr><td colspan="8" class="empty">暂无数据</td></tr>`;
  const pendingCount = buckets.pending.length;
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>审批中心</h1><p class="sub">待我审批 / 我发起的 / 已处理（与看板待审批口径一致）</p></div>
        <span class="badge b-warn">待办 ${pendingCount}</span>
      </div>
      <div class="panel">
        <div class="panel-hd">
          <h2>审批列表</h2>
          <div class="head-actions">
            ${tabBtn('pending','待我审批',buckets.pending.length)}
            ${tabBtn('mine','我发起的',buckets.mine.length)}
            ${tabBtn('handled','已处理',buckets.handled.length)}
          </div>
        </div>
        <div class="panel-bd">
          <div class="muted-note">审批链路：部门主管审批 → IT审批 → 负责人确认发布；审批全部通过后由负责人/管理员发布生效；驳回必须填写意见。</div>
          <table>
            <thead><tr><th>流程</th><th>部门</th><th>提交人</th><th>提交时间</th><th>当前节点</th><th>状态</th><th>变更说明</th><th>操作</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>
    </section>`;
}

function dashboardHtml() {
  if (!canViewProcessLedger(role)) {
    return `
      <section class="page">
        <div class="page-head"><div><h1>总览看板</h1><p class="sub">FR-P0-06</p></div></div>
        <div class="panel"><div class="panel-bd empty-state"><div class="empty-icon">!</div><p>无权限访问/操作，请联系管理员</p></div></div>
      </section>`;
  }
  const metrics = computeDashboard(state.processes, state);
  const pendingCount = (state.approvals || []).filter(t=>t.status==='审批中').length;
  const todos = computeDashboardTodos({ approvals: state.approvals || [], processes: state.processes || [], role, userName: actorName() });
  const deptRows = metrics.departmentRows.length ? metrics.departmentRows.map((row) => `
                <tr class="clickable" data-dept="${escapeHtml(row.name)}">
                  <td>${escapeHtml(row.name)}</td><td>${row.positionCount}</td><td>${row.surveyed}</td><td>${row.effective}</td>
                  <td>${row.progress}%</td><td><span class="badge b-${row.state === '已完成' ? 'ok' : row.state === '进行中' ? 'info' : 'warn'}">${escapeHtml(row.state)}</span></td>
                </tr>`).join('') : '<tr><td colspan="6" class="empty">暂无部门进度数据</td></tr>';
  const todoRows = todos.length ? todos.map((item) => `
                <tr class="clickable" data-goto-route="${escapeHtml(item.route)}">
                  <td><span class="badge b-${item.type === 'approval' ? 'warn' : item.type === 'rework' ? 'risk' : 'info'}">${escapeHtml(item.type === 'approval' ? '审批' : item.type === 'rework' ? '驳回待补充' : '补充调研')}</span></td>
                  <td>${escapeHtml(item.title)}</td>
                  <td>${escapeHtml(item.meta || '-')}</td>
                  <td>${escapeHtml(item.time || '-')}</td>
                  <td><button class="link" data-goto-route="${escapeHtml(item.route)}">去处理</button></td>
                </tr>`).join('') : '<tr><td colspan="5" class="empty">暂无待我处理事项</td></tr>';
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>总览看板</h1><p class="sub">指标口径来自流程台账/审批/版本同源数据（WODE0304-31/FR-P0-06）</p></div>
        <button class="btn" data-clear-filters>查看全部流程</button>
      </div>
      <div class="cards">
        <button class="card clickable" data-card-filter="all"><span class="label">已纳管岗位流程数</span><span class="value">${metrics.managed}</span><span class="meta">台账全量流程数</span></button>
        <button class="card clickable" data-card-filter="surveyed"><span class="label">调研完成率</span><span class="value">${metrics.completionRate}%</span><span class="meta">不含草稿/补充中</span></button>
        <button class="card clickable" data-goto-approvals><span class="label">待审批数</span><span class="value">${pendingCount}</span><span class="meta">审批中心待办口径</span></button>
        <button class="card clickable" data-card-filter="已生效"><span class="label">已生效流程数</span><span class="value">${metrics.effective}</span><span class="meta">当前正式版本</span></button>
      </div>
      <div class="dashboard-split">
        <div class="panel">
          <div class="panel-hd"><h2>流程调研进度 <span class="sub">按部门</span></h2><span class="badge b-info">与台账同源</span></div>
          <div class="panel-bd">
            <table>
              <thead><tr><th>部门</th><th>岗位数</th><th>已调研</th><th>已生效流程</th><th>进度</th><th>状态</th></tr></thead>
              <tbody>${deptRows}</tbody>
            </table>
          </div>
        </div>
        <div class="panel">
          <div class="panel-hd"><h2>待我处理</h2><span class="badge b-warn">${todos.length} 项</span></div>
          <div class="panel-bd">
            <p class="muted-note">展示当前角色相关待办（审批/补充调研），点击可跳转到对应页面。</p>
            <table>
              <thead><tr><th>类型</th><th>事项</th><th>说明</th><th>时间</th><th>操作</th></tr></thead>
              <tbody>${todoRows}</tbody>
            </table>
          </div>
        </div>
      </div>
    </section>`;
}

function masterPanelHtml() {
  if (!canManageMaster(role)) return '';
  const deptOptions = state.departments.map((item) => item.name);
  return `
    <details class="master-panel"${masterOpen ? ' open' : ''}>
      <summary>基础数据维护（部门 / 岗位 / 流程负责人）</summary>
      <div class="master-grid">
        <form data-add="departments">
          <h3>新增部门</h3>
          <label>部门名称<input class="input" name="name" placeholder="2-30 字" required></label>
          <button class="btn small primary" type="submit">添加部门</button>
          <ul>${state.departments.map((item) => `<li>${escapeHtml(item.name)}<button type="button" class="link danger" data-remove-type="departments" data-remove-id="${escapeHtml(item.id)}">删除</button></li>`).join('')}</ul>
        </form>
        <form data-add="positions">
          <h3>新增岗位</h3>
          <label>岗位名称<input class="input" name="name" placeholder="2-30 字" required></label>
          <label>所属部门<select class="input" name="department" required>${options(deptOptions.map((name) => ({ name })), '', '请选择部门').replace('<option value="">请选择部门</option>', '')}</select></label>
          <button class="btn small primary" type="submit">添加岗位</button>
          <ul>${state.positions.map((item) => `<li>${escapeHtml(item.department)} / ${escapeHtml(item.name)}<button type="button" class="link danger" data-remove-type="positions" data-remove-id="${escapeHtml(item.id)}">删除</button></li>`).join('')}</ul>
        </form>
        <form data-add="owners">
          <h3>新增流程负责人</h3>
          <label>负责人姓名<input class="input" name="name" placeholder="2-30 字" required></label>
          <label>所属部门<select class="input" name="department" required>${options(deptOptions.map((name) => ({ name })), '', '请选择部门').replace('<option value="">请选择部门</option>', '')}</select></label>
          <button class="btn small primary" type="submit">添加负责人</button>
          <ul>${state.owners.map((item) => `<li>${escapeHtml(item.department)} / ${escapeHtml(item.name)}<button type="button" class="link danger" data-remove-type="owners" data-remove-id="${escapeHtml(item.id)}">删除</button></li>`).join('')}</ul>
        </form>
      </div>
    </details>`;
}

function rowsHtml() {
  const rows = filterProcesses(state.processes, filters, state);
  if (!rows.length) {
    const create = canCreateSurvey(role)
      ? '<button class="btn primary small" data-goto-survey>+ 新建调研</button>'
      : '<span class="muted">当前角色仅可查看，请联系有权限角色新建调研</span>';
    return `<tr><td colspan="9" class="empty"><div class="empty-icon">○</div><p>暂无流程数据，可新建调研或调整筛选</p>${create}</td></tr>`;
  }
  return rows.map((item) => `
    <tr>
      <td><strong>${escapeHtml(item.name)}</strong></td>
      <td>${escapeHtml(item.department)} / ${escapeHtml(item.positionName)}</td>
      <td>${escapeHtml(item.ownerName)}</td>
      <td>${escapeHtml(item.currentVersion)}</td>
      <td>${badge(item.status)}</td>
      <td>${item.nodeCount}</td>
      <td><span class="badge b-${item.suggestionCount ? 'info' : 'gray'}">${item.suggestionCount} 条</span></td>
      <td>${escapeHtml(item.updatedAt)}</td>
      <td><button class="link" data-view="${escapeHtml(item.id)}">查看</button></td>
    </tr>`).join('');
}

function refreshTable() {
  const rows = document.getElementById('processRows');
  const count = document.getElementById('ledgerCount');
  if (rows) rows.innerHTML = rowsHtml();
  if (count) count.textContent = `共 ${filterProcesses(state.processes, filters, state).length} 条`;
}

function processesHtml() {
  const create = canCreateSurvey(role) ? '<button class="btn primary" data-goto-survey>+ 新建调研</button>' : '';
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>流程管理 <span class="sub">全岗位流程台账</span></h1><p class="sub">WODE0304-21 / FR-P0-01</p></div>
        <div class="head-actions">${create}</div>
      </div>
      ${masterPanelHtml()}
      <div class="panel">
        <div class="panel-hd"><h2>流程台账</h2><span id="ledgerCount" class="badge b-gray"></span></div>
        <div class="panel-bd">
          <div class="filters">
            <input class="input" data-filter="keyword" id="filterKeyword" placeholder="搜索流程名称 / 岗位 / 负责人" value="${escapeHtml(filters.keyword || '')}">
            <select class="input" data-filter="department" id="filterDepartment">${options(state.departments.map((d) => ({ name: d.name })), filters.department, '全部部门')}</select>
            <select class="input" data-filter="positionId" id="filterPosition">${options(state.positions, filters.positionId, '全部岗位')}</select>
            <select class="input" data-filter="ownerId" id="filterOwner">${options(state.owners, filters.ownerId, '全部负责人')}</select>
            <select class="input" data-filter="status" id="filterStatus">${options(STATUSES.map((s) => ({ name: s })), filters.status, '全部状态')}</select>
            <select class="input" data-filter="versionFilter" id="filterVersion">
              <option value="">全部版本</option>
              <option value="hasSuggestion"${filters.versionFilter === 'hasSuggestion' ? ' selected' : ''}>有更新建议（P1 示意）</option>
              <option value="pendingRelease"${filters.versionFilter === 'pendingRelease' ? ' selected' : ''}>有待发布版本</option>
            </select>
            <button class="btn small" data-clear-filters>重置</button>
          </div>
          <div class="muted-note">状态口径：草稿 / 审批中 / 已生效 / 历史归档 / 已驳回 / 补充中；筛选条件可组合生效。</div>
          <table>
            <thead><tr><th>流程名称</th><th>部门/岗位</th><th>负责人</th><th>当前版本</th><th>状态</th><th>节点数</th><th>优化建议</th><th>最近更新</th><th>操作</th></tr></thead>
            <tbody id="processRows">${rowsHtml()}</tbody>
          </table>
        </div>
      </div>
    </section>`;
}

function fieldError(name) {
  return surveyErrors.errors?.[name] ? `<div class="field-error">${escapeHtml(surveyErrors.errors[name])}</div>` : '';
}

function nodeFieldError(index, name) {
  const e = surveyErrors.nodeErrors?.[index]?.[name];
  return e ? `<div class="field-error">${escapeHtml(e)}</div>` : '';
}

function processDetailHtml(processId) {
  if (!canViewProcessDetail(role)) {
    return `
      <section class="page">
        <div class="page-head"><div><h1>流程详情</h1><p class="sub">FR-P0-03</p></div><button class="btn" data-back-ledger>返回流程台账</button></div>
        <div class="panel"><div class="panel-bd empty-state"><div class="empty-icon">!</div><p>无权限访问/操作，请联系管理员</p><button class="btn" data-back-ledger>返回流程台账</button></div></div>
      </section>`;
  }
  const process = toProcessView(state.processes.find((item) => item.id === processId), state);
  if (!process) {
    return `
      <section class="page">
        <div class="page-head"><div><h1>流程详情</h1><p class="sub">FR-P0-03</p></div><button class="btn" data-back-ledger>返回流程台账</button></div>
        <div class="panel"><div class="panel-bd empty-state"><div class="empty-icon">?</div><p>数据不存在或已被删除</p><button class="btn primary" data-back-ledger>返回流程台账</button></div></div>
      </section>`;
  }
  const nodes = Array.isArray(process.nodes) ? process.nodes : [];
  return `
    <section class="page">
      <div class="page-head">
        <div>
          <div class="breadcrumb"><button class="link" data-back-ledger>流程管理</button><span>/</span><span>流程详情</span></div>
          <h1>${escapeHtml(process.name)} <span class="sub">· ${escapeHtml(process.currentVersion || 'v0.1')}（${escapeHtml(process.status)}）</span></h1>
          <p class="sub">只读查看态：详情内容与调研录入/发布版本数据一致，不可直接修改节点。</p>
        </div>
        <div class="head-actions"><span class="badge b-gray">只读</span><button class="btn" data-back-ledger>返回台账</button></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>基础信息</h2>${badge(process.status)}</div>
        <div class="panel-bd">
          <div class="detail-grid">
            <div><span class="k">流程名称</span><div>${escapeHtml(process.name)}</div></div>
            <div><span class="k">所属岗位/部门</span><div>${escapeHtml(process.department)} / ${escapeHtml(process.positionName)}</div></div>
            <div><span class="k">流程负责人</span><div>${escapeHtml(process.ownerName)}</div></div>
            <div><span class="k">调研人（IT 调研员）</span><div>${escapeHtml(process.surveyor || '—')}</div></div>
            <div><span class="k">当前版本号</span><div>${escapeHtml(process.currentVersion || '—')}</div></div>
            <div><span class="k">状态</span><div>${badge(process.status)}</div></div>
            <div><span class="k">最近更新</span><div>${escapeHtml(process.updatedAt || '—')}</div></div>
            <div><span class="k">节点数</span><div>${nodes.length}</div></div>
          </div>
          <h3 class="section-title">流程目标</h3>
          <p class="goal">${escapeHtml(process.goal || '—')}</p>
        </div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>节点序列可视化</h2><span class="badge b-info">${nodes.length} 个节点</span></div>
        <div class="panel-bd">
          ${nodes.length ? `
            <div class="node-seq" aria-label="节点序列">
              ${nodes.map((node, index) => `
                <div class="node-seq-item">
                  <div class="node-seq-index">${index + 1}</div>
                  <div class="node-seq-name">${escapeHtml(node.name || '未命名节点')}</div>
                  <div class="node-seq-role">${escapeHtml(node.role || '—')}</div>
                </div>
                ${index < nodes.length - 1 ? '<div class="node-seq-arrow" aria-hidden="true">→</div>' : ''}
              `).join('')}
            </div>` : `<div class="empty-state inline"><p>暂无节点数据</p></div>`}
        </div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>节点明细表</h2><span class="muted-note">字段口径与调研录入一致（只读）</span></div>
        <div class="panel-bd">
          <table class="node-table">
            <thead><tr><th>序号</th><th>节点名称</th><th>负责角色</th><th>输入</th><th>输出物</th><th>SLA/耗时</th><th>系统/工具</th></tr></thead>
            <tbody>
              ${nodes.length ? nodes.map((node, index) => `
                <tr>
                  <td>${index + 1}</td>
                  <td>${escapeHtml(node.name || '—')}</td>
                  <td>${escapeHtml(node.role || '—')}</td>
                  <td>${escapeHtml(node.input || '—')}</td>
                  <td>${escapeHtml(node.output || '—')}</td>
                  <td>${escapeHtml(node.sla || '—')}</td>
                  <td>${escapeHtml(node.system || '—')}</td>
                </tr>`).join('') : `<tr><td colspan="7" class="empty"><p>暂无节点明细</p></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </section>`;
}

function surveyHtml() {
  const deptOptions = state.departments.map((d) => ({ name: d.name }));
  const positions = state.positions.filter((p) => !draft.department || p.department === draft.department);
  const owners = state.owners.filter((o) => !draft.department || o.department === draft.department);
  const missing = surveyErrors.missing?.length ? `<div class="form-alert"><strong>提交校验未通过：</strong>请补齐 ${escapeHtml(surveyErrors.missing.join('、'))}。已定位到首个问题。</div>` : '';
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>新建调研记录</h1><p class="sub">WODE0304-23 / FR-P0-02 · 草稿自动保留在本地</p></div>
        <div class="head-actions"><button class="btn" data-back-ledger>返回流程台账</button></div>
      </div>
      <div class="panel">
        <div class="panel-hd"><h2>调研信息</h2><span class="badge b-${statusClass(draft.status || '草稿')}">${escapeHtml(draft.status || '草稿')}</span></div>
        <div class="panel-bd">
          ${missing}
          <div class="form-grid">
            <label class="field"><span>部门 <i>*</i></span><select class="input" id="surveyDepartment">${options(deptOptions, draft.department, '请选择部门')}</select>${fieldError('department')}</label>
            <label class="field"><span>岗位 <i>*</i></span><select class="input" id="surveyPosition">${options(positions, draft.positionId, '请选择岗位')}</select>${fieldError('positionId')}</label>
            <label class="field"><span>流程名称 <i>*</i></span><input class="input" id="surveyName" maxlength="50" value="${escapeHtml(draft.name)}" placeholder="2-50 字">${fieldError('name')}</label>
            <label class="field"><span>流程负责人 <i>*</i></span><select class="input" id="surveyOwner">${options(owners, draft.ownerId, '请选择流程负责人')}</select>${fieldError('ownerId')}</label>
            <label class="field"><span>调研人（IT 调研员） <i>*</i></span><input class="input" id="surveySurveyor" maxlength="30" value="${escapeHtml(draft.surveyor)}" placeholder="如 Mika">${fieldError('surveyor')}</label>
            <label class="field"><span>调研日期 <i>*</i></span><input class="input" id="surveyDate" type="date" value="${escapeHtml(draft.surveyDate)}">${fieldError('surveyDate')}</label>
            <label class="field full"><span>流程目标 <i>*</i></span><textarea class="input textarea" id="surveyGoal" maxlength="500" placeholder="10-500 字，描述流程目标">${escapeHtml(draft.goal)}</textarea><div class="field-meta">${String(draft.goal||'').length}/500</div>${fieldError('goal')}</label>
            <label class="field full"><span>调研备注/痛点</span><textarea class="input textarea" id="surveyPain" maxlength="1000" placeholder="可选，记录痛点与备注">${escapeHtml(draft.painPoints)}</textarea><div class="field-meta">${String(draft.painPoints||'').length}/1000</div>${fieldError('painPoints')}</label>
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>流程节点录入 <span class="sub">支持增删与排序</span></h2><button class="btn small" id="addNodeBtn" type="button">+ 添加节点</button></div>
        <div class="panel-bd">
          <div class="muted-note">提交前至少 1 个有效节点；有效节点需包含节点名称、负责角色、输出物、SLA/耗时。</div>
          <table class="node-edit-table">
            <thead><tr><th>#</th><th>节点名称 *</th><th>负责角色 *</th><th>输入</th><th>输出物 *</th><th>SLA/耗时 *</th><th>系统/工具</th><th>操作</th></tr></thead>
            <tbody id="nodeRows">
              ${(draft.nodes || []).map((node, index) => `
                <tr data-node-index="${index}">
                  <td class="seq">${index + 1}</td>
                  <td><input class="input cell" data-node-field="name" value="${escapeHtml(node.name)}" placeholder="2-40 字">${nodeFieldError(index,'name')}</td>
                  <td><input class="input cell" data-node-field="role" value="${escapeHtml(node.role)}" placeholder="角色">${nodeFieldError(index,'role')}</td>
                  <td><input class="input cell" data-node-field="input" value="${escapeHtml(node.input)}" placeholder="可选">${nodeFieldError(index,'input')}</td>
                  <td><input class="input cell" data-node-field="output" value="${escapeHtml(node.output)}" placeholder="2-100 字">${nodeFieldError(index,'output')}</td>
                  <td><input class="input cell" data-node-field="sla" value="${escapeHtml(node.sla)}" placeholder="如 4h/1d">${nodeFieldError(index,'sla')}</td>
                  <td><input class="input cell" data-node-field="system" value="${escapeHtml(node.system)}" placeholder="可选">${nodeFieldError(index,'system')}</td>
                  <td class="node-actions">
                    <button type="button" class="link" data-node-move="up" data-node-index="${index}">上移</button>
                    <button type="button" class="link" data-node-move="down" data-node-index="${index}">下移</button>
                    <button type="button" class="link danger" data-node-delete="${index}">删除</button>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
          <div class="form-actions">
            <button class="btn" id="saveDraftBtn" type="button">保存草稿</button>
            <button class="btn primary" id="submitSurveyBtn" type="button">提交审批</button>
            <span class="muted-note" id="surveySaveHint">保存后记录为草稿，可再次编辑；提交前将校验必填项与有效节点。</span>
          </div>
        </div>
      </div>
    </section>`;
}

function versionsHtml(processId = '') {
  const processes = (state.processes || []).map((p) => ({...p, versions: ensureVersionRecords(p)}));
  const selected = processes.find((p) => p.id === processId) || processes[0];
  const rows = processes.length ? processes.map((p) => {
    const vcount = (p.versions||[]).length;
    return `<tr>
      <td><a href="#/versions/${encodeURIComponent(p.id)}">${escapeHtml(p.name)}</a></td>
      <td>${escapeHtml(p.department || '-')}</td>
      <td>${badge(p.status)}</td>
      <td>${escapeHtml(p.currentVersion || '-')}</td>
      <td>${vcount}</td>
      <td>${escapeHtml((p.versions||[]).slice(-1)[0]?.publishedAt || '-')}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">暂无版本记录</td></tr>';

  let detail = '<p class="empty">暂无版本记录</p>';
  if (selected) {
    const vrows = (selected.versions||[]).slice().reverse().map((v) => `<tr>
      <td>${escapeHtml(v.version)}</td>
      <td>${badge(v.status)}</td>
      <td>${escapeHtml(v.publishedAt || '-')}</td>
      <td>${escapeHtml(v.publisher || '-')}</td>
      <td>${escapeHtml(v.changeNote || '-')}</td>
      <td>${escapeHtml(v.approvalId || '-')}</td>
      <td><button class="link" data-view-version="${escapeHtml(selected.id)}::${escapeHtml(v.id)}">查看</button></td>
    </tr>`).join('') || '<tr><td colspan="7" class="empty">该流程暂无版本记录</td></tr>';
    const viewVer = (selected.versions||[]).find(v=>v.id===selectedVersionId) || (selected.versions||[]).slice(-1)[0];
    const snap = viewVer?.snapshot || {};
    detail = `
      <div class="panel" style="margin-top:12px">
        <div class="panel-hd"><h2>版本记录 - ${escapeHtml(selected.name)}</h2><span class="muted-note">历史版本内容可查看但不可编辑</span></div>
        <div class="panel-bd">
          <table><thead><tr><th>版本号</th><th>状态</th><th>发布时间</th><th>发布人</th><th>变更说明</th><th>关联审批单</th><th>操作</th></tr></thead><tbody>${vrows}</tbody></table>
          ${viewVer ? `<div class="detail-card" style="margin-top:12px">
            <h3>版本详情 ${escapeHtml(viewVer.version)}</h3>
            <div class="kv"><span>版本号</span><b>${escapeHtml(viewVer.version)}</b></div>
            <div class="kv"><span>状态</span><b>${escapeHtml(viewVer.status)}</b></div>
            <div class="kv"><span>发布时间</span><b>${escapeHtml(viewVer.publishedAt || '-')}</b></div>
            <div class="kv"><span>发布人</span><b>${escapeHtml(viewVer.publisher || '-')}</b></div>
            <div class="kv"><span>关联审批单</span><b>${escapeHtml(viewVer.approvalId || '-')}</b></div>
            <div class="kv"><span>变更说明</span><b>${escapeHtml(viewVer.changeNote || '-')}</b></div>
            <div class="block-text"><strong>流程目标（快照）</strong>${escapeHtml(snap.goal || '-')}</div>
            <div class="block-text"><strong>痛点（快照）</strong>${escapeHtml(snap.painPoints || '-')}</div>
            <div class="block-text"><strong>节点快照</strong>${(snap.nodes||[]).length?`<ul class="node-list">${(snap.nodes||[]).map(n=>`<li><b>${escapeHtml(n.name||'-')}</b> · ${escapeHtml(n.roleName||'-')}</li>`).join('')}</ul>`:'-'}</div>
          </div>` : ''}
        </div>
      </div>`;
  }

  return `
    <section class="page">
      <div class="page-head">
        <div><h1>版本记录</h1><p class="sub">按流程查看版本列表与版本详情；审批全部通过后发布生效；旧生效版本自动归档。</p></div>
      </div>
      <div class="panel">
        <div class="panel-hd"><h2>流程版本列表</h2></div>
        <div class="panel-bd">
          <table><thead><tr><th>流程</th><th>部门</th><th>当前状态</th><th>当前版本</th><th>版本数</th><th>最近发布时间</th></tr></thead><tbody>${rows}</tbody></table>
        </div>
      </div>
      ${detail}
    </section>`;
}

function render() {
  const route = parseRoute();
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === (route.name === 'process-detail' ? 'processes' : route.name));
  });
  updateRoleUi();
  if (route.name === 'process-detail') {
    if (!canViewProcessDetail(role)) {
      showToast('无权限访问/操作，请联系管理员', true);
      setRoute('processes');
      return;
    }
    const exists = state.processes.some((item) => item.id === route.processId);
    if (!exists) {
      showToast('数据不存在或已被删除', true);
      setRoute('processes');
      return;
    }
    app.innerHTML = processDetailHtml(route.processId);
    drawer.hidden = true;
    return;
  }
  app.innerHTML = route.name === 'dashboard' ? dashboardHtml()
    : route.name === 'survey' ? surveyHtml()
    : route.name === 'approvals' ? approvalsHtml()
    : route.name === 'versions' ? versionsHtml(route.processId || '')
    : processesHtml();
  if (route.name === 'processes') refreshTable();
  drawer.hidden = true;
}

function openDetail(id) {
  if (!canViewProcessDetail(role)) {
    showToast('无权限访问/操作，请联系管理员', true);
    setRoute('processes');
    return;
  }
  const process = state.processes.find((item) => item.id === id);
  if (!process) {
    showToast('数据不存在或已被删除', true);
    render();
    return;
  }
  setProcessDetailRoute(id);
}

app.addEventListener('input', (event) => {
  const map = { filterKeyword: 'keyword', filterDepartment: 'department', filterPosition: 'positionId', filterOwner: 'ownerId', filterStatus: 'status', filterVersion: 'versionFilter' };
  const key = map[event.target.id];
  if (!key) return;
  const value = event.target.value;
  if (key === 'keyword') applyFilters({ keyword: value });
  else {
    const next = { ...filters };
    if (value) next[key] = value;
    else delete next[key];
    filters = next;
    saveFilters(filters);
    if (key === 'department') {
      delete filters.positionId;
      saveFilters(filters);
      document.getElementById('filterPosition').value = '';
    }
  }
  refreshTable();
});

app.addEventListener('toggle', (event) => {
  const panel = event.target.closest('.master-panel');
  if (panel) masterOpen = panel.open;
}, true);

app.addEventListener('click', (event) => {
  const target = event.target.closest('button, [data-dept], [data-card-filter]');
  if (!target) return;
  if (target.id === 'addNodeBtn') {
    syncDraftFromForm();
    draft.nodes.push(emptyNode());
    persistDraft();
    resetSurveyErrors();
    render();
    return;
  }
  if (target.id === 'saveDraftBtn') {
    saveDraftRecord('草稿');
    return;
  }
  if (target.id === 'submitSurveyBtn') {
    saveDraftRecord('审批中');
    return;
  }
  if (target.dataset.nodeDelete !== undefined) {
    syncDraftFromForm();
    const index = Number(target.dataset.nodeDelete);
    if (draft.nodes.length <= 1) { showToast('至少保留 1 行节点，可清空内容后保存草稿', true); return; }
    draft.nodes.splice(index, 1);
    persistDraft();
    resetSurveyErrors();
    render();
    return;
  }
  if (target.dataset.nodeMove) {
    syncDraftFromForm();
    const index = Number(target.dataset.nodeIndex);
    const dir = target.dataset.nodeMove;
    const to = dir === 'up' ? index - 1 : index + 1;
    if (to < 0 || to >= draft.nodes.length) return;
    const [item] = draft.nodes.splice(index, 1);
    draft.nodes.splice(to, 0, item);
    persistDraft();
    resetSurveyErrors();
    render();
    return;
  }
  if (target.dataset.view) return openDetail(target.dataset.view);
  if (target.dataset.gotoSurvey !== undefined) {
    if (!canCreateSurvey(role)) { showToast('当前角色无权新建调研', true); return; }
    resetSurveyErrors();
    return setRoute('survey');
  }
  if (target.dataset.backLedger !== undefined) return setRoute('processes');
  if (target.dataset.clearFilters !== undefined) {
    clearFilters();
    if (currentRoute() === 'processes') render();
    else setRoute('processes');
    return;
  }
  if (target.dataset.gotoApprovals !== undefined) {
    setRoute('approvals');
    return;
  }
  if (target.dataset.gotoRoute) {
    const route = target.dataset.gotoRoute;
    if (route.startsWith('#/')) window.location.hash = route;
    else setRoute(route.replace(/^#?\//,''));
    return;
  }
  if (target.dataset.approvalTab) {
    approvalTab = target.dataset.approvalTab;
    render();
    return;
  }
  if (target.dataset.viewVersion) {
    const [pid, vid] = target.dataset.viewVersion.split('::');
    selectedVersionId = vid;
    setRoute(`versions/${encodeURIComponent(pid)}`);
    return;
  }
  if (target.dataset.publishTicket) {
    const id = target.dataset.publishTicket;
    const ticket = (state.approvals || []).find((t) => t.id === id);
    if (!ticket) { showToast('审批单不存在', true); return; }
    if (!canPublish(role)) { showToast('无权限发布', true); return; }
    const process = state.processes.find((p) => p.id === ticket.processId);
    if (!process) { showToast('流程不存在或已被删除', true); return; }
    if (process.pendingPublishTicketId !== ticket.id || ticket.status !== '已通过') { showToast('状态已变更，请刷新后重试', true); render(); return; }
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const res = publishProcess(process, ticket, actorName(), now);
    if (!res.ok) { showToast(res.error, true); return; }
    // mark ticket published
    ticket.publishedAt = res.version.publishedAt;
    ticket.publishedVersion = res.version.version;
    process.pendingPublishTicketId = '';
    process.latestApprovalId = ticket.id;
    saveApprovals(state.approvals);
    saveState(state);
    selectedVersionId = res.version.id;
    showToast(`已发布 ${res.version.version}`);
    setRoute(`versions/${encodeURIComponent(process.id)}`);
    return;
  }
  if (target.dataset.approvalAction) {
    const id = target.dataset.approvalId;
    const action = target.dataset.approvalAction;
    const comment = document.querySelector(`[data-approval-comment="${CSS.escape(id)}"]`)?.value || '';
    const ticket = (state.approvals || []).find((t) => t.id === id);
    if (!canApprove(role)) { showToast('当前角色无权审批', true); return; }
    const res = applyApprovalAction(ticket, action, actorName(), comment);
    if (!res.ok) { showToast(res.error, true); return; }
    state.approvals = (state.approvals || []).map((t) => t.id === id ? res.ticket : t);
    const process = state.processes.find((p) => p.id === res.ticket.processId);
    if (process) {
      if (res.ticket.status === '已驳回') {
        process.status = '已驳回';
        process.lastRejectReason = comment || '';
      } else if (res.ticket.status === '已通过') {
        process.status = '审批中'; // 审批通过待发布
        process.pendingPublishTicketId = res.ticket.id;
        process.lastRejectReason = '';
      } else {
        process.status = '审批中';
      }
      process.updatedAt = (res.ticket.history?.slice(-1)[0]?.time || process.updatedAt);
    }
    saveApprovals(state.approvals);
    saveState(state);
    render();
    showToast(action === '通过' ? (res.ticket.status === '已通过' ? '审批全部通过，可发布生效' : '审批已通过') : '已驳回，提交人可修改后重提');
    return;
  }
  if (target.dataset.cardFilter) {
    clearFilters();
    if (target.dataset.cardFilter !== 'all' && target.dataset.cardFilter !== 'surveyed') applyFilters({ status: target.dataset.cardFilter });
    setRoute('processes');
    return;
  }
  if (target.dataset.dept) {
    clearFilters();
    applyFilters({ department: target.dataset.dept });
    setRoute('processes');
    return;
  }
  if (target.dataset.removeType) {
    const type = target.dataset.removeType;
    const id = target.dataset.removeId;
    if (isMasterEntryReferenced(type, id, state.processes)) {
      showToast('该基础数据已被流程引用，不能删除', true);
      return;
    }
    state[type] = state[type].filter((item) => item.id !== id);
    saveState(state);
    render();
    showToast('已删除基础数据');
  }
});

app.addEventListener('change', (event) => {
  const filter = event.target.dataset.filter;
  if (filter) {
    applyFilters({ [filter]: event.target.value });
    refreshTable();
    return;
  }
  if (event.target.id === 'surveyDepartment') {
    syncDraftFromForm();
    refreshSurveyPositions();
    persistDraft();
  }
});

app.addEventListener('input', (event) => {
  const filter = event.target.dataset.filter;
  if (filter === 'keyword') {
    applyFilters({ keyword: event.target.value });
    refreshTable();
    return;
  }
  if (event.target.closest('#surveyDepartment, #surveyPosition, #surveyName, #surveyOwner, #surveySurveyor, #surveyDate, #surveyGoal, #surveyPain, [data-node-field]')) {
    if (event.target.id === 'surveyGoal' || event.target.id === 'surveyPain') {
      const meta = event.target.parentElement?.querySelector('.field-meta');
      if (meta) meta.textContent = `${event.target.value.length}/${event.target.id === 'surveyGoal' ? 500 : 1000}`;
    }
    syncDraftFromForm();
  }
});

app.addEventListener('submit', (event) => {
  const form = event.target.closest('form[data-add]');
  if (!form) return;
  event.preventDefault();
  const type = form.dataset.add;
  const data = new FormData(form);
  const entry = { name: String(data.get('name') || '').trim() };
  if (type !== 'departments') entry.department = String(data.get('department') || '');
  const error = validateMasterEntry(type, entry, state);
  if (error) {
    showToast(error, true);
    return;
  }
  entry.id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  state[type].push(entry);
  saveState(state);
  render();
  showToast('已保存基础数据');
});

roleSelect.addEventListener('change', () => {
  role = roleSelect.value;
  window.localStorage.setItem('bgt.role', role);
  render();
});

document.getElementById('closeDrawer').addEventListener('click', () => { drawer.hidden = true; });
window.addEventListener('hashchange', render);

updateRoleUi();
render();
