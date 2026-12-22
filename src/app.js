import {
  STATUSES,
  DEFAULT_APPROVAL_CHAIN,
  applyApprovalAction,
  approvalsForView,
  canActOnApproval,
  canCreateSurvey,
  canManageMaster,
  canSubmitForApproval,
  canSubmitSurvey,
  canViewProcessDetail,
  canViewProcessLedger,
  computeDashboard,
  currentApprovalNode,
  emptyNode,
  emptySurvey,
  filterProcesses,
  isMasterEntryReferenced,
  latestPendingApproval,
  makeApprovalRecord,
  roleLabel,
  statusClass,
  todayIso,
  surveyToProcess,
  toProcessView,
  validateMasterEntry,
  validateSurvey,
} from './model.js';
import { loadFilters, loadState, saveFilters, saveState } from './storage.js';

const app = document.getElementById('app');
const drawer = document.getElementById('detailDrawer');
const drawerTitle = document.getElementById('detailTitle');
const drawerBody = document.getElementById('detailBody');
const roleSelect = document.getElementById('roleSelect');
const rolePermTag = document.getElementById('rolePermTag');
const toast = document.getElementById('toast');

const state = loadState();
if (!Array.isArray(state.approvals)) state.approvals = [];
let filters = { ...loadFilters() };
let role = window.localStorage.getItem('bgt.role') || 'it';
let masterOpen = false;
let draft = loadDraft() || emptySurvey({ surveyor: role === 'it' ? 'Mika' : '' });
let surveyErrors = { errors: {}, nodeErrors: (draft.nodes || []).map(() => ({})) };
let approvalView = window.localStorage.getItem('bgt.approvals.view') || 'pending';
let approvalSelectionId = null;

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
  if (parts[0] === 'approvals' && parts[1]) return { name: 'approval-detail', approvalId: decodeURIComponent(parts[1]) };
  if (['dashboard', 'processes', 'survey', 'approvals'].includes(parts[0])) return { name: parts[0] };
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

function setApprovalRoute(id = '') {
  window.location.hash = id ? `#/approvals/${encodeURIComponent(id)}` : '#/approvals';
}

function actorName() {
  if (role === 'it') return draft.surveyor || 'IT 调研员';
  return roleLabel(role);
}

function roleCanSeeApprovalAction() {
  return canActOnApproval && role;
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
  if (status === '审批中') {
    const existingProc = state.processes.find((p) => p.id === draft.id);
    const pending = latestPendingApproval(state.approvals, existingProc?.id || draft.id);
    if (pending) {
      render();
      showToast('该流程已有待审批单，请勿重复提交', true);
      return;
    }
  }
  const existing = state.processes.find((p) => p.id === draft.id);
  const record = surveyToProcess({ ...draft, status }, existing);
  if (status === '审批中') delete record.rejection;
  draft.id = record.id;
  draft.status = record.status;
  const idx = state.processes.findIndex((p) => p.id === record.id);
  if (idx >= 0) state.processes[idx] = record; else state.processes.unshift(record);

  let createdApproval = null;
  if (status === '审批中') {
    createdApproval = makeApprovalRecord({
      process: record,
      submitter: String(draft.surveyor || actorName()).trim() || actorName(),
      changeNote: record.painPoints ? `调研提交：${record.painPoints.slice(0, 40)}` : '调研记录提交审批',
      chain: DEFAULT_APPROVAL_CHAIN,
    });
    state.approvals.unshift(createdApproval);
  }

  saveState(state);
  persistDraft();
  resetSurveyErrors();
  if (createdApproval) {
    approvalSelectionId = createdApproval.id;
    approvalView = 'pending';
    window.localStorage.setItem('bgt.approvals.view', approvalView);
    showToast('已提交审批，审批单已生成');
    setApprovalRoute(createdApproval.id);
    return;
  }
  render();
  showToast('已保存草稿，可继续编辑');
}

function clearFilters() {
  filters = {};
  saveFilters(filters);
}

function dashboardHtml() {
  const metrics = computeDashboard(state.processes, state, state.approvals);
  const myPending = approvalsForView(state.approvals, 'pending', role);
  const pendingTotal = (state.approvals||[]).filter(a=>a.status==='待审批').length;
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>总览看板</h1><p class="sub">指标口径来自流程台账与审批中心同源数据</p></div>
        <div class="head-actions"><button class="btn" data-goto-approvals>审批中心</button><button class="btn" data-clear-filters>查看全部流程</button></div>
      </div>
      <div class="cards">
        <button class="card clickable" data-card-filter="all"><span class="label">已纳管岗位流程</span><span class="value">${metrics.managed}</span><span class="meta">台账全量流程数</span></button>
        <button class="card clickable" data-card-filter="surveyed"><span class="label">调研完成率</span><span class="value">${metrics.completionRate}%</span><span class="meta">不含草稿/补充中</span></button>
        <button class="card clickable" data-card-filter="审批中"><span class="label">待审批数</span><span class="value">${pendingTotal}</span><span class="meta">与审批中心待办一致</span></button>
        <button class="card clickable" data-card-filter="已生效"><span class="label">已生效流程</span><span class="value">${metrics.effective}</span><span class="meta">当前正式版本</span></button>
      </div>
      <div class="panel">
        <div class="panel-hd"><h2>待我处理 <span class="sub">审批待办</span></h2><button class="link" data-goto-approvals>查看全部</button></div>
        <div class="panel-bd">
          ${myPending.length ? `
            <table>
              <thead><tr><th>流程名称</th><th>提交人</th><th>提交时间</th><th>当前节点</th><th>状态</th><th>操作</th></tr></thead>
              <tbody>
                ${myPending.slice(0,5).map((a) => {
                  const node = currentApprovalNode(a);
                  return `<tr><td>${escapeHtml(a.processName)}</td><td>${escapeHtml(a.submitter||'-')}</td><td>${escapeHtml(a.submittedAt||'-')}</td><td>${escapeHtml(node?.label||'-')}</td><td>${approvalStatusBadge(a.status)}</td><td><button class="link" data-approval-open="${escapeHtml(a.id)}">处理</button></td></tr>`;
                }).join('')}
              </tbody>
            </table>` : `<div class="empty-state inline"><div class="empty-icon">○</div><p>${pendingTotal>0 ? '当前角色暂无待办，可在审批中心查看全部待审批' : '暂无待审批事项'}</p>${pendingTotal>0 ? '<button class="btn small" data-goto-approvals>查看审批中心</button>' : ''}</div>`}
        </div>
      </div>
      <div class="panel">
        <div class="panel-hd"><h2>流程调研进度 <span class="sub">按部门</span></h2><span class="badge b-info">与台账同源</span></div>
        <div class="panel-bd">
          <table>
            <thead><tr><th>部门</th><th>岗位数</th><th>已调研</th><th>已生效流程</th><th>进度</th><th>状态</th></tr></thead>
            <tbody>
              ${metrics.departmentRows.map((row) => `
                <tr class="clickable" data-dept="${escapeHtml(row.name)}">
                  <td>${escapeHtml(row.name)}</td><td>${row.positionCount}</td><td>${row.surveyed}</td><td>${row.effective}</td>
                  <td>${row.progress}%</td><td><span class="badge b-${row.state === '已完成' ? 'ok' : row.state === '进行中' ? 'info' : 'warn'}">${escapeHtml(row.state)}</span></td>
                </tr>`).join('')}
            </tbody>
          </table>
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
      : '<span class="muted">请联系有权限的角色新建调研</span>';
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

function approvalStatusBadge(status) {
  const map = { '待审批': 'b-warn', '已通过': 'b-ok', '已驳回': 'b-risk' };
  return `<span class="badge ${map[status] || 'b-gray'}">${escapeHtml(status)}</span>`;
}

function approvalsHtml() {
  const view = ['pending','mine','handled'].includes(approvalView) ? approvalView : 'pending';
  approvalView = view;
  const rows = approvalsForView(state.approvals, view, role);
  const count = rows.length;
  const tab = (key,label) => `<button class="tab ${view===key?'active':''}" data-approval-view="${key}">${label}</button>`;
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>审批中心</h1><p class="sub">FR-P0-04 · 待我审批 / 我发起的 / 已处理</p></div>
      </div>
      <div class="panel">
        <div class="panel-hd"><h2>审批列表</h2><span class="badge b-gray">共 ${count} 条</span></div>
        <div class="panel-bd">
          <div class="tabs">${tab('pending','待我审批')}${tab('mine','我发起的')}${tab('handled','已处理')}</div>
          <table>
            <thead><tr><th>流程名称</th><th>提交人</th><th>提交时间</th><th>审批链路</th><th>当前节点</th><th>状态</th><th>操作</th></tr></thead>
            <tbody>
              ${count ? rows.map((a) => {
                const node = currentApprovalNode(a);
                return `<tr>
                  <td><strong>${escapeHtml(a.processName)}</strong></td>
                  <td>${escapeHtml(a.submitter || '-')}</td>
                  <td>${escapeHtml(a.submittedAt || '-')}</td>
                  <td class="chain-cell">${escapeHtml((a.chain||[]).map(n=>n.label).join(' → '))}</td>
                  <td>${escapeHtml(node?.label || (a.status==='已通过'?'已完成':'-'))}</td>
                  <td>${approvalStatusBadge(a.status)}</td>
                  <td><button class="link" data-approval-open="${escapeHtml(a.id)}">查看</button></td>
                </tr>`;
              }).join('') : `<tr><td colspan="7" class="empty"><div class="empty-icon">○</div><p>${view==='pending'?'暂无待审批事项':view==='mine'?'暂无我发起的审批':'暂无已处理记录'}</p></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    </section>`;
}

function approvalDetailHtml(approvalId) {
  const a = (state.approvals || []).find(x => x.id === approvalId);
  if (!a) {
    return `
      <section class="page">
        <div class="page-head"><div><h1>审批详情</h1></div><button class="btn" data-back-approvals>返回审批中心</button></div>
        <div class="panel"><div class="panel-bd empty-state"><div class="empty-icon">?</div><p>数据不存在或已被删除</p><button class="btn primary" data-back-approvals>返回审批中心</button></div></div>
      </section>`;
  }
  const process = state.processes.find(p => p.id === a.processId);
  const node = currentApprovalNode(a);
  const canAct = canActOnApproval(a, role);
  const rejection = a.status === '已驳回' ? [...(a.records||[])].reverse().find(r => r.action === '驳回') : null;
  const timeline = (a.chain || []).map((n, idx) => {
    const rec = (a.records || []).find(r => r.nodeKey === n.key && (r.action === '通过' || r.action === '驳回'));
    let stateLabel = '待处理';
    let cls = 'tl-pending';
    if (rec && rec.action === '通过') { stateLabel = '已通过'; cls = 'tl-ok'; }
    else if (rec && rec.action === '驳回') { stateLabel = '已驳回'; cls = 'tl-risk'; }
    else if (a.status === '待审批' && idx === a.currentIndex) { stateLabel = '当前节点'; cls = 'tl-current'; }
    else if (a.status === '待审批' && idx < a.currentIndex) { stateLabel = '已通过'; cls = 'tl-ok'; }
    return { ...n, stateLabel, cls, rec };
  });
  const nodes = process?.nodes || [];
  return `
    <section class="page">
      <div class="page-head">
        <div>
          <div class="breadcrumb"><button class="link" data-back-approvals>审批中心</button><span>/</span><span>审批详情</span></div>
          <h1>${escapeHtml(a.processName)} <span class="sub">· 审批单</span></h1>
          <p class="sub">提交人 ${escapeHtml(a.submitter||'-')} · 提交时间 ${escapeHtml(a.submittedAt||'-')}</p>
        </div>
        <div class="head-actions">${approvalStatusBadge(a.status)}<button class="btn" data-back-approvals>返回列表</button></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>审批信息</h2><span class="muted-note">当前节点：${escapeHtml(node?.label || (a.status==='已通过'?'全部通过':'已结束'))}</span></div>
        <div class="panel-bd">
          <div class="detail-grid">
            <div><span class="k">流程名称</span><div><button class="link" data-view="${escapeHtml(a.processId||'')}">${escapeHtml(a.processName)}</button></div></div>
            <div><span class="k">提交人</span><div>${escapeHtml(a.submitter||'-')}</div></div>
            <div><span class="k">提交时间</span><div>${escapeHtml(a.submittedAt||'-')}</div></div>
            <div><span class="k">审批状态</span><div>${approvalStatusBadge(a.status)}</div></div>
          </div>
          <h3 class="section-title">变更说明</h3>
          <p class="goal">${escapeHtml(a.changeNote || '（无）')}</p>
          ${rejection ? `<div class="reject-box"><strong>驳回意见：</strong>${escapeHtml(rejection.comment)}<div class="muted-note">驳回人：${escapeHtml(rejection.approverName)} · ${escapeHtml(rejection.time)}</div></div>` : ''}
        </div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>审批链路</h2><span class="badge b-info">${(a.chain||[]).length} 个节点</span></div>
        <div class="panel-bd">
          <div class="timeline">
            ${timeline.map((t) => `
              <div class="tl-item ${t.cls}">
                <div class="tl-dot"></div>
                <div class="tl-main">
                  <div class="tl-title">${escapeHtml(t.label)} <span class="tl-state">${escapeHtml(t.stateLabel)}</span></div>
                  <div class="tl-meta">${t.rec ? `${escapeHtml(t.rec.approverName)} · ${escapeHtml(t.rec.time)}${t.rec.comment ? ` · 意见：${escapeHtml(t.rec.comment)}` : ''}` : (t.cls==='tl-current' ? '等待处理' : '—')}</div>
                </div>
              </div>`).join('')}
          </div>
        </div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>节点变更摘要</h2><span class="muted-note">本次提交的流程节点快照</span></div>
        <div class="panel-bd">
          <table class="node-table">
            <thead><tr><th>序号</th><th>节点名称</th><th>负责角色</th><th>输入</th><th>输出物</th><th>SLA/耗时</th><th>系统/工具</th></tr></thead>
            <tbody>
              ${nodes.length ? nodes.map((n,i)=>`<tr><td>${i+1}</td><td>${escapeHtml(n.name||'-')}</td><td>${escapeHtml(n.role||'-')}</td><td>${escapeHtml(n.input||'-')}</td><td>${escapeHtml(n.output||'-')}</td><td>${escapeHtml(n.sla||'-')}</td><td>${escapeHtml(n.system||'-')}</td></tr>`).join('') : `<tr><td colspan="7" class="empty"><p>暂无节点数据</p></td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>审批操作</h2><span class="muted-note">${canAct ? `当前可作为 ${escapeHtml(roleLabel(role))} 处理“${escapeHtml(node?.label||'')}”节点` : (a.status==='待审批' ? '当前角色不可处理该节点' : '该审批单已结束')}</span></div>
        <div class="panel-bd">
          ${a.status !== '待审批' ? `<div class="muted-note">审批已${escapeHtml(a.status)}，无可执行操作。</div>` : `
            <label class="field full"><span>审批意见（驳回必填）</span><textarea class="input textarea" id="approvalComment" maxlength="500" placeholder="填写通过/驳回意见"></textarea></label>
            <div class="form-actions">
              <button class="btn" id="rejectApprovalBtn" data-approval-id="${escapeHtml(a.id)}" ${canAct ? '' : 'disabled'}>驳回</button>
              <button class="btn primary" id="approveApprovalBtn" data-approval-id="${escapeHtml(a.id)}" ${canAct ? '' : 'disabled'}>通过</button>
              ${!canAct ? '<span class="muted-note">仅当前审批节点对应角色（或管理员）可操作。</span>' : ''}
            </div>`}
        </div>
      </div>
    </section>`;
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
  const canEdit = (canSubmitForApproval(role) && (process.status === '草稿' || process.status === '已驳回' || process.status === '补充中'));
  return `
    <section class="page">
      <div class="page-head">
        <div>
          <div class="breadcrumb"><button class="link" data-back-ledger>流程管理</button><span>/</span><span>流程详情</span></div>
          <h1>${escapeHtml(process.name)} <span class="sub">· ${escapeHtml(process.currentVersion || 'v0.1')}（${escapeHtml(process.status)}）</span></h1>
          <p class="sub">只读查看态：详情内容与调研录入/发布版本数据一致，不可直接修改节点。</p>
        </div>
        <div class="head-actions">${canEdit ? `<button class="btn primary" data-edit-process="${escapeHtml(process.id)}">编辑并重新提交</button>` : ''}<span class="badge b-gray">只读</span><button class="btn" data-back-ledger>返回台账</button></div>
      </div>

      <div class="panel">
        <div class="panel-hd"><h2>基础信息</h2>${badge(process.status)}</div>
        <div class="panel-bd">
          ${process.rejection ? `<div class="reject-box"><strong>驳回意见：</strong>${escapeHtml(process.rejection.reason || '')}<div class="muted-note">驳回人：${escapeHtml(process.rejection.by || '-')} · ${escapeHtml(process.rejection.time || '-')}</div></div>` : ''}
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

function render() {
  const route = parseRoute();
  document.querySelectorAll('[data-nav]').forEach((link) => {
    const active = route.name === 'process-detail' ? 'processes' : (route.name === 'approval-detail' ? 'approvals' : route.name);
    link.classList.toggle('active', link.dataset.nav === active);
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
  if (route.name === 'approval-detail') {
    const exists = (state.approvals || []).some((item) => item.id === route.approvalId);
    if (!exists) {
      showToast('数据不存在或已被删除', true);
      setApprovalRoute();
      return;
    }
    approvalSelectionId = route.approvalId;
    app.innerHTML = approvalDetailHtml(route.approvalId);
    drawer.hidden = true;
    return;
  }
  if (route.name === 'approvals') {
    app.innerHTML = approvalsHtml();
    drawer.hidden = true;
    return;
  }
  app.innerHTML = route.name === 'dashboard' ? dashboardHtml() : route.name === 'survey' ? surveyHtml() : processesHtml();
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
  if (target.dataset.gotoApprovals !== undefined) return setApprovalRoute();
  if (target.dataset.backLedger !== undefined) return setRoute('processes');
  if (target.dataset.backApprovals !== undefined) return setApprovalRoute();
  if (target.dataset.approvalOpen) return setApprovalRoute(target.dataset.approvalOpen);
  if (target.dataset.editProcess) {
    const p = state.processes.find(x => x.id === target.dataset.editProcess);
    if (!p) { showToast('数据不存在或已被删除', true); return; }
    if (!canSubmitForApproval(role)) { showToast('当前角色无权编辑调研', true); return; }
    draft = emptySurvey({
      id: p.id,
      department: p.department,
      positionId: p.positionId,
      name: p.name,
      ownerId: p.ownerId,
      surveyor: p.surveyor || actorName(),
      surveyDate: p.surveyDate || todayIso(),
      goal: p.goal || '',
      painPoints: p.painPoints || '',
      status: p.status === '已驳回' ? '草稿' : p.status,
      nodes: (p.nodes && p.nodes.length ? p.nodes : [emptyNode()]).map((n,i)=>({ ...emptyNode(), ...n, id: n.id || `node-${i+1}` })),
    });
    persistDraft();
    resetSurveyErrors();
    setRoute('survey');
    return;
  }
  if (target.dataset.approvalView) {
    approvalView = target.dataset.approvalView;
    window.localStorage.setItem('bgt.approvals.view', approvalView);
    render();
    return;
  }
  if (target.id === 'approveApprovalBtn' || target.id === 'rejectApprovalBtn') {
    const approvalId = target.dataset.approvalId;
    const action = target.id === 'approveApprovalBtn' ? 'approve' : 'reject';
    const approval = (state.approvals || []).find((x) => x.id === approvalId);
    if (!approval) { showToast('数据不存在或已被删除', true); setApprovalRoute(); return; }
    if (approval.status !== '待审批') { showToast('审批已处理，请勿重复操作', true); render(); return; }
    const comment = document.getElementById('approvalComment')?.value || '';
    if (action === 'reject' && !String(comment).trim()) { showToast('驳回必须填写意见', true); document.getElementById('approvalComment')?.focus(); return; }
    const result = applyApprovalAction(approval, { action, approverRole: role, approverName: actorName(), comment });
    if (!result.ok) { showToast(result.error || '操作失败', true); render(); return; }
    const idx = state.approvals.findIndex((x) => x.id === approvalId);
    state.approvals[idx] = result.approval;
    const procIdx = state.processes.findIndex((p) => p.id === approval.processId);
    if (procIdx >= 0) {
      if (result.approval.status === '已驳回') {
        state.processes[procIdx] = { ...state.processes[procIdx], status: '已驳回', rejection: { reason: String(comment).trim(), by: actorName(), time: result.record.time, approvalId } , updatedAt: result.record.time };
      } else if (result.approval.status === '已通过') {
        state.processes[procIdx] = { ...state.processes[procIdx], status: '已生效', updatedAt: result.record.time };
        delete state.processes[procIdx].rejection;
      } else {
        state.processes[procIdx] = { ...state.processes[procIdx], status: '审批中', updatedAt: result.record.time };
        delete state.processes[procIdx].rejection;
      }
    }
    saveState(state);
    showToast(action === 'approve' ? (result.approval.status === '已通过' ? '审批通过，流程已生效（示意）' : '审批通过，已流转到下一节点') : '已驳回，流程已退回');
    render();
    return;
  }
  if (target.dataset.clearFilters !== undefined) {
    clearFilters();
    if (currentRoute() === 'processes') render();
    else setRoute('processes');
    return;
  }
  if (target.dataset.cardFilter) {
    if (target.dataset.cardFilter === '审批中') {
      approvalView = 'pending';
      window.localStorage.setItem('bgt.approvals.view', approvalView);
      setApprovalRoute();
      return;
    }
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
