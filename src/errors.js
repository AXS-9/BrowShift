// @ts-check

/**
 * Base error class for BrowShift domain errors.
 */
export class BrowShiftError extends Error {
  /**
   * @param {string} message
   * @param {string} code
   * @param {Record<string, unknown>} [details]
   */
  constructor(message, code, details = {}) {
    super(message);
    this.name = this.constructor.name;
    this.code = code;
    this.details = details;
  }
}

/**
 * Raised when OS automation/accessibility permissions are missing.
 */
export class PermissionError extends BrowShiftError {
  /**
   * @param {string} browser
   * @param {string} hint
   * @param {string} [rawError]
   */
  constructor(browser, hint, rawError = '') {
    super(`Automation permission required to control ${browser}. ${hint}`, 'PERMISSION_DENIED', {
      browser,
      hint,
      rawError,
    });
  }
}

/**
 * Raised when a requested browser is not currently running.
 */
export class BrowserNotRunningError extends BrowShiftError {
  /**
   * @param {string} browser
   */
  constructor(browser) {
    super(
      `${browser} is not currently running. Launch it first or pass --launch / createIfNotRunning.`,
      'BROWSER_NOT_RUNNING',
      { browser }
    );
  }
}

/**
 * Raised when a specified window cannot be found.
 */
export class WindowNotFoundError extends BrowShiftError {
  /**
   * @param {string} browser
   * @param {string | number} selector
   */
  constructor(browser, selector) {
    super(`No matching window found in ${browser} for selector "${selector}".`, 'WINDOW_NOT_FOUND', {
      browser,
      selector,
    });
  }
}

/**
 * Raised when an adapter feature is not supported on the current OS.
 */
export class UnsupportedPlatformError extends BrowShiftError {
  /**
   * @param {string} browser
   * @param {string} platform
   * @param {string} [reason]
   */
  constructor(browser, platform, reason = '') {
    const suffix = reason ? ` ${reason}` : '';
    super(`${browser} automation is not supported on platform "${platform}".${suffix}`, 'UNSUPPORTED_PLATFORM', {
      browser,
      platform,
      reason,
    });
  }
}

/**
 * Inspect stderr/stdout from osascript and detect macOS TCC automation denials.
 * @param {string} text
 * @returns {boolean}
 */
export function isMacAutomationPermissionError(text) {
  if (!text) return false;
  return /(-1743|Not authorized to send Apple events|errAEEventNotPermitted|assistive access|not allowed assistive)/i.test(
    text
  );
}

/**
 * Build a clear macOS permission remediation hint for a browser app.
 * @param {string} appName
 * @returns {string}
 */
export function getMacPermissionHint(appName) {
  return `Grant access in System Settings -> Privacy & Security -> Automation -> allow your terminal (or Node) to control "${appName}".`;
}
