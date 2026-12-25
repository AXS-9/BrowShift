#!/usr/bin/env node
// @ts-check
import { BrowShiftOrchestrator } from './orchestrator.js';
import { startServer } from './server.js';
import { BROWSER_LABELS, SUPPORTED_BROWSERS } from './types.js';
import { parseTabIndices } from './urls.js';

/**
 * Parse CLI arguments into command + flags object.
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  const args = argv.slice(2);
  const command = args[0] && !args[0].startsWith('-') ? args[0] : 'help';
  /** @type {Record<string, string | boolean>} */
  const flags = {};

  for (let i = command === 'help' && args[0]?.startsWith('-') ? 0 : 1; i < args.length; i++) {
    const token = args[i];
    if (!token.startsWith('--')) continue;
    const eq = token.indexOf('=');
    if (eq !== -1) {
      flags[token.slice(2, eq)] = token.slice(eq + 1);
      continue;
    }
    const key = token.slice(2);
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return { command, flags };
}

function printHelp() {
  console.log(`
BrowShift — Local, zero-extension browser tab & window transfer tool

Usage:
  browshift doctor
  browshift list [--browser chrome|safari|firefox] [--json]
  browshift transfer --from <browser> --to <browser> [options]
  browshift ui [--port 4747]

Transfer Options:
  --from <browser>            Source browser (chrome | safari | firefox)
  --to <browser>              Target browser (chrome | safari | firefox)
  --source-window <selector>  Window ID, 1-based index, or title substring
  --target-window <selector>  Target window ID, 1-based index, or title substring
  --tabs <mode>               active | all | indices like "1,3,5" or "2-4" (default: active)
  --close-source              Close transferred source tabs (safe: skips untransferred)
  --keep-blank-target         Keep empty/blank tab in target window
  --allow-duplicates          Do not skip URLs already open in target window
  --non-http <policy>         skip | warn | allow (default: skip)
  --new-window                Create a new target window instead of appending
  --launch                    Create target window if target browser is not running
  --focus                     Bring target browser window to front after transfer
  --dry-run                   Preview exact transfer plan without modifying browsers
  --json                      Output machine-readable JSON

Examples:
  browshift list --browser chrome
  browshift transfer --from chrome --to safari --tabs all --dry-run
  browshift transfer --from chrome --to firefox --tabs 1,3-5 --close-source
  browshift ui --port 4747
`.trim());
}

/**
 * Print transfer result concisely.
 * @param {import('./types.js').TransferResult} result
 */
function printTransferResult(result) {
  const modeTag = result.dryRun ? '[DRY RUN]' : result.ok ? '[DONE]' : '[FAILED]';
  const fromLabel = BROWSER_LABELS[result.plan.sourceBrowser];
  const toLabel = BROWSER_LABELS[result.plan.targetBrowser];

  console.log(`\n${modeTag} ${fromLabel} -> ${toLabel}`);
  console.log(
    `  Source window: #${result.plan.sourceWindow.index} "${result.plan.sourceWindow.title || result.plan.sourceWindow.id}"`
  );
  if (result.plan.willCreateTargetWindow) {
    console.log('  Target window: (create new window)');
  } else if (result.plan.targetWindow) {
    console.log(
      `  Target window: #${result.plan.targetWindow.index} "${result.plan.targetWindow.title || result.plan.targetWindow.id}" (${result.plan.targetWindow.tabs.length} existing tabs)`
    );
  }
  console.log(`  To transfer:   ${result.plan.toTransfer.length}`);
  for (const tab of result.plan.toTransfer) {
    console.log(`    + [${tab.index}] ${tab.title || '(no title)'} — ${tab.url}`);
  }

  if (result.plan.skipped.length > 0) {
    console.log(`  Skipped:       ${result.plan.skipped.length}`);
    for (const item of result.plan.skipped) {
      console.log(`    - [${item.tab.index}] (${item.reason}) ${item.message}`);
    }
  }

  if (result.plan.blankTabsToClose.length > 0) {
    console.log(
      `  Blank target tabs to close after append: ${result.plan.blankTabsToClose.map((t) => `#${t.index}`).join(', ')}`
    );
  }
  if (!result.dryRun) {
    console.log(
      `  Summary: transferred=${result.transferredCount}, skipped=${result.skippedCount}, closedSource=${result.closedSourceCount}, closedBlank=${result.closedBlankTargetCount}`
    );
  }
  for (const w of result.warnings) console.log(`  WARN: ${w}`);
  for (const e of result.errors) console.error(`  ERROR: ${e}`);
}

/**
 * Main CLI entrypoint.
 * @param {string[]} [argv]
 */
export async function main(argv = process.argv) {
  const { command, flags } = parseCliArgs(argv);
  const asJson = Boolean(flags.json);
  const orchestrator = new BrowShiftOrchestrator();

  if (command === 'help' || flags.help) {
    printHelp();
    return 0;
  }

  if (command === 'ui') {
    const port = Number(flags.port ?? 4747);
    await startServer({ port, orchestrator });
    return 0;
  }

  if (command === 'doctor') {
    const report = await orchestrator.doctor();
    if (asJson) {
      console.log(JSON.stringify(report, null, 2));
      return 0;
    }
    console.log(`\nBrowShift Doctor (${report.platform}, Node ${report.nodeVersion})\n`);
    for (const b of report.browsers) {
      const status = b.running ? `RUNNING (${b.windowCount} window(s))` : b.capabilities.supported ? 'NOT RUNNING' : 'UNSUPPORTED';
      console.log(`- ${b.label}: ${status}`);
      console.log(`  Mechanism: ${b.capabilities.mechanism}`);
      console.log(
        `  Caps: list=${b.capabilities.canListWindows}, append=${b.capabilities.canAppendToWindow}, close=${b.capabilities.canCloseSourceTabs}, targetWin=${b.capabilities.canTargetSpecificWindow}`
      );
      if (b.error) console.log(`  Note/Error: ${b.error}`);
      for (const note of b.capabilities.notes) console.log(`  * ${note}`);
    }
    return 0;
  }

  if (command === 'list') {
    const browserFlag = flags.browser ? String(flags.browser).toLowerCase() : null;
    if (browserFlag) {
      if (!SUPPORTED_BROWSERS.includes(/** @type {any} */ (browserFlag))) {
        console.error(`Unknown browser "${browserFlag}". Use chrome, safari, or firefox.`);
        return 1;
      }
      const windows = await orchestrator.listWindows(/** @type {any} */ (browserFlag));
      if (asJson) {
        console.log(JSON.stringify({ browser: browserFlag, windows }, null, 2));
        return 0;
      }
      console.log(`\n${BROWSER_LABELS[/** @type {'chrome'|'safari'|'firefox'} */ (browserFlag)]} (${windows.length} window(s)):`);
      for (const w of windows) {
        console.log(`  Window #${w.index} [id=${w.id}] "${w.title}" (${w.tabs.length} tab(s))`);
        for (const t of w.tabs) {
          console.log(`    ${t.isActive ? '*' : ' '} [${t.index}] ${t.title || '(no title)'} — ${t.url || '(blank)'}`);
        }
      }
      return 0;
    }

    const all = await orchestrator.listAllWindows();
    if (asJson) {
      console.log(JSON.stringify(all, null, 2));
      return 0;
    }
    for (const id of SUPPORTED_BROWSERS) {
      const entry = all[id];
      console.log(`\n${BROWSER_LABELS[id]}: ${entry.running ? `${entry.windows.length} window(s)` : entry.error || 'not running'}`);
      for (const w of entry.windows) {
        console.log(`  Window #${w.index} [id=${w.id}] "${w.title}" (${w.tabs.length} tab(s))`);
        for (const t of w.tabs) {
          console.log(`    ${t.isActive ? '*' : ' '} [${t.index}] ${t.title || '(no title)'} — ${t.url || '(blank)'}`);
        }
      }
    }
    return 0;
  }

  if (command === 'transfer') {
    const from = String(flags.from ?? '').toLowerCase();
    const to = String(flags.to ?? '').toLowerCase();
    if (!SUPPORTED_BROWSERS.includes(/** @type {any} */ (from)) || !SUPPORTED_BROWSERS.includes(/** @type {any} */ (to))) {
      console.error('Both --from and --to are required (chrome | safari | firefox).');
      return 1;
    }

    const tabsRaw = String(flags.tabs ?? 'active').trim().toLowerCase();
    /** @type {'active' | 'all' | 'indices'} */
    let mode = 'active';
    /** @type {number[]} */
    let indices = [];
    if (tabsRaw === 'all') {
      mode = 'all';
    } else if (tabsRaw === 'active' || tabsRaw === '') {
      mode = 'active';
    } else {
      mode = 'indices';
      indices = parseTabIndices(tabsRaw);
    }

    const nonHttpRaw = String(flags['non-http'] ?? 'skip').toLowerCase();
    const nonHttpPolicy = nonHttpRaw === 'warn' || nonHttpRaw === 'allow' ? nonHttpRaw : 'skip';

    const result = await orchestrator.transfer({
      source: {
        browser: /** @type {any} */ (from),
        windowSelector: flags['source-window'] ? String(flags['source-window']) : undefined,
        mode,
        indices,
      },
      target: {
        browser: /** @type {any} */ (to),
        windowSelector: flags['target-window'] ? String(flags['target-window']) : undefined,
        createIfNotRunning: Boolean(flags.launch),
        createNewWindow: Boolean(flags['new-window']),
      },
      options: {
        closeSource: Boolean(flags['close-source']),
        replaceBlankTarget: !Boolean(flags['keep-blank-target']),
        skipDuplicates: !Boolean(flags['allow-duplicates']),
        nonHttpPolicy,
        focusTarget: Boolean(flags.focus),
        dryRun: Boolean(flags['dry-run']),
      },
    });

    if (asJson) {
      console.log(JSON.stringify(result, null, 2));
    } else {
      printTransferResult(result);
    }
    return result.ok ? 0 : 1;
  }

  console.error(`Unknown command: "${command}". Run "browshift help" for usage.`);
  return 1;
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('cli.js')) {
  main().then(
    (code) => process.exit(code),
    (err) => {
      console.error(`\nError: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
  );
}
