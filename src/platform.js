// @ts-check
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

/**
 * @typedef {Object} CommandResult
 * @property {string} stdout
 * @property {string} stderr
 * @property {number} code
 */

/**
 * @typedef {(cmd: string, args: string[], options?: { timeout?: number }) => Promise<CommandResult>} CommandRunner
 */

/**
 * Default OS command runner using execFile (no shell injection).
 * @type {CommandRunner}
 */
export async function defaultCommandRunner(cmd, args, options = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: options.timeout ?? 15000,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
    });
    return { stdout: String(stdout ?? ''), stderr: String(stderr ?? ''), code: 0 };
  } catch (err) {
    const e = /** @type {{ stdout?: string, stderr?: string, code?: number, message?: string }} */ (err);
    return {
      stdout: String(e.stdout ?? ''),
      stderr: String(e.stderr ?? e.message ?? ''),
      code: typeof e.code === 'number' ? e.code : 1,
    };
  }
}

/**
 * Escape a string for safe embedding inside an AppleScript double-quoted literal.
 * @param {string} value
 * @returns {string}
 */
export function escapeAppleScriptString(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n');
}

/**
 * Escape a string for safe embedding inside a JXA (JavaScript for Automation) script via JSON.stringify.
 * @param {unknown} value
 * @returns {string}
 */
export function toJxaLiteral(value) {
  return JSON.stringify(value);
}

/**
 * Check current OS platform name.
 * @param {string} [overridePlatform]
 * @returns {'darwin' | 'win32' | 'linux' | 'other'}
 */
export function getPlatform(overridePlatform) {
  const p = overridePlatform ?? process.platform;
  if (p === 'darwin' || p === 'win32' || p === 'linux') return p;
  return 'other';
}
