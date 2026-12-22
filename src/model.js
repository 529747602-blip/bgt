export const STATUSES = ['草稿', '审批中', '已生效', '历史归档', '已驳回', '补充中'];

export const PROCESS_STATUS_TRANSITIONS = {
  '草稿': ['审批中'],
  '审批中': ['已驳回', '已生效', '草稿'],
  '已驳回': ['草稿', '审批中'],
  '已生效': ['历史归档'],
  '历史归档': [],
  '补充中': ['草稿', '审批中'],
};

export function canTransitionProcessStatus(from, to) {
  if (from === to) return true;
  const allowed = PROCESS_STATUS_TRANSITIONS[from] || [];
  return allowed.includes(to);
}

export function assertProcessTransition(from, to) {
  if (!canTransitionProcessStatus(from, to)) {
    return { ok: false, error: `非法状态流转：${from || '空'} -> ${to}` };
  }
  return { ok: true };
}

export const STATUS_TRANSITIONS = {
  '草稿': ['审批中'],
  '审批中': ['已驳回', '已生效', '草稿'],
  '已驳回': ['草稿', '审批中'],
  '已生效': ['历史归档'],
  '历史归档': [],
  '补充中': ['草稿', '审批中'],
};

export function canTransitionStatus(from, to) {
  if (from === to) return true;
  return (STATUS_TRANSITIONS[from] || []).includes(to);
}

export const DEFAULT_APPROVAL_CHAIN = [
  { key: 'dept_manager', label: '部门主管' },
  { key: 'it_approval', label: 'IT审批' },
  { key: 'owner_confirm', label: '负责人确认发布' },
];

export const STATUS_BADGE = {
  草稿: 'gray',
  审批中: 'warn',
  已生效: 'ok',
  历史归档: 'gray',
  已驳回: 'risk',
  补充中: 'info',
};

const ROLE_LABELS = {
  it: 'IT 调研员',
  owner: '流程负责人',
  approver: '审批人',
  po: 'PO',
  viewer: '管理查看者',
  admin: '管理员',
};

export function roleLabel(role) {
  return ROLE_LABELS[role] || '未知角色';
}

export function canManageMaster(role) {
  return role === 'admin';
}

export function canCreateSurvey(role) {
  return role === 'it' || role === 'owner' || role === 'admin';
}

export function canViewProcessLedger(role) {
  return ['it', 'owner', 'approver', 'po', 'viewer', 'admin'].includes(role);
}

export function canViewProcessDetail(role) {
  return canViewProcessLedger(role);
}

export const APPROVAL_NODES = ['部门主管审批', 'IT审批', '负责人确认发布'];

export function canApprove(role) {
  return ['approver', 'admin', 'owner'].includes(role);
}

export function canSubmitForApproval(role) {
  return canCreateSurvey(role);
}

export function createApprovalTicket(process, actor, changeNote = '') {
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  return {
    id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    processId: process.id,
    processName: process.name,
    department: process.department || '',
    ownerId: process.ownerId || '',
    submitter: actor,
    submitTime: now,
    changeNote: String(changeNote || '').trim(),
    status: '审批中',
    currentNodeIndex: 0,
    nodes: APPROVAL_NODES.map((name, i) => ({ name, status: i === 0 ? '待审批' : '未开始', approver: '', time: '', comment: '' })),
    history: [{ action: '提交审批', actor, time: now, comment: String(changeNote || '').trim() || '提交审批' }],
  };
}

export function applyApprovalAction(ticket, action, actor, comment = '') {
  if (!ticket || ticket.status !== '审批中') return { ok: false, error: '审批单当前不可处理' };
  const idx = ticket.currentNodeIndex ?? 0;
  const node = (ticket.nodes || [])[idx];
  if (!node || node.status !== '待审批') return { ok: false, error: '当前无待审批节点' };
  if (action === '驳回' && !String(comment).trim()) return { ok: false, error: '驳回必须填写意见' };
  if (action !== '通过' && action !== '驳回') return { ok: false, error: '非法操作' };
  const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const next = JSON.parse(JSON.stringify(ticket));
  const cur = next.nodes[idx];
  cur.status = action === '通过' ? '已通过' : '已驳回';
  cur.approver = actor;
  cur.time = now;
  cur.comment = String(comment || '').trim() || (action === '通过' ? '同意' : '');
  next.history = Array.isArray(next.history) ? next.history : [];
  next.history.push({ action, actor, time: now, comment: cur.comment });
  if (action === '驳回') {
    next.status = '已驳回';
    next.currentNodeIndex = idx;
  } else if (idx >= next.nodes.length - 1) {
    next.status = '已通过';
    next.currentNodeIndex = idx;
  } else {
    next.currentNodeIndex = idx + 1;
    next.nodes[next.currentNodeIndex].status = '待审批';
    next.status = '审批中';
  }
  return { ok: true, ticket: next };
}

export function approvalBuckets(tickets, role, userName) {
  const list = (tickets || []).slice().sort((a, b) => String(b.submitTime || '').localeCompare(String(a.submitTime || '')));
  const pending = list.filter((t) => t.status === '审批中' && canApprove(role));
  const mine = list.filter((t) => t.submitter === userName);
  const handled = list.filter((t) => (t.nodes || []).some((n) => n.approver === userName && ['已通过', '已驳回'].includes(n.status)));
  return { pending, mine, handled, all: list };
}

export function canPublish(role) {
  return ['owner', 'admin'].includes(role);
}

export function ensureVersionRecords(process) {
  if (!Array.isArray(process.versions)) process.versions = [];
  if (process.versions.length === 0 && process.currentVersion) {
    const inferredStatus = process.status === '历史归档' ? '历史归档' : '已生效';
    process.versions.push({
      id: `ver-${process.id}-${process.currentVersion}`,
      version: process.currentVersion,
      status: inferredStatus,
      publishedAt: process.updatedAt || '',
      publisher: process.ownerId || '',
      changeNote: process.changeNote || process.goal || '初始版本',
      approvalId: process.latestApprovalId || '',
      snapshot: { nodes: JSON.parse(JSON.stringify(process.nodes || [])), goal: process.goal || '', painPoints: process.painPoints || '' },
    });
  }
  return process.versions;
}

export function publishProcess(process, ticket, actor, publishTime) {
  if (!process) return { ok: false, error: '流程不存在' };
  if (!ticket || ticket.status !== '已通过' || ticket.processId !== process.id) return { ok: false, error: '审批全部通过后才可发布生效' };
  if (!canTransitionStatus(process.status === '审批中' ? '审批中' : process.status, '已生效')) {
    // allow publish from approved-pending state represented as 审批中 ticket-approved
  }
  const versions = ensureVersionRecords(process);
  // archive current effective
  versions.forEach((v) => { if (v.status === '已生效') v.status = '历史归档'; });
  const base = process.currentVersion || 'v0.0';
  const next = nextVersion(base, '已生效'); // bump major
  const rec = {
    id: `ver-${process.id}-${Date.now()}`,
    version: next,
    status: '已生效',
    publishedAt: publishTime || new Date().toISOString().slice(0, 16).replace('T', ' '),
    publisher: actor,
    changeNote: ticket.changeNote || '',
    approvalId: ticket.id,
    snapshot: { nodes: JSON.parse(JSON.stringify(process.nodes || [])), goal: process.goal || '', painPoints: process.painPoints || '' },
  };
  versions.push(rec);
  process.versions = versions;
  process.currentVersion = next;
  process.status = '已生效';
  process.updatedAt = rec.publishedAt;
  process.latestApprovalId = ticket.id;
  return { ok: true, process, version: rec };
}


export function todayIso() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function emptyNode() {
  return { id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, name: '', role: '', input: '', output: '', sla: '', system: '' };
}

export function emptySurvey(defaults = {}) {
  return {
    id: defaults.id || '',
    department: defaults.department || '',
    positionId: defaults.positionId || '',
    name: defaults.name || '',
    ownerId: defaults.ownerId || '',
    surveyor: defaults.surveyor || '',
    surveyDate: defaults.surveyDate || todayIso(),
    goal: defaults.goal || '',
    painPoints: defaults.painPoints || '',
    status: defaults.status || '草稿',
    nodes: (defaults.nodes && defaults.nodes.length ? defaults.nodes : [emptyNode()]).map((n, i) => ({ ...emptyNode(), ...n, id: n.id || `node-${i + 1}` })),
  };
}

export function validateSurvey(form, catalogs = {}, processes = []) {
  const errors = {};
  const name = String(form.name || '').trim();
  const goal = String(form.goal || '').trim();
  const pain = String(form.painPoints || '').trim();
  if (!form.department) errors.department = '请选择部门';
  if (!form.positionId) errors.positionId = '请选择岗位';
  if (name.length < 2 || name.length > 50) errors.name = '流程名称需 2-50 字';
  if (!form.ownerId) errors.ownerId = '请选择流程负责人';
  if (!String(form.surveyor || '').trim()) errors.surveyor = '请填写调研人（IT 调研员）';
  else if (String(form.surveyor).trim().length > 30) errors.surveyor = '调研人长度不超过 30 字';
  if (!form.surveyDate) errors.surveyDate = '请选择调研日期';
  else {
    const max = addDays(todayIso(), 30);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(form.surveyDate)) errors.surveyDate = '日期格式应为 YYYY-MM-DD';
    else if (form.surveyDate > max) errors.surveyDate = '调研日期不得晚于当天+30天';
  }
  if (goal.length < 10 || goal.length > 500) errors.goal = '流程目标需 10-500 字';
  if (pain.length > 1000) errors.painPoints = '调研备注/痛点不超过 1000 字';

  const dept = (catalogs.departments || []).find((d) => d.name === form.department);
  if (form.department && !dept) errors.department = '部门不存在';
  const position = (catalogs.positions || []).find((p) => p.id === form.positionId);
  if (form.positionId && !position) errors.positionId = '岗位不存在';
  else if (position && form.department && position.department !== form.department) errors.positionId = '岗位不属于所选部门';
  const owner = (catalogs.owners || []).find((o) => o.id === form.ownerId);
  if (form.ownerId && !owner) errors.ownerId = '流程负责人不存在';

  const duplicate = (processes || []).some((p) => p.id !== form.id && normalizeText(p.department) === normalizeText(form.department) && p.positionId === form.positionId && normalizeText(p.name) === normalizeText(name));
  if (!errors.name && !errors.department && !errors.positionId && duplicate) errors.name = '同部门+岗位下流程名称已存在';

  const nodeErrors = (form.nodes || []).map((node) => {
    const e = {};
    const nn = String(node.name || '').trim();
    const nr = String(node.role || '').trim();
    const ni = String(node.input || '').trim();
    const no = String(node.output || '').trim();
    const ns = String(node.sla || '').trim();
    const nt = String(node.system || '').trim();
    if (nn && (nn.length < 2 || nn.length > 40)) e.name = '节点名称需 2-40 字';
    if (nr && nr.length > 30) e.role = '负责角色不超过 30 字';
    if (ni.length > 100) e.input = '输入不超过 100 字';
    if (no && (no.length < 2 || no.length > 100)) e.output = '输出物需 2-100 字';
    if (ns && (ns.length < 1 || ns.length > 30)) e.sla = 'SLA/耗时不超过 30 字';
    if (nt.length > 100) e.system = '系统/工具不超过 100 字';
    return e;
  });

  const names = (form.nodes || []).map((n) => normalizeText(n.name)).filter(Boolean);
  names.forEach((n, idx) => {
    if (names.indexOf(n) !== idx) nodeErrors[idx].name = nodeErrors[idx].name || '同流程内节点名称不重复';
  });

  const validNodes = (form.nodes || []).filter((n) => String(n.name||'').trim() && String(n.role||'').trim() && String(n.output||'').trim() && String(n.sla||'').trim());
  return { errors, nodeErrors, validNodeCount: validNodes.length };
}

export function canSubmitSurvey(form, catalogs = {}, processes = []) {
  const result = validateSurvey(form, catalogs, processes);
  const missing = [];
  if (result.errors.department) missing.push('部门');
  if (result.errors.positionId) missing.push('岗位');
  if (result.errors.name) missing.push('流程名称');
  if (result.errors.ownerId) missing.push('流程负责人');
  if (result.errors.surveyor) missing.push('调研人（IT 调研员）');
  if (result.errors.surveyDate) missing.push('调研日期');
  if (result.errors.goal) missing.push('流程目标');
  if (result.validNodeCount < 1) missing.push('至少 1 个有效节点（节点名称/负责角色/输出物/SLA/耗时）');
  const nodeErrorIndex = (result.nodeErrors || []).findIndex((e) => Object.keys(e).length > 0);
  const firstErrorField = Object.keys(result.errors)[0] || (nodeErrorIndex >= 0 ? `node-${nodeErrorIndex}` : null);
  return { ...result, ok: Object.keys(result.errors).length === 0 && result.validNodeCount >= 1 && nodeErrorIndex < 0, missing, firstErrorField };
}

export function surveyToProcess(form, existing = null) {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const nodes = (form.nodes || []).map((n) => ({
    name: String(n.name||'').trim(),
    role: String(n.role||'').trim(),
    input: String(n.input||'').trim(),
    output: String(n.output||'').trim(),
    sla: String(n.sla||'').trim(),
    system: String(n.system||'').trim(),
  }));
  return {
    ...(existing || {}),
    id: form.id || existing?.id || `proc-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
    name: String(form.name||'').trim(),
    department: form.department,
    positionId: form.positionId,
    ownerId: form.ownerId,
    surveyor: String(form.surveyor||'').trim(),
    surveyDate: form.surveyDate,
    goal: String(form.goal||'').trim(),
    painPoints: String(form.painPoints||'').trim(),
    status: form.status || '草稿',
    currentVersion: existing?.currentVersion || 'v0.1',
    nodeCount: nodes.filter((n) => n.name || n.role || n.output || n.sla).length,
    suggestionCount: existing?.suggestionCount ?? 0,
    updatedAt: stamp,
    nodes,
  };
}

export function normalizeText(value) {
  return String(value ?? '').trim().toLocaleLowerCase('zh-CN');
}

export function isValidVersion(value) {
  return /^v\d+\.\d+$/.test(String(value ?? ''));
}

export function toProcessView(process, catalogs) {
  const positions = new Map((catalogs.positions || []).map((item) => [item.id, item]));
  const owners = new Map((catalogs.owners || []).map((item) => [item.id, item]));
  const position = positions.get(process.positionId);
  const owner = owners.get(process.ownerId);
  return {
    ...process,
    positionName: position?.name || '未分配岗位',
    ownerName: owner?.name || '未分配负责人',
    suggestionCount: process.suggestionCount ?? 0,
  };
}

export function filterProcesses(processes, filters = {}, catalogs = {}) {
  const keyword = normalizeText(filters.keyword);
  return processes
    .map((process) => toProcessView(process, catalogs))
    .filter((process) => {
      if (filters.department && process.department !== filters.department) return false;
      if (filters.positionId && process.positionId !== filters.positionId) return false;
      if (filters.ownerId && process.ownerId !== filters.ownerId) return false;
      if (filters.status && process.status !== filters.status) return false;
      if (filters.versionFilter === 'hasSuggestion' && !(process.suggestionCount > 0)) return false;
      if (filters.versionFilter === 'pendingRelease' && process.status !== '审批中') return false;
      if (keyword) {
        const haystack = normalizeText(`${process.name} ${process.positionName} ${process.ownerName}`);
        if (!haystack.includes(keyword)) return false;
      }
      return true;
    })
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export function computeDashboard(processes, catalogs = {}) {
  const views = (processes || []).map((process) => toProcessView(process, catalogs));
  const total = views.length;
  const effective = views.filter((item) => item.status === '已生效').length;
  const pending = views.filter((item) => item.status === '审批中').length;
  const surveyed = views.filter((item) => !['草稿', '补充中'].includes(item.status)).length;
  const positions = catalogs.positions || [];
  const departments = catalogs.departments || [];
  const departmentRows = departments.map((department) => {
    const deptPositions = positions.filter((item) => item.department === department.name);
    const deptProcesses = views.filter((item) => item.department === department.name);
    const deptSurveyed = deptProcesses.filter((item) => !['草稿', '补充中'].includes(item.status)).length;
    const deptEffective = deptProcesses.filter((item) => item.status === '已生效').length;
    const progress = deptPositions.length ? Math.round((deptSurveyed / deptPositions.length) * 100) : 0;
    let state = '需跟进';
    if (progress >= 100) state = '已完成';
    else if (progress >= 70) state = '进行中';
    return { name: department.name, positionCount: deptPositions.length, surveyed: deptSurveyed, effective: deptEffective, progress, state };
  });
  return {
    managed: total,
    completionRate: total ? Math.round((surveyed / total) * 100) : 0,
    pending,
    effective,
    departmentRows,
  };
}

export function computeDashboardTodos({ approvals = [], processes = [], role = '', userName = '' } = {}) {
  const todos = [];
  const canHandleApproval = canApprove(role);
  (approvals || []).forEach((ticket) => {
    if (ticket?.status === '审批中' && canHandleApproval) {
      const cur = ticket.nodes?.[ticket.currentNodeIndex] || ticket.nodes?.find((n) => n.status === '待审批');
      todos.push({
        id: `approval:${ticket.id}`,
        type: 'approval',
        title: `审批：${ticket.processName || '未命名流程'}`,
        meta: `${ticket.department || '未分部门'} / ${cur?.name || '待审批'}`,
        status: ticket.status,
        time: ticket.submitTime || '',
        route: '#/approvals',
        processId: ticket.processId || '',
      });
    }
    if (ticket?.status === '已驳回' && ticket.submitter && ticket.submitter === userName) {
      todos.push({
        id: `rework:${ticket.id}`,
        type: 'rework',
        title: `补充/重提：${ticket.processName || '未命名流程'}`,
        meta: `${ticket.department || '未分部门'} / 被驳回待处理`,
        status: ticket.status,
        time: (ticket.history || []).slice(-1)[0]?.time || ticket.submitTime || '',
        route: ticket.processId ? `#/processes/${encodeURIComponent(ticket.processId)}` : '#/approvals',
        processId: ticket.processId || '',
      });
    }
  });

  (processes || []).forEach((process) => {
    if (process?.status === '补充中') {
      todos.push({
        id: `survey:${process.id}`,
        type: 'survey',
        title: `补充调研：${process.name || '未命名流程'}`,
        meta: `${process.department || '未分部门'} / ${process.updatedAt || ''}`,
        status: process.status,
        time: process.updatedAt || '',
        route: `#/processes/${encodeURIComponent(process.id)}`,
        processId: process.id,
      });
    }
  });

  return todos
    .filter((item) => canViewProcessLedger(role) || item.type === 'approval')
    .sort((a, b) => String(b.time || '').localeCompare(String(a.time || '')));
}

export function validateMasterEntry(type, entry, catalogs = {}) {
  const name = String(entry?.name ?? '').trim();
  const department = String(entry?.department ?? '').trim();
  if (name.length < 2 || name.length > 30) return '名称长度须为 2-30 字';
  if (type === 'departments') {
    if ((catalogs.departments || []).some((item) => normalizeText(item.name) === normalizeText(name))) return '部门已存在';
    return null;
  }
  if (!department) return '请选择所属部门';
  if (!(catalogs.departments || []).some((item) => item.name === department)) return '所属部门不存在';
  const scope = (catalogs[type] || []).filter((item) => item.department === department);
  if (scope.some((item) => normalizeText(item.name) === normalizeText(name))) return '该部门下名称已存在';
  return null;
}

export function isMasterEntryReferenced(type, id, processes = []) {
  if (type === 'positions') return processes.some((item) => item.positionId === id);
  if (type === 'owners') return processes.some((item) => item.ownerId === id);
  if (type === 'departments') return processes.some((item) => item.department === id);
  return false;
}

export function statusClass(status) {
  return STATUS_BADGE[status] || 'gray';
}

export function nextVersion(version, status = '已生效') {
  if (!isValidVersion(version)) return 'v1.0';
  const [major, minor] = version.slice(1).split('.').map(Number);
  return status === '草稿' ? `v${major}.${minor + 1}` : `v${major + 1}.0`;
}
