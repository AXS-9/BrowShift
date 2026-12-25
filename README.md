# BrowShift

A local, **zero-browser-extension** tool that transfers 1 tab, specific tab indices, or an entire window's tabs between **Google Chrome**, **Safari**, and **Firefox** — appending cleanly into an existing target window (or replacing a single/trailing blank tab safely).

No Chrome extensions, no Safari extensions, no Firefox add-ons, and zero npm dependencies. Built on pure Node.js (v20+).

---

## Architecture

```text
BrowShift/
├── package.json
├── scripts/check.js              # Syntax checker (`node --check` across all JS files)
├── src/
│   ├── types.js                  # Core data models (JSDoc typedefs) & constants
│   ├── errors.js                 # Typed errors + macOS TCC permission error detection
│   ├── platform.js               # OS detection, safe execFile runner, AppleScript/JXA escaping
│   ├── urls.js                   # Blank/internal/special URL classification, normalization, index parser
│   ├── engine/
│   │   ├── window-selector.js    # Window matching (ID, index, title, tab URL) & blank-tab detection
│   │   └── transfer.js           # Pure planner + safe ordered executor (open -> close blank -> close source)
│   ├── adapters/
│   │   ├── base.js               # Shared tab normalization & descending close-index helper
│   │   ├── chrome.js             # macOS JXA adapter (+ Linux/Windows CLI & CDP fallback notes)
│   │   ├── safari.js             # macOS JXA adapter (+ non-macOS unsupported fallback)
│   │   ├── firefox.js            # Cross-platform sessionstore LZ4 decoder + CLI (-new-tab/-new-window)
│   │   └── index.js              # Adapter factory
│   ├── orchestrator.js           # High-level service combining adapters, engine, doctor, history
│   ├── cli.js                    # CLI (`doctor`, `list`, `transfer`, `ui`)
│   └── server.js                 # Zero-dep local HTTP server (127.0.0.1) + REST API
├── ui/
│   ├── index.html                # Local macOS-style web UI
│   ├── styles.css                # Cluely x Wispr Flow light design system
│   └── app.js                    # Live window inspector, dry-run preview, transfer trigger
└── tests/
    ├── urls.test.js
    ├── window-selector.test.js
    ├── transfer.test.js
    ├── adapters.test.js
    └── orchestrator.test.js
```

---

## Quick Start

```bash
# Run syntax check across all files
npm run check

# Run automated unit + integration tests
npm test

# Inspect OS automation status and browser capabilities
node src/cli.js doctor

# List open windows & tabs
node src/cli.js list
node src/cli.js list --browser chrome

# Preview (dry-run) transferring all Chrome tabs into an existing Safari window
node src/cli.js transfer --from chrome --to safari --tabs all --dry-run

# Transfer specific tabs (1, 3, 4, 5) from Chrome to Firefox
node src/cli.js transfer --from chrome --to firefox --tabs 1,3-5

# Transfer and safely close ONLY the successfully transferred source tabs
node src/cli.js transfer --from chrome --to safari --tabs all --close-source

# Launch the local web UI (no extension needed)
node src/cli.js ui --port 4747
```

---

## Safety Guarantees

1. **Append First, Close Later:** Transferred tabs are always opened in the target window **before** any blank target tab or source tab is closed, so a window never closes accidentally if opening fails.
2. **Reverse-Order Tab Closing:** Source tabs are always closed from highest 1-based index to lowest so earlier indices never shift mid-operation.
3. **Skip Untransferred Source Tabs:** With `--close-source`, skipped tabs (duplicates, blank pages, or incompatible internal URLs like `chrome://settings` going to Safari) are never closed.
4. **Dry-Run Mode:** Use `--dry-run` (or **Preview Plan** in the local UI) to inspect every transfer, skip reason, and warning before touching any browser.

---

## Required OS Permissions & Platform Notes

### macOS (Primary)
- **Google Chrome & Safari:** Grant Automation permission when prompted, or configure manually:
  `System Settings -> Privacy & Security -> Automation -> [Your Terminal / Node]` → enable **Google Chrome** and **Safari**.
- **Missing permissions:** BrowShift detects macOS TCC error `-1743` (`Not authorized to send Apple events`) and prints the exact remediation path.
- **Firefox:** Firefox does not expose an AppleScript/JXA tab dictionary without extensions. BrowShift uses:
  - A built-in pure-JS **Mozilla LZ4 (`mozLz40\0`)** decoder to read `sessionstore-backups/recovery.jsonlz4` (may lag live tabs by ~15s).
  - The Firefox CLI (`-new-tab` / `-new-window`) to append tabs to the most recent open window.
  - Because Firefox CLI cannot selectively close arbitrary source tabs or guarantee targeting a non-most-recent window, BrowShift surfaces a clear warning rather than failing silently.

### Windows & Linux Fallbacks
- **Safari:** Not available on Windows/Linux (returns a clear `UnsupportedPlatformError`).
- **Firefox:** Full `recovery.jsonlz4` reading + CLI opening works across Windows, Linux, and macOS.
- **Google Chrome:** Full JXA window/tab listing requires macOS. On Windows/Linux, start Chrome with `--remote-debugging-port=9222` if you want programmatic tab inspection/control without an extension.
