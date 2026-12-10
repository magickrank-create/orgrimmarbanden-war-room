import { SLOT_LABELS, SLOT_ORDER, escapeHtml } from '../constants.js?v=forever13';
import { notify, saveGhConfig, saveLocalOverrides, saveRosterOverrides, state } from '../state.js?v=forever13';

let studioSpecId = '';
let studioPresetName = '';
let showToken = false;
let publishStatus = null; // { kind: 'ok'|'err'|'busy', html: string }

function buildMergedOverridesPayload(baseOverrides) {
  const merged = structuredClone(baseOverrides || {
    meta: state.rawData?.meta || { guildName: "OrgrimmarBanden's War Room", raidLaunchDate: '2026-12-09', announcement: '' },
    rosterOverrides: { ignoredAlts: [], specPins: {} },
    specOverrides: {},
  });
  if (!merged.specOverrides) merged.specOverrides = {};
  if (!merged.rosterOverrides) merged.rosterOverrides = { ignoredAlts: [], specPins: {} };

  const igSet = new Set([...(merged.rosterOverrides.ignoredAlts || []), ...(state.localRosterOverrides?.ignoredAlts || [])]);
  merged.rosterOverrides.ignoredAlts = [...igSet];
  merged.rosterOverrides.specPins = {
    ...(merged.rosterOverrides.specPins || {}),
    ...(state.localRosterOverrides?.specPins || {}),
  };

  for (const [specId, presets] of Object.entries(state.localOverrides || {})) {
    if (!merged.specOverrides[specId]) merged.specOverrides[specId] = { presets: {} };
    if (!merged.specOverrides[specId].presets) merged.specOverrides[specId].presets = {};
    for (const [presetName, pOv] of Object.entries(presets || {})) {
      const targetPreset = merged.specOverrides[specId].presets[presetName] || { phase: pOv.phase || 'Pre-Raid', slots: {} };
      if (pOv.phase) targetPreset.phase = pOv.phase;
      if (pOv.note !== undefined) targetPreset.note = pOv.note;
      if (!targetPreset.slots) targetPreset.slots = {};
      for (const [slotKey, sOv] of Object.entries(pOv.slots || {})) {
        targetPreset.slots[slotKey] = { ...(targetPreset.slots[slotKey] || {}), ...sOv };
      }
      merged.specOverrides[specId].presets[presetName] = targetPreset;
    }
  }
  return merged;
}

function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function base64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function publishToGitHub(root, ctx) {
  const repo = state.ghConfig.repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  const branch = (state.ghConfig.branch || 'main').trim();
  const token = state.ghConfig.token.trim();

  if (!repo || !repo.includes('/')) {
    publishStatus = { kind: 'err', html: 'Enter your GitHub repository as <code class="mono">owner/repo</code>.' };
    notify();
    return;
  }
  if (!token) {
    publishStatus = { kind: 'err', html: 'Enter a GitHub Fine-Grained Personal Access Token with <strong>Contents: Read &amp; Write</strong>.' };
    notify();
    return;
  }

  publishStatus = { kind: 'busy', html: 'Publishing <code class="mono">data/overrides.json</code> to GitHub...' };
  notify();

  const apiUrl = `https://api.github.com/repos/${repo}/contents/data/overrides.json`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  try {
    let sha = undefined;
    let remoteBase = null;
    const getRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    if (getRes.ok) {
      const fileJson = await getRes.json();
      sha = fileJson.sha;
      if (fileJson.content) {
        try { remoteBase = JSON.parse(base64ToUtf8(fileJson.content)); } catch {}
      }
    } else if (getRes.status !== 404) {
      const errBody = await getRes.json().catch(() => ({}));
      throw new Error(errBody.message || `GitHub GET failed (${getRes.status})`);
    }

    const finalPayload = buildMergedOverridesPayload(remoteBase);
    const putBody = {
      message: 'chore(overrides): update guild BiS overrides via Officer Mode',
      content: utf8ToBase64(JSON.stringify(finalPayload, null, 2) + '\n'),
      branch,
      ...(sha ? { sha } : {}),
    };

    const putRes = await fetch(apiUrl, { method: 'PUT', headers, body: JSON.stringify(putBody) });
    const putJson = await putRes.json().catch(() => ({}));
    if (!putRes.ok) {
      throw new Error(putJson.message || `GitHub PUT failed (${putRes.status})`);
    }

    const commitUrl = putJson.commit?.html_url || `https://github.com/${repo}/actions`;
    const shortSha = (putJson.commit?.sha || '').slice(0, 7);
    publishStatus = {
      kind: 'ok',
      html: `Published commit <a class="mono" href="${escapeHtml(commitUrl)}" target="_blank" rel="noopener">${escapeHtml(shortSha || 'committed')}</a>! GitHub Actions is rebuilding the live guild site (~30s).`,
    };
    ctx.toast('Overrides published to GitHub!');
  } catch (err) {
    publishStatus = { kind: 'err', html: `Publish failed: ${escapeHtml(err.message)}` };
  }
  notify();
}

export function renderOverrideStudio(root, ctx) {
  const specs = state.data.specs;
  if (!studioSpecId || !specs.some((s) => s.id === studioSpecId)) {
    studioSpecId = state.selectedSpecId || specs[0]?.id || '';
  }
  const spec = specs.find((s) => s.id === studioSpecId) || specs[0];
  if (!spec) return;

  if (!studioPresetName || !spec.presets.some((p) => p.name === studioPresetName)) {
    studioPresetName = spec.presets[0]?.name || 'Guild Custom BiS';
  }
  const preset = spec.presets.find((p) => p.name === studioPresetName);
  const localDraftCount = Object.values(state.localOverrides || {}).reduce(
    (acc, prMap) => acc + Object.values(prMap || {}).reduce((a2, p) => a2 + Object.keys(p.slots || {}).length, 0),
    0,
  );

  root.innerHTML = `
    <div class="panel panel-pad" style="border-color:rgba(236,72,153,0.35);background:linear-gradient(90deg,rgba(236,72,153,0.08),rgba(17,21,28,0.95));">
      <div class="ribbon-row" style="margin-bottom:0;">
        <div>
          <span class="tag tag-custom" style="margin-right:8px;">Hidden Officer Mode</span>
          <strong>Guild Override Studio</strong>
          <span style="color:var(--text-2);margin-left:8px;">Edits preview live in your browser (${localDraftCount} local slot edit${localDraftCount === 1 ? '' : 's'}). Publish to GitHub to update the whole guild automatically.</span>
        </div>
        <button class="btn btn-sm" id="exitOfficerBtn" type="button">Return to Public View</button>
      </div>
    </div>

    <div class="grid-2" style="margin-bottom:14px;">
      <div class="card">
        <h3>1. Edit Spec &amp; Preset</h3>
        <div class="form-row">
          <div class="field" style="flex:1;">
            <label for="ovSpecSelect">Class / Spec</label>
            <select id="ovSpecSelect">
              ${specs.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === spec.id ? 'selected' : ''}>${escapeHtml(s.className)} — ${escapeHtml(s.specName)}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="flex:1;">
            <label for="ovPresetSelect">Preset</label>
            <select id="ovPresetSelect">
              ${spec.presets.map((p) => `<option value="${escapeHtml(p.name)}" ${p.name === studioPresetName ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.phase)})</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-row" style="margin-bottom:0;">
          <div class="field" style="flex:1;">
            <label for="ovNewPresetInput">Or Create Custom Preset</label>
            <input id="ovNewPresetInput" type="text" placeholder="e.g. Phase 1 Progression BiS" />
          </div>
          <button class="btn" id="ovCreatePresetBtn" type="button">+ Add Preset</button>
          <button class="btn" id="ovDownloadBtn" type="button">Download JSON</button>
          <button class="btn" id="ovCopyBtn" type="button">Copy JSON</button>
          <button class="btn btn-ghost" id="ovResetBtn" type="button">Clear Drafts</button>
        </div>
      </div>

      <div class="card">
        <h3>2. Publish Live to Guild (GitHub API)</h3>
        <div class="form-row">
          <div class="field" style="flex:1.4;">
            <label for="ghRepoInput">GitHub Repo (owner/repo)</label>
            <input id="ghRepoInput" type="text" value="${escapeHtml(state.ghConfig.repo)}" placeholder="e.g. myguild/wow-forever-bis" />
          </div>
          <div class="field" style="width:105px;">
            <label for="ghBranchInput">Branch</label>
            <input id="ghBranchInput" type="text" value="${escapeHtml(state.ghConfig.branch || 'main')}" placeholder="main" />
          </div>
        </div>
        <div class="form-row" style="margin-bottom:8px;">
          <div class="field" style="flex:1;">
            <label for="ghTokenInput">GitHub Fine-Grained Token (Stored ONLY in your browser)</label>
            <div style="display:flex;gap:6px;">
              <input id="ghTokenInput" type="${showToken ? 'text' : 'password'}" value="${escapeHtml(state.ghConfig.token)}" placeholder="github_pat_..." style="flex:1;" />
              <button class="btn btn-sm" id="toggleTokenVisBtn" type="button">${showToken ? 'Hide' : 'Show'}</button>
            </div>
          </div>
          <button class="btn btn-primary" id="publishGhBtn" type="button">Publish to Guild</button>
        </div>
        ${publishStatus ? `
          <div style="padding:7px 10px;border-radius:6px;font-size:12px;background:${publishStatus.kind === 'err' ? 'rgba(239,68,68,0.14)' : publishStatus.kind === 'ok' ? 'rgba(34,197,94,0.14)' : 'var(--bg-0)'};border:1px solid ${publishStatus.kind === 'err' ? 'rgba(239,68,68,0.4)' : publishStatus.kind === 'ok' ? 'rgba(34,197,94,0.4)' : 'var(--border)'};">
            ${publishStatus.html}
          </div>
        ` : `<div style="color:var(--text-2);font-size:11.5px;">Commits directly to <code class="mono">data/overrides.json</code> and triggers GitHub Actions (~30s live deploy).</div>`}
      </div>
    </div>

    <div class="panel panel-pad">
      <h3 style="margin:0 0 8px;font-size:14px;">3. Guild Roster: Ignore Alts &amp; Pin Raid Specs</h3>
      <div class="grid-2" style="margin-bottom:0;">
        <div>
          <div class="field" style="margin-bottom:8px;">
            <label for="ovIgnoredAltsInput">Ignored Alts (comma-separated character names)</label>
            <div style="display:flex;gap:6px;">
              <input id="ovIgnoredAltsInput" type="text" value="${escapeHtml((state.localRosterOverrides?.ignoredAlts || []).join(', '))}" placeholder="e.g. Bankalt, Levelalt" style="flex:1;" />
              <button class="btn btn-sm btn-primary" id="ovSaveAltsBtn" type="button">Apply</button>
            </div>
          </div>
          <div style="color:var(--text-2);font-size:11.5px;">Ignored alts are hidden from active Guild Roster averages and Boss Loot demand.</div>
        </div>
        <div>
          <div class="form-row" style="margin-bottom:6px;">
            <div class="field" style="flex:1;">
              <label for="ovPinCharSelect">Pin Raider's Official Spec</label>
              <select id="ovPinCharSelect">
                ${(state.roster?.raiders || []).map((r) => `<option value="${escapeHtml(r.name)}">${escapeHtml(r.name)} (${escapeHtml(r.className)})</option>`).join('') || '<option value="">No raiders synced</option>'}
              </select>
            </div>
            <div class="field" style="flex:1;">
              <label for="ovPinSpecSelect">Pinned WoWSims Spec</label>
              <select id="ovPinSpecSelect">
                ${specs.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.className)} — ${escapeHtml(s.specName)}</option>`).join('')}
              </select>
            </div>
            <button class="btn btn-sm btn-primary" id="ovPinSpecBtn" type="button">Pin Spec</button>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:4px;">
            ${Object.entries(state.localRosterOverrides?.specPins || {}).map(([name, pin]) => `
              <span class="spec-chip">${escapeHtml(name)} &rarr; ${escapeHtml(pin.specId)} <button type="button" data-unpin-char="${escapeHtml(name)}" style="background:none;border:none;color:var(--red);cursor:pointer;padding:0 2px;">&times;</button></span>
            `).join('') || '<span style="color:var(--text-2);font-size:11.5px;">No spec pins yet. Use this if a raider logged out in PvP/farming spec.</span>'}
          </div>
        </div>
      </div>
    </div>

    <div class="panel panel-pad">
      <h3 style="margin:0 0 10px;font-size:14px;">Edit Slots — ${escapeHtml(spec.className)} ${escapeHtml(spec.specName)} (${escapeHtml(studioPresetName)})</h3>
      <div class="sheet-wrap">
        <table class="sheet">
          <thead>
            <tr>
              <th>Slot</th>
              <th>BiS Item Name</th>
              <th>Alt #1 / Alt #2 (comma-separated)</th>
              <th>Enchant Name</th>
              <th>Loot Prio</th>
              <th>Guild Note</th>
              <th>Save</th>
            </tr>
          </thead>
          <tbody>
            ${SLOT_ORDER.map((slot) => {
              const sl = preset?.slots?.[slot] || {};
              const altsVal = (sl.alts || []).map((a) => a.name).join(', ');
              return `
                <tr data-ov-row="${escapeHtml(slot)}">
                  <td><span class="slot-badge">${escapeHtml(SLOT_LABELS[slot])}</span></td>
                  <td><input data-field="itemName" type="text" value="${escapeHtml(sl.item?.name || '')}" placeholder="Item name..." style="width:100%;min-width:130px;background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);padding:5px 7px;border-radius:5px;" /></td>
                  <td><input data-field="alts" type="text" value="${escapeHtml(altsVal)}" placeholder="Alt 1, Alt 2..." style="width:100%;min-width:140px;background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);padding:5px 7px;border-radius:5px;" /></td>
                  <td><input data-field="enchantName" type="text" value="${escapeHtml(sl.enchant?.name || '')}" placeholder="Enchant..." style="width:100%;min-width:115px;background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);padding:5px 7px;border-radius:5px;" /></td>
                  <td><input data-field="lootPrio" type="text" value="${escapeHtml(sl.lootPrio || '')}" placeholder="e.g. MT > Fury" style="width:100%;min-width:90px;background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);padding:5px 7px;border-radius:5px;" /></td>
                  <td><input data-field="note" type="text" value="${escapeHtml(sl.note || '')}" placeholder="Officer note..." style="width:100%;min-width:110px;background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);padding:5px 7px;border-radius:5px;" /></td>
                  <td><button class="btn btn-sm btn-primary" data-save-slot="${escapeHtml(slot)}" type="button">Apply</button></td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  root.querySelector('#exitOfficerBtn')?.addEventListener('click', () => {
    state.view = 'bis';
    if (window.location.hash === '#officer') history.replaceState(null, '', window.location.pathname);
    notify();
  });

  root.querySelector('#ovSpecSelect')?.addEventListener('change', (e) => {
    studioSpecId = e.target.value;
    const sp = state.data.specs.find((s) => s.id === studioSpecId);
    studioPresetName = sp?.presets[0]?.name || 'Guild Custom BiS';
    notify();
  });

  root.querySelector('#ovPresetSelect')?.addEventListener('change', (e) => {
    studioPresetName = e.target.value;
    notify();
  });

  root.querySelector('#ovCreatePresetBtn')?.addEventListener('click', () => {
    const val = root.querySelector('#ovNewPresetInput')?.value.trim();
    if (!val) return;
    if (!state.localOverrides[spec.id]) state.localOverrides[spec.id] = {};
    if (!state.localOverrides[spec.id][val]) {
      state.localOverrides[spec.id][val] = { phase: 'Custom', note: 'Created in Officer Studio', slots: {} };
    }
    studioPresetName = val;
    saveLocalOverrides();
    notify();
    ctx.toast(`Added custom preset "${val}"!`);
  });

  root.querySelectorAll('[data-save-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const slot = btn.dataset.saveSlot;
      const row = root.querySelector(`tr[data-ov-row="${slot}"]`);
      const itemName = row.querySelector('[data-field="itemName"]').value.trim();
      const altsRaw = row.querySelector('[data-field="alts"]').value.trim();
      const enchantName = row.querySelector('[data-field="enchantName"]').value.trim();
      const lootPrio = row.querySelector('[data-field="lootPrio"]').value.trim();
      const note = row.querySelector('[data-field="note"]').value.trim();

      if (!state.localOverrides[spec.id]) state.localOverrides[spec.id] = {};
      if (!state.localOverrides[spec.id][studioPresetName]) {
        state.localOverrides[spec.id][studioPresetName] = { phase: preset?.phase || 'Pre-Raid', slots: {} };
      }
      const origAlts = (preset?.slots?.[slot]?.alts || []).map((a) => a.name).join(', ');
      const parsedAlts = altsRaw && altsRaw !== origAlts
        ? altsRaw.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;

      state.localOverrides[spec.id][studioPresetName].slots[slot] = {
        ...(itemName ? { itemName } : {}),
        ...(parsedAlts ? { alts: parsedAlts } : {}),
        enchantName,
        lootPrio,
        note,
      };
      saveLocalOverrides();
      notify();
      ctx.toast(`Saved ${SLOT_LABELS[slot]} override for ${spec.specName}!`);
    });
  });

  root.querySelector('#ghRepoInput')?.addEventListener('change', (e) => { state.ghConfig.repo = e.target.value; saveGhConfig(); });
  root.querySelector('#ghBranchInput')?.addEventListener('change', (e) => { state.ghConfig.branch = e.target.value; saveGhConfig(); });
  root.querySelector('#ghTokenInput')?.addEventListener('change', (e) => { state.ghConfig.token = e.target.value; saveGhConfig(); });
  root.querySelector('#toggleTokenVisBtn')?.addEventListener('click', () => { showToken = !showToken; notify(); });
  root.querySelector('#publishGhBtn')?.addEventListener('click', () => {
    state.ghConfig.repo = root.querySelector('#ghRepoInput').value;
    state.ghConfig.branch = root.querySelector('#ghBranchInput').value;
    state.ghConfig.token = root.querySelector('#ghTokenInput').value;
    saveGhConfig();
    publishToGitHub(root, ctx);
  });

  root.querySelector('#ovCopyBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(JSON.stringify(buildMergedOverridesPayload(null), null, 2));
    ctx.toast('overrides.json copied to clipboard!');
  });

  root.querySelector('#ovDownloadBtn')?.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(buildMergedOverridesPayload(null), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'overrides.json';
    a.click();
    URL.revokeObjectURL(a.href);
    ctx.toast('Downloaded overrides.json!');
  });

  root.querySelector('#ovSaveAltsBtn')?.addEventListener('click', () => {
    const raw = root.querySelector('#ovIgnoredAltsInput')?.value || '';
    state.localRosterOverrides.ignoredAlts = raw.split(',').map((s) => s.trim()).filter(Boolean);
    saveRosterOverrides();
    notify();
    ctx.toast('Updated ignored alts list!');
  });

  root.querySelector('#ovPinSpecBtn')?.addEventListener('click', () => {
    const charName = root.querySelector('#ovPinCharSelect')?.value;
    const specId = root.querySelector('#ovPinSpecSelect')?.value;
    if (!charName || !specId) return;
    if (!state.localRosterOverrides.specPins) state.localRosterOverrides.specPins = {};
    state.localRosterOverrides.specPins[charName] = { specId };
    saveRosterOverrides();
    notify();
    ctx.toast(`Pinned ${charName} to ${specId}!`);
  });

  root.querySelectorAll('[data-unpin-char]').forEach((btn) => {
    btn.addEventListener('click', () => {
      delete state.localRosterOverrides.specPins[btn.dataset.unpinChar];
      saveRosterOverrides();
      notify();
    });
  });

  root.querySelector('#ovResetBtn')?.addEventListener('click', () => {
    state.localOverrides = {};
    state.localRosterOverrides = { ignoredAlts: [], specPins: {} };
    publishStatus = null;
    saveLocalOverrides();
    saveRosterOverrides();
    notify();
    ctx.toast('Cleared local override drafts.');
  });
}
