const state = {
  windowsByBrowser: {},
};

const el = (id) => document.getElementById(id);

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderWindowSelect(browser, selectEl, defaultLabel) {
  const entry = state.windowsByBrowser[browser];
  const wins = entry?.windows ?? [];
  selectEl.innerHTML = `<option value="">${escapeHtml(defaultLabel)}</option>`;
  for (const w of wins) {
    const opt = document.createElement('option');
    opt.value = w.id;
    opt.textContent = `#${w.index} — ${w.title || 'Untitled'} (${w.tabs.length} tabs)`;
    selectEl.appendChild(opt);
  }
}

function renderSourceTabs() {
  const browser = el('sourceBrowser').value;
  const winId = el('sourceWindow').value;
  const entry = state.windowsByBrowser[browser];
  const listEl = el('sourceTabList');
  const statusEl = el('sourceStatus');

  if (!entry) {
    statusEl.textContent = 'Idle';
    statusEl.classList.remove('active');
    return;
  }
  if (!entry.running) {
    statusEl.textContent = entry.capabilities?.supported ? 'Not running' : 'Limited';
    statusEl.classList.remove('active');
    listEl.innerHTML = `<p class="muted">${escapeHtml(entry.error || 'Browser is not currently running.')}</p>`;
    return;
  }

  statusEl.textContent = `${entry.windows.length} window(s)`;
  statusEl.classList.add('active');

  const win = winId ? entry.windows.find((w) => w.id === winId) : entry.windows[0];
  if (!win || !win.tabs.length) {
    listEl.innerHTML = '<p class="muted">No tabs found in selected window.</p>';
    return;
  }

  listEl.innerHTML = win.tabs
    .map(
      (t) =>
        `<div class="tab-row"><span class="tab-idx">${t.isActive ? '*' : t.index}</span><span class="tab-title" title="${escapeHtml(t.url)}">${escapeHtml(t.title || t.url || '(blank tab)')}</span></div>`
    )
    .join('');
}

function renderTargetStatus() {
  const browser = el('targetBrowser').value;
  const entry = state.windowsByBrowser[browser];
  const statusEl = el('targetStatus');
  if (!entry) return;
  if (entry.running) {
    statusEl.textContent = `${entry.windows.length} window(s)`;
    statusEl.classList.add('active');
  } else {
    statusEl.textContent = entry.capabilities?.supported ? 'Not running' : 'Limited';
    statusEl.classList.remove('active');
  }
}

async function loadDoctor() {
  const res = await fetch('/api/doctor');
  const data = await res.json();
  el('platformBadge').textContent = `${data.platform} · Node ${data.nodeVersion}`;
  el('doctorGrid').innerHTML = data.browsers
    .map((b) => {
      const stateLabel = b.running ? 'Running' : b.capabilities.supported ? 'Stopped' : 'Fallback';
      return `<div class="doctor-item">
        <div class="doctor-item-head">
          <span>${escapeHtml(b.label)}</span>
          <span class="status-pill ${b.running ? 'active' : ''}">${stateLabel}</span>
        </div>
        <div class="doctor-meta">${escapeHtml(b.capabilities.mechanism)}</div>
      </div>`;
    })
    .join('');
}

async function refreshWindows() {
  const res = await fetch('/api/windows');
  state.windowsByBrowser = await res.json();
  renderWindowSelect(el('sourceBrowser').value, el('sourceWindow'), 'Frontmost window');
  renderWindowSelect(el('targetBrowser').value, el('targetWindow'), 'Frontmost existing window');
  renderSourceTabs();
  renderTargetStatus();
}

function renderResult(data) {
  const card = el('resultCard');
  card.classList.remove('hidden');
  el('resultTitle').textContent = data.error ? 'Transfer Error' : data.dryRun ? 'Transfer Preview' : 'Transfer Complete';
  el('resultBadge').textContent = data.error ? 'Error' : data.dryRun ? 'Dry Run' : data.ok ? 'Done' : 'Partial';

  if (data.error) {
    el('resultBody').innerHTML = `<div class="note-error">${escapeHtml(data.error)}</div>`;
    return;
  }

  const lines = [
    `<p><strong>${data.plan.toTransfer.length}</strong> tab(s) to transfer, <strong>${data.plan.skipped.length}</strong> skipped.</p>`,
  ];
  if (data.plan.blankTabsToClose.length > 0) {
    lines.push(
      `<p>Will close ${data.plan.blankTabsToClose.length} replaceable blank tab(s) in target window after append.</p>`
    );
  }
  for (const w of data.warnings || []) {
    lines.push(`<div class="note-warn">${escapeHtml(w)}</div>`);
  }
  for (const e of data.errors || []) {
    lines.push(`<div class="note-error">${escapeHtml(e)}</div>`);
  }
  el('resultBody').innerHTML = lines.join('');
}

async function runTransfer(dryRun) {
  const mode = el('tabMode').value;
  const payload = {
    source: {
      browser: el('sourceBrowser').value,
      windowSelector: el('sourceWindow').value || undefined,
      mode,
      indices: mode === 'indices' ? el('tabIndices').value : [],
    },
    target: {
      browser: el('targetBrowser').value,
      windowSelector: el('targetWindow').value || undefined,
      createNewWindow: el('createNewWindow').checked,
    },
    options: {
      replaceBlankTarget: el('replaceBlankTarget').checked,
      skipDuplicates: el('skipDuplicates').checked,
      closeSource: el('closeSource').checked,
      focusTarget: el('focusTarget').checked,
      dryRun,
    },
  };

  const res = await fetch('/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  renderResult(data);
  if (!dryRun && res.ok) await refreshWindows();
}

el('sourceBrowser').addEventListener('change', () => {
  renderWindowSelect(el('sourceBrowser').value, el('sourceWindow'), 'Frontmost window');
  renderSourceTabs();
});
el('sourceWindow').addEventListener('change', renderSourceTabs);
el('targetBrowser').addEventListener('change', () => {
  renderWindowSelect(el('targetBrowser').value, el('targetWindow'), 'Frontmost existing window');
  renderTargetStatus();
});
el('tabMode').addEventListener('change', () => {
  el('indicesField').classList.toggle('hidden', el('tabMode').value !== 'indices');
});
el('refreshBtn').addEventListener('click', refreshWindows);
el('previewBtn').addEventListener('click', () => runTransfer(true));
el('transferBtn').addEventListener('click', () => runTransfer(false));

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    runTransfer(false);
  }
});

loadDoctor();
refreshWindows();
