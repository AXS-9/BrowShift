// @ts-check

/** @typedef {'blank' | 'http' | 'internal' | 'special' | 'invalid'} UrlKind */

const BLANK_URL_EXACT = new Set([
  '',
  'about:blank',
  'about:newtab',
  'about:home',
  'about:welcome',
  'about:privatebrowsing',
  'chrome://newtab',
  'chrome://newtab/',
  'chrome://new-tab-page',
  'chrome://new-tab-page/',
  'chrome-search://local-ntp/local-ntp.html',
  'edge://newtab',
  'edge://newtab/',
  'favorites://',
  'favorites:///',
  'topsites://',
  'startpage://',
  'missing value',
]);

const INTERNAL_SCHEMES = new Set([
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'chrome-untrusted:',
  'devtools:',
  'edge:',
  'brave:',
  'vivaldi:',
  'opera:',
  'about:',
  'moz-extension:',
  'resource:',
  'view-source:',
  'safari-extension:',
  'safari-web-extension:',
  'favorites:',
  'topsites:',
  'webkit:',
]);

const SPECIAL_SCHEMES = new Set(['file:', 'data:', 'blob:', 'javascript:', 'ftp:', 'mailto:']);

/**
 * Check whether a URL represents a blank/new-tab page.
 * @param {string | null | undefined} rawUrl
 * @returns {boolean}
 */
export function isBlankUrl(rawUrl) {
  if (rawUrl == null) return true;
  const trimmed = String(rawUrl).trim().toLowerCase();
  if (BLANK_URL_EXACT.has(trimmed)) return true;
  if (trimmed === 'null' || trimmed === 'undefined') return true;
  return false;
}

/**
 * Classify a URL string into a semantic category.
 * @param {string | null | undefined} rawUrl
 * @returns {{ kind: UrlKind, scheme: string, normalized: string }}
 */
export function classifyUrl(rawUrl) {
  if (isBlankUrl(rawUrl)) {
    return { kind: 'blank', scheme: '', normalized: '' };
  }

  const trimmed = String(rawUrl).trim();
  const schemeMatch = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*:)/);
  const scheme = schemeMatch ? schemeMatch[1].toLowerCase() : '';

  if (!scheme) {
    return { kind: 'invalid', scheme: '', normalized: trimmed };
  }

  if (scheme === 'http:' || scheme === 'https:') {
    return {
      kind: 'http',
      scheme,
      normalized: normalizeUrl(trimmed),
    };
  }

  if (INTERNAL_SCHEMES.has(scheme)) {
    return {
      kind: 'internal',
      scheme,
      normalized: trimmed.toLowerCase(),
    };
  }

  if (SPECIAL_SCHEMES.has(scheme)) {
    return {
      kind: 'special',
      scheme,
      normalized: trimmed,
    };
  }

  return { kind: 'special', scheme, normalized: trimmed };
}

/**
 * Normalize an http(s) URL for duplicate detection (lowercase host, strip trailing slash on bare root, preserve query & path).
 * @param {string} rawUrl
 * @returns {string}
 */
export function normalizeUrl(rawUrl) {
  const trimmed = String(rawUrl ?? '').trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    u.protocol = u.protocol.toLowerCase();
    u.hostname = u.hostname.toLowerCase();
    // Drop default ports
    if ((u.protocol === 'http:' && u.port === '80') || (u.protocol === 'https:' && u.port === '443')) {
      u.port = '';
    }
    // Normalize bare root trailing slash
    if (u.pathname === '/' && !u.search && !u.hash) {
      return `${u.protocol}//${u.host}`;
    }
    // Strip lone empty fragment
    const result = u.toString();
    return result.endsWith('#') ? result.slice(0, -1) : result;
  } catch {
    return trimmed;
  }
}

/**
 * Parse a human-friendly tab index expression like "1,3,5" or "2-4" into sorted unique 1-based integers.
 * @param {string | number[]} input
 * @returns {number[]}
 */
export function parseTabIndices(input) {
  if (Array.isArray(input)) {
    return [...new Set(input.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n >= 1))].sort(
      (a, b) => a - b
    );
  }

  const parts = String(input ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  /** @type {Set<number>} */
  const result = new Set();

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      if (start >= 1 && end >= 1) {
        const lo = Math.min(start, end);
        const hi = Math.max(start, end);
        for (let i = lo; i <= hi; i++) result.add(i);
      }
      continue;
    }

    const single = Number(part);
    if (Number.isInteger(single) && single >= 1) {
      result.add(single);
    } else {
      throw new Error(`Invalid tab index expression: "${part}". Use positive integers or ranges like "1,3-5".`);
    }
  }

  return [...result].sort((a, b) => a - b);
}

/**
 * Check if a browser-internal URL is compatible with the target browser.
 * @param {string} url
 * @param {'chrome' | 'safari' | 'firefox'} sourceBrowser
 * @param {'chrome' | 'safari' | 'firefox'} targetBrowser
 * @returns {boolean}
 */
export function isInternalUrlCompatible(url, sourceBrowser, targetBrowser) {
  const { kind, scheme } = classifyUrl(url);
  if (kind !== 'internal') return true;
  if (sourceBrowser === targetBrowser) return true;
  if (scheme === 'about:') return true;
  return false;
}
