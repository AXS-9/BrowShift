// @ts-check

/**
 * Supported browser identifiers.
 * @typedef {'chrome' | 'safari' | 'firefox'} BrowserId
 */

/**
 * Selection mode for choosing source tabs.
 * @typedef {'active' | 'indices' | 'all'} SelectionMode
 */

/**
 * Policy for handling non-http(s) URLs during transfer.
 * @typedef {'skip' | 'warn' | 'allow'} NonHttpPolicy
 */

/**
 * Represents a single tab inside a browser window.
 * @typedef {Object} TabItem
 * @property {number} index - 1-based tab position in the window.
 * @property {string} title - Page title (may be empty).
 * @property {string} url - Raw URL string.
 * @property {boolean} isActive - Whether this tab is currently active/selected in its window.
 * @property {boolean} [isBlank] - Computed flag indicating an empty/new-tab page.
 */

/**
 * Represents an open browser window and its tabs.
 * @typedef {Object} BrowserWindow
 * @property {string} id - Stable window identifier (stringified ID or profile/index key).
 * @property {number} index - 1-based window index (1 = frontmost/most recent).
 * @property {string} title - Window title (usually active tab title).
 * @property {number} activeTabIndex - 1-based index of the active tab.
 * @property {TabItem[]} tabs - Ordered list of tabs in the window.
 * @property {boolean} [isIncognito] - Whether the window is private/incognito if known.
 */

/**
 * Source selection specification.
 * @typedef {Object} SourceSpec
 * @property {BrowserId} browser
 * @property {string | number} [windowSelector] - Window ID, 1-based index, or title substring.
 * @property {SelectionMode} mode - 'active' | 'indices' | 'all'
 * @property {number[]} [indices] - 1-based tab indices when mode === 'indices'.
 */

/**
 * Target selection specification.
 * @typedef {Object} TargetSpec
 * @property {BrowserId} browser
 * @property {string | number} [windowSelector] - Window ID, 1-based index, or title substring.
 * @property {boolean} [createIfNotRunning] - Launch browser & create window if not running.
 * @property {boolean} [createNewWindow] - Force creating a new target window instead of appending.
 */

/**
 * Options controlling transfer safety and behavior.
 * @typedef {Object} TransferOptions
 * @property {boolean} [closeSource=false] - Close successfully transferred source tabs.
 * @property {boolean} [replaceBlankTarget=true] - Close a single/trailing blank tab in the target window after appending.
 * @property {boolean} [skipDuplicates=true] - Skip URLs that already exist in target window or earlier in batch.
 * @property {NonHttpPolicy} [nonHttpPolicy='skip'] - How to handle non-http(s) URLs.
 * @property {boolean} [focusTarget=false] - Activate/focus the target window after transfer.
 * @property {boolean} [dryRun=false] - Plan only without modifying browsers.
 */

/**
 * Describes a skipped tab and the reason.
 * @typedef {Object} SkippedTab
 * @property {TabItem} tab
 * @property {'blank' | 'non_http' | 'duplicate_in_target' | 'duplicate_in_batch' | 'internal_scheme'} reason
 * @property {string} message
 */

/**
 * Full execution plan computed before touching any browser.
 * @typedef {Object} TransferPlan
 * @property {BrowserId} sourceBrowser
 * @property {BrowserId} targetBrowser
 * @property {BrowserWindow} sourceWindow
 * @property {BrowserWindow | null} targetWindow
 * @property {boolean} willCreateTargetWindow
 * @property {TabItem[]} selectedTabs
 * @property {TabItem[]} toTransfer
 * @property {SkippedTab[]} skipped
 * @property {TabItem[]} blankTabsToClose
 * @property {number[]} sourceTabsToClose
 * @property {string[]} warnings
 */

/**
 * Final outcome of executing a transfer plan.
 * @typedef {Object} TransferResult
 * @property {boolean} ok
 * @property {boolean} dryRun
 * @property {TransferPlan} plan
 * @property {number} transferredCount
 * @property {number} skippedCount
 * @property {number} closedSourceCount
 * @property {number} closedBlankTargetCount
 * @property {string} [targetWindowId]
 * @property {string[]} errors
 * @property {string[]} warnings
 * @property {string} timestamp
 */

/**
 * Capability summary for a browser adapter on the current OS.
 * @typedef {Object} AdapterCapabilities
 * @property {BrowserId} browser
 * @property {string} platform
 * @property {boolean} supported
 * @property {boolean} canListWindows
 * @property {boolean} canAppendToWindow
 * @property {boolean} canCloseSourceTabs
 * @property {boolean} canTargetSpecificWindow
 * @property {string} mechanism
 * @property {string[]} notes
 */

export const SUPPORTED_BROWSERS = Object.freeze(/** @type {BrowserId[]} */ (['chrome', 'safari', 'firefox']));

export const BROWSER_LABELS = Object.freeze({
  chrome: 'Google Chrome',
  safari: 'Safari',
  firefox: 'Firefox',
});
