import {
  STATUSES,
  canCreateSurvey,
  canManageMaster,
  computeDashboard,
  filterProcesses,
  isMasterEntryReferenced,
  roleLabel,
  statusClass,
  toProcessView,
  validateMasterEntry,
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
let filters = { ...loadFilters() };
let role = window.localStorage.getItem('bgt.role') || 'it';
let masterOpen = false;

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

function currentRoute() {
  const route = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return ['dashboard', 'processes', 'survey'].includes(route) ? route : 'dashboard';
}

function setRoute(route) {
  window.location.hash = `#/${route}`;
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

function clearFilters() {
  filters = {};
  saveFilters(filters);
}

function dashboardHtml() {
  const metrics = computeDashboard(state.processes, state);
  return `
    <section class="page">
      <div class="page-head">
        <div><h1>总览看板</h1><p class="sub">指标口径来自流程台账同一份数据</p></div>
        <button class="btn" data-clear-filters>查看全部流程</button>
      </div>
      <div class="cards">
        <button class="card clickable" data-card-filter="all"><span class="label">已纳管岗位流程</span><span class="value">${metrics.managed}</span><span class="meta">台账全量流程数</span></button>
        <button class="card clickable" data-card-filter="surveyed"><span class="label">调研完成率</span><span class="value">${metrics.completionRate}%</span><span class="meta">不含草稿/补充中</span></button>
        <button class="card clickable" data-card-filter="审批中"><span class="label">待审批流程</span><span class="value">${metrics.pending}</span><span class="meta">状态口径：审批中</span></button>
        <button class="card clickable" data-card-filter="已生效"><span class="label">已生效流程</span><span class="value">${metrics.effective}</span><span class="meta">当前正式版本</span></button>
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
            <input class="input" id="filterKeyword" placeholder="搜索流程名称 / 岗位 / 负责人" value="${escapeHtml(filters.keyword || '')}">
            <select class="input" id="filterDepartment">${options(state.departments.map((d) => ({ name: d.name })), filters.department, '全部部门')}</select>
            <select class="input" id="filterPosition">${options(state.positions, filters.positionId, '全部岗位')}</select>
            <select class="input" id="filterOwner">${options(state.owners, filters.ownerId, '全部负责人')}</select>
            <select class="input" id="filterStatus">${options(STATUSES.map((s) => ({ name: s })), filters.status, '全部状态')}</select>
            <select class="input" id="filterVersion">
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

function surveyHtml() {
  return `
    <section class="page">
      <div class="page-head"><div><h1>新建调研</h1><p class="sub">入口由流程台账保留</p></div></div>
      <div class="panel"><div class="panel-bd">
        <p>调研录入功能由 <strong>WODE0304-23 / FR-P0-02</strong> 实现；当前子任务仅交付台账与入口跳转。</p>
        <button class="btn" data-back-ledger>返回流程台账</button>
      </div></div>
    </section>`;
}

function render() {
  document.querySelectorAll('[data-nav]').forEach((link) => {
    link.classList.toggle('active', link.dataset.nav === currentRoute());
  });
  updateRoleUi();
  const route = currentRoute();
  app.innerHTML = route === 'dashboard' ? dashboardHtml() : route === 'survey' ? surveyHtml() : processesHtml();
  if (route === 'processes') refreshTable();
  if (route !== 'processes') drawer.hidden = true;
}

function openDetail(id) {
  const process = state.processes.find((item) => item.id === id);
  if (!process) {
    showToast('数据不存在或已被删除', true);
    return;
  }
  const view = toProcessView(process, state);
  drawerTitle.textContent = `${view.name} · ${view.currentVersion}`;
  drawerBody.innerHTML = `
    <dl class="detail-list">
      <div><dt>所属部门/岗位</dt><dd>${escapeHtml(view.department)} / ${escapeHtml(view.positionName)}</dd></div>
      <div><dt>流程负责人</dt><dd>${escapeHtml(view.ownerName)}</dd></div>
      <div><dt>当前版本</dt><dd>${escapeHtml(view.currentVersion)}</dd></div>
      <div><dt>状态</dt><dd>${badge(view.status)}</dd></div>
      <div><dt>最近更新</dt><dd>${escapeHtml(view.updatedAt)}</dd></div>
    </dl>
    <h3>节点序列（只读）</h3>
    <table class="node-table">
      <thead><tr><th>#</th><th>节点名称</th><th>负责角色</th><th>输入</th><th>输出物</th><th>SLA/耗时</th><th>系统/工具</th></tr></thead>
      <tbody>${(view.nodes || []).map((node, index) => `
        <tr><td>${index + 1}</td><td>${escapeHtml(node.name)}</td><td>${escapeHtml(node.role)}</td><td>${escapeHtml(node.input)}</td><td>${escapeHtml(node.output)}</td><td>${escapeHtml(node.sla)}</td><td>${escapeHtml(node.system)}</td></tr>`).join('')}</tbody>
    </table>
    <p class="muted-note">流程详情完整能力见 WODE0304-25 / FR-P0-03；此处为台账查看入口。</p>`;
  drawer.hidden = false;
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
  if (target.dataset.view) return openDetail(target.dataset.view);
  if (target.dataset.gotoSurvey !== undefined) return setRoute('survey');
  if (target.dataset.backLedger !== undefined) return setRoute('processes');
  if (target.dataset.clearFilters !== undefined) {
    clearFilters();
    if (currentRoute() === 'processes') render();
    else setRoute('processes');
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
