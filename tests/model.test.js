import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canSubmitSurvey,
  computeDashboardTodos,
  canViewProcessDetail,
  canViewProcessLedger,
  computeDashboard,
  createApprovalTicket,
  applyApprovalAction,
  approvalBuckets,
  canPublish,
  canTransitionStatus,
  emptySurvey,
  ensureVersionRecords,
  filterProcesses,
  isMasterEntryReferenced,
  isValidVersion,
  nextVersion,
  publishProcess,
  surveyToProcess,
  validateMasterEntry,
  validateSurvey,
} from '../src/model.js';

const catalogs = {
  departments: [{ id: 'dep-sales', name: '销售部' }, { id: 'dep-fin', name: '财务部' }],
  positions: [
    { id: 'pos-sales', name: '销售专员', department: '销售部' },
    { id: 'pos-fin', name: '出纳', department: '财务部' },
  ],
  owners: [{ id: 'own-li', name: '李倩', department: '销售部' }],
};

const processes = [
  { id: 'p1', name: '线索跟进流程', department: '销售部', positionId: 'pos-sales', ownerId: 'own-li', currentVersion: 'v2.0', status: '已生效', nodeCount: 6, suggestionCount: 2, updatedAt: '2026-12-15 16:30' },
  { id: 'p2', name: '费用报销流程', department: '财务部', positionId: 'pos-fin', ownerId: 'own-li', currentVersion: 'v1.3', status: '审批中', nodeCount: 6, suggestionCount: 0, updatedAt: '2026-12-16 11:05' },
  { id: 'p3', name: '合同归档流程', department: '销售部', positionId: 'pos-sales', ownerId: 'own-li', currentVersion: 'v0.1', status: '草稿', nodeCount: 1, suggestionCount: 0, updatedAt: '2026-12-17 09:10' },
];

test('筛选条件可组合且按最近更新排序', () => {
  const rows = filterProcesses(processes, { department: '销售部', status: '已生效' }, catalogs);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 'p1');
  assert.equal(rows[0].positionName, '销售专员');
  assert.equal(rows[0].ownerName, '李倩');
});

test('关键词匹配流程名称/岗位/负责人，无结果显示空', () => {
  assert.equal(filterProcesses(processes, { keyword: '报销' }, catalogs).length, 1);
  assert.equal(filterProcesses(processes, { keyword: '销售专员' }, catalogs).length, 2);
  assert.equal(filterProcesses(processes, { keyword: '李倩', status: '草稿' }, catalogs).length, 1);
  assert.equal(filterProcesses(processes, { keyword: '不存在' }, catalogs).length, 0);
});

test('版本相关筛选口径', () => {
  assert.deepEqual(filterProcesses(processes, { versionFilter: 'hasSuggestion' }, catalogs).map((p) => p.id), ['p1']);
  assert.deepEqual(filterProcesses(processes, { versionFilter: 'pendingRelease' }, catalogs).map((p) => p.id), ['p2']);
});

test('看板指标与台账同源', () => {
  const metrics = computeDashboard(processes, catalogs);
  assert.equal(metrics.managed, 3);
  assert.equal(metrics.pending, 1);
  assert.equal(metrics.effective, 1);
  assert.equal(metrics.completionRate, 67);
  const sales = metrics.departmentRows.find((row) => row.name === '销售部');
  assert.equal(sales.positionCount, 1);
  assert.equal(sales.surveyed, 1);
  assert.equal(sales.effective, 1);
  const finance = metrics.departmentRows.find((row) => row.name === '财务部');
  assert.equal(finance.surveyed, 1);
});

test('基础数据校验：长度、重复、部门归属', () => {
  assert.equal(validateMasterEntry('departments', { name: '销售部' }, catalogs), '部门已存在');
  assert.equal(validateMasterEntry('positions', { name: '销售主管', department: '销售部' }, catalogs), null);
  assert.equal(validateMasterEntry('positions', { name: '销售主管', department: '不存在' }, catalogs), '所属部门不存在');
  assert.equal(validateMasterEntry('owners', { name: '李倩', department: '销售部' }, catalogs), '该部门下名称已存在');
  assert.equal(validateMasterEntry('owners', { name: '王', department: '销售部' }, catalogs), '名称长度须为 2-30 字');
});

test('被引用的基础数据不可删除', () => {
  assert.equal(isMasterEntryReferenced('positions', 'pos-sales', processes), true);
  assert.equal(isMasterEntryReferenced('owners', 'own-none', processes), false);
  assert.equal(isMasterEntryReferenced('departments', '销售部', processes), true);
});

test('版本号格式与递增', () => {
  assert.equal(isValidVersion('v2.0'), true);
  assert.equal(isValidVersion('2.0'), false);
  assert.equal(nextVersion('v2.0'), 'v3.0');
  assert.equal(nextVersion('v0.1', '草稿'), 'v0.2');
});

const p0Catalogs = {
  departments: [{ name: '市场部' }],
  positions: [{ id: 'pos-mkt-ops', department: '市场部', name: '市场运营专员' }],
  owners: [{ id: 'owner-li', department: '市场部', name: '李敏' }],
};

test('FR-P0-02 save draft validation allows partial draft but submit requires required fields and valid node', () => {
  const draft = emptySurvey({ department: '市场部', positionId: 'pos-mkt-ops', name: '线索跟进流程', ownerId: 'owner-li', surveyor: 'Mika', surveyDate: '2026-03-20', goal: '规范线索跟进动作与回传时效', painPoints: '', nodes: [{ name: '', role: '', input: '', output: '', sla: '', system: '' }] });
  const draftCheck = validateSurvey(draft, p0Catalogs, []);
  assert.equal(draftCheck.validNodeCount, 0);
  const submit = canSubmitSurvey(draft, p0Catalogs, []);
  assert.equal(submit.ok, false);
  assert.ok(submit.missing.includes('至少 1 个有效节点（节点名称/负责角色/输出物/SLA/耗时）'));
});

test('FR-P0-02 submit passes when required fields and one valid node exist', () => {
  const form = emptySurvey({ department: '市场部', positionId: 'pos-mkt-ops', name: '线索跟进流程', ownerId: 'owner-li', surveyor: 'Mika', surveyDate: '2026-03-20', goal: '规范线索跟进动作与回传时效', nodes: [{ name: '接收线索', role: '市场运营专员', input: '表单', output: '线索记录', sla: '4h', system: 'CRM' }] });
  const submit = canSubmitSurvey(form, p0Catalogs, []);
  assert.equal(submit.ok, true);
  assert.deepEqual(submit.missing, []);
});

test('FR-P0-02 duplicate process name in same department+position is blocked', () => {
  const form = emptySurvey({ department: '市场部', positionId: 'pos-mkt-ops', name: '线索跟进流程', ownerId: 'owner-li', surveyor: 'Mika', surveyDate: '2026-03-20', goal: '规范线索跟进动作与回传时效', nodes: [{ name: '接收线索', role: '市场运营专员', input: '', output: '线索记录', sla: '4h', system: '' }] });
  const result = validateSurvey(form, p0Catalogs, [{ id: 'p1', department: '市场部', positionId: 'pos-mkt-ops', name: '线索跟进流程' }]);
  assert.equal(result.errors.name, '同部门+岗位下流程名称已存在');
});

test('FR-P0-02 surveyToProcess keeps traceability fields and node count', () => {
  const form = emptySurvey({ id: '', department: '市场部', positionId: 'pos-mkt-ops', name: '线索跟进流程', ownerId: 'owner-li', surveyor: 'Mika', surveyDate: '2026-03-20', goal: '规范线索跟进动作与回传时效', painPoints: '线索分配慢', status: '草稿', nodes: [{ name: '接收线索', role: '市场运营专员', input: '表单', output: '线索记录', sla: '4h', system: 'CRM' }] });
  const record = surveyToProcess(form, null);
  assert.equal(record.surveyor, 'Mika');
  assert.equal(record.surveyDate, '2026-03-20');
  assert.equal(record.positionId, 'pos-mkt-ops');
  assert.equal(record.nodeCount, 1);
  assert.equal(record.nodes[0].name, '接收线索');
});

test('FR-P0-03 detail view permission: known roles can view, unknown role denied', () => {
  assert.equal(canViewProcessLedger('it'), true);
  assert.equal(canViewProcessLedger('viewer'), true);
  assert.equal(canViewProcessDetail('admin'), true);
  assert.equal(canViewProcessDetail('guest'), false);
  assert.equal(canViewProcessDetail(''), false);
});

test('FR-P0-04 approval ticket chain, reject requires comment, no duplicate after handled', () => {
  const process = { id: 'p1', name: '流程A', department: '财务部', ownerId: 'o1' };
  const t = createApprovalTicket(process, 'Mika', '补充节点');
  assert.equal(t.status, '审批中');
  assert.equal(t.nodes.length, 3);
  assert.equal(t.nodes[0].status, '待审批');
  assert.equal(t.submitter, 'Mika');
  const bad = applyApprovalAction(t, '驳回', '审批人', '');
  assert.equal(bad.ok, false);
  const ok = applyApprovalAction(t, '通过', '审批人A', '同意');
  assert.equal(ok.ok, true);
  assert.equal(ok.ticket.currentNodeIndex, 1);
  const dup = applyApprovalAction(ok.ticket, '通过', '审批人A', '重复');
  assert.equal(dup.ok, true);
  const rej = applyApprovalAction(dup.ticket, '驳回', '审批人B', '信息缺失');
  assert.equal(rej.ok, true);
  assert.equal(rej.ticket.status, '已驳回');
  const after = applyApprovalAction(rej.ticket, '通过', '审批人C', 'x');
  assert.equal(after.ok, false);
  const buckets = approvalBuckets([rej.ticket, { ...t, submitter:'其他人', status:'审批中' }], 'approver', 'Mika');
  assert.equal(buckets.pending.length, 1);
  assert.equal(buckets.mine.length, 1);
});

test('FR-P0-05 状态机非法流转被拒绝', () => {
  assert.equal(canTransitionStatus('草稿', '审批中'), true);
  assert.equal(canTransitionStatus('审批中', '已生效'), true);
  assert.equal(canTransitionStatus('已驳回', '草稿'), true);
  assert.equal(canTransitionStatus('草稿', '已生效'), false);
  assert.equal(canTransitionStatus('历史归档', '已生效'), false);
});

test('FR-P0-05 审批通过后发布生成版本并归档旧生效版本', () => {
  const process = { id: 'p1', name: '线索跟进流程', status: '已生效', currentVersion: 'v2.0', ownerId: 'own-li', goal: 'g', painPoints: 'p', nodes: [{ name: 'n1' }], updatedAt: '2026-12-15 16:30' };
  ensureVersionRecords(process);
  const ticket = { id: 'ap-1', processId: 'p1', status: '已通过', changeNote: '补充节点', submitter: 'Mika' };
  assert.equal(canPublish('owner'), true);
  assert.equal(canPublish('viewer'), false);
  const res = publishProcess(process, ticket, '负责人', '2026-12-22 10:00');
  assert.equal(res.ok, true);
  assert.equal(process.status, '已生效');
  assert.equal(process.currentVersion, 'v3.0');
  const versions = process.versions;
  assert.equal(versions.filter(v => v.status === '已生效').length, 1);
  assert.equal(versions.some(v => v.version === 'v2.0' && v.status === '历史归档'), true);
  const latest = versions.find(v => v.status === '已生效');
  assert.equal(latest.changeNote, '补充节点');
  assert.equal(latest.approvalId, 'ap-1');
  assert.equal(latest.publisher, '负责人');
  assert.equal(latest.publishedAt, '2026-12-22 10:00');
});

test('FR-P0-05 未通过审批不可发布且记录不可覆盖', () => {
  const process = { id: 'p2', name: '费用报销', status: '审批中', currentVersion: 'v1.0', nodes: [] };
  ensureVersionRecords(process);
  const bad = publishProcess(process, { id: 'ap-x', processId: 'p2', status: '审批中' }, '负责人', '2026-12-22 10:00');
  assert.equal(bad.ok, false);
  const before = JSON.stringify(process.versions);
  const bad2 = publishProcess(process, { id: 'ap-y', processId: 'p1', status: '已通过' }, '负责人', '2026-12-22 10:00');
  assert.equal(bad2.ok, false);
  assert.equal(JSON.stringify(process.versions), before);
});


test('FR-P0-06 dashboard todos include pending approvals for approver and rejected mine for submitter', () => {
  const approvals = [
    { id: 'a1', processId: 'p2', processName: '费用报销流程', department: '财务部', submitter: 'Mika', submitTime: '2026-12-16 11:05', status: '审批中', currentNodeIndex: 0, nodes: [{name:'部门主管审批',status:'待审批'}] },
    { id: 'a2', processId: 'p1', processName: '线索跟进流程', department: '销售部', submitter: 'Mika', submitTime: '2026-12-16 10:00', status: '已驳回', history:[{time:'2026-12-16 10:30'}], nodes: [] },
    { id: 'a3', processId: 'p3', processName: '其他', department: '销售部', submitter: 'Other', submitTime: '2026-12-16 09:00', status: '已驳回', history:[{time:'2026-12-16 09:30'}], nodes: [] },
  ];
  const processes = [{ id:'p9', name:'补充流程', department:'研发部', status:'补充中', updatedAt:'2026-12-17 09:00' }];
  const approverTodos = computeDashboardTodos({ approvals, processes, role: 'approver', userName: 'Boss' });
  assert.ok(approverTodos.some(t => t.type === 'approval' && t.processId === 'p2'));
  assert.ok(approverTodos.some(t => t.type === 'survey' && t.processId === 'p9'));
  assert.ok(!approverTodos.some(t => t.type === 'rework'));

  const submitterTodos = computeDashboardTodos({ approvals, processes, role: 'it', userName: 'Mika' });
  assert.ok(submitterTodos.some(t => t.type === 'rework' && t.processId === 'p1'));
  assert.ok(!submitterTodos.some(t => t.type === 'rework' && t.processId === 'p3'));
});

test('FR-P0-06 dashboard empty-state source remains consistent (no data => zero metrics/todos)', () => {
  const metrics = computeDashboard([], { departments: [], positions: [] });
  assert.equal(metrics.managed, 0);
  assert.equal(metrics.completionRate, 0);
  assert.equal(metrics.pending, 0);
  assert.equal(metrics.effective, 0);
  assert.deepEqual(metrics.departmentRows, []);
  const todos = computeDashboardTodos({ approvals: [], processes: [], role: 'admin', userName: 'Admin' });
  assert.deepEqual(todos, []);
});
