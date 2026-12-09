import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCustomerRmaStage,
  getCustomerHubStageDisplay,
  getCustomerBranchKey,
  resolveUnifiedReorderState
} from '../../src/utils/rmaHelpers.js';

test('getCustomerRmaStage classifies all 4 Customer Hub stages accurately', () => {
  assert.equal(getCustomerRmaStage({ status: 'pending' }), 'pending');
  assert.equal(getCustomerRmaStage({ status: 'pending_admin_details' }), 'pending');
  // Bare legacy/API received_at_dock without confirmed customer_pickup stays pending so QR scans open Dispatch Pickup
  assert.equal(getCustomerRmaStage({ status: 'received_at_dock' }), 'pending');
  assert.equal(getCustomerRmaStage({ status: 'pickup_dispatched' }), 'in_transit_or_incomplete');
  assert.equal(getCustomerRmaStage({ status: 'partial_received' }), 'in_transit_or_incomplete');
  assert.equal(
    getCustomerRmaStage({ status: 'pending', ai_document_metadata: { customer_pickup: { stage: 'pickup_dispatched' } } }),
    'in_transit_or_incomplete'
  );
  assert.equal(
    getCustomerRmaStage({ status: 'received_at_dock', ai_document_metadata: { customer_pickup: { receipt_status: 'complete' } } }),
    'complete_received'
  );
  assert.equal(
    getCustomerRmaStage({ status: 'received_at_dock', ai_document_metadata: { customer_pickup: { stage: 'complete_received' } } }),
    'complete_received'
  );
  assert.equal(getCustomerRmaStage({ status: 'rejected' }), 'resolved');
  assert.equal(getCustomerRmaStage({ status: 'restocked' }), 'resolved');
  assert.equal(getCustomerRmaStage({ status: 'scrapped' }), 'resolved');
  assert.equal(
    getCustomerRmaStage({ status: 'received_at_dock', ai_document_metadata: { rejected_at: '2026-12-09T01:00:00Z' } }),
    'resolved'
  );
});

test('getCustomerHubStageDisplay returns single active stage badge and reads received_qty & received_quantity', () => {
  const pending = getCustomerHubStageDisplay({ status: 'pending' });
  assert.equal(pending.key, 'pending_pickup');
  assert.equal(pending.label, 'Pending Pickup');

  const dispatched = getCustomerHubStageDisplay({
    status: 'pickup_dispatched',
    ai_document_metadata: { customer_pickup: { stage: 'pickup_dispatched' } }
  });
  assert.equal(dispatched.key, 'being_picked_up');
  assert.equal(dispatched.interactive, true);

  const incompleteA = getCustomerHubStageDisplay({
    status: 'partial_received',
    quantity: 5,
    ai_document_metadata: { customer_pickup: { receipt_status: 'incomplete', received_quantity: 2, expected_quantity: 5 } }
  });
  assert.equal(incompleteA.key, 'incomplete_arrival');
  assert.equal(incompleteA.label, '⚠️ Incomplete Arrival (2/5)');

  const incompleteB = getCustomerHubStageDisplay({
    status: 'partial_received',
    quantity: 4,
    ai_document_metadata: { customer_pickup: { receipt_status: 'incomplete', received_qty: 3, expected_qty: 4 } }
  });
  assert.equal(incompleteB.key, 'incomplete_arrival');
  assert.equal(incompleteB.label, '⚠️ Incomplete Arrival (3/4)');

  const complete = getCustomerHubStageDisplay({
    status: 'received_at_dock',
    ai_document_metadata: { customer_pickup: { receipt_status: 'complete' } }
  });
  assert.equal(complete.key, 'complete_received');
  assert.equal(complete.label, '✅ Complete Received');

  const rejected = getCustomerHubStageDisplay({ status: 'rejected', ai_document_metadata: { rejected_at: '2026-12-09T05:00:00Z' } });
  assert.equal(rejected.key, 'rejected');
  assert.ok(rejected.label.includes('Rejected'));

  const restocked = getCustomerHubStageDisplay({ status: 'restocked' });
  assert.equal(restocked.key, 'resolved');
  assert.ok(restocked.label.includes('Restocked'));
});

test('getCustomerBranchKey normalizes store branch and falls back to reporter name', () => {
  assert.equal(getCustomerBranchKey({ store_branch: '  Walter Mart Makati ', reporter_name: 'Juan' }), 'walter mart makati');
  assert.equal(getCustomerBranchKey({ store_branch: 'Direct Return', reporter_name: 'Maria Santos' }), 'maria santos');
  assert.equal(getCustomerBranchKey({ store_branch: '', reported_by: 'Ana Cruz' }), 'ana cruz');
});

test('resolveUnifiedReorderState returns single 3-state status defaulting to none', () => {
  const defaultState = resolveUnifiedReorderState({ rma_number: 'RMA-1' });
  assert.equal(defaultState.status, 'none');
  assert.equal(defaultState.label, 'Reorder: No');

  const needsState = resolveUnifiedReorderState({
    ai_document_metadata: { reorder: { status: 'needs_reorder' } }
  });
  assert.equal(needsState.status, 'needs_reorder');
  assert.equal(needsState.label, 'Needs Reorder');

  const reorderedState = resolveUnifiedReorderState({
    ai_document_metadata: { reorder: { status: 'reordered', po_number: 'PO-999' } }
  });
  assert.equal(reorderedState.status, 'reordered');
  assert.equal(reorderedState.label, '✓ Reordered');
  assert.equal(reorderedState.poNumber, 'PO-999');
});
