export const STATUSES = ['草稿', '审批中', '已生效', '历史归档', '已驳回', '补充中'];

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
