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

const DEFAULT_APP_NAME = 'Google Chrome';

/**
 * Build JXA script that lists all open Chrome windows and tabs as JSON.
 * @param {string} [appName]
 * @returns {string}
 */
export function buildChromeListScript(appName = DEFAULT_APP_NAME) {
  const appLit = toJxaLiteral(appName);
  return `
const app = Application(${appLit});
if (!app.running()) {
  JSON.stringify({ running: false, windows: [] });
} else {
  const wins = app.windows();
  const out = [];
  for (let i = 0; i < wins.length; i++) {
    const w = wins[i];
    let activeIdx = 1;
    try { activeIdx = w.activeTabIndex(); } catch (_) {}
    let isIncognito = false;
    try { isIncognito = w.mode() === 'incognito'; } catch (_) {}
    const tabs = w.tabs();
    const tabList = [];
    for (let j = 0; j < tabs.length; j++) {
      const t = tabs[j];
      let url = '';
      let title = '';
      try { url = String(t.url() || ''); } catch (_) {}
      try { title = String(t.title() || ''); } catch (_) {}
      tabList.push({
        index: j + 1,
        title,
        url,
        isActive: (j + 1) === activeIdx,
      });
    }
    let winTitle = '';
    try { winTitle = String(w.title() || ''); } catch (_) {}
    let winId = String(i + 1);
    try { winId = String(w.id()); } catch (_) {}
    out.push({
      id: winId,
      index: i + 1,
      title: winTitle,
      activeTabIndex: activeIdx,
      isIncognito,
      tabs: tabList,
    });
  }
  JSON.stringify({ running: true, windows: out });
}
`.trim();
}

/**
 * Build JXA script that appends tabs (in order) to an existing Chrome window or creates a new one.
 * @param {Object} params
 * @param {string | null} params.windowId
 * @param {string[]} params.urls
 * @param {boolean} [params.createNewWindow=false]
 * @param {boolean} [params.focusTarget=false]
 * @param {string} [params.appName]
 * @returns {string}
 */
export function buildChromeOpenTabsScript({
  windowId,
  urls,
  createNewWindow = false,
  focusTarget = false,
  appName = DEFAULT_APP_NAME,
}) {
  const appLit = toJxaLiteral(appName);
  const winIdLit = toJxaLiteral(windowId);
  const urlsLit = toJxaLiteral(urls);
  const createLit = toJxaLiteral(Boolean(createNewWindow));
  const focusLit = toJxaLiteral(Boolean(focusTarget));

  return `
const app = Application(${appLit});
const urls = ${urlsLit};
const createNew = ${createLit};
const shouldFocus = ${focusLit};
const targetId = ${winIdLit};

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
  targetWin = app.Window().make();
  created = true;
}

if (urls.length > 0) {
  if (created) {
    // Replace the initial blank tab of the freshly created window with the first URL
    try {
      targetWin.tabs[0].url = urls[0];
    } catch (_) {
      targetWin.tabs.push(app.Tab({ url: urls[0] }));
    }
    for (let i = 1; i < urls.length; i++) {
      targetWin.tabs.push(app.Tab({ url: urls[i] }));
    }
  } else {
    for (let i = 0; i < urls.length; i++) {
      targetWin.tabs.push(app.Tab({ url: urls[i] }));
    }
  }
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
 * Build JXA script that closes specific 1-based tab indices in reverse order.
 * @param {string} windowId
 * @param {number[]} indices
 * @param {string} [appName]
 * @returns {string}
 */
export function buildChromeCloseTabsScript(windowId, indices, appName = DEFAULT_APP_NAME) {
  const desc = sortIndicesDescending(indices);
  return `
const app = Application(${toJxaLiteral(appName)});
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
 * Parse raw JSON output returned by buildChromeListScript.
 * @param {string} raw
 * @returns {{ running: boolean, windows: import('../types.js').BrowserWindow[] }}
 */
export function parseChromeWindowsJson(raw) {
  const parsed = JSON.parse(String(raw ?? '').trim());
  const windows = Array.isArray(parsed.windows)
    ? parsed.windows.map((w, idx) => ({
        id: String(w.id ?? idx + 1),
        index: Number(w.index ?? idx + 1),
        title: String(w.title ?? ''),
        activeTabIndex: Number(w.activeTabIndex ?? 1),
        isIncognito: Boolean(w.isIncognito),
        tabs: Array.isArray(w.tabs)
          ? w.tabs.map((t, tIdx) => normalizeTab(Number(t.index ?? tIdx + 1), t.title, t.url, Boolean(t.isActive)))
          : [],
      }))
    : [];
  return { running: Boolean(parsed.running), windows };
}

/**
 * Build CLI args for launching Chrome with URLs on Linux/Windows/macOS fallback.
 * @param {string[]} urls
 * @param {{ newWindow?: boolean }} [options]
 * @returns {string[]}
 */
export function buildChromeCliArgs(urls, options = {}) {
  const args = [];
  if (options.newWindow) args.push('--new-window');
  for (const u of urls) args.push(u);
  return args;
}

/**
 * Create a Google Chrome adapter.
 * @param {Object} [config]
 * @param {string} [config.appName='Google Chrome']
 * @param {import('../platform.js').CommandRunner} [config.runner]
 * @param {string} [config.platform]
 */
export function createChromeAdapter(config = {}) {
  const appName = config.appName ?? DEFAULT_APP_NAME;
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
        throw new PermissionError(appName, getMacPermissionHint(appName), combined.trim());
      }
      throw new Error(`osascript failed for ${appName}: ${res.stderr.trim() || res.stdout.trim()}`);
    }
    return res.stdout.trim();
  }

  return {
    id: /** @type {const} */ ('chrome'),
    name: appName,

    /** @returns {import('../types.js').AdapterCapabilities} */
    getCapabilities() {
      if (platform === 'darwin') {
        return {
          browser: 'chrome',
          platform,
          supported: true,
          canListWindows: true,
          canAppendToWindow: true,
          canCloseSourceTabs: true,
          canTargetSpecificWindow: true,
          mechanism: 'macOS JXA (osascript -l JavaScript)',
          notes: [
            `Requires Automation permission for "${appName}" in System Settings -> Privacy & Security -> Automation.`,
          ],
        };
      }
      return {
        browser: 'chrome',
        platform,
        supported: false,
        canListWindows: false,
        canAppendToWindow: false,
        canCloseSourceTabs: false,
        canTargetSpecificWindow: false,
        mechanism: 'CLI fallback (or opt-in Chrome DevTools Protocol on --remote-debugging-port=9222)',
        notes: [
          `Direct multi-window tab inspection on ${platform} requires launching Chrome with --remote-debugging-port=9222 or using macOS JXA.`,
        ],
      };
    },

    async isRunning() {
      if (platform !== 'darwin') return false;
      const script = `Application(${toJxaLiteral(appName)}).running()`;
      const out = await runJxa(script);
      return out === 'true';
    },

    async listWindows() {
      if (platform !== 'darwin') {
        throw new UnsupportedPlatformError(
          appName,
          platform,
          'Full window/tab listing uses macOS JXA. On Linux/Windows, start Chrome with --remote-debugging-port=9222.'
        );
      }
      const raw = await runJxa(buildChromeListScript(appName));
      const { running, windows } = parseChromeWindowsJson(raw);
      if (!running) {
        throw new BrowserNotRunningError(appName);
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
        throw new UnsupportedPlatformError(appName, platform, 'Appending tabs to a specific window requires macOS JXA.');
      }
      const raw = await runJxa(
        buildChromeOpenTabsScript({ windowId, urls, createNewWindow, focusTarget, appName })
      );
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
        throw new UnsupportedPlatformError(appName, platform, 'Closing specific tabs requires macOS JXA.');
      }
      const raw = await runJxa(buildChromeCloseTabsScript(windowId, indices, appName));
      const parsed = JSON.parse(raw);
      return { ok: Boolean(parsed.ok), closed: Number(parsed.closed ?? 0) };
    },
  };
}
