// @ts-check
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BrowserNotRunningError } from '../errors.js';
import { defaultCommandRunner, getPlatform } from '../platform.js';
import { normalizeTab } from './base.js';

const APP_NAME = 'Firefox';
const MOZ_LZ4_MAGIC = Buffer.from('mozLz40\0', 'ascii');

/**
 * Pure JavaScript Mozilla LZ4 (mozLz40\0) decompressor for Firefox sessionstore (*.jsonlz4) files.
 * Zero external dependencies.
 * @param {Buffer | Uint8Array} input
 * @returns {Buffer}
 */
export function decompressMozLz4(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  if (buf.length < 12) {
    throw new Error('Invalid mozLz4 buffer: too short.');
  }
  if (!buf.subarray(0, 8).equals(MOZ_LZ4_MAGIC)) {
    throw new Error('Invalid mozLz4 header: expected "mozLz40\\0".');
  }

  const expectedSize = buf.readUInt32LE(8);
  const output = Buffer.allocUnsafe(expectedSize);
  let src = 12;
  let dst = 0;

  while (src < buf.length && dst < expectedSize) {
    const token = buf[src++];

    // Literal length
    let literalLength = token >>> 4;
    if (literalLength === 15) {
      let extra = 255;
      while (extra === 255 && src < buf.length) {
        extra = buf[src++];
        literalLength += extra;
      }
    }

    if (literalLength > 0) {
      buf.copy(output, dst, src, src + literalLength);
      src += literalLength;
      dst += literalLength;
    }

    if (src >= buf.length || dst >= expectedSize) break;

    // Match offset (little-endian uint16)
    const offset = buf[src] | (buf[src + 1] << 8);
    src += 2;
    if (offset === 0 || offset > dst) {
      throw new Error(`Invalid mozLz4 match offset: ${offset}`);
    }

    // Match length
    let matchLength = (token & 0x0f) + 4;
    if ((token & 0x0f) === 15) {
      let extra = 255;
      while (extra === 255 && src < buf.length) {
        extra = buf[src++];
        matchLength += extra;
      }
    }

    // Copy byte-by-byte to handle overlapping matches correctly
    for (let i = 0; i < matchLength && dst < expectedSize; i++) {
      output[dst] = output[dst - offset];
      dst++;
    }
  }

  return output.subarray(0, dst);
}

/**
 * Parse a Firefox profiles.ini file to locate profile directories.
 * @param {string} iniContent
 * @param {string} baseDir
 * @returns {Array<{ name: string, path: string, isDefault: boolean }>}
 */
export function parseProfilesIni(iniContent, baseDir) {
  /** @type {Array<{ name: string, path: string, isDefault: boolean }>} */
  const profiles = [];
  let current = null;

  for (const rawLine of String(iniContent ?? '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      if (current && current.path) {
        const resolved = current.isRelative ? path.join(baseDir, current.path) : current.path;
        profiles.push({ name: current.name || 'default', path: resolved, isDefault: Boolean(current.isDefault) });
      }
      current = line.startsWith('[Profile') ? { name: '', path: '', isRelative: true, isDefault: false } : null;
      continue;
    }
    if (!current) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toLowerCase();
    const val = line.slice(eq + 1).trim();
    if (key === 'name') current.name = val;
    if (key === 'path') current.path = val;
    if (key === 'isrelative') current.isRelative = val === '1';
    if (key === 'default') current.isDefault = val === '1';
  }

  if (current && current.path) {
    const resolved = current.isRelative ? path.join(baseDir, current.path) : current.path;
    profiles.push({ name: current.name || 'default', path: resolved, isDefault: Boolean(current.isDefault) });
  }

  return profiles.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

/**
 * Parse a decoded Firefox sessionstore JSON object into BrowserWindow[].
 * @param {Record<string, any>} session
 * @returns {import('../types.js').BrowserWindow[]}
 */
export function parseFirefoxSessionJson(session) {
  const rawWindows = Array.isArray(session?.windows) ? session.windows : [];
  return rawWindows.map((w, wIdx) => {
    const rawTabs = Array.isArray(w.tabs) ? w.tabs : [];
    const selected = Number(w.selected ?? 1);
    const tabs = rawTabs.map((t, tIdx) => {
      const entries = Array.isArray(t.entries) ? t.entries : [];
      // Firefox stores 1-based history index in tab.index
      const histIdx = Number(t.index ?? entries.length) - 1;
      const entry = entries[histIdx] ?? entries[entries.length - 1] ?? {};
      const idx = tIdx + 1;
      return normalizeTab(idx, entry.title ?? '', entry.url ?? '', idx === selected);
    });
    const activeTab = tabs.find((t) => t.isActive) ?? tabs[0];
    return {
      id: `ff-win-${wIdx + 1}`,
      index: wIdx + 1,
      title: activeTab?.title || activeTab?.url || `Firefox Window ${wIdx + 1}`,
      activeTabIndex: selected >= 1 && selected <= tabs.length ? selected : 1,
      tabs,
    };
  });
}

/**
 * Build CLI arguments for opening URLs in Firefox.
 * @param {string[]} urls
 * @param {{ createNewWindow?: boolean }} [options]
 * @returns {string[]}
 */
export function buildFirefoxOpenArgs(urls, options = {}) {
  const args = [];
  if (urls.length === 0) return args;
  if (options.createNewWindow) {
    args.push('-new-window', urls[0]);
    for (let i = 1; i < urls.length; i++) {
      args.push('-new-tab', urls[i]);
    }
  } else {
    for (const u of urls) {
      args.push('-new-tab', u);
    }
  }
  return args;
}

/**
 * Get the default Firefox profile root directory for a platform.
 * @param {'darwin' | 'win32' | 'linux' | 'other'} platform
 * @returns {string}
 */
export function getFirefoxBaseDir(platform) {
  const home = os.homedir();
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Firefox');
  if (platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Mozilla', 'Firefox');
  return path.join(home, '.mozilla', 'firefox');
}

/**
 * Return candidate Firefox binary paths for a platform.
 * @param {'darwin' | 'win32' | 'linux' | 'other'} platform
 * @returns {string[]}
 */
export function getFirefoxBinaryCandidates(platform) {
  if (platform === 'darwin') {
    return ['/Applications/Firefox.app/Contents/MacOS/firefox', 'firefox'];
  }
  if (platform === 'win32') {
    return [
      'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
      'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
      'firefox.exe',
    ];
  }
  return ['firefox', '/usr/bin/firefox', '/snap/bin/firefox'];
}

/**
 * Create a Firefox adapter (sessionstore reader + CLI opener, no extension required).
 * @param {Object} [config]
 * @param {import('../platform.js').CommandRunner} [config.runner]
 * @param {string} [config.platform]
 * @param {string} [config.profilePath]
 * @param {string} [config.binaryPath]
 */
export function createFirefoxAdapter(config = {}) {
  const runner = config.runner ?? defaultCommandRunner;
  const platform = getPlatform(config.platform);

  async function resolveBinary() {
    if (config.binaryPath) return config.binaryPath;
    for (const candidate of getFirefoxBinaryCandidates(platform)) {
      if (candidate.includes('/') || candidate.includes('\\')) {
        try {
          await fs.access(candidate);
          return candidate;
        } catch {
          continue;
        }
      }
      return candidate;
    }
    return 'firefox';
  }

  async function findSessionFile() {
    /** @type {string[]} */
    const profileDirs = [];
    if (config.profilePath) {
      profileDirs.push(config.profilePath);
    } else {
      const baseDir = getFirefoxBaseDir(platform);
      try {
        const ini = await fs.readFile(path.join(baseDir, 'profiles.ini'), 'utf8');
        const parsed = parseProfilesIni(ini, baseDir);
        for (const p of parsed) profileDirs.push(p.path);
      } catch {
        // Fallback: scan Profiles directory
      }
      if (profileDirs.length === 0) {
        const scanDir = platform === 'darwin' || platform === 'win32' ? path.join(baseDir, 'Profiles') : baseDir;
        try {
          const entries = await fs.readdir(scanDir, { withFileTypes: true });
          for (const e of entries) {
            if (e.isDirectory()) profileDirs.push(path.join(scanDir, e.name));
          }
        } catch {
          return null;
        }
      }
    }

    const candidates = [
      path.join('sessionstore-backups', 'recovery.jsonlz4'),
      path.join('sessionstore-backups', 'recovery.baklz4'),
      'sessionstore.jsonlz4',
    ];

    /** @type {{ file: string, mtimeMs: number } | null} */
    let newest = null;
    for (const dir of profileDirs) {
      for (const rel of candidates) {
        const full = path.join(dir, rel);
        try {
          const stat = await fs.stat(full);
          if (!newest || stat.mtimeMs > newest.mtimeMs) {
            newest = { file: full, mtimeMs: stat.mtimeMs };
          }
        } catch {
          continue;
        }
      }
    }
    return newest?.file ?? null;
  }

  return {
    id: /** @type {const} */ ('firefox'),
    name: APP_NAME,

    /** @returns {import('../types.js').AdapterCapabilities} */
    getCapabilities() {
      return {
        browser: 'firefox',
        platform,
        supported: true,
        canListWindows: true,
        canAppendToWindow: true,
        canCloseSourceTabs: false,
        canTargetSpecificWindow: false,
        mechanism: 'Sessionstore LZ4 reader (recovery.jsonlz4) + Firefox CLI (-new-tab / -new-window)',
        notes: [
          'Firefox does not expose an AppleScript/JXA tab dictionary without extensions.',
          'Reading tabs uses Firefox sessionstore recovery.jsonlz4 (may lag live tabs by ~15s).',
          'Opening tabs via CLI (-new-tab) appends to the most recent open Firefox window.',
          'Closing specific source tabs in Firefox is not supported without Marionette or an extension.',
        ],
      };
    },

    async isRunning() {
      if (platform === 'darwin') {
        const res = await runner('osascript', ['-l', 'JavaScript', '-e', 'Application("Firefox").running()']);
        if (res.code === 0) return res.stdout.trim() === 'true';
      }
      if (platform === 'win32') {
        const res = await runner('tasklist', ['/FI', 'IMAGENAME eq firefox.exe', '/NH']);
        return res.code === 0 && /firefox\.exe/i.test(res.stdout);
      }
      const res = await runner('pgrep', ['-x', 'firefox']);
      return res.code === 0;
    },

    async listWindows() {
      const sessionFile = await findSessionFile();
      if (!sessionFile) {
        const running = await this.isRunning();
        if (!running) throw new BrowserNotRunningError(APP_NAME);
        throw new Error(
          'No Firefox sessionstore file (recovery.jsonlz4) found. Ensure Firefox has an active profile with session restore enabled.'
        );
      }
      const raw = await fs.readFile(sessionFile);
      const decompressed = decompressMozLz4(raw);
      const session = JSON.parse(decompressed.toString('utf8'));
      return parseFirefoxSessionJson(session);
    },

    /**
     * @param {Object} params
     * @param {string | null} params.windowId
     * @param {string[]} params.urls
     * @param {boolean} [params.createNewWindow]
     * @param {boolean} [params.focusTarget]
     * @returns {Promise<{ ok: boolean, windowId: string, created: boolean, openedCount: number }>}
     */
    async openTabs({ windowId, urls, createNewWindow = false }) {
      const binary = await resolveBinary();
      const args = buildFirefoxOpenArgs(urls, { createNewWindow });
      if (args.length === 0) {
        return { ok: true, windowId: windowId ?? 'ff-win-1', created: false, openedCount: 0 };
      }
      const res = await runner(binary, args, { timeout: 20000 });
      if (res.code !== 0) {
        throw new Error(`Firefox CLI failed: ${res.stderr.trim() || res.stdout.trim()}`);
      }
      return {
        ok: true,
        windowId: createNewWindow ? 'ff-win-new' : windowId ?? 'ff-win-1',
        created: Boolean(createNewWindow),
        openedCount: urls.length,
      };
    },

    /**
     * Firefox cannot safely close arbitrary source tabs without extensions or Marionette.
     * @param {string} _windowId
     * @param {number[]} indices
     * @returns {Promise<{ ok: boolean, closed: number, unsupported: boolean }>}
     */
    async closeTabs(_windowId, indices) {
      if (indices.length === 0) return { ok: true, closed: 0, unsupported: false };
      return { ok: false, closed: 0, unsupported: true };
    },
  };
}
