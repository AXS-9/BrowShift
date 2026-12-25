// @ts-check
import { createAdapters } from './adapters/index.js';
import { buildTransferPlan, executeTransferPlan } from './engine/transfer.js';
import { selectWindow } from './engine/window-selector.js';
import { BrowserNotRunningError } from './errors.js';
import { BROWSER_LABELS, SUPPORTED_BROWSERS } from './types.js';

/**
 * High-level BrowShift orchestrator coordinating browser adapters,
 * the transfer engine, diagnostics, and an in-memory transfer history log.
 */
export class BrowShiftOrchestrator {
  /**
   * @param {Object} [options]
   * @param {Record<import('./types.js').BrowserId, any>} [options.adapters]
   * @param {import('./platform.js').CommandRunner} [options.runner]
   * @param {string} [options.platform]
   */
  constructor(options = {}) {
    this.adapters = options.adapters ?? createAdapters({ runner: options.runner, platform: options.platform });
    /** @type {import('./types.js').TransferResult[]} */
    this.history = [];
  }

  /**
   * @param {import('./types.js').BrowserId} browser
   */
  getAdapter(browser) {
    const adapter = this.adapters[browser];
    if (!adapter) {
      throw new Error(`Unknown browser "${browser}". Supported: ${SUPPORTED_BROWSERS.join(', ')}.`);
    }
    return adapter;
  }

  /**
   * Collect capability and running-status diagnostics for all browsers.
   */
  async doctor() {
    const browsers = [];
    for (const id of SUPPORTED_BROWSERS) {
      const adapter = this.getAdapter(id);
      const capabilities = adapter.getCapabilities();
      let running = false;
      let windowCount = 0;
      let error = null;
      try {
        running = await adapter.isRunning();
        if (running && capabilities.canListWindows) {
          const wins = await adapter.listWindows();
          windowCount = wins.length;
        }
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
      }
      browsers.push({
        id,
        label: BROWSER_LABELS[id],
        running,
        windowCount,
        capabilities,
        error,
      });
    }
    return {
      platform: process.platform,
      nodeVersion: process.version,
      browsers,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * List open windows for one browser.
   * @param {import('./types.js').BrowserId} browser
   * @returns {Promise<import('./types.js').BrowserWindow[]>}
   */
  async listWindows(browser) {
    const adapter = this.getAdapter(browser);
    return adapter.listWindows();
  }

  /**
   * List open windows across all supported browsers, collecting per-browser errors safely.
   */
  async listAllWindows() {
    /** @type {Record<string, { running: boolean, windows: import('./types.js').BrowserWindow[], error: string | null, capabilities: import('./types.js').AdapterCapabilities }>} */
    const result = {};
    for (const id of SUPPORTED_BROWSERS) {
      const adapter = this.getAdapter(id);
      const capabilities = adapter.getCapabilities();
      try {
        const windows = await adapter.listWindows();
        result[id] = { running: true, windows, error: null, capabilities };
      } catch (err) {
        const isNotRunning = err instanceof BrowserNotRunningError;
        result[id] = {
          running: !isNotRunning && capabilities.supported ? false : false,
          windows: [],
          error: isNotRunning ? null : err instanceof Error ? err.message : String(err),
          capabilities,
        };
      }
    }
    return result;
  }

  /**
   * Plan and optionally execute a tab/window transfer.
   * @param {Object} request
   * @param {import('./types.js').SourceSpec} request.source
   * @param {import('./types.js').TargetSpec} request.target
   * @param {import('./types.js').TransferOptions} [request.options]
   * @returns {Promise<import('./types.js').TransferResult>}
   */
  async transfer({ source, target, options = {} }) {
    const sourceAdapter = this.getAdapter(source.browser);
    const targetAdapter = this.getAdapter(target.browser);

    const sourceWindows = await sourceAdapter.listWindows();
    const sourceWindow = selectWindow(sourceWindows, source.windowSelector, sourceAdapter.name);

    /** @type {import('./types.js').BrowserWindow | null} */
    let targetWindow = null;
    let createNewWindow = Boolean(target.createNewWindow);

    if (!createNewWindow) {
      try {
        const targetWindows = await targetAdapter.listWindows();
        if (targetWindows.length === 0) {
          createNewWindow = true;
        } else {
          targetWindow = selectWindow(targetWindows, target.windowSelector, targetAdapter.name);
        }
      } catch (err) {
        if (err instanceof BrowserNotRunningError && target.createIfNotRunning) {
          createNewWindow = true;
        } else if (err instanceof BrowserNotRunningError) {
          throw err;
        } else {
          throw err;
        }
      }
    }

    const targetCaps = targetAdapter.getCapabilities?.();
    const plan = buildTransferPlan({
      sourceBrowser: source.browser,
      targetBrowser: target.browser,
      sourceWindow,
      targetWindow,
      mode: source.mode,
      indices: source.indices ?? [],
      createNewWindow,
      options,
    });

    if (!createNewWindow && target.windowSelector && targetCaps && !targetCaps.canTargetSpecificWindow) {
      plan.warnings.push(
        `${targetAdapter.name} CLI appends tabs to the most recent open window; specific window selector "${target.windowSelector}" cannot be guaranteed without Marionette.`
      );
    }

    const result = await executeTransferPlan({
      plan,
      sourceAdapter,
      targetAdapter,
      options,
    });

    if (!result.dryRun && result.ok && result.transferredCount > 0) {
      this.history.unshift(result);
      if (this.history.length > 50) this.history.length = 50;
    }

    return result;
  }

  /**
   * Retrieve recent transfer history.
   * @returns {import('./types.js').TransferResult[]}
   */
  getHistory() {
    return [...this.history];
  }
}
