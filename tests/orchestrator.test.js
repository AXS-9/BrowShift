import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BrowserNotRunningError } from '../src/errors.js';
import { BrowShiftOrchestrator } from '../src/orchestrator.js';
import { createServer } from '../src/server.js';

function createMockAdapters({ targetRunning = true, firefoxTarget = false } = {}) {
  const opened = [];
  const closed = [];

  const chrome = {
    id: 'chrome',
    name: 'Google Chrome',
    getCapabilities: () => ({
      browser: 'chrome',
      platform: 'darwin',
      supported: true,
      canListWindows: true,
      canAppendToWindow: true,
      canCloseSourceTabs: true,
      canTargetSpecificWindow: true,
      mechanism: 'mock',
      notes: [],
    }),
    isRunning: async () => true,
    listWindows: async () => [
      {
        id: 'c1',
        index: 1,
        title: 'Chrome Main',
        activeTabIndex: 1,
        tabs: [
          { index: 1, title: 'GitHub', url: 'https://github.com', isActive: true },
          { index: 2, title: 'Docs', url: 'https://nodejs.org', isActive: false },
        ],
      },
    ],
    openTabs: async (args) => {
      opened.push({ browser: 'chrome', ...args });
      return { ok: true, windowId: args.windowId ?? 'c-new', created: Boolean(args.createNewWindow), openedCount: args.urls.length };
    },
    closeTabs: async (winId, indices) => {
      closed.push({ browser: 'chrome', winId, indices });
      return { ok: true, closed: indices.length };
    },
  };

  const safari = {
    id: 'safari',
    name: 'Safari',
    getCapabilities: () => ({
      browser: 'safari',
      platform: 'darwin',
      supported: true,
      canListWindows: true,
      canAppendToWindow: true,
      canCloseSourceTabs: true,
      canTargetSpecificWindow: true,
      mechanism: 'mock',
      notes: [],
    }),
    isRunning: async () => targetRunning,
    listWindows: async () => {
      if (!targetRunning) throw new BrowserNotRunningError('Safari');
      return [
        {
          id: 's1',
          index: 1,
          title: 'Safari Work',
          activeTabIndex: 1,
          tabs: [{ index: 1, title: 'Start Page', url: 'favorites://', isActive: true, isBlank: true }],
        },
      ];
    },
    openTabs: async (args) => {
      opened.push({ browser: 'safari', ...args });
      return { ok: true, windowId: args.windowId ?? 's-new', created: Boolean(args.createNewWindow), openedCount: args.urls.length };
    },
    closeTabs: async (winId, indices) => {
      closed.push({ browser: 'safari', winId, indices });
      return { ok: true, closed: indices.length };
    },
  };

  const firefox = {
    id: 'firefox',
    name: 'Firefox',
    getCapabilities: () => ({
      browser: 'firefox',
      platform: 'darwin',
      supported: true,
      canListWindows: true,
      canAppendToWindow: true,
      canCloseSourceTabs: false,
      canTargetSpecificWindow: false,
      mechanism: 'mock',
      notes: [],
    }),
    isRunning: async () => firefoxTarget,
    listWindows: async () => [
      {
        id: 'ff-win-1',
        index: 1,
        title: 'Firefox Main',
        activeTabIndex: 1,
        tabs: [{ index: 1, title: 'Mozilla', url: 'https://mozilla.org', isActive: true }],
      },
    ],
    openTabs: async (args) => {
      opened.push({ browser: 'firefox', ...args });
      return { ok: true, windowId: 'ff-win-1', created: Boolean(args.createNewWindow), openedCount: args.urls.length };
    },
    closeTabs: async () => ({ ok: false, closed: 0, unsupported: true }),
  };

  return { adapters: { chrome, safari, firefox }, opened, closed };
}

describe('orchestrator and local HTTP API', () => {
  it('transfers all Chrome tabs into Safari and replaces blank start tab', async () => {
    const { adapters, opened, closed } = createMockAdapters({ targetRunning: true });
    const orch = new BrowShiftOrchestrator({ adapters });

    const res = await orch.transfer({
      source: { browser: 'chrome', mode: 'all' },
      target: { browser: 'safari' },
      options: { closeSource: true, replaceBlankTarget: true },
    });

    assert.equal(res.ok, true);
    assert.equal(res.transferredCount, 2);
    assert.equal(res.closedBlankTargetCount, 1);
    assert.equal(res.closedSourceCount, 2);
    assert.equal(opened.length, 1);
    assert.deepEqual(opened[0].urls, ['https://github.com', 'https://nodejs.org']);
    assert.equal(closed.length, 2);
    assert.equal(orch.getHistory().length, 1);
  });

  it('creates target window when target browser is not running and createIfNotRunning=true', async () => {
    const { adapters, opened } = createMockAdapters({ targetRunning: false });
    const orch = new BrowShiftOrchestrator({ adapters });

    const res = await orch.transfer({
      source: { browser: 'chrome', mode: 'active' },
      target: { browser: 'safari', createIfNotRunning: true },
    });

    assert.equal(res.ok, true);
    assert.equal(res.plan.willCreateTargetWindow, true);
    assert.equal(opened[0].createNewWindow, true);
  });

  it('warns honestly when closeSource is requested on Firefox', async () => {
    const { adapters } = createMockAdapters({ firefoxTarget: true });
    const orch = new BrowShiftOrchestrator({ adapters });

    const res = await orch.transfer({
      source: { browser: 'firefox', mode: 'all' },
      target: { browser: 'chrome' },
      options: { closeSource: true },
    });

    assert.equal(res.ok, true);
    assert.equal(res.closedSourceCount, 0);
    assert.ok(res.warnings.some((w) => w.includes('Firefox')));
  });

  it('serves /api/doctor and /api/transfer cleanly via HTTP handler', async () => {
    const { Readable } = await import('node:stream');
    const { adapters } = createMockAdapters({ targetRunning: true });
    const orch = new BrowShiftOrchestrator({ adapters });
    const server = createServer({ orchestrator: orch });

    async function invoke(method, url, bodyObj) {
      const reqBody = bodyObj ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
      const req = Readable.from(reqBody ? [reqBody] : []);
      req.method = method;
      req.url = url;
      req.headers = { 'content-type': 'application/json' };

      return new Promise((resolve) => {
        const chunks = [];
        const res = {
          statusCode: 200,
          headers: {},
          writeHead(status, headers) {
            this.statusCode = status;
            this.headers = headers || {};
          },
          end(data) {
            if (data) chunks.push(Buffer.isBuffer(data) ? data : Buffer.from(data));
            const text = Buffer.concat(chunks).toString('utf8');
            resolve({ status: this.statusCode, text, json: () => JSON.parse(text) });
          },
        };
        server.emit('request', req, res);
      });
    }

    const doctorRes = await invoke('GET', '/api/doctor');
    assert.equal(doctorRes.status, 200);
    const doctorJson = doctorRes.json();
    assert.equal(doctorJson.browsers.length, 3);

    const xferRes = await invoke('POST', '/api/transfer', {
      source: { browser: 'chrome', mode: 'all' },
      target: { browser: 'safari' },
      options: { dryRun: true },
    });
    assert.equal(xferRes.status, 200);
    const xferJson = xferRes.json();
    assert.equal(xferJson.dryRun, true);
    assert.equal(xferJson.transferredCount, 2);
  });
});
