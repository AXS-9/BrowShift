// @ts-check
import { BROWSER_LABELS } from '../types.js';
import { classifyUrl, isBlankUrl, isInternalUrlCompatible, normalizeUrl } from '../urls.js';
import { findReplaceableBlankTabs } from './window-selector.js';

/**
 * Select tabs from a source window according to the selection mode.
 * Preserves the exact tab order in the source window.
 * @param {import('../types.js').BrowserWindow} sourceWindow
 * @param {import('../types.js').SelectionMode} mode
 * @param {number[]} [indices]
 * @returns {{ selected: import('../types.js').TabItem[], warnings: string[] }}
 */
export function selectSourceTabs(sourceWindow, mode, indices = []) {
  /** @type {string[]} */
  const warnings = [];
  const tabs = sourceWindow.tabs ?? [];

  if (mode === 'all') {
    return { selected: [...tabs], warnings };
  }

  if (mode === 'active') {
    const active = tabs.find((t) => t.isActive) ?? tabs.find((t) => t.index === sourceWindow.activeTabIndex) ?? tabs[0];
    if (!active) {
      warnings.push('Source window has no tabs.');
      return { selected: [], warnings };
    }
    return { selected: [active], warnings };
  }

  if (mode === 'indices') {
    const wanted = new Set(indices);
    /** @type {import('../types.js').TabItem[]} */
    const selected = [];
    for (const tab of tabs) {
      if (wanted.has(tab.index)) {
        selected.push(tab);
        wanted.delete(tab.index);
      }
    }
    for (const missing of wanted) {
      warnings.push(`Requested tab index ${missing} does not exist in source window "${sourceWindow.title || sourceWindow.id}".`);
    }
    return { selected, warnings };
  }

  throw new Error(`Unsupported selection mode: "${mode}". Use "active", "indices", or "all".`);
}

/**
 * Build a pure, side-effect-free TransferPlan before touching any browser.
 * @param {Object} params
 * @param {import('../types.js').BrowserId} params.sourceBrowser
 * @param {import('../types.js').BrowserId} params.targetBrowser
 * @param {import('../types.js').BrowserWindow} params.sourceWindow
 * @param {import('../types.js').BrowserWindow | null} params.targetWindow
 * @param {import('../types.js').SelectionMode} params.mode
 * @param {number[]} [params.indices]
 * @param {boolean} [params.createNewWindow=false]
 * @param {import('../types.js').TransferOptions} [params.options]
 * @returns {import('../types.js').TransferPlan}
 */
export function buildTransferPlan({
  sourceBrowser,
  targetBrowser,
  sourceWindow,
  targetWindow,
  mode,
  indices = [],
  createNewWindow = false,
  options = {},
}) {
  const closeSource = Boolean(options.closeSource ?? false);
  const replaceBlankTarget = options.replaceBlankTarget !== false;
  const skipDuplicates = options.skipDuplicates !== false;
  const nonHttpPolicy = options.nonHttpPolicy ?? 'skip';

  const { selected, warnings } = selectSourceTabs(sourceWindow, mode, indices);

  const willCreateTargetWindow = Boolean(createNewWindow || !targetWindow);

  // Build normalized set of existing non-blank URLs in the target window
  /** @type {Set<string>} */
  const existingTargetUrls = new Set();
  if (targetWindow && !willCreateTargetWindow) {
    for (const t of targetWindow.tabs) {
      if (!isBlankUrl(t.url)) {
        const { normalized } = classifyUrl(t.url);
        if (normalized) existingTargetUrls.add(normalized);
      }
    }
  }

  /** @type {Set<string>} */
  const batchUrls = new Set();
  /** @type {import('../types.js').TabItem[]} */
  const toTransfer = [];
  /** @type {import('../types.js').SkippedTab[]} */
  const skipped = [];

  for (const tab of selected) {
    const { kind, scheme, normalized } = classifyUrl(tab.url);

    if (kind === 'blank') {
      skipped.push({
        tab,
        reason: 'blank',
        message: 'Skipped blank/new-tab page.',
      });
      continue;
    }

    if (kind === 'invalid') {
      skipped.push({
        tab,
        reason: 'non_http',
        message: `Skipped invalid or missing URL: "${tab.url}".`,
      });
      continue;
    }

    // Cross-browser internal schemes (e.g., chrome://settings -> safari) are never transferable
    if (kind === 'internal' && !isInternalUrlCompatible(tab.url, sourceBrowser, targetBrowser)) {
      skipped.push({
        tab,
        reason: 'internal_scheme',
        message: `Skipped browser-internal URL (${scheme}) incompatible with ${targetBrowser}.`,
      });
      continue;
    }

    if (kind === 'internal' || kind === 'special') {
      if (nonHttpPolicy === 'skip') {
        skipped.push({
          tab,
          reason: 'non_http',
          message: `Skipped non-http(s) URL (${scheme}) per nonHttpPolicy="skip".`,
        });
        continue;
      }
      if (nonHttpPolicy === 'warn') {
        warnings.push(`Transferring non-http(s) URL (${scheme}): ${tab.url}`);
      }
    }

    const dedupeKey = kind === 'http' ? normalizeUrl(tab.url) : normalized;
    if (skipDuplicates) {
      if (existingTargetUrls.has(dedupeKey)) {
        skipped.push({
          tab,
          reason: 'duplicate_in_target',
          message: `URL already open in target window: ${tab.url}`,
        });
        continue;
      }
      if (batchUrls.has(dedupeKey)) {
        skipped.push({
          tab,
          reason: 'duplicate_in_batch',
          message: `Duplicate URL within selected source tabs: ${tab.url}`,
        });
        continue;
      }
    }

    batchUrls.add(dedupeKey);
    toTransfer.push(tab);
  }

  // Only replace blank target tabs when we actually have at least 1 tab to transfer into an existing window
  const blankTabsToClose =
    !willCreateTargetWindow && targetWindow && replaceBlankTarget && toTransfer.length > 0
      ? findReplaceableBlankTabs(targetWindow)
      : [];

  // Only close source tabs that are actually being transferred
  const sourceTabsToClose = closeSource ? toTransfer.map((t) => t.index) : [];

  if (toTransfer.length === 0 && selected.length > 0) {
    warnings.push('No transferable tabs remained after filtering blank, duplicate, or non-http(s) URLs.');
  }

  return {
    sourceBrowser,
    targetBrowser,
    sourceWindow,
    targetWindow,
    willCreateTargetWindow,
    selectedTabs: selected,
    toTransfer,
    skipped,
    blankTabsToClose,
    sourceTabsToClose,
    warnings,
  };
}

/**
 * Execute a computed TransferPlan against source and target browser adapters.
 * Safety ordering:
 * 1. Open transferred tabs in target window FIRST.
 * 2. Close replaceable blank tab(s) in target window (only after new tabs exist).
 * 3. Close transferred source tabs (only if closeSource is enabled & open succeeded).
 * @param {Object} params
 * @param {import('../types.js').TransferPlan} params.plan
 * @param {any} params.sourceAdapter
 * @param {any} params.targetAdapter
 * @param {import('../types.js').TransferOptions} [params.options]
 * @returns {Promise<import('../types.js').TransferResult>}
 */
export async function executeTransferPlan({ plan, sourceAdapter, targetAdapter, options = {} }) {
  const dryRun = Boolean(options.dryRun);
  const focusTarget = Boolean(options.focusTarget);
  const warnings = [...plan.warnings];
  /** @type {string[]} */
  const errors = [];
  const timestamp = new Date().toISOString();

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      plan,
      transferredCount: plan.toTransfer.length,
      skippedCount: plan.skipped.length,
      closedSourceCount: 0,
      closedBlankTargetCount: 0,
      targetWindowId: plan.targetWindow?.id,
      errors,
      warnings,
      timestamp,
    };
  }

  if (plan.toTransfer.length === 0) {
    return {
      ok: true,
      dryRun: false,
      plan,
      transferredCount: 0,
      skippedCount: plan.skipped.length,
      closedSourceCount: 0,
      closedBlankTargetCount: 0,
      targetWindowId: plan.targetWindow?.id,
      errors,
      warnings,
      timestamp,
    };
  }

  const urls = plan.toTransfer.map((t) => t.url);
  let targetWindowId = plan.targetWindow?.id ?? null;

  // Step 1: Open tabs in target window in exact order
  let openResult;
  try {
    openResult = await targetAdapter.openTabs({
      windowId: plan.willCreateTargetWindow ? null : targetWindowId,
      urls,
      createNewWindow: plan.willCreateTargetWindow,
      focusTarget,
    });
    targetWindowId = openResult.windowId ?? targetWindowId ?? undefined;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    errors.push(`Failed to open tabs in ${plan.targetBrowser}: ${message}`);
    return {
      ok: false,
      dryRun: false,
      plan,
      transferredCount: 0,
      skippedCount: plan.skipped.length,
      closedSourceCount: 0,
      closedBlankTargetCount: 0,
      targetWindowId: targetWindowId ?? undefined,
      errors,
      warnings,
      timestamp,
    };
  }

  // Step 2: Close replaceable blank tabs in target window AFTER new tabs were opened
  let closedBlankTargetCount = 0;
  if (plan.blankTabsToClose.length > 0 && targetWindowId && !openResult.created) {
    const blankIndices = plan.blankTabsToClose.map((t) => t.index);
    const targetCaps = targetAdapter.getCapabilities?.();
    if (targetCaps && !targetCaps.canCloseSourceTabs) {
      warnings.push(
        `${plan.targetBrowser} does not support closing the initial blank tab automatically without extensions.`
      );
    } else {
      try {
        const res = await targetAdapter.closeTabs(targetWindowId, blankIndices);
        closedBlankTargetCount = Number(res?.closed ?? 0);
      } catch (err) {
        warnings.push(
          `Transferred tabs succeeded, but could not close blank target tab(s): ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }
  }

  // Step 3: Close transferred source tabs if requested
  let closedSourceCount = 0;
  if (plan.sourceTabsToClose.length > 0) {
    const sourceCaps = sourceAdapter.getCapabilities?.();
    if (sourceCaps && !sourceCaps.canCloseSourceTabs) {
      warnings.push(
        `${BROWSER_LABELS[plan.sourceBrowser] ?? plan.sourceBrowser} cannot automatically close specific source tabs without extensions or Marionette. Original tabs were left open.`
      );
    } else {
      try {
        const res = await sourceAdapter.closeTabs(plan.sourceWindow.id, plan.sourceTabsToClose);
        if (res?.unsupported) {
          warnings.push(
            `${plan.sourceBrowser} does not support closing individual source tabs. Original tabs were left open.`
          );
        } else {
          closedSourceCount = Number(res?.closed ?? 0);
        }
      } catch (err) {
        warnings.push(
          `Tabs were copied to ${plan.targetBrowser}, but closing source tabs failed: ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    dryRun: false,
    plan,
    transferredCount: Number(openResult.openedCount ?? urls.length),
    skippedCount: plan.skipped.length,
    closedSourceCount,
    closedBlankTargetCount,
    targetWindowId: targetWindowId ?? undefined,
    errors,
    warnings,
    timestamp,
  };
}
