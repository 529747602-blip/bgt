const STORAGE_KEY = 'bgt.ledger.state.v1';
const FILTER_KEY = 'bgt.ledger.filters.v1';

function seedState() {
  const departments = [
    { id: 'dep-sales', name: '销售部' },
    { id: 'dep-hr', name: '人力资源部' },
    { id: 'dep-fin', name: '财务部' },
    { id: 'dep-cs', name: '客服部' },
    { id: 'dep-rd', name: '研发部' },
    { id: 'dep-admin', name: '行政部' },
  ];
  const positions = [
    { id: 'pos-sales', name: '销售专员', department: '销售部' },
    { id: 'pos-hr', name: 'HRBP', department: '人力资源部' },
    { id: 'pos-fin', name: '出纳', department: '财务部' },
    { id: 'pos-cs', name: '客服专员', department: '客服部' },
    { id: 'pos-rd', name: '产品经理', department: '研发部' },
    { id: 'pos-admin', name: '行政专员', department: '行政部' },
  ];
  const owners = [
    { id: 'own-liqian', name: '李倩', department: '销售部' },
    { id: 'own-zhounan', name: '周楠', department: '人力资源部' },
    { id: 'own-zhaomin', name: '赵敏', department: '财务部' },
    { id: 'own-wangmin', name: '王敏', department: '客服部' },
    { id: 'own-sunhao', name: '孙浩', department: '研发部' },
    { id: 'own-helei', name: '何蕾', department: '行政部' },
  ];
  const node = (name, role, input, output, sla, system) => ({ name, role, input, output, sla, system });
  const processes = [
    {
      id: 'proc-lead', name: '线索跟进流程', department: '销售部', positionId: 'pos-sales', ownerId: 'own-liqian',
      currentVersion: 'v2.0', status: '已生效', nodeCount: 2, suggestionCount: 2, updatedAt: '2026-12-15 16:30',
      nodes: [node('接收线索', '销售专员', '市场线索', '客户档案', '4h', 'CRM'), node('首次沟通', '销售专员', '客户档案', '跟进记录', '1d', 'CRM')],
    },
    {
      id: 'proc-lead-old', name: '线索跟进流程', department: '销售部', positionId: 'pos-sales', ownerId: 'own-liqian',
      currentVersion: 'v1.1', status: '历史归档', nodeCount: 2, suggestionCount: 0, updatedAt: '2026-12-05 10:00',
      nodes: [node('接收线索', '销售专员', '市场线索', '客户档案', '4h', 'CRM'), node('首次沟通', '销售专员', '客户档案', '跟进记录', '1d', 'CRM')],
    },
    {
      id: 'proc-hr', name: '员工入职流程', department: '人力资源部', positionId: 'pos-hr', ownerId: 'own-zhounan',
      currentVersion: 'v1.1', status: '已生效', nodeCount: 2, suggestionCount: 0, updatedAt: '2026-12-12 10:00',
      nodes: [node('资料收集', 'HRBP', '候选人资料', '入职档案', '2d', 'HR 系统'), node('账号开通', 'IT', '入职档案', '系统账号', '4h', 'IAM')],
    },
    {
      id: 'proc-expense', name: '费用报销流程', department: '财务部', positionId: 'pos-fin', ownerId: 'own-zhaomin',
      currentVersion: 'v1.3', status: '审批中', nodeCount: 2, suggestionCount: 1, updatedAt: '2026-12-16 11:05',
      nodes: [node('提交报销', '出纳', '发票与单据', '报销单', '30min', 'OA'), node('主管审批', '部门主管', '报销单', '审批结论', '1d', 'OA')],
    },
    {
      id: 'proc-ticket', name: '工单升级流程', department: '客服部', positionId: 'pos-cs', ownerId: 'own-wangmin',
      currentVersion: 'v1.2', status: '审批中', nodeCount: 2, suggestionCount: 3, updatedAt: '2026-12-16 14:20',
      nodes: [node('识别升级', '客服专员', '客户工单', '升级单', '30min', '工单系统'), node('专家处理', '技术支持', '升级单', '处理结论', '4h', '工单系统')],
    },
    {
      id: 'proc-rd', name: '需求评审流程', department: '研发部', positionId: 'pos-rd', ownerId: 'own-sunhao',
      currentVersion: 'v0.9', status: '补充中', nodeCount: 2, suggestionCount: 0, updatedAt: '2026-12-14 09:40',
      nodes: [node('需求预审', '产品经理', '需求草稿', '评审材料', '1d', 'Wiki'), node('评审会议', '评审组', '评审材料', '评审结论', '2h', 'Wiki')],
    },
    {
      id: 'proc-proc', name: '采购申请流程', department: '行政部', positionId: 'pos-admin', ownerId: 'own-helei',
      currentVersion: 'v1.0', status: '已驳回', nodeCount: 2, suggestionCount: 0, updatedAt: '2026-12-13 18:20',
      rejection: { reason: '节点“预算核对”缺少费用阈值与例外说明，请补充后再提审。', by: '审批人-王敏', time: '2026-12-13 18:20', approvalId: 'ap-seed-proc-rejected' },
      nodes: [node('提交申请', '行政专员', '采购需求', '申请单', '30min', 'OA'), node('预算核对', '财务', '申请单', '预算结论', '1d', 'OA')],
    },
    {
      id: 'proc-draft', name: '合同归档流程', department: '行政部', positionId: 'pos-admin', ownerId: 'own-helei',
      currentVersion: 'v0.1', status: '草稿', nodeCount: 1, suggestionCount: 0, updatedAt: '2026-12-17 09:10',
      nodes: [node('归档登记', '行政专员', '合同文本', '归档记录', '1d', '档案系统')],
    },
  ];
  const approvals = [
    {
      id: 'ap-seed-expense',
      processId: 'proc-expense',
      processName: '费用报销流程',
      submitter: 'Mika',
      submittedAt: '2026-12-16 11:05',
      changeNote: '补充票据校验与主管审批节点，明确 SLA。',
      chain: [
        { key: 'dept_manager', label: '部门主管' },
        { key: 'it_approval', label: 'IT审批' },
        { key: 'owner_confirm', label: '负责人确认发布' },
      ],
      currentIndex: 0,
      status: '待审批',
      conclusion: '',
      records: [],
      updatedAt: '2026-12-16 11:05',
    },
    {
      id: 'ap-seed-ticket',
      processId: 'proc-ticket',
      processName: '工单升级流程',
      submitter: 'Mika',
      submittedAt: '2026-12-16 14:20',
      changeNote: '新增专家处理节点并补充升级时效。',
      chain: [
        { key: 'dept_manager', label: '部门主管' },
        { key: 'it_approval', label: 'IT审批' },
        { key: 'owner_confirm', label: '负责人确认发布' },
      ],
      currentIndex: 1,
      status: '待审批',
      conclusion: '',
      records: [
        { nodeKey: 'dept_manager', nodeLabel: '部门主管', action: '通过', approverName: '部门主管-周楠', approverRole: 'approver', comment: '同意进入IT审批', time: '2026-12-16 15:00' },
      ],
      updatedAt: '2026-12-16 15:00',
    },
    {
      id: 'ap-seed-proc-rejected',
      processId: 'proc-proc',
      processName: '采购申请流程',
      submitter: 'Mika',
      submittedAt: '2026-12-13 17:30',
      changeNote: '首次提交采购申请流程。',
      chain: [
        { key: 'dept_manager', label: '部门主管' },
        { key: 'it_approval', label: 'IT审批' },
        { key: 'owner_confirm', label: '负责人确认发布' },
      ],
      currentIndex: 0,
      status: '已驳回',
      conclusion: '驳回',
      concludedAt: '2026-12-13 18:20',
      records: [
        { nodeKey: 'dept_manager', nodeLabel: '部门主管', action: '驳回', approverName: '审批人-王敏', approverRole: 'approver', comment: '节点“预算核对”缺少费用阈值与例外说明，请补充后再提审。', time: '2026-12-13 18:20' },
      ],
      updatedAt: '2026-12-13 18:20',
    },
  ];
  return { departments, positions, owners, processes, approvals };
}

function readJson(key) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function loadState() {
  const stored = readJson(STORAGE_KEY);
  if (stored && Array.isArray(stored.processes) && Array.isArray(stored.departments)) return stored;
  const initial = seedState();
  saveState(initial);
  return initial;
}

export function saveState(state) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function loadFilters() {
  return readJson(FILTER_KEY) || {};
}

export function saveFilters(filters) {
  window.localStorage.setItem(FILTER_KEY, JSON.stringify(filters));
}

export function resetState() {
  window.localStorage.removeItem(STORAGE_KEY);
  window.localStorage.removeItem(FILTER_KEY);
  return loadState();
}
