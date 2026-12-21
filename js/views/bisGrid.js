import {
  CLASS_COLORS,
  SLOT_LABELS,
  SLOT_ORDER,
  classIconUrl,
  computeTalentSplit,
  escapeHtml,
  iconUrl,
  qualityClass,
  sourceTagClass,
  wowheadItemDataAttr,
  wowheadSpellDataAttr,
  wowheadSpellUrl,
  wowheadUrl,
} from '../constants.js?v=forever17';
import {
  encodeShareHash,
  evaluateRaiderAgainstPreset,
  getPresetOwned,
  notify,
  saveLastSpec,
  saveSelectedChar,
  state,
  toggleOwnedSlot,
} from '../state.js?v=forever17';
import {
  STAT_LABELS,
  compareItems,
  evaluateSetUpgrades,
  formatDeltaBadge,
  formatOutputNumber,
  getActiveEpWeights,
  getSpecEpPresets,
  resetCustomEpWeights,
  scoreEnchant,
  setCustomEpWeight,
} from '../statWeights.js?v=forever17';
import { renderTalentViewer } from './talentViewer.js?v=forever17';

function getRecentChangedMap() {
  const map = new Map();
  const entries = state.changelog?.entries || [];
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  for (const e of entries) {
    if (new Date(e.timestamp).getTime() < cutoff) continue;
    for (const c of e.changes || []) {
      map.set(`${c.specId}|${c.preset}|${c.slot}`, c);
    }
  }
  return map;
}

function renderItemCell(item, specId, presetId, slot, enchantEffectId = 0) {
  if (!item) return `<span style="color:var(--text-2)">— Empty —</span>`;
  const whAttr = wowheadItemDataAttr(item, enchantEffectId);
  const whHref = wowheadUrl(item.id, item.name);
  return `
    <div class="item-cell" data-inspect-slot="${escapeHtml(slot)}" data-inspect-spec="${escapeHtml(specId)}" data-inspect-preset="${escapeHtml(presetId)}">
      <img class="item-icon" src="${iconUrl(item.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
      <div>
        <a class="item-name ${qualityClass(item.quality)}" href="${escapeHtml(whHref)}" target="_blank" rel="noopener" ${whAttr ? `data-wowhead="${escapeHtml(whAttr)}"` : ''} data-whtticon="false" data-drawer-link="1">${escapeHtml(item.name)}</a>
        <div class="item-sub">${item.ilvl ? `ilvl ${item.ilvl}` : ''}${item.ilvl && item.statsSummary ? ' · ' : ''}${escapeHtml(item.statsSummary || '')}</div>
      </div>
    </div>
  `;
}

function renderAltsCell(alts, specId, presetId, slot, targetItem = null, activeWeights = null) {
  if (!alts || !alts.length) return `<span style="color:var(--text-2)">—</span>`;
  return `
    <div class="alts-stack">
      ${alts.slice(0, 2).map((alt, i) => {
        const whAttr = wowheadItemDataAttr(alt);
        const whHref = wowheadUrl(alt.id, alt.name);
        const cmp = (targetItem && activeWeights && alt.id)
          ? compareItems(alt.id, targetItem.id, slot, activeWeights)
          : null;
        const deltaHtml = cmp?.comparable
          ? ` ${formatDeltaBadge(cmp.deltaOutput, cmp.unit, cmp.hasEffect, { showZero: false, deltaEp: cmp.deltaEp })}`
          : '';
        return `
          <div class="alt-row" data-inspect-slot="${escapeHtml(slot)}" data-inspect-spec="${escapeHtml(specId)}" data-inspect-preset="${escapeHtml(presetId)}" data-inspect-alt="${i}">
            <span class="alt-num">#${i + 1}</span>
            <img class="item-icon item-icon-sm" src="${iconUrl(alt.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
            <div style="min-width:0;flex:1;">
              <a class="item-name ${qualityClass(alt.quality)}" style="display:block;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:190px;" href="${escapeHtml(whHref)}" target="_blank" rel="noopener" ${whAttr ? `data-wowhead="${escapeHtml(whAttr)}"` : ''} data-whtticon="false" data-drawer-link="1">${escapeHtml(alt.name)}</a>
              <div class="alt-meta">${escapeHtml(alt.sourceText || 'Phase 1 / Raid')}${alt.ilvl ? ` · ${alt.ilvl}` : ''}${deltaHtml}</div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function renderWeightsPanel(activeSpec, activeWeights) {
  if (!activeWeights) return '';
  const epPresets = getSpecEpPresets(activeSpec);
  const statEntries = Object.entries(activeWeights.stats || {})
    .sort((a, b) => Math.abs(Number(b[1])) - Math.abs(Number(a[1])));
  const pseudoEntries = Object.entries(activeWeights.pseudo || {})
    .filter(([, v]) => Number(v) !== 0 || activeWeights.basePseudo?.[0] !== undefined);
  const hasHitStat = '17' in (activeWeights.stats || {});
  const isHitZero = hasHitStat && Number(activeWeights.stats['17']) === 0;

  return `
    <div class="weights-panel">
      <div class="weights-panel-head">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px;">
          <strong>Stat Weights (${escapeHtml(activeSpec.specName)})</strong>
          <span class="tag ${activeWeights.source === 'calibrated' ? 'tag-custom' : activeWeights.source === 'sixtysim' ? 'tag-sixtysim' : 'tag-wowsims'}">${activeWeights.source === 'calibrated' ? 'Calibrated Default' : activeWeights.source === 'sixtysim' ? 'SixtySim P1 EP' : 'WoWSims Forever EP'}</span>
          ${epPresets.length > 1 ? `
            <select id="epPresetSelect" style="background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);border-radius:6px;padding:3px 8px;font-size:12px;">
              ${epPresets.map((ep) => `<option value="${escapeHtml(ep.name)}" ${ep.name === activeWeights.name ? 'selected' : ''}>${escapeHtml(ep.name)}</option>`).join('')}
            </select>
          ` : `<span style="color:var(--text-2);font-size:12px;">${escapeHtml(activeWeights.name)}</span>`}
          <span class="weight-field" style="padding:2px 8px;" title="Multiplier converting normalized EP to estimated ${escapeHtml(activeWeights.unit)}">
            <label for="epDpsPerEpInput">~${escapeHtml(activeWeights.unit)}/EP</label>
            <input id="epDpsPerEpInput" class="weight-input" type="number" step="0.05" min="0.01" data-ep-kind="dpsPerEp" data-ep-key="dpsPerEp" value="${Number(activeWeights.dpsPerEp).toFixed(2)}" />
          </span>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          ${hasHitStat ? `<button class="btn btn-sm ${isHitZero ? 'btn-active' : ''}" id="zeroHitEpBtn" type="button" title="Set Hit weight to 0 when Hit-capped">${isHitZero ? 'Restore Hit Weight' : 'Hit Capped (0 Hit)'}</button>` : ''}
          <button class="btn btn-sm" id="resetEpWeightsBtn" type="button" ${activeWeights.isCustom ? '' : 'disabled'}>Reset Defaults</button>
        </div>
      </div>
      <div class="weights-grid">
        ${statEntries.map(([sid, val]) => `
          <div class="weight-field">
            <label for="ep_s_${escapeHtml(sid)}" title="${escapeHtml(STAT_LABELS[sid] || `Stat ${sid}`)}">${escapeHtml(STAT_LABELS[sid] || `Stat #${sid}`)}</label>
            <input id="ep_s_${escapeHtml(sid)}" class="weight-input" type="number" step="0.05" data-ep-kind="stat" data-ep-key="${escapeHtml(sid)}" value="${Number(val)}" />
          </div>
        `).join('')}
        ${pseudoEntries.map(([pk, val]) => `
          <div class="weight-field">
            <label for="ep_p_${escapeHtml(pk)}" title="${escapeHtml(STAT_LABELS[pk] || pk)}">${escapeHtml(STAT_LABELS[pk] || pk)}</label>
            <input id="ep_p_${escapeHtml(pk)}" class="weight-input" type="number" step="0.1" data-ep-kind="pseudo" data-ep-key="${escapeHtml(pk)}" value="${Number(val)}" />
          </div>
        `).join('')}
      </div>
      <div style="font-size:11px;color:var(--text-2);margin-top:8px;">
        Values update live in your browser across BiS Sheet, Alts, Raider Detail &amp; Boss Loot. <strong>*</strong> marks items with procs or on-use effects not captured by static stats.
      </div>
    </div>
  `;
}

function renderAllSpecsOverview() {
  const q = state.searchQuery.trim().toLowerCase();
  const rows = [];
  for (const spec of state.data.specs) {
    if (state.roleFilter !== 'All' && (state.roleFilter === 'DPS' ? !spec.role.includes('DPS') : spec.role !== state.roleFilter)) continue;
    for (const preset of spec.presets) {
      for (const slot of SLOT_ORDER) {
        const sl = preset.slots?.[slot];
        if (!sl?.item) continue;
        const altNames = (sl.alts || []).map((a) => a.name).join(' ');
        const hay = `${spec.className} ${spec.specName} ${preset.name} ${SLOT_LABELS[slot]} ${sl.item.name} ${altNames} ${sl.enchant?.name || ''} ${sl.item.sourceText || ''} ${sl.note || ''} ${sl.lootPrio || ''}`.toLowerCase();
        if (q && !hay.includes(q)) continue;
        rows.push({ spec, preset, slot, sl });
      }
    }
  }

  const shown = rows.slice(0, 300);
  return `
    <div class="panel panel-pad">
      <div class="ribbon-row" style="margin-bottom:0">
        <div>
          <strong>Cross-Spec Global Spreadsheet</strong>
          <span style="color:var(--text-2); margin-left:8px;">Showing ${shown.length} of ${rows.length} matching equipped slots across all specs${q ? ` for "${escapeHtml(state.searchQuery)}"` : ''}.</span>
        </div>
        <button class="btn btn-sm" id="exitAllSpecsBtn" type="button">Back to Spec Sheet</button>
      </div>
    </div>
    <div class="sheet-wrap sheet-wrap-tall">
      <table class="sheet">
        <thead>
          <tr>
            <th>Class / Spec</th>
            <th>Preset (Phase)</th>
            <th>Slot</th>
            <th>BiS Item</th>
            <th>Alternatives (#1 / #2)</th>
            <th>Enchant</th>
            <th>Source / Boss / Zone</th>
          </tr>
        </thead>
        <tbody>
          ${shown.map(({ spec, preset, slot, sl }) => {
            const cColor = CLASS_COLORS[spec.classKey] || '#cbd5e1';
            return `
              <tr>
                <td>
                  <span class="spec-chip" data-jump-spec="${escapeHtml(spec.id)}" data-jump-preset="${escapeHtml(preset.id)}" style="color:${cColor}; border-color:${cColor}44;">
                    ${escapeHtml(spec.className)} — ${escapeHtml(spec.specName)}
                  </span>
                </td>
                <td>${escapeHtml(preset.name)} <span style="color:var(--text-2)">(${escapeHtml(preset.phase)})</span></td>
                <td><span class="slot-badge">${escapeHtml(SLOT_LABELS[slot])}</span></td>
                <td>${renderItemCell(sl.item, spec.id, preset.id, slot)}</td>
                <td>${renderAltsCell(sl.alts, spec.id, preset.id, slot)}</td>
                <td>${sl.enchant ? `<span class="enchant-pill">${escapeHtml(sl.enchant.name)}</span>` : '<span style="color:var(--text-2)">—</span>'}</td>
                <td><span class="source-link" data-jump-zone="${escapeHtml(sl.item.zoneName || '')}"><span class="tag ${sourceTagClass(sl.item.sourceType)}">${escapeHtml(sl.item.sourceType)}</span> ${escapeHtml(sl.item.sourceText || '')}</span></td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

export function renderBisGrid(root, ctx) {
  const specs = state.data.specs;
  if (!specs.some((s) => s.id === state.selectedSpecId)) {
    state.selectedSpecId = specs[0]?.id || '';
  }
  const activeSpec = specs.find((s) => s.id === state.selectedSpecId) || specs[0];
  if (!activeSpec) {
    root.innerHTML = `<div class="card">No specs loaded. Run sync first.</div>`;
    return;
  }

  let activePreset = activeSpec.presets.find((p) => p.id === state.selectedPresetId) || activeSpec.presets[0];
  if (activePreset) state.selectedPresetId = activePreset.id;

  let comparePreset = activeSpec.presets.find((p) => p.id === state.comparePresetId)
    || activeSpec.presets.find((p) => p.id !== activePreset?.id)
    || activePreset;
  if (comparePreset) state.comparePresetId = comparePreset.id;

  if (state.allSpecsOverview) {
    root.innerHTML = renderAllSpecsOverview();
    bindBisEvents(root, ctx, activeSpec, activePreset);
    return;
  }

  if (!activePreset) {
    root.innerHTML = `<div class="card">No gear presets found for ${escapeHtml(activeSpec.className)} ${escapeHtml(activeSpec.specName)}.</div>`;
    return;
  }

  const overlayRaider = state.selectedCharacterName && state.roster?.raiders?.length
    ? state.roster.raiders.find((r) => r.name.toLowerCase() === state.selectedCharacterName.toLowerCase()) || null
    : null;
  const overlayEval = overlayRaider ? evaluateRaiderAgainstPreset(overlayRaider, activePreset) : null;
  const activeWeights = getActiveEpWeights(activeSpec, activePreset);
  const setEval = (overlayRaider && activeWeights) ? evaluateSetUpgrades(activePreset, overlayRaider, activeWeights, 'raider') : null;
  const cmpEval = (state.compareMode && comparePreset && activeWeights) ? evaluateSetUpgrades(activePreset, comparePreset, activeWeights, 'preset') : null;

  const owned = getPresetOwned(activeSpec.id, activePreset.id);
  const totalEquippedSlots = SLOT_ORDER.filter((sl) => activePreset.slots?.[sl]?.item).length;
  const ownedItemsCount = overlayEval ? overlayEval.bisCount : SLOT_ORDER.filter((sl) => activePreset.slots?.[sl]?.item && owned.items[sl]).length;
  const ownedEncCount = overlayEval ? overlayEval.enchantsHave : SLOT_ORDER.filter((sl) => activePreset.slots?.[sl]?.enchant && owned.enchants[sl]).length;
  const totalEncCount = SLOT_ORDER.filter((sl) => activePreset.slots?.[sl]?.enchant).length;
  const pct = totalEquippedSlots ? Math.round((ownedItemsCount / totalEquippedSlots) * 100) : 0;

  const allRaiders = state.roster?.raiders || [];
  const sameClassRaiders = allRaiders.filter((r) => r.classKey === activeSpec.classKey).sort((a, b) => a.name.localeCompare(b.name));
  const otherRaiders = allRaiders.filter((r) => r.classKey !== activeSpec.classKey).sort((a, b) => a.name.localeCompare(b.name));

  const cColor = CLASS_COLORS[activeSpec.classKey] || '#f59e0b';
  const talentsStr = activePreset.talents || activeSpec.talents?.[0]?.talents || '';
  const talentsSplit = activePreset.talentSplit || computeTalentSplit(talentsStr);
  const recentDiffs = getRecentChangedMap();
  const q = state.searchQuery.trim().toLowerCase();
  const isTalentsMode = state.bisSubView === 'talents';

  const presetPills = activeSpec.presets.map((p) => `
    <button class="pill ${p.id === activePreset.id ? 'active' : ''}" data-preset="${escapeHtml(p.id)}" type="button">
      <span>${escapeHtml(p.name)}</span>
      <span class="tab-badge">${escapeHtml(p.phase)}</span>
      ${p.origin === 'custom' ? '<span class="tag tag-custom">Custom</span>' : ''}
      ${p.origin === 'wowhead' ? '<span class="tag tag-wowhead">Wowhead</span>' : ''}
      ${p.origin === 'sixtysim' ? '<span class="tag tag-sixtysim">SixtySim</span>' : ''}
      ${p.origin === 'xnwlk' ? '<span class="tag tag-xnwlk">XnWLK</span>' : ''}
    </button>
  `).join('');

  let rows = SLOT_ORDER.map((slot, idx) => {
    const sl = activePreset.slots?.[slot] || null;
    const cmp = state.compareMode ? comparePreset?.slots?.[slot] || null : null;
    const itemName = sl?.item?.name || '';
    const altText = (sl?.alts || []).map((a) => `${a.name} ${a.sourceText || ''}`).join(' ');
    const encName = sl?.enchant?.name || '';
    const hay = `${SLOT_LABELS[slot]} ${itemName} ${altText} ${encName} ${sl?.item?.sourceText || ''} ${sl?.note || ''} ${sl?.lootPrio || ''} ${cmp?.item?.name || ''}`.toLowerCase();
    if (q && !hay.includes(q)) return null;
    return { slot, idx, sl, cmp };
  }).filter(Boolean);

  if (state.sortField === 'ilvl') {
    rows.sort((a, b) => ((a.sl?.item?.ilvl || 0) - (b.sl?.item?.ilvl || 0)) * (state.sortDir === 'asc' ? 1 : -1));
  } else if (state.sortField === 'source') {
    rows.sort((a, b) => (a.sl?.item?.zoneName || '').localeCompare(b.sl?.item?.zoneName || '') * (state.sortDir === 'asc' ? 1 : -1));
  } else if (state.sortField === 'slot') {
    rows.sort((a, b) => SLOT_LABELS[a.slot].localeCompare(SLOT_LABELS[b.slot]) * (state.sortDir === 'asc' ? 1 : -1));
  }

  root.innerHTML = `
    <div class="spec-header-card">
      <div class="spec-title-wrap">
        <div class="spec-title">
          <img class="class-crest" style="width:26px;height:26px;" src="${classIconUrl(activeSpec.classKey)}" alt="" />
          <span style="color:${cColor}">${escapeHtml(activeSpec.className)} — ${escapeHtml(activeSpec.specName)}</span>
          <span class="tag tag-wowsims">${escapeHtml(activeSpec.role)}</span>
          <span class="tag tag-upgrade">${escapeHtml(activePreset.phase)}</span>
          ${activePreset.origin === 'wowhead' ? '<span class="tag tag-wowhead">Wowhead Forever BiS</span>' : ''}
          ${activePreset.origin === 'sixtysim' ? '<span class="tag tag-sixtysim">SixtySim P1 BiS</span>' : ''}
          ${activePreset.origin === 'xnwlk' ? '<span class="tag tag-xnwlk">XnWLK Warlock BiS</span>' : ''}
        </div>
        <div class="spec-meta-row">
          ${isTalentsMode
            ? `<span>Talent Build: <strong id="specTalentBuildLabel">${escapeHtml(state.talentDraftLabel || activePreset.talentName || 'Build')}</strong></span>`
            : `<span>Preset: <strong>${escapeHtml(activePreset.name)}</strong></span>`
          }
          <button class="btn btn-sm ${isTalentsMode ? 'btn-active' : ''}" id="openTalentsTabBtn" type="button" title="Open interactive 3-tree talent calculator for this spec">
            Talents: ${escapeHtml(activePreset.talentName || 'Build')}${talentsSplit ? ` (${escapeHtml(talentsSplit)})` : ''}
          </button>
          ${talentsStr ? `<button class="btn btn-sm mono" id="copyTalentsBtn" data-talents="${escapeHtml(talentsStr)}" type="button" title="Copy talent string">&#128203;</button>` : ''}
          ${activeSpec.note ? `<span style="color:#f9a8d4">${escapeHtml(activeSpec.note)}</span>` : ''}
          ${activePreset.note ? `<span>${escapeHtml(activePreset.note)}</span>` : ''}
        </div>
      </div>

      <div class="spec-actions">
        ${allRaiders.length ? `
          <select id="bisCharOverlaySelect" title="Overlay an Orgrimmarbanden Armory character" style="background:var(--bg-0);border:1px solid ${overlayRaider ? 'var(--accent)' : 'var(--border)'};color:var(--text-0);border-radius:7px;padding:5px 8px;font-size:12px;">
            <option value="">Character Overlay: Personal Checklist</option>
            ${sameClassRaiders.length ? `<optgroup label="${escapeHtml(activeSpec.className)} Raiders">${sameClassRaiders.map((r) => `<option value="${escapeHtml(r.name)}" ${overlayRaider?.name === r.name ? 'selected' : ''}>${escapeHtml(r.name)} (GS ${r.gearscore || '—'})</option>`).join('')}</optgroup>` : ''}
            ${otherRaiders.length ? `<optgroup label="Other Raiders">${otherRaiders.map((r) => `<option value="${escapeHtml(r.name)}" ${overlayRaider?.name === r.name ? 'selected' : ''}>${escapeHtml(r.name)} (${escapeHtml(r.className)})</option>`).join('')}</optgroup>` : ''}
          </select>
        ` : ''}
        <div class="progress-wrap" title="${overlayRaider ? `Armory BiS readiness for ${escapeHtml(overlayRaider.name)}` : 'Personal gear &amp; enchant checklist saved in your browser'}">
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
          <span class="progress-text">${ownedItemsCount}/${totalEquippedSlots} ${overlayRaider ? 'BiS' : 'Gear'} · ${ownedEncCount}/${totalEncCount} Enc</span>
        </div>
        ${setEval ? `
          <div class="total-upgrade-pill" title="Estimated remaining ${escapeHtml(setEval.unit)} gain to Full BiS (${formatOutputNumber(setEval.totalDeltaEp, 'EP')} EP across ${setEval.missingCount} slots)">
            <strong class="mono" style="color:#4ade80;">+${formatOutputNumber(setEval.totalDeltaOutput, setEval.unit)} ${escapeHtml(setEval.unit)}${setEval.anyEffects ? '*' : ''}</strong>
            <span style="color:var(--text-2);font-size:11px;">to BiS</span>
          </div>
        ` : ''}
        ${(activePreset.guideUrl || activeSpec.wowheadGuideUrl) ? (() => { const gUrl = activePreset.guideUrl || activeSpec.wowheadGuideUrl; const gLbl = gUrl.includes('xnwlk.github.io') ? 'XnWLK BiS' : gUrl.includes('sixtysim.com') ? 'SixtySim Guide' : 'Wowhead Guide'; return `<a class="btn btn-sm" href="${escapeHtml(gUrl)}" target="_blank" rel="noopener">${gLbl} &#8599;</a>`; })() : ''}
        <a class="btn btn-sm" href="${escapeHtml(activeSpec.wowsimsUrl)}" target="_blank" rel="noopener">Open in WoWSims &#8599;</a>
        <button class="btn btn-sm" id="shareProgressBtn" type="button">Share Progress</button>
        <button class="btn btn-sm" id="copyTsvBtn" type="button">Copy TSV</button>
      </div>
    </div>

    <div class="ribbon-row">
      <div class="pill-group">
        <div class="subview-toggle" role="tablist" aria-label="BiS Spec Mode">
          <button class="subview-btn ${!isTalentsMode ? 'active' : ''}" data-bis-subview="gear" type="button">Gear Sheet</button>
          <button class="subview-btn ${isTalentsMode ? 'active' : ''}" data-bis-subview="talents" type="button">Talent Trees</button>
        </div>
        ${!isTalentsMode ? presetPills : ''}
      </div>
      <div class="pill-group">
        ${!isTalentsMode && activeWeights ? `
          <button class="btn btn-sm ${state.weightsPanelOpen ? 'btn-active' : ''}" id="toggleWeightsBtn" type="button" title="Inspect or live-edit WoWSims Stat Weights">
            &#9878; Stat Weights${activeWeights.isCustom ? ' *' : ''}
          </button>
        ` : ''}
        ${!isTalentsMode && activeSpec.presets.length > 1 ? `
          <button class="btn btn-sm ${state.compareMode ? 'btn-active' : ''}" id="toggleCompareBtn" type="button">
            &#8644; Compare Presets
          </button>
          ${state.compareMode ? `
            <select id="comparePresetSelect" style="background:var(--bg-1);border:1px solid var(--border);color:var(--text-0);border-radius:6px;padding:4px 8px;font-size:12px;">
              ${activeSpec.presets.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === comparePreset.id ? 'selected' : ''}>vs ${escapeHtml(p.name)} (${escapeHtml(p.phase)})</option>`).join('')}
            </select>
            ${cmpEval ? formatDeltaBadge(cmpEval.totalDeltaOutput, cmpEval.unit, cmpEval.anyEffects, { showZero: true, deltaEp: cmpEval.totalDeltaEp, prefix: 'Set ' }) : ''}
          ` : ''}
        ` : ''}
        ${!isTalentsMode ? '<button class="btn btn-sm" id="toggleAllSpecsBtn" type="button">All Specs Grid</button><button class="btn btn-sm" id="resetSortBtn" type="button">Reset Sort</button>' : ''}
      </div>
    </div>

    ${!isTalentsMode && state.weightsPanelOpen ? renderWeightsPanel(activeSpec, activeWeights) : ''}

    ${isTalentsMode ? '<div id="talentViewerMount"></div>' : `
    <div class="sheet-wrap sheet-wrap-tall">
      <table class="sheet">
        <thead>
          <tr>
            <th style="text-align:center;" title="Check off owned Item (left) and Enchant (right)">Owned</th>
            <th class="sortable" data-sort="slot">Slot ${state.sortField === 'slot' ? (state.sortDir === 'asc' ? '▲' : '▼') : ''}</th>
            <th class="sortable" data-sort="ilvl">${state.compareMode ? escapeHtml(activePreset.name) : 'BiS Item'} ${state.sortField === 'ilvl' ? (state.sortDir === 'asc' ? '▲' : '▼') : ''}</th>
            ${overlayRaider ? `<th>Equipped (${escapeHtml(overlayRaider.name)})</th>` : ''}
            ${state.compareMode ? `<th>${escapeHtml(comparePreset.name)} (${escapeHtml(comparePreset.phase)})</th>` : `<th>${activePreset.phase === 'Phase 1' ? 'Ranked Alternatives (#1 / #2)' : 'Pre-Raid Alternatives (#1 / #2)'}</th>`}
            <th>Enchant</th>
            <th class="sortable" data-sort="source">Source / Boss / Zone ${state.sortField === 'source' ? (state.sortDir === 'asc' ? '▲' : '▼') : ''}</th>
            <th>Notes / Prio</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(({ slot, sl, cmp }) => {
            const hasItem = !!sl?.item;
            const hasEnc = !!sl?.enchant;
            const eqSlot = overlayRaider?.gear?.[slot] || null;
            const eqStatus = overlayEval?.slotStatus?.[slot] || '';
            const isItemOwned = overlayRaider ? (eqStatus === 'bis') : !!(hasItem && owned.items[slot]);
            const isEncOwned = overlayRaider ? !!(hasEnc && eqSlot && (eqSlot.enchantId > 0 || eqSlot.enchantName)) : !!(hasEnc && owned.enchants[slot]);
            const diff = recentDiffs.get(`${activeSpec.id}|${activePreset.name}|${slot}`);
            const isDifferentCompare = state.compareMode && (sl?.item?.name || '') !== (cmp?.item?.name || '');

            return `
              <tr class="${isItemOwned ? 'row-owned' : ''} ${diff ? 'row-diff-changed' : ''}">
                <td class="check-cell">
                  ${hasItem ? `<button class="chk-btn ${isItemOwned ? 'checked' : ''}" data-own-slot="${escapeHtml(slot)}" data-own-kind="items" type="button" title="${overlayRaider ? 'From Armory gear' : 'Toggle owned item'}">${isItemOwned ? '✓' : '·'}</button>` : '<span style="color:var(--text-2)">—</span>'}
                  ${hasEnc ? `<button class="chk-btn chk-enc ${isEncOwned ? 'checked' : ''}" data-own-slot="${escapeHtml(slot)}" data-own-kind="enchants" type="button" title="${overlayRaider ? 'From Armory enchant' : 'Toggle applied enchant'}">${isEncOwned ? 'E' : 'e'}</button>` : ''}
                </td>
                <td><span class="slot-badge">${escapeHtml(SLOT_LABELS[slot])}</span></td>
                <td>${renderItemCell(sl?.item, activeSpec.id, activePreset.id, slot, sl?.enchant?.effectId || 0)}</td>
                ${overlayRaider ? `
                  <td>
                    ${eqSlot ? `
                      <div class="item-cell">
                        <img class="item-icon" src="${iconUrl(eqSlot.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
                        <div>
                          <a class="item-name ${qualityClass(eqSlot.quality)}" href="${escapeHtml(wowheadUrl(eqSlot.id, eqSlot.name))}" target="_blank" rel="noopener" ${wowheadItemDataAttr(eqSlot, eqSlot.enchantId) ? `data-wowhead="${escapeHtml(wowheadItemDataAttr(eqSlot, eqSlot.enchantId))}"` : ''} data-whtticon="false">${escapeHtml(eqSlot.name)}</a>
                          <div class="item-sub">
                            ${eqStatus === 'bis' ? '<span style="color:#4ade80;font-weight:700;">BiS ✓</span>' : eqStatus === 'alt' ? '<span style="color:#7dd3fc;font-weight:600;">Alt</span>' : '<span style="color:#fcd34d;">Upgrade</span>'}
                            ${(() => {
                              const sCmp = setEval?.perSlot?.[slot];
                              return (eqStatus !== 'bis' && sCmp?.comparable) ? ` ${formatDeltaBadge(sCmp.deltaOutput, sCmp.unit, sCmp.hasEffect, { showZero: true, deltaEp: sCmp.deltaEp })}` : '';
                            })()}
                            ${eqSlot.ilvl ? ` · ilvl ${eqSlot.ilvl}` : ''}
                            ${eqSlot.enchantName ? ` · <span style="color:#4ade80">${escapeHtml(eqSlot.enchantName)}</span>` : ''}
                          </div>
                        </div>
                      </div>
                    ` : `<span style="color:var(--text-2)">— Empty —</span> ${setEval?.perSlot?.[slot]?.comparable ? formatDeltaBadge(setEval.perSlot[slot].deltaOutput, setEval.perSlot[slot].unit, setEval.perSlot[slot].hasEffect, { deltaEp: setEval.perSlot[slot].deltaEp }) : ''}`}
                  </td>
                ` : ''}
                ${state.compareMode ? `
                  <td>
                    ${cmp?.item ? `
                      <div style="display:flex;align-items:center;gap:6px;">
                        ${renderItemCell(cmp.item, activeSpec.id, comparePreset.id, slot, cmp?.enchant?.effectId || 0)}
                        ${(() => {
                          const cSlot = cmpEval?.perSlot?.[slot];
                          if (cSlot?.comparable && Math.abs(cSlot.deltaOutput) > 0.05) {
                            return formatDeltaBadge(cSlot.deltaOutput, cSlot.unit, cSlot.hasEffect, { deltaEp: cSlot.deltaEp });
                          }
                          return isDifferentCompare ? '<span class="tag tag-upgrade">Diff</span>' : '<span class="tag tag-same">Same</span>';
                        })()}
                      </div>
                    ` : '<span style="color:var(--text-2)">— Empty —</span>'}
                  </td>
                ` : `<td>${renderAltsCell(sl?.alts, activeSpec.id, activePreset.id, slot, sl?.item || null, activeWeights)}</td>`}
                <td>
                  ${sl?.enchant ? `
                    <a class="enchant-pill" href="${escapeHtml(wowheadSpellUrl(sl.enchant.spellId, sl.enchant.name))}" target="_blank" rel="noopener" ${wowheadSpellDataAttr(sl.enchant.spellId) ? `data-wowhead="${escapeHtml(wowheadSpellDataAttr(sl.enchant.spellId))}"` : ''} data-whtticon="false">
                      <img class="item-icon item-icon-sm" src="${iconUrl(sl.enchant.icon)}" alt="" loading="lazy" onerror="this.style.display='none'" />
                      <span>${escapeHtml(sl.enchant.name)}</span>
                    </a>
                    ${(() => {
                      const eSc = activeWeights ? scoreEnchant(sl.enchant.effectId, activeWeights) : null;
                      return (eSc?.known && eSc.output > 0.05) ? `<div style="margin-top:3px;">${formatDeltaBadge(eSc.output, eSc.unit, false, { deltaEp: eSc.ep })}</div>` : '';
                    })()}
                  ` : '<span style="color:var(--text-2)">—</span>'}
                </td>
                <td>
                  ${sl?.item ? `
                    <span class="source-link" data-jump-zone="${escapeHtml(sl.item.zoneName || '')}" title="Jump to Boss Loot table for this zone">
                      <span class="tag ${sourceTagClass(sl.item.sourceType)}">${escapeHtml(sl.item.sourceType)}</span>
                      <span>${escapeHtml(sl.item.sourceText || 'Unknown')}</span>
                    </span>
                  ` : '<span style="color:var(--text-2)">—</span>'}
                </td>
                <td>
                  ${diff ? `<span class="tag tag-upgrade" style="margin-right:4px;" title="Changed recently: ${escapeHtml(diff.before)} -> ${escapeHtml(diff.after)}">Updated</span>` : ''}
                  ${sl?.item?.origin === 'custom' ? '<span class="tag tag-custom" style="margin-right:4px;">Custom</span>' : ''}
                  ${sl?.lootPrio ? `<span class="tag tag-upgrade" style="margin-right:4px;">Prio: ${escapeHtml(sl.lootPrio)}</span>` : ''}
                  ${sl?.note ? `<span>${escapeHtml(sl.note)}</span>` : (!sl?.lootPrio && !diff && sl?.item?.origin !== 'custom' ? '<span style="color:var(--text-2)">—</span>' : '')}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>`}
  `;

  if (isTalentsMode) {
    const mount = root.querySelector('#talentViewerMount');
    if (mount) renderTalentViewer(mount, ctx, activeSpec, activePreset, overlayRaider);
  }
  bindBisEvents(root, ctx, activeSpec, activePreset);
}

function bindBisEvents(root, ctx, activeSpec, activePreset) {
  root.querySelectorAll('[data-bis-subview]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bisSubView = btn.dataset.bisSubview;
      notify();
    });
  });

  root.querySelector('#openTalentsTabBtn')?.addEventListener('click', () => {
    state.bisSubView = 'talents';
    notify();
  });

  root.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPresetId = btn.dataset.preset;
      state.talentDraftSpecId = '';
      notify();
    });
  });

  root.querySelectorAll('[data-own-slot]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleOwnedSlot(activeSpec.id, activePreset.id, btn.dataset.ownSlot, btn.dataset.ownKind);
    });
  });

  root.querySelectorAll('[data-inspect-slot]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      if (e.target.closest('a[data-drawer-link]')) e.preventDefault();
      const altIdx = el.dataset.inspectAlt !== undefined ? Number(el.dataset.inspectAlt) : null;
      ctx.openItemDrawer(el.dataset.inspectSpec, el.dataset.inspectPreset, el.dataset.inspectSlot, altIdx);
    });
  });

  root.querySelectorAll('[data-jump-zone]').forEach((el) => {
    el.addEventListener('click', () => {
      const z = el.dataset.jumpZone;
      if (z) {
        state.bossFilterZone = z;
        state.bossFilterZoneType = 'All';
        state.view = 'bossLoot';
        notify();
      }
    });
  });

  root.querySelectorAll('[data-jump-spec]').forEach((el) => {
    el.addEventListener('click', () => {
      state.allSpecsOverview = false;
      state.selectedSpecId = el.dataset.jumpSpec;
      state.selectedPresetId = el.dataset.jumpPreset;
      saveLastSpec();
      notify();
    });
  });

  root.querySelectorAll('th.sortable').forEach((th) => {
    th.addEventListener('click', () => {
      const f = th.dataset.sort;
      if (state.sortField === f) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      else { state.sortField = f; state.sortDir = 'asc'; }
      notify();
    });
  });

  root.querySelector('#bisCharOverlaySelect')?.addEventListener('change', (e) => {
    state.selectedCharacterName = e.target.value;
    saveSelectedChar();
    notify();
  });
  root.querySelector('#toggleAllSpecsBtn')?.addEventListener('click', () => { state.allSpecsOverview = true; notify(); });
  root.querySelector('#exitAllSpecsBtn')?.addEventListener('click', () => { state.allSpecsOverview = false; notify(); });
  root.querySelector('#resetSortBtn')?.addEventListener('click', () => { state.sortField = 'default'; state.sortDir = 'asc'; notify(); });
  root.querySelector('#toggleCompareBtn')?.addEventListener('click', () => { state.compareMode = !state.compareMode; notify(); });
  root.querySelector('#comparePresetSelect')?.addEventListener('change', (e) => { state.comparePresetId = e.target.value; notify(); });

  root.querySelector('#toggleWeightsBtn')?.addEventListener('click', () => {
    state.weightsPanelOpen = !state.weightsPanelOpen;
    notify();
  });
  root.querySelector('#epPresetSelect')?.addEventListener('change', (e) => {
    state.selectedEpPresetBySpec[activeSpec.id] = e.target.value;
    notify();
  });
  root.querySelector('#zeroHitEpBtn')?.addEventListener('click', () => {
    const w = getActiveEpWeights(activeSpec, activePreset);
    if (!w) return;
    const isZero = Number(w.stats?.['17']) === 0;
    const nextVal = isZero ? Number(w.baseStats?.['17'] ?? 1.5) : 0;
    setCustomEpWeight(activeSpec.id, w.name, 'stat', '17', nextVal);
    notify();
  });
  root.querySelector('#resetEpWeightsBtn')?.addEventListener('click', () => {
    const w = getActiveEpWeights(activeSpec, activePreset);
    if (!w) return;
    resetCustomEpWeights(activeSpec.id, w.name);
    ctx.toast(`Reset ${w.name} stat weights to WoWSims defaults.`);
    notify();
  });
  root.querySelectorAll('.weight-input').forEach((inp) => {
    inp.addEventListener('change', () => {
      const w = getActiveEpWeights(activeSpec, activePreset);
      if (!w) return;
      setCustomEpWeight(activeSpec.id, w.name, inp.dataset.epKind, inp.dataset.epKey, inp.value);
      notify();
    });
  });

  root.querySelector('#copyTalentsBtn')?.addEventListener('click', (e) => {
    navigator.clipboard?.writeText(e.currentTarget.dataset.talents || '');
    ctx.toast('Talent string copied to clipboard!');
  });
  root.querySelector('#shareProgressBtn')?.addEventListener('click', () => {
    navigator.clipboard?.writeText(encodeShareHash(activeSpec.id, activePreset.id));
    ctx.toast('Personal progress link copied! Paste it in Discord.');
  });
  root.querySelector('#copyTsvBtn')?.addEventListener('click', () => {
    const lines = ['Slot\tBiS Item\tAlt #1\tAlt #2\tEnchant\tSource\tNote'];
    for (const slot of SLOT_ORDER) {
      const sl = activePreset.slots?.[slot];
      if (!sl?.item) continue;
      lines.push(`${SLOT_LABELS[slot]}\t${sl.item.name}\t${sl.alts?.[0]?.name || ''}\t${sl.alts?.[1]?.name || ''}\t${sl.enchant?.name || ''}\t${sl.item.sourceText || ''}\t${sl.note || ''}`);
    }
    navigator.clipboard?.writeText(lines.join('\n'));
    ctx.toast('Copied TSV spreadsheet rows (with Alt #1 & Alt #2)!');
  });
}
