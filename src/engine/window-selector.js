// @ts-check
import { WindowNotFoundError } from '../errors.js';
import { isBlankUrl } from '../urls.js';

/**
 * Check if a window contains only blank/new-tab tabs.
 * @param {import('../types.js').BrowserWindow} win
 * @returns {boolean}
 */
export function isBlankOnlyWindow(win) {
  if (!win || !Array.isArray(win.tabs) || win.tabs.length === 0) return true;
  return win.tabs.every((t) => t.isBlank ?? isBlankUrl(t.url));
}

/**
 * Find blank tabs in a target window that are safe to close AFTER new tabs have been appended.
 * - If the entire window is blank-only (e.g., 1 empty tab), mark those blank tabs for closure.
 * - If the window has filled tabs and ends with a single trailing blank tab, mark that trailing tab.
 * @param {import('../types.js').BrowserWindow | null} targetWindow
 * @returns {import('../types.js').TabItem[]}
 */
export function findReplaceableBlankTabs(targetWindow) {
  if (!targetWindow || targetWindow.tabs.length === 0) return [];
  if (isBlankOnlyWindow(targetWindow)) {
    return [...targetWindow.tabs];
  }
  const last = targetWindow.tabs[targetWindow.tabs.length - 1];
  if (last && (last.isBlank ?? isBlankUrl(last.url))) {
    return [last];
  }
  return [];
}

/**
 * Resolve a browser window from a list using an optional selector:
 * - undefined / null / '' -> frontmost window (index 1, or first in array)
 * - exact window ID match
 * - 1-based numeric index match
 * - case-insensitive title or tab-title substring match
 * @param {import('../types.js').BrowserWindow[]} windows
 * @param {string | number | undefined | null} selector
 * @param {string} browserName
 * @returns {import('../types.js').BrowserWindow}
 */
export function selectWindow(windows, selector, browserName) {
  if (!Array.isArray(windows) || windows.length === 0) {
    throw new WindowNotFoundError(browserName, selector ?? 'default');
  }

  if (selector === undefined || selector === null || String(selector).trim() === '') {
    return [...windows].sort((a, b) => a.index - b.index)[0];
  }

  const raw = String(selector).trim();

  // 1. Exact ID match
  const byId = windows.find((w) => String(w.id) === raw);
  if (byId) return byId;

  // 2. 1-based numeric index match
  if (/^\d+$/.test(raw)) {
    const idx = Number(raw);
    const byIdx = windows.find((w) => w.index === idx);
    if (byIdx) return byIdx;
  }

  // 3. Case-insensitive window title match
  const needle = raw.toLowerCase();
  const byTitle = windows.find((w) => w.title.toLowerCase().includes(needle));
  if (byTitle) return byTitle;

  // 4. Case-insensitive match against any tab title or URL inside the window
  const byTab = windows.find((w) =>
    w.tabs.some((t) => t.title.toLowerCase().includes(needle) || t.url.toLowerCase().includes(needle))
  );
  if (byTab) return byTab;

  throw new WindowNotFoundError(browserName, raw);
}
