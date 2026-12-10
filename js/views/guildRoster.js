import {
  CLASS_COLORS,
  CLASS_NAMES,
  CLASS_ORDER,
  SLOT_LABELS,
  SLOT_ORDER,
  SPEC_ICONS,
  classIconUrl,
  compareTalentSplits,
  computeTalentSplit,
  escapeHtml,
  iconUrl,
  qualityClass,
  sourceTagClass,
  wowheadItemDataAttr,
  wowheadSpellDataAttr,
  wowheadSpellUrl,
  wowheadUrl,
} from '../constants.js?v=forever13';
import {
  evaluateRaiderAgainstPreset,
  notify,
  saveLastSpec,
  saveSelectedChar,
  state,
} from '../state.js?v=forever13';
import {
  evaluateSetUpgrades,
  formatDeltaBadge,
  formatOutputNumber,
  getActiveEpWeights,
} from '../statWeights.js?v=forever13';

function getRaiderSpec(raider) {
  return state.data?.specs?.find((s) => s.id === raider.specId) || null;
}

function getRaiderPreset(raider, overridePresetId = '') {
  const sp = getRaiderSpec(raider);
  if (!sp?.presets?.length) return null;
  if (overridePresetId) {
    const hit = sp.presets.find((p) => p.id === overridePresetId);
    if (hit) return hit;
  }
  return sp.presets.find((p) => p.id === raider.presetId)
    || sp.presets.find((p) => p.phase === 'Pre-Raid')
    || sp.presets[0];
}

let detailPresetId = '';

function renderRaiderDetail(root, ctx, raider) {
  const sp = getRaiderSpec(raider);
  const preset = getRaiderPreset(raider, detailPresetId);
  if (preset) detailPresetId = preset.id;
  const evalRes = evaluateRaiderAgainstPreset(raider, preset);
  const weights = sp ? getActiveEpWeights(sp, preset) : null;
  const setEval = (sp && preset && weights) ? evaluateSetUpgrades(preset, raider, weights, 'raider') : null;
  const cColor = CLASS_COLORS[raider.classKey] || '#f59e0b';
  const stats = raider.stats || {};

  const statPills = [
    ['HP', stats.health],
    ['AP', stats.attack_power],
    ['Spell Power', stats.spell_power || stats.spell_damage],
    ['Crit', stats.crit],
    ['Armor', stats.armor],
    ['Defense', stats.defense],
  ].filter(([, v]) => v !== undefined && v !== null && v !== '');

  root.innerHTML = `
    <div class="panel panel-pad">
      <div class="ribbon-row" style="margin-bottom:0;">
        <button class="btn btn-sm" id="backToRosterBtn" type="button">&larr; Back to Guild Roster</button>
        <div class="pill-group">
          ${sp?.presets?.length ? `
            <span style="color:var(--text-2);font-size:12px;">Compare against:</span>
            <select id="detailPresetSelect" style="background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);border-radius:6px;padding:4px 8px;font-size:12px;">
              ${sp.presets.map((p) => `<option value="${escapeHtml(p.id)}" ${p.id === preset?.id ? 'selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.phase)})</option>`).join('')}
            </select>
          ` : ''}
          ${sp ? `<button class="btn btn-sm" id="openRaiderTalentsBtn" type="button">View Spec Talents &rarr;</button>` : ''}
          ${sp ? `<button class="btn btn-sm" id="openRaiderBisSheetBtn" type="button">Open in BiS Sheet &rarr;</button>` : ''}
          <a class="btn btn-sm btn-primary" href="${escapeHtml(raider.armoryUrl)}" target="_blank" rel="noopener">View on Armory &#8599;</a>
        </div>
      </div>
    </div>

    <div class="spec-header-card">
      <div class="spec-title-wrap">
        <div class="spec-title">
          ${raider.avatarUrl ? `<img class="class-crest" style="width:36px;height:36px;border-radius:8px;" src="${escapeHtml(raider.avatarUrl)}" alt="" />` : `<img class="class-crest" style="width:28px;height:28px;" src="${classIconUrl(raider.classKey)}" alt="" />`}
          <span style="color:${cColor}">${escapeHtml(raider.name)}</span>
          <span class="tag tag-wowsims">Lvl ${raider.level} ${escapeHtml(raider.race)} ${escapeHtml(raider.className)}</span>
          <span class="tag tag-upgrade">${escapeHtml(raider.armorySpec || sp?.specName || 'Unknown Spec')} ${escapeHtml(raider.talentSplit || '')}</span>
          ${(() => {
            const targetSplit = preset?.talentSplit || computeTalentSplit(preset?.talents || sp?.talents?.[0]?.talents || '');
            const cmp = compareTalentSplits(raider.talentSplit, targetSplit);
            return cmp.status !== 'unknown' ? `<span class="tag tag-${cmp.status}" title="${escapeHtml(cmp.title)}">${escapeHtml(cmp.label)}</span>` : '';
          })()}
          ${raider.specPinned ? '<span class="tag tag-custom">Pinned Spec</span>' : ''}
        </div>
        <div class="spec-meta-row">
          <span>Rank: <strong>${escapeHtml(raider.rank)}</strong></span>
          <span>GearScore: <strong class="mono">${raider.gearscore || '—'}</strong></span>
          <span>Avg iLvl: <strong class="mono">${raider.avgIlvl || '—'}</strong></span>
          ${statPills.map(([k, v]) => `<span>${escapeHtml(k)}: <strong class="mono">${escapeHtml(v)}</strong></span>`).join('')}
        </div>
      </div>

      <div class="spec-actions">
        <div class="progress-wrap">
          <div class="progress-bar"><div class="progress-fill" style="width:${evalRes.trackedSlots ? Math.round((evalRes.bisCount / evalRes.trackedSlots) * 100) : 0}%"></div></div>
          <span class="progress-text">${evalRes.bisCount}/${evalRes.trackedSlots} BiS · ${evalRes.altCount} Alt · ${evalRes.enchantsHave}/${evalRes.enchantsNeeded} Enc</span>
        </div>
        ${setEval ? `
          <div class="total-upgrade-pill" title="Estimated remaining ${escapeHtml(setEval.unit)} gain to Full BiS (${formatOutputNumber(setEval.totalDeltaEp, 'EP')} EP across ${setEval.missingCount} slots)">
            <strong class="mono" style="color:#4ade80;">+${formatOutputNumber(setEval.totalDeltaOutput, setEval.unit)} ${escapeHtml(setEval.unit)}${setEval.anyEffects ? '*' : ''}</strong>
            <span style="color:var(--text-2);font-size:11px;">Remaining</span>
          </div>
        ` : ''}
      </div>
    </div>

    ${setEval?.topUpgrades?.length ? `
      <div class="top-upgrades-strip">
        ${setEval.topUpgrades.slice(0, 3).map((u, idx) => `
          <div class="top-upgrade-card" data-inspect-slot="${escapeHtml(u.slot)}" data-inspect-spec="${escapeHtml(sp.id)}" data-inspect-preset="${escapeHtml(preset.id)}" title="Click to inspect stat EP breakdown">
            <div class="top-upgrade-left">
              <img class="item-icon" src="${iconUrl(u.item.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
              <div style="min-width:0;">
                <div class="top-upgrade-title ${qualityClass(u.item.quality)}">#${idx + 1} ${escapeHtml(u.item.name)}</div>
                <div class="top-upgrade-sub">${escapeHtml(u.slotLabel)} · ${escapeHtml(u.item.sourceText || 'BiS')}</div>
              </div>
            </div>
            ${formatDeltaBadge(u.deltaOutput, u.unit, u.hasEffect, { deltaEp: u.deltaEp })}
          </div>
        `).join('')}
      </div>
    ` : ''}

    <div class="sheet-wrap sheet-wrap-tall">
      <table class="sheet">
        <thead>
          <tr>
            <th>Slot</th>
            <th>Currently Equipped (Armory)</th>
            <th>Status</th>
            <th>Upgrade (${escapeHtml(weights?.unit || 'DPS')})</th>
            <th>Target BiS (${escapeHtml(preset?.name || 'WoWSims')})</th>
            <th>Target Enchant</th>
            <th>Source</th>
          </tr>
        </thead>
        <tbody>
          ${SLOT_ORDER.map((slot) => {
            const eq = raider.gear?.[slot] || null;
            const target = preset?.slots?.[slot] || null;
            const status = evalRes.slotStatus[slot] || 'none';
            const statusBadge = status === 'bis'
              ? '<span class="tag tag-quest">BiS ✓</span>'
              : status === 'alt'
                ? '<span class="tag tag-dungeon">Pre-Raid Alt</span>'
                : status === 'upgrade'
                  ? '<span class="tag tag-upgrade">Needs Upgrade</span>'
                  : '<span class="tag tag-wowsims">—</span>';
            const missingEnc = target?.enchant && eq && !(eq.enchantId > 0 || eq.enchantName);
            const sCmp = setEval?.perSlot?.[slot];
            const deltaCell = status === 'bis'
              ? '<span style="color:#4ade80;font-size:11.5px;font-weight:700;">BiS ✓</span>'
              : (sCmp?.comparable ? formatDeltaBadge(sCmp.deltaOutput, sCmp.unit, sCmp.hasEffect, { showZero: true, deltaEp: sCmp.deltaEp }) : '<span style="color:var(--text-2)">—</span>');

            return `
              <tr class="${status === 'bis' ? 'row-owned' : ''}">
                <td><span class="slot-badge">${escapeHtml(SLOT_LABELS[slot])}</span></td>
                <td>
                  ${eq ? `
                    <div class="item-cell">
                      <img class="item-icon" src="${iconUrl(eq.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
                      <div>
                        <a class="item-name ${qualityClass(eq.quality)}" href="${escapeHtml(wowheadUrl(eq.id, eq.name))}" target="_blank" rel="noopener" ${wowheadItemDataAttr(eq, eq.enchantId) ? `data-wowhead="${escapeHtml(wowheadItemDataAttr(eq, eq.enchantId))}"` : ''} data-whtticon="false">${escapeHtml(eq.name)}</a>
                        <div class="item-sub">${eq.ilvl ? `ilvl ${eq.ilvl}` : ''}${eq.enchantName ? ` · <span style="color:#4ade80">${escapeHtml(eq.enchantName)}</span>` : (missingEnc ? ' · <span style="color:#f87171">Missing Enchant</span>' : '')}</div>
                      </div>
                    </div>
                  ` : '<span style="color:var(--text-2)">— Empty —</span>'}
                </td>
                <td>
                  ${statusBadge}
                  ${missingEnc ? '<div style="margin-top:3px;"><span class="tag tag-missing-enc">No Enchant</span></div>' : ''}
                </td>
                <td>${deltaCell}</td>
                <td>
                  ${target?.item ? `
                    <div class="item-cell" data-inspect-slot="${escapeHtml(slot)}" data-inspect-spec="${escapeHtml(sp.id)}" data-inspect-preset="${escapeHtml(preset.id)}">
                      <img class="item-icon" src="${iconUrl(target.item.icon)}" alt="" loading="lazy" />
                      <div>
                        <a class="item-name ${qualityClass(target.item.quality)}" href="${escapeHtml(wowheadUrl(target.item.id, target.item.name))}" target="_blank" rel="noopener" ${wowheadItemDataAttr(target.item, target.enchant?.effectId || 0) ? `data-wowhead="${escapeHtml(wowheadItemDataAttr(target.item, target.enchant?.effectId || 0))}"` : ''} data-whtticon="false" data-drawer-link="1">${escapeHtml(target.item.name)}</a>
                        <div class="item-sub">${target.item.ilvl ? `ilvl ${target.item.ilvl}` : ''}</div>
                      </div>
                    </div>
                  ` : '<span style="color:var(--text-2)">—</span>'}
                </td>
                <td>
                  ${target?.enchant ? `
                    <a class="enchant-pill" href="${escapeHtml(wowheadSpellUrl(target.enchant.spellId, target.enchant.name))}" target="_blank" rel="noopener" ${wowheadSpellDataAttr(target.enchant.spellId) ? `data-wowhead="${escapeHtml(wowheadSpellDataAttr(target.enchant.spellId))}"` : ''} data-whtticon="false">
                      <span>${escapeHtml(target.enchant.name)}</span>
                    </a>
                  ` : '<span style="color:var(--text-2)">—</span>'}
                </td>
                <td>
                  ${target?.item ? `<span class="tag ${sourceTagClass(target.item.sourceType)}">${escapeHtml(target.item.sourceType)}</span> ${escapeHtml(target.item.sourceText || '')}` : '—'}
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  root.querySelector('#backToRosterBtn')?.addEventListener('click', () => {
    state.rosterDetailName = '';
    detailPresetId = '';
    notify();
  });
  root.querySelector('#detailPresetSelect')?.addEventListener('change', (e) => {
    detailPresetId = e.target.value;
    notify();
  });
  root.querySelector('#openRaiderBisSheetBtn')?.addEventListener('click', () => {
    if (!sp) return;
    state.selectedSpecId = sp.id;
    state.selectedPresetId = preset?.id || sp.presets[0]?.id || '';
    state.selectedCharacterName = raider.name;
    state.collapsedClasses.delete(sp.classKey);
    state.view = 'bis';
    state.bisSubView = 'gear';
    state.talentDraftSpecId = '';
    saveLastSpec();
    saveSelectedChar();
    notify();
  });
  root.querySelector('#openRaiderTalentsBtn')?.addEventListener('click', () => {
    if (!sp) return;
    state.selectedSpecId = sp.id;
    state.selectedPresetId = preset?.id || sp.presets[0]?.id || '';
    state.selectedCharacterName = raider.name;
    state.collapsedClasses.delete(sp.classKey);
    state.view = 'bis';
    state.bisSubView = 'talents';
    state.talentDraftSpecId = '';
    saveLastSpec();
    saveSelectedChar();
    notify();
  });
  root.querySelectorAll('[data-inspect-slot]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      if (e.target.closest('a[data-drawer-link]')) e.preventDefault();
      ctx.openItemDrawer(el.dataset.inspectSpec, el.dataset.inspectPreset, el.dataset.inspectSlot);
    });
  });
}

export function renderGuildRoster(root, ctx) {
  const roster = state.roster;
  if (!roster) {
    root.innerHTML = `
      <div class="card">
        <h3>Guild Roster Not Synced Yet</h3>
        <p style="color:var(--text-2);">Run <code class="mono">powershell -ExecutionPolicy Bypass -File scripts/sync-armory.ps1</code> to pull Orgrimmarbanden from armorywowforever.com.</p>
      </div>
    `;
    return;
  }

  if (state.rosterDetailName) {
    const raider = roster.raiders.find((r) => r.name.toLowerCase() === state.rosterDetailName.toLowerCase());
    if (raider) {
      renderRaiderDetail(root, ctx, raider);
      return;
    }
    state.rosterDetailName = '';
  }

  const q = state.searchQuery.trim().toLowerCase();
  const ranks = ['All', ...new Set(roster.raiders.map((r) => r.rank))].sort();
  const classCounts = new Map();
  for (const r of roster.raiders) {
    classCounts.set(r.classKey, (classCounts.get(r.classKey) || 0) + 1);
  }

  const baseList = state.rosterScope === 'all'
    ? roster.allMembers.filter((m) => !m.ignored)
    : state.rosterScope === '60only'
      ? roster.raiders.filter((r) => r.level === 60)
      : roster.raiders;

  const raiderByName = new Map(roster.raiders.map((r) => [r.name.toLowerCase(), r]));

  let rows = baseList.map((m) => {
    const full = raiderByName.get(m.name.toLowerCase()) || null;
    const sp = full ? getRaiderSpec(full) : null;
    const bisScore = full?.readiness ? (full.readiness.bisCount + full.readiness.altCount * 0.5) : -1;
    const enchPct = full?.readiness?.enchantsNeeded ? (full.readiness.enchantsHave / full.readiness.enchantsNeeded) : -1;
    return { mem: m, full, sp, bisScore, enchPct };
  }).filter(({ mem, full, sp }) => {
    if (state.rosterClassFilter !== 'All' && mem.classKey !== state.rosterClassFilter) return false;
    if (state.rosterRankFilter !== 'All' && mem.rank !== state.rosterRankFilter) return false;
    if (!q) return true;
    const hay = `${mem.name} ${mem.className} ${mem.race} ${mem.rank} ${full?.armorySpec || ''} ${sp?.specName || ''}`.toLowerCase();
    return hay.includes(q);
  });

  const dir = state.rosterSortDir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    switch (state.rosterSortField) {
      case 'name': return a.mem.name.localeCompare(b.mem.name) * dir;
      case 'level': return ((a.mem.level || 0) - (b.mem.level || 0)) * dir;
      case 'ilvl': return ((a.full?.avgIlvl || 0) - (b.full?.avgIlvl || 0)) * dir;
      case 'bis': return (a.bisScore - b.bisScore) * dir;
      case 'enchants': return (a.enchPct - b.enchPct) * dir;
      default: return ((a.full?.gearscore || a.mem.gearscore || 0) - (b.full?.gearscore || b.mem.gearscore || 0)) * dir;
    }
  });

  const s = roster.summary || {};
  const syncedDate = roster.generatedAt ? new Date(roster.generatedAt).toLocaleString() : '—';

  root.innerHTML = `
    <div class="kpi-strip">
      <div class="kpi-card">
        <div class="kpi-label">Active Raiders (55+)</div>
        <div class="kpi-val">${roster.raiders.length} <span style="font-size:12px;color:var(--text-2);font-weight:500;">(${s.level60Count || 0} lvl 60)</span></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg GearScore</div>
        <div class="kpi-val mono" style="color:var(--accent);">${s.avgGearscore || '—'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Avg Item Level</div>
        <div class="kpi-val mono">${s.avgIlvl || '—'}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Enchant Readiness</div>
        <div class="kpi-val mono" style="color:${(s.avgEnchantPct || 0) >= 70 ? '#4ade80' : '#fcd34d'};">${s.avgEnchantPct ?? 0}%</div>
      </div>
      <div class="kpi-card" style="flex:1.6;min-width:260px;">
        <div class="kpi-label">Class Breakdown (55+ Active)</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;">
          ${CLASS_ORDER.map((ck) => {
            const cnt = classCounts.get(ck) || 0;
            if (!cnt) return '';
            return `<span class="spec-chip" data-rclass-chip="${ck}" style="color:${CLASS_COLORS[ck]};border-color:${CLASS_COLORS[ck]}44;margin:0;">${escapeHtml(CLASS_NAMES[ck])} <strong>${cnt}</strong></span>`;
          }).join('')}
        </div>
      </div>
    </div>

    <div class="panel panel-pad">
      <div class="ribbon-row" style="margin-bottom:0;">
        <div class="pill-group">
          <button class="pill ${state.rosterScope === '55plus' ? 'active' : ''}" data-rscope="55plus" type="button">Raid Roster 55+ (${roster.raiders.length})</button>
          <button class="pill ${state.rosterScope === '60only' ? 'active' : ''}" data-rscope="60only" type="button">Level 60 Only (${s.level60Count || 0})</button>
          <button class="pill ${state.rosterScope === 'all' ? 'active' : ''}" data-rscope="all" type="button">All Members (${roster.allMembers.filter((m) => !m.ignored).length})</button>
        </div>
        <div class="form-row" style="margin-bottom:0;">
          <div class="field" style="min-width:120px;">
            <label for="rosterClassSelect">Class</label>
            <select id="rosterClassSelect">
              <option value="All">All Classes</option>
              ${CLASS_ORDER.map((ck) => `<option value="${ck}" ${state.rosterClassFilter === ck ? 'selected' : ''}>${escapeHtml(CLASS_NAMES[ck])}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="min-width:110px;">
            <label for="rosterRankSelect">Rank</label>
            <select id="rosterRankSelect">
              ${ranks.map((rk) => `<option value="${escapeHtml(rk)}" ${state.rosterRankFilter === rk ? 'selected' : ''}>${escapeHtml(rk)}</option>`).join('')}
            </select>
          </div>
          <span style="color:var(--text-2);font-size:11.5px;align-self:center;">Armory sync: ${escapeHtml(syncedDate)} · <a href="${escapeHtml(roster.armoryGuildUrl)}" target="_blank" rel="noopener">Armory &#8599;</a></span>
        </div>
      </div>
    </div>

    <div class="sheet-wrap sheet-wrap-tall">
      <table class="sheet">
        <thead>
          <tr>
            <th class="sortable" data-rsort="name">Character</th>
            <th class="sortable" data-rsort="level">Lvl</th>
            <th>Class &amp; Armory Spec</th>
            <th>Rank</th>
            <th class="sortable" data-rsort="gearscore">GS</th>
            <th class="sortable" data-rsort="ilvl">iLvl</th>
            <th class="sortable" data-rsort="bis">BiS / Alt Readiness</th>
            <th class="sortable" data-rsort="enchants">Enchants</th>
            <th>Armory</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(({ mem, full, sp }) => {
            const cColor = CLASS_COLORS[mem.classKey] || '#cbd5e1';
            const rd = full?.readiness;
            const tracked = rd?.trackedSlots || 0;
            const pct = tracked ? Math.round(((rd.bisCount + rd.altCount * 0.5) / tracked) * 100) : 0;
            const enchOk = rd?.enchantsNeeded ? `${rd.enchantsHave}/${rd.enchantsNeeded}` : '—';
            const enchColor = !rd?.enchantsNeeded ? 'var(--text-2)' : rd.enchantsHave >= rd.enchantsNeeded ? '#4ade80' : rd.enchantsHave >= rd.enchantsNeeded * 0.6 ? '#fcd34d' : '#f87171';
            const specIcon = sp ? (SPEC_ICONS[sp.id] || 'inv_misc_questionmark') : '';

            return `
              <tr class="${full ? 'roster-row-clickable' : ''}" ${full ? `data-open-raider="${escapeHtml(mem.name)}"` : ''}>
                <td>
                  <div style="display:flex;align-items:center;gap:8px;">
                    <img class="class-crest" src="${full?.avatarUrl || classIconUrl(mem.classKey)}" alt="" loading="lazy" onerror="this.src='${classIconUrl(mem.classKey)}'" />
                    <div>
                      <div style="font-weight:700;color:${cColor};">${escapeHtml(mem.name)}</div>
                      <div style="font-size:10.5px;color:var(--text-2);">${escapeHtml(mem.race)}</div>
                    </div>
                  </div>
                </td>
                <td class="mono">${mem.level}</td>
                <td>
                  ${full ? `
                    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                      ${specIcon ? `<img class="spec-mini-icon" src="${iconUrl(specIcon)}" alt="" loading="lazy" />` : ''}
                      <span>${escapeHtml(full.armorySpec || sp?.specName || mem.className)}</span>
                      ${full.talentSplit ? `<span class="mono" style="color:var(--text-2);font-size:11px;">${escapeHtml(full.talentSplit)}</span>` : ''}
                      ${(() => {
                        const tpr = getRaiderPreset(full);
                        const tSplit = tpr?.talentSplit || computeTalentSplit(tpr?.talents || sp?.talents?.[0]?.talents || '');
                        const cmp = compareTalentSplits(full.talentSplit, tSplit);
                        if (cmp.status === 'match') return `<span class="tag tag-match" title="${escapeHtml(cmp.title)}">&#10003;</span>`;
                        if (cmp.status === 'variant') return `<span class="tag tag-variant" title="${escapeHtml(cmp.title)}">Variant</span>`;
                        if (cmp.status === 'offspec') return `<span class="tag tag-offspec" title="${escapeHtml(cmp.title)}">Off-Spec?</span>`;
                        return '';
                      })()}
                      ${full.specPinned ? '<span class="tag tag-custom">Pinned</span>' : ''}
                    </div>
                  ` : `<span style="color:${cColor}">${escapeHtml(mem.className)}</span>`}
                </td>
                <td>${escapeHtml(mem.rank)}</td>
                <td class="mono"><strong>${full?.gearscore || mem.gearscore || '—'}</strong></td>
                <td class="mono">${full?.avgIlvl || '—'}</td>
                <td>
                  ${rd && tracked ? `
                    <div style="display:flex;align-items:center;gap:8px;min-width:170px;">
                      <div class="progress-bar" style="height:6px;"><div class="progress-fill" style="width:${pct}%"></div></div>
                      <span class="mono" style="font-size:11px;white-space:nowrap;">${rd.bisCount} BiS · ${rd.altCount} Alt</span>
                    </div>
                  ` : '<span style="color:var(--text-2);font-size:11.5px;">Not scanned (&lt;55)</span>'}
                </td>
                <td class="mono" style="color:${enchColor};font-weight:600;">${enchOk}</td>
                <td>
                  <a class="btn btn-sm" href="${escapeHtml(mem.armoryUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Armory &#8599;</a>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll('[data-rscope]').forEach((btn) => {
    btn.addEventListener('click', () => { state.rosterScope = btn.dataset.rscope; notify(); });
  });
  root.querySelectorAll('[data-rclass-chip]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const ck = chip.dataset.rclassChip;
      state.rosterClassFilter = state.rosterClassFilter === ck ? 'All' : ck;
      notify();
    });
  });
  root.querySelector('#rosterClassSelect')?.addEventListener('change', (e) => { state.rosterClassFilter = e.target.value; notify(); });
  root.querySelector('#rosterRankSelect')?.addEventListener('change', (e) => { state.rosterRankFilter = e.target.value; notify(); });
  root.querySelectorAll('th[data-rsort]').forEach((th) => {
    th.addEventListener('click', () => {
      const f = th.dataset.rsort;
      if (state.rosterSortField === f) state.rosterSortDir = state.rosterSortDir === 'asc' ? 'desc' : 'asc';
      else { state.rosterSortField = f; state.rosterSortDir = (f === 'name' ? 'asc' : 'desc'); }
      notify();
    });
  });
  root.querySelectorAll('[data-open-raider]').forEach((tr) => {
    tr.addEventListener('click', () => {
      state.rosterDetailName = tr.dataset.openRaider;
      detailPresetId = '';
      notify();
    });
  });
}
