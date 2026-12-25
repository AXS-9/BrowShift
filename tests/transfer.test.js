import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildTransferPlan, executeTransferPlan } from '../src/engine/transfer.js';

function makeSourceWindow() {
  return {
    id: 'src-1',
    index: 1,
    title: 'Chrome Work',
    activeTabIndex: 2,
    tabs: [
      { index: 1, title: 'One', url: 'https://one.example.com', isActive: false },
      { index: 2, title: 'Two', url: 'https://two.example.com', isActive: true },
      { index: 3, title: 'Settings', url: 'chrome://settings', isActive: false },
      { index: 4, title: 'DupTarget', url: 'https://existing.example.com/', isActive: false },
      { index: 5, title: 'DupBatch', url: 'https://one.example.com/', isActive: false },
      { index: 6, title: 'Three', url: 'https://three.example.com', isActive: false },
    ],
  };
}

function makeFilledTargetWindow() {
  return {
    id: 'tgt-1',
    index: 1,
    title: 'Safari Filled',
    activeTabIndex: 1,
    tabs: [
      { index: 1, title: 'Existing 1', url: 'https://existing.example.com', isActive: true },
      { index: 2, title: 'Existing 2', url: 'https://keep2.example.com', isActive: false },
      { index: 3, title: 'Existing 3', url: 'https://keep3.example.com', isActive: false },
      { index: 4, title: 'Existing 4', url: 'https://keep4.example.com', isActive: false },
      { index: 5, title: 'Existing 5', url: 'https://keep5.example.com', isActive: false },
    ],
  };
}

describe('transfer engine', () => {
  it('filters blanks, cross-browser internal URLs, and duplicates while preserving order', () => {
    const plan = buildTransferPlan({
      sourceBrowser: 'chrome',
      targetBrowser: 'safari',
      sourceWindow: makeSourceWindow(),
      targetWindow: makeFilledTargetWindow(),
      mode: 'all',
      options: { closeSource: true, skipDuplicates: true, nonHttpPolicy: 'skip' },
    });

    assert.deepEqual(
      plan.toTransfer.map((t) => t.url),
      ['https://one.example.com', 'https://two.example.com', 'https://three.example.com']
    );
    assert.deepEqual(
      plan.skipped.map((s) => s.reason),
      ['internal_scheme', 'duplicate_in_target', 'duplicate_in_batch']
    );
    // Only actually transferred source tabs are marked to close
    assert.deepEqual(plan.sourceTabsToClose, [1, 2, 6]);
    assert.deepEqual(plan.blankTabsToClose, []);
  });

  it('supports active-tab-only and specific index selection', () => {
    const activePlan = buildTransferPlan({
      sourceBrowser: 'chrome',
      targetBrowser: 'safari',
      sourceWindow: makeSourceWindow(),
      targetWindow: makeFilledTargetWindow(),
      mode: 'active',
    });
    assert.deepEqual(activePlan.toTransfer.map((t) => t.index), [2]);

    const idxPlan = buildTransferPlan({
      sourceBrowser: 'chrome',
      targetBrowser: 'safari',
      sourceWindow: makeSourceWindow(),
      targetWindow: makeFilledTargetWindow(),
      mode: 'indices',
      indices: [1, 6, 99],
    });
    assert.deepEqual(idxPlan.toTransfer.map((t) => t.index), [1, 6]);
    assert.ok(idxPlan.warnings.some((w) => w.includes('99')));
  });

  it('opens transferred tabs BEFORE closing a single blank target tab', async () => {
    const callOrder = [];
    const blankTarget = {
      id: 'tgt-blank',
      index: 1,
      title: 'Start Page',
      activeTabIndex: 1,
      tabs: [{ index: 1, title: 'Start Page', url: 'favorites://', isActive: true, isBlank: true }],
    };

    const plan = buildTransferPlan({
      sourceBrowser: 'chrome',
      targetBrowser: 'safari',
      sourceWindow: makeSourceWindow(),
      targetWindow: blankTarget,
      mode: 'indices',
      indices: [1, 2],
      options: { replaceBlankTarget: true, closeSource: true },
    });

    const sourceAdapter = {
      getCapabilities: () => ({ canCloseSourceTabs: true }),
      closeTabs: async (winId, indices) => {
        callOrder.push(`source.closeTabs(${winId}:${indices.join(',')})`);
        return { ok: true, closed: indices.length };
      },
    };
    const targetAdapter = {
      getCapabilities: () => ({ canCloseSourceTabs: true }),
      openTabs: async ({ windowId, urls }) => {
        callOrder.push(`target.openTabs(${windowId}:${urls.length})`);
        return { ok: true, windowId, created: false, openedCount: urls.length };
      },
      closeTabs: async (winId, indices) => {
        callOrder.push(`target.closeTabs(${winId}:${indices.join(',')})`);
        return { ok: true, closed: indices.length };
      },
    };

    const result = await executeTransferPlan({ plan, sourceAdapter, targetAdapter });
    assert.equal(result.ok, true);
    assert.equal(result.transferredCount, 2);
    assert.equal(result.closedBlankTargetCount, 1);
    assert.equal(result.closedSourceCount, 2);
    assert.deepEqual(callOrder, [
      'target.openTabs(tgt-blank:2)',
      'target.closeTabs(tgt-blank:1)',
      'source.closeTabs(src-1:1,2)',
    ]);
  });

  it('does not close source tabs if target openTabs fails', async () => {
    let sourceClosed = false;
    const plan = buildTransferPlan({
      sourceBrowser: 'chrome',
      targetBrowser: 'safari',
      sourceWindow: makeSourceWindow(),
      targetWindow: makeFilledTargetWindow(),
      mode: 'active',
      options: { closeSource: true },
    });

    const result = await executeTransferPlan({
      plan,
      sourceAdapter: {
        getCapabilities: () => ({ canCloseSourceTabs: true }),
        closeTabs: async () => {
          sourceClosed = true;
          return { ok: true, closed: 1 };
        },
      },
      targetAdapter: {
        getCapabilities: () => ({ canCloseSourceTabs: true }),
        openTabs: async () => {
          throw new Error('Permission denied');
        },
      },
    });

    assert.equal(result.ok, false);
    assert.equal(sourceClosed, false);
    assert.equal(result.errors.length, 1);
  });

  it('supports dry-run without touching adapters', async () => {
    const plan = buildTransferPlan({
      sourceBrowser: 'chrome',
      targetBrowser: 'safari',
      sourceWindow: makeSourceWindow(),
      targetWindow: makeFilledTargetWindow(),
      mode: 'active',
      options: { dryRun: true },
    });
    const res = await executeTransferPlan({
      plan,
      sourceAdapter: {},
      targetAdapter: {},
      options: { dryRun: true },
    });
    assert.equal(res.dryRun, true);
    assert.equal(res.transferredCount, 1);
    assert.equal(res.closedSourceCount, 0);
  });
});
