// @ts-check
import {
  BrowserNotRunningError,
  getMacPermissionHint,
  isMacAutomationPermissionError,
  PermissionError,
  UnsupportedPlatformError,
} from '../errors.js';
import { defaultCommandRunner, getPlatform, toJxaLiteral } from '../platform.js';
import { normalizeTab, sortIndicesDescending } from './base.js';

const APP_NAME = 'Safari';

/**
 * Build JXA script that lists all open Safari windows and tabs as JSON.
 * @returns {string}
 */
export function buildSafariListScript() {
  return `
const app = Application("Safari");
if (!app.running()) {
  JSON.stringify({ running: false, windows: [] });
} else {
  const wins = app.windows();
  const out = [];
  for (let i = 0; i < wins.length; i++) {
    const w = wins[i];
    let currentTabUrl = null;
    let currentTabIndex = 1;
    try {
      const ct = w.currentTab();
      currentTabIndex = ct.index();
      currentTabUrl = String(ct.url() || '');
    } catch (_) {}
    let tabs = [];
    try { tabs = w.tabs(); } catch (_) { tabs = []; }
    const tabList = [];
    for (let j = 0; j < tabs.length; j++) {
      const t = tabs[j];
      let url = '';
      let title = '';
      try { url = String(t.url() || ''); } catch (_) {}
      try { title = String(t.name() || ''); } catch (_) {}
      const idx = j + 1;
      tabList.push({
        index: idx,
        title,
        url,
        isActive: idx === currentTabIndex,
      });
    }
    let winName = '';
    try { winName = String(w.name() || ''); } catch (_) {}
    let winId = String(i + 1);
    try { winId = String(w.id()); } catch (_) {}
    out.push({
      id: winId,
      index: i + 1,
      title: winName,
      activeTabIndex: currentTabIndex,
      tabs: tabList,
    });
  }
  JSON.stringify({ running: true, windows: out });
}
`.trim();
}

/**
 * Build JXA script that appends tabs in order to a Safari window or creates a new document window.
 * @param {Object} params
 * @param {string | null} params.windowId
 * @param {string[]} params.urls
 * @param {boolean} [params.createNewWindow=false]
 * @param {boolean} [params.focusTarget=false]
 * @returns {string}
 */
export function buildSafariOpenTabsScript({
  windowId,
  urls,
  createNewWindow = false,
  focusTarget = false,
}) {
  return `
const app = Application("Safari");
const urls = ${toJxaLiteral(urls)};
const createNew = ${toJxaLiteral(Boolean(createNewWindow))};
const shouldFocus = ${toJxaLiteral(Boolean(focusTarget))};
const targetId = ${toJxaLiteral(windowId)};

if (!app.running()) {
  app.activate();
}

let targetWin = null;
if (!createNew && targetId !== null) {
  const wins = app.windows();
  for (let i = 0; i < wins.length; i++) {
    if (String(wins[i].id()) === String(targetId)) {
      targetWin = wins[i];
      break;
    }
  }
}

let created = false;
if (!targetWin) {
  const doc = app.Document().make();
  if (urls.length > 0) {
    doc.url = urls[0];
  }
  targetWin = app.windows()[0];
  created = true;
}

const startIdx = created ? 1 : 0;
for (let i = startIdx; i < urls.length; i++) {
  targetWin.tabs.push(app.Tab({ url: urls[i] }));
}

if (shouldFocus) {
  app.activate();
  try { targetWin.index = 1; } catch (_) {}
}

JSON.stringify({
  ok: true,
  windowId: String(targetWin.id()),
  created,
  openedCount: urls.length,
});
`.trim();
}

/**
 * Build JXA script that closes specific 1-based Safari tab indices in reverse order.
 * @param {string} windowId
 * @param {number[]} indices
 * @returns {string}
 */
export function buildSafariCloseTabsScript(windowId, indices) {
  const desc = sortIndicesDescending(indices);
  return `
const app = Application("Safari");
const targetId = ${toJxaLiteral(String(windowId))};
const indicesDesc = ${toJxaLiteral(desc)};

if (!app.running()) {
  JSON.stringify({ ok: false, closed: 0, reason: 'not_running' });
} else {
  let targetWin = null;
  const wins = app.windows();
  for (let i = 0; i < wins.length; i++) {
    if (String(wins[i].id()) === targetId) {
      targetWin = wins[i];
      break;
    }
  }
  if (!targetWin) {
    JSON.stringify({ ok: false, closed: 0, reason: 'window_not_found' });
  } else {
    let closed = 0;
    for (const idx of indicesDesc) {
      const zeroIdx = idx - 1;
      try {
        if (zeroIdx >= 0 && zeroIdx < targetWin.tabs.length) {
          targetWin.tabs[zeroIdx].close();
          closed++;
        }
      } catch (_) {}
    }
    JSON.stringify({ ok: true, closed });
  }
}
`.trim();
}

/**
 * Parse JSON returned by buildSafariListScript.
 * @param {string} raw
 * @returns {{ running: boolean, windows: import('../types.js').BrowserWindow[] }}
 */
export function parseSafariWindowsJson(raw) {
  const parsed = JSON.parse(String(raw ?? '').trim());
  const windows = Array.isArray(parsed.windows)
    ? parsed.windows.map((w, idx) => ({
        id: String(w.id ?? idx + 1),
        index: Number(w.index ?? idx + 1),
        title: String(w.title ?? ''),
        activeTabIndex: Number(w.activeTabIndex ?? 1),
        tabs: Array.isArray(w.tabs)
          ? w.tabs.map((t, tIdx) => normalizeTab(Number(t.index ?? tIdx + 1), t.title, t.url, Boolean(t.isActive)))
          : [],
      }))
    : [];
  return { running: Boolean(parsed.running), windows };
}

/**
 * Create a Safari adapter.
 * @param {Object} [config]
 * @param {import('../platform.js').CommandRunner} [config.runner]
 * @param {string} [config.platform]
 */
export function createSafariAdapter(config = {}) {
  const runner = config.runner ?? defaultCommandRunner;
  const platform = getPlatform(config.platform);

  /**
   * @param {string} script
   */
  async function runJxa(script) {
    const res = await runner('osascript', ['-l', 'JavaScript', '-e', script]);
    if (res.code !== 0) {
      const combined = `${res.stderr}\n${res.stdout}`;
      if (isMacAutomationPermissionError(combined)) {
        throw new PermissionError(APP_NAME, getMacPermissionHint(APP_NAME), combined.trim());
      }
      throw new Error(`osascript failed for ${APP_NAME}: ${res.stderr.trim() || res.stdout.trim()}`);
    }
    return res.stdout.trim();
  }

  return {
    id: /** @type {const} */ ('safari'),
    name: APP_NAME,

    /** @returns {import('../types.js').AdapterCapabilities} */
    getCapabilities() {
      if (platform === 'darwin') {
        return {
          browser: 'safari',
          platform,
          supported: true,
          canListWindows: true,
          canAppendToWindow: true,
          canCloseSourceTabs: true,
          canTargetSpecificWindow: true,
          mechanism: 'macOS JXA (osascript -l JavaScript)',
          notes: [
            'Requires Automation permission for "Safari" in System Settings -> Privacy & Security -> Automation.',
          ],
        };
      }
      return {
        browser: 'safari',
        platform,
        supported: false,
        canListWindows: false,
        canAppendToWindow: false,
        canCloseSourceTabs: false,
        canTargetSpecificWindow: false,
        mechanism: 'Unavailable on non-macOS platforms',
        notes: ['Safari is only available on macOS.'],
      };
    },

    async isRunning() {
      if (platform !== 'darwin') return false;
      const out = await runJxa('Application("Safari").running()');
      return out === 'true';
    },

    async listWindows() {
      if (platform !== 'darwin') {
        throw new UnsupportedPlatformError(APP_NAME, platform, 'Safari is only available on macOS.');
      }
      const raw = await runJxa(buildSafariListScript());
      const { running, windows } = parseSafariWindowsJson(raw);
      if (!running) {
        throw new BrowserNotRunningError(APP_NAME);
      }
      return windows;
    },

    /**
     * @param {Object} params
     * @param {string | null} params.windowId
     * @param {string[]} params.urls
     * @param {boolean} [params.createNewWindow]
     * @param {boolean} [params.focusTarget]
     * @returns {Promise<{ ok: boolean, windowId: string, created: boolean, openedCount: number }>}
     */
    async openTabs({ windowId, urls, createNewWindow = false, focusTarget = false }) {
      if (platform !== 'darwin') {
        throw new UnsupportedPlatformError(APP_NAME, platform, 'Safari is only available on macOS.');
      }
      const raw = await runJxa(buildSafariOpenTabsScript({ windowId, urls, createNewWindow, focusTarget }));
      return JSON.parse(raw);
    },

    /**
     * @param {string} windowId
     * @param {number[]} indices
     * @returns {Promise<{ ok: boolean, closed: number }>}
     */
    async closeTabs(windowId, indices) {
      if (indices.length === 0) return { ok: true, closed: 0 };
      if (platform !== 'darwin') {
        throw new UnsupportedPlatformError(APP_NAME, platform, 'Safari is only available on macOS.');
      }
      const raw = await runJxa(buildSafariCloseTabsScript(windowId, indices));
      const parsed = JSON.parse(raw);
      return { ok: Boolean(parsed.ok), closed: Number(parsed.closed ?? 0) };
    },
  };
}
