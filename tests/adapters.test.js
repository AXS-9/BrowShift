import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sortIndicesDescending } from '../src/adapters/base.js';
import {
  buildChromeCliArgs,
  buildChromeCloseTabsScript,
  buildChromeListScript,
  buildChromeOpenTabsScript,
  createChromeAdapter,
  parseChromeWindowsJson,
} from '../src/adapters/chrome.js';
import {
  buildFirefoxOpenArgs,
  decompressMozLz4,
  parseFirefoxSessionJson,
  parseProfilesIni,
} from '../src/adapters/firefox.js';
import {
  buildSafariCloseTabsScript,
  buildSafariOpenTabsScript,
  parseSafariWindowsJson,
} from '../src/adapters/safari.js';
import { PermissionError, UnsupportedPlatformError } from '../src/errors.js';

/**
 * Helper: encode a raw buffer into mozLz40\0 format using literal-only blocks for testing.
 */
function encodeMozLz4LiteralOnly(payload) {
  const magic = Buffer.from('mozLz40\0', 'ascii');
  const sizeBuf = Buffer.alloc(4);
  sizeBuf.writeUInt32LE(payload.length, 0);

  const chunks = [];
  let len = payload.length;
  if (len < 15) {
    chunks.push(Buffer.from([len << 4]));
  } else {
    chunks.push(Buffer.from([0xf0]));
    len -= 15;
    while (len >= 255) {
      chunks.push(Buffer.from([255]));
      len -= 255;
    }
    chunks.push(Buffer.from([len]));
  }
  chunks.push(payload);
  return Buffer.concat([magic, sizeBuf, ...chunks]);
}

describe('browser adapters', () => {
  it('sorts close indices descending and deduplicates', () => {
    assert.deepEqual(sortIndicesDescending([2, 5, 1, 5, 3]), [5, 3, 2, 1]);
  });

  it('builds valid Chrome JXA scripts and parses window JSON', () => {
    const listScript = buildChromeListScript('Google Chrome');
    assert.ok(listScript.includes('Application("Google Chrome")'));

    const openScript = buildChromeOpenTabsScript({
      windowId: '42',
      urls: ['https://a.com', 'https://b.com'],
    });
    assert.ok(openScript.includes('https://a.com'));
    assert.ok(openScript.includes('"42"'));

    const closeScript = buildChromeCloseTabsScript('42', [1, 4, 2]);
    assert.ok(closeScript.includes('[4,2,1]'));

    const parsed = parseChromeWindowsJson(
      JSON.stringify({
        running: true,
        windows: [
          {
            id: '42',
            index: 1,
            title: 'Work',
            activeTabIndex: 2,
            tabs: [
              { index: 1, title: 'One', url: 'https://one.com', isActive: false },
              { index: 2, title: 'New Tab', url: 'chrome://newtab/', isActive: true },
            ],
          },
        ],
      })
    );
    assert.equal(parsed.running, true);
    assert.equal(parsed.windows[0].tabs[1].isBlank, true);
    assert.deepEqual(buildChromeCliArgs(['https://a.com'], { newWindow: true }), ['--new-window', 'https://a.com']);
  });

  it('detects macOS TCC automation permission errors in Chrome adapter', async () => {
    const adapter = createChromeAdapter({
      platform: 'darwin',
      runner: async () => ({
        stdout: '',
        stderr: 'execution error: Not authorized to send Apple events to Google Chrome. (-1743)',
        code: 1,
      }),
    });
    await assert.rejects(() => adapter.listWindows(), PermissionError);
  });

  it('returns UnsupportedPlatformError for Chrome JXA listing on Windows', async () => {
    const adapter = createChromeAdapter({ platform: 'win32' });
    await assert.rejects(() => adapter.listWindows(), UnsupportedPlatformError);
  });

  it('builds Safari JXA scripts and parses Safari blank tabs', () => {
    const openScript = buildSafariOpenTabsScript({ windowId: '7', urls: ['https://example.com'] });
    assert.ok(openScript.includes('Application("Safari")'));
    const closeScript = buildSafariCloseTabsScript('7', [1, 3]);
    assert.ok(closeScript.includes('[3,1]'));

    const parsed = parseSafariWindowsJson(
      JSON.stringify({
        running: true,
        windows: [
          {
            id: '7',
            index: 1,
            title: 'Start Page',
            activeTabIndex: 1,
            tabs: [{ index: 1, title: 'Start Page', url: 'favorites://', isActive: true }],
          },
        ],
      })
    );
    assert.equal(parsed.windows[0].tabs[0].isBlank, true);
  });

  it('decompresses mozLz4 buffers and parses Firefox profiles.ini & session JSON', () => {
    const original = Buffer.from(JSON.stringify({ windows: [{ selected: 1, tabs: [] }] }), 'utf8');
    const compressed = encodeMozLz4LiteralOnly(original);
    const out = decompressMozLz4(compressed);
    assert.equal(out.toString('utf8'), original.toString('utf8'));

    const ini = `
[Profile0]
Name=default-release
IsRelative=1
Path=Profiles/abc.default-release
Default=1
`;
    const profiles = parseProfilesIni(ini, '/tmp/firefox');
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0].isDefault, true);
    assert.ok(profiles[0].path.includes('abc.default-release'));

    const windows = parseFirefoxSessionJson({
      windows: [
        {
          selected: 2,
          tabs: [
            { index: 1, entries: [{ title: 'First', url: 'https://first.example.com' }] },
            {
              index: 2,
              entries: [
                { title: 'Old', url: 'https://old.example.com' },
                { title: 'Current', url: 'https://current.example.com' },
              ],
            },
          ],
        },
      ],
    });
    assert.equal(windows.length, 1);
    assert.equal(windows[0].tabs[1].url, 'https://current.example.com');
    assert.equal(windows[0].tabs[1].isActive, true);

    assert.deepEqual(buildFirefoxOpenArgs(['https://a.com', 'https://b.com']), [
      '-new-tab',
      'https://a.com',
      '-new-tab',
      'https://b.com',
    ]);
    assert.deepEqual(buildFirefoxOpenArgs(['https://a.com', 'https://b.com'], { createNewWindow: true }), [
      '-new-window',
      'https://a.com',
      '-new-tab',
      'https://b.com',
    ]);
  });
});
