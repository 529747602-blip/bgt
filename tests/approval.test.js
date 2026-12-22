import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_APPROVAL_CHAIN,
  applyApprovalAction,
  approvalsForView,
  canActOnApproval,
  canSubmitForApproval,
  computeDashboard,
  latestPendingApproval,
  makeApprovalRecord,
} from '../src/model.js';

const proc = { id: 'p1', name: '费用报销流程' };

test('FR-P0-04 submit creates pending approval with 3-level chain and first node', () => {
  const a = makeApprovalRecord({ process: proc, submitter: 'Mika', changeNote: '补充节点', now: new Date('2026-12-17T10:00:00') });
  assert.equal(a.status, '待审批');
  assert.equal(a.currentIndex, 0);
  assert.deepEqual(a.chain.map((n) => n.label), ['部门主管', 'IT审批', '负责人确认发布']);
  assert.equal(a.changeNote, '补充节点');
  assert.equal(a.submitter, 'Mika');
});

test('FR-P0-04 reject requires comment and moves process state via caller flow', () => {
  const a = makeApprovalRecord({ process: proc, submitter: 'Mika', changeNote: 'x' });
  const bad = applyApprovalAction(a, { action: 'reject', approverRole: 'approver', approverName: '王敏', comment: '   ' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /驳回必须填写意见/);
  const ok = applyApprovalAction(a, { action: 'reject', approverRole: 'approver', approverName: '王敏', comment: '节点缺少SLA' });
  assert.equal(ok.ok, true);
  assert.equal(ok.approval.status, '已驳回');
  assert.equal(ok.approval.records[0].comment, '节点缺少SLA');
  assert.equal(ok.approval.records[0].action, '驳回');
});

test('FR-P0-04 approval chain flows by configured order and final approve completes', () => {
  let a = makeApprovalRecord({ process: proc, submitter: 'Mika', changeNote: 'x' });
  let r1 = applyApprovalAction(a, { action: 'approve', approverRole: 'approver', approverName: '主管', comment: 'ok' });
  assert.equal(r1.ok, true);
  assert.equal(r1.approval.status, '待审批');
  assert.equal(r1.approval.currentIndex, 1);
  assert.equal(r1.approval.chain[r1.approval.currentIndex].label, 'IT审批');

  let r2 = applyApprovalAction(r1.approval, { action: 'approve', approverRole: 'approver', approverName: 'IT', comment: '' });
  assert.equal(r2.ok, true);
  assert.equal(r2.approval.currentIndex, 2);
  assert.equal(r2.approval.chain[r2.approval.currentIndex].label, '负责人确认发布');

  let r3 = applyApprovalAction(r2.approval, { action: 'approve', approverRole: 'owner', approverName: '负责人', comment: '发布' });
  assert.equal(r3.ok, true);
  assert.equal(r3.approval.status, '已通过');
  assert.equal(r3.approval.conclusion, '通过');
  assert.equal(r3.approval.records.length, 3);
});

test('FR-P0-04 duplicate/invalid actions are blocked', () => {
  const a = makeApprovalRecord({ process: proc, submitter: 'Mika', changeNote: 'x' });
  const rejected = applyApprovalAction(a, { action: 'reject', approverRole: 'approver', approverName: '主管', comment: '补充' }).approval;
  const again = applyApprovalAction(rejected, { action: 'approve', approverRole: 'approver', approverName: '主管', comment: '' });
  assert.equal(again.ok, false);
  assert.match(again.error, /不可处理/);

  // wrong role for current node
  const wrongRole = applyApprovalAction(a, { action: 'approve', approverRole: 'owner', approverName: '负责人', comment: '' });
  assert.equal(wrongRole.ok, false);
  assert.match(wrongRole.error, /无权限/);
});

test('FR-P0-04 pending list and dashboard count stay consistent', () => {
  const a1 = makeApprovalRecord({ process: proc, submitter: 'Mika', changeNote: 'x' });
  const a2 = { ...makeApprovalRecord({ process: { id: 'p2', name: '工单升级流程' }, submitter: 'Mika', changeNote: 'y' }), id: 'a2' };
  const a3 = { ...a2, id: 'a3', status: '已驳回' };
  const approvals = [a1, a2, a3];
  const pending = approvalsForView(approvals, 'pending');
  assert.equal(pending.length, 2);
  const metrics = computeDashboard([{ status: '审批中' }, { status: '已生效' }], { departments: [], positions: [] }, approvals);
  assert.equal(metrics.pending, 2);
  assert.equal(latestPendingApproval(approvals, 'p1')?.processId, 'p1');
});

test('FR-P0-04 only submitter roles can submit; approval actions require approver roles', () => {
  assert.equal(canSubmitForApproval('it'), true);
  assert.equal(canSubmitForApproval('owner'), true);
  assert.equal(canSubmitForApproval('viewer'), false);
  const a = makeApprovalRecord({ process: proc, submitter: 'Mika', changeNote: 'x' });
  assert.equal(canActOnApproval(a, 'viewer'), false);
  assert.equal(canActOnApproval(a, 'po'), false);
  assert.equal(canActOnApproval(a, 'approver'), true);
});
