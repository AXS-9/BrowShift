// @ts-check
import { createChromeAdapter } from './chrome.js';
import { createFirefoxAdapter } from './firefox.js';
import { createSafariAdapter } from './safari.js';

/**
 * Create a map of all built-in browser adapters.
 * @param {Object} [options]
 * @param {import('../platform.js').CommandRunner} [options.runner]
 * @param {string} [options.platform]
 * @returns {Record<import('../types.js').BrowserId, ReturnType<typeof createChromeAdapter> | ReturnType<typeof createSafariAdapter> | ReturnType<typeof createFirefoxAdapter>>}
 */
export function createAdapters(options = {}) {
  return {
    chrome: createChromeAdapter({ runner: options.runner, platform: options.platform }),
    safari: createSafariAdapter({ runner: options.runner, platform: options.platform }),
    firefox: createFirefoxAdapter({ runner: options.runner, platform: options.platform }),
  };
}
