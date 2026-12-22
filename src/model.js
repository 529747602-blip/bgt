export const STATUSES = ['草稿', '审批中', '已生效', '历史归档', '已驳回', '补充中'];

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

export function canSubmitForApproval(role) {
  return role === 'it' || role === 'owner' || role === 'admin';
}

export function canApprove(role) {
  return role === 'approver' || role === 'owner' || role === 'admin';
}

export function formatStamp(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function approvalChainLabels(chain = DEFAULT_APPROVAL_CHAIN) {
  return chain.map((n) => n.label).join('→');
}

export function makeApprovalId() {
  return `ap-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function makeApprovalRecord({ process, submitter, changeNote, chain = DEFAULT_APPROVAL_CHAIN, now = new Date() }) {
  const stamp = formatStamp(now);
  return {
    id: makeApprovalId(),
    processId: process.id,
    processName: process.name,
    submitter,
    submittedAt: stamp,
    changeNote: String(changeNote || '').trim(),
    chain: chain.map((n) => ({ ...n })),
    currentIndex: 0,
    status: '待审批',
    conclusion: '',
    records: [],
    createdAt: stamp,
    updatedAt: stamp,
  };
}

export function currentApprovalNode(approval) {
  if (!approval || approval.status !== '待审批') return null;
  return approval.chain?.[approval.currentIndex] || null;
}

export function canActOnApproval(approval, role) {
  if (!canApprove(role)) return false;
  if (!approval || approval.status !== '待审批') return false;
  const node = currentApprovalNode(approval);
  if (!node) return false;
  if (role === 'admin') return true;
  if (role === 'approver') return node.key === 'dept_manager' || node.key === 'it_approval';
  if (role === 'owner') return node.key === 'owner_confirm';
  return false;
}

export function applyApprovalAction(approval, { action, approverRole, approverName, comment, now = new Date() }) {
  if (!approval || approval.status !== '待审批') return { ok: false, error: '审批单当前不可处理' };
  if (!canActOnApproval(approval, approverRole)) return { ok: false, error: '无权限处理该审批节点' };
  const text = String(comment || '').trim();
  if (action === 'reject' && !text) return { ok: false, error: '驳回必须填写意见' };
  if (action !== 'approve' && action !== 'reject') return { ok: false, error: '无效审批动作' };
  const node = currentApprovalNode(approval);
  const stamp = formatStamp(now);
  const record = {
    nodeKey: node.key,
    nodeLabel: node.label,
    action: action === 'approve' ? '通过' : '驳回',
    approverName: String(approverName || roleLabel(approverRole)).trim(),
    approverRole,
    comment: text,
    time: stamp,
  };
  const next = { ...approval, records: [...(approval.records || []), record], updatedAt: stamp };
  if (action === 'reject') {
    next.status = '已驳回';
    next.currentIndex = approval.currentIndex;
    next.conclusion = '驳回';
    next.concludedAt = stamp;
  } else {
    const nextIndex = approval.currentIndex + 1;
    if (nextIndex >= (approval.chain || []).length) {
      next.status = '已通过';
      next.currentIndex = approval.currentIndex;
      next.conclusion = '通过';
      next.concludedAt = stamp;
    } else {
      next.status = '待审批';
      next.currentIndex = nextIndex;
      next.conclusion = '';
    }
  }
  return { ok: true, approval: next, record };
}

export function latestPendingApproval(approvals = [], processId) {
  return (approvals || []).filter((a) => a.processId === processId && a.status === '待审批')
    .sort((a, b) => String(b.updatedAt || b.submittedAt).localeCompare(String(a.updatedAt || a.submittedAt)))[0] || null;
}

export function approvalsForView(approvals = [], view = 'pending', role = null) {
  const list = [...(approvals || [])].sort((a, b) => String(b.updatedAt || b.submittedAt).localeCompare(String(a.updatedAt || a.submittedAt)));
  if (view === 'mine') return list.filter((a) => a.status === '待审批' || a.status === '已驳回' || a.status === '已通过');
  if (view === 'handled') return list.filter((a) => a.status === '已通过' || a.status === '已驳回');
  const pending = list.filter((a) => a.status === '待审批');
  if (!role) return pending;
  return pending.filter((a) => canActOnApproval(a, role));
}

export function markProcessRejected(process, rejection) {
  return { ...process, status: '已驳回', rejection: { reason: rejection.comment, by: rejection.approverName, time: rejection.time, approvalId: rejection.approvalId } };
}

export function markProcessApprovalPending(process) {
  const next = { ...process, status: '审批中' };
  delete next.rejection;
  return next;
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

export function surveyToProcess(form, existing = null, now = new Date()) {
  const stamp = formatStamp(now);
  const nodes = (form.nodes || []).map((n) => ({
    name: String(n.name||'').trim(),
    role: String(n.role||'').trim(),
    input: String(n.input||'').trim(),
    output: String(n.output||'').trim(),
    sla: String(n.sla||'').trim(),
    system: String(n.system||'').trim(),
  }));
  const next = {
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
  if (next.status !== '已驳回') delete next.rejection;
  return next;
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

export function computeDashboard(processes, catalogs = {}, approvals = []) {
  const views = (processes || []).map((process) => toProcessView(process, catalogs));
  const total = views.length;
  const effective = views.filter((item) => item.status === '已生效').length;
  const pendingFromApprovals = (approvals || []).filter((a) => a.status === '待审批').length;
  const pending = approvals && approvals.length ? pendingFromApprovals : views.filter((item) => item.status === '审批中').length;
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
