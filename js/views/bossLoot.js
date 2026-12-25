import { CLASS_COLORS, SLOT_LABELS, SLOT_ORDER, escapeHtml, iconUrl, qualityClass, sourceTagClass, wowheadItemDataAttr, wowheadUrl } from '../constants.js?v=forever19';
import { matchArmoryItem, saveLastSpec, state, notify } from '../state.js?v=forever19';
import { compareItems, formatOutputNumber, getActiveEpWeights, scoreItem } from '../statWeights.js?v=forever19';

export function buildBossLootIndex(data, phaseFilter = 'All') {
  const byItem = new Map();
  for (const spec of data.specs) {
    for (const preset of spec.presets) {
      if (phaseFilter !== 'All' && preset.phase !== phaseFilter) continue;
      for (const slot of SLOT_ORDER) {
        const sl = preset.slots?.[slot];
        if (!sl?.item) continue;
        const it = sl.item;
        const key = `${it.id || it.name}::${it.zoneName || ''}`;
        if (!byItem.has(key)) {
          byItem.set(key, {
            item: it,
            slot,
            zoneType: it.sourceType || 'Other',
            zoneName: it.zoneName || 'World / Unknown',
            bossName: it.bossName || '',
            wanters: [],
          });
        }
        const entry = byItem.get(key);
        const already = entry.wanters.some((w) => w.specId === spec.id && w.presetId === preset.id);
        if (!already) {
          entry.wanters.push({
            specId: spec.id,
            classKey: spec.classKey,
            className: spec.className,
            specName: spec.specName,
            presetId: preset.id,
            presetName: preset.name,
            phase: preset.phase,
            lootPrio: sl.lootPrio || '',
          });
        }
      }
    }
  }
  return [...byItem.values()].sort((a, b) =>
    b.wanters.length - a.wanters.length
    || a.zoneName.localeCompare(b.zoneName)
    || a.item.name.localeCompare(b.item.name)
  );
}

export function renderBossLoot(root, ctx) {
  const allPhases = ['All', ...new Set(state.data.specs.flatMap((s) => s.presets.map((p) => p.phase)))];
  const entries = buildBossLootIndex(state.data, state.bossFilterPhase);
  const zones = ['All', ...new Set(entries.map((e) => e.zoneName))].sort((a, b) => (a === 'All' ? -1 : b === 'All' ? 1 : a.localeCompare(b)));

  // Index raiders per specId+presetId who do NOT already own each item, ranked by highest +DPS/+HPS/+EP gain
  const raiders = state.roster?.raiders || [];
  const specsById = new Map((state.data?.specs || []).map((s) => [s.id, s]));

  function getGuildNeeders(entry) {
    if (!raiders.length) return [];
    const needers = [];
    const seen = new Set();
    const pairSlot = entry.slot === 'finger1' ? 'finger2' : entry.slot === 'finger2' ? 'finger1' : entry.slot === 'trinket1' ? 'trinket2' : entry.slot === 'trinket2' ? 'trinket1' : '';
    for (const w of entry.wanters) {
      const sp = specsById.get(w.specId);
      const pr = sp?.presets?.find((p) => p.id === w.presetId) || null;
      const weights = sp ? getActiveEpWeights(sp, pr) : null;
      for (const r of raiders) {
        if (seen.has(r.name)) continue;
        if (r.specId !== w.specId) continue;
        const rPr = sp?.presets?.find((p) => p.id === r.presetId) || null;
        if (r.presetId && rPr && rPr.phase === w.phase && r.presetId !== w.presetId) continue;
        const eq = r.gear?.[entry.slot] || null;
        const eqPair = pairSlot ? (r.gear?.[pairSlot] || null) : null;
        if (matchArmoryItem(eq, entry.item) || matchArmoryItem(eqPair, entry.item)) continue;
        seen.add(r.name);

        let baseEq = eq;
        let cmpSlot = entry.slot;
        if (pairSlot) {
          if (!eq) { baseEq = null; cmpSlot = entry.slot; }
          else if (!eqPair) { baseEq = null; cmpSlot = pairSlot; }
          else if (weights) {
            const s1 = scoreItem(eq.id || 0, entry.slot, weights);
            const s2 = scoreItem(eqPair.id || 0, pairSlot, weights);
            if (s1.known && s2.known && s2.ep < s1.ep) {
              baseEq = eqPair;
              cmpSlot = pairSlot;
            }
          }
        }
        const cmp = weights ? compareItems(entry.item.id || 0, baseEq?.id || 0, cmpSlot, weights) : null;
        needers.push({
          raider: r,
          cmp,
          deltaOutput: cmp?.comparable ? cmp.deltaOutput : -999999,
          equippedName: baseEq?.name || 'Empty',
        });
      }
    }
    needers.sort((a, b) => b.deltaOutput - a.deltaOutput || a.raider.name.localeCompare(b.raider.name));
    return needers;
  }

  const q = state.searchQuery.trim().toLowerCase();
  const filtered = entries.filter((e) => {
    if (state.bossFilterZoneType !== 'All') {
      if (state.bossFilterZoneType === 'Other') {
        if (['Raid', 'Dungeon'].includes(e.zoneType)) return false;
      } else if (e.zoneType !== state.bossFilterZoneType) {
        return false;
      }
    }
    if (state.bossFilterZone !== 'All' && e.zoneName !== state.bossFilterZone) return false;
    if (!q) return true;
    const wanterText = e.wanters.map((w) => `${w.className} ${w.specName} ${w.presetName}`).join(' ');
    const neederText = getGuildNeeders(e).map((n) => n.raider.name).join(' ');
    return `${e.item.name} ${e.zoneName} ${e.bossName} ${e.item.sourceText} ${wanterText} ${neederText}`.toLowerCase().includes(q);
  });

  const maxRows = 250;
  const shown = filtered.slice(0, maxRows);

  root.innerHTML = `
    <div class="panel panel-pad">
      <div class="ribbon-row">
        <div class="pill-group">
          ${['All', 'Raid', 'Dungeon', 'Other'].map((zt) => `
            <button class="pill ${state.bossFilterZoneType === zt ? 'active' : ''}" data-zonetype="${zt}" type="button">
              ${zt === 'Other' ? 'Crafted / Quest / Rep / Vendor' : (zt === 'All' ? 'All Sources' : `${zt}s`)}
            </button>
          `).join('')}
        </div>
        <div class="form-row" style="margin-bottom:0;">
          <div class="field" style="min-width:200px;">
            <label for="zoneSelect">Zone / Source</label>
            <select id="zoneSelect">
              ${zones.map((z) => `<option value="${escapeHtml(z)}" ${z === state.bossFilterZone ? 'selected' : ''}>${escapeHtml(z)}</option>`).join('')}
            </select>
          </div>
          <div class="field" style="min-width:140px;">
            <label for="phaseSelect">Phase</label>
            <select id="phaseSelect">
              ${allPhases.map((p) => `<option value="${escapeHtml(p)}" ${p === state.bossFilterPhase ? 'selected' : ''}>${escapeHtml(p)}</option>`).join('')}
            </select>
          </div>
        </div>
      </div>
      <div style="color:var(--text-2);font-size:12px;">
        Showing <strong>${shown.length}</strong> of <strong>${filtered.length}</strong> unique BiS drops sorted by contention ("Who Needs This?"). Click any spec or guild raider badge to inspect.
      </div>
    </div>

    <div class="sheet-wrap sheet-wrap-tall">
      <table class="sheet">
        <thead>
          <tr>
            <th>Zone / Source</th>
            <th>Boss / Origin</th>
            <th>BiS Item</th>
            <th>Slot</th>
            <th style="text-align:center;">Demand</th>
            <th>Specs That Want This</th>
            ${raiders.length ? '<th>Orgrimmarbanden Raiders Missing</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${shown.map((e) => {
            const needers = getGuildNeeders(e);
            return `
            <tr>
              <td><span class="tag ${sourceTagClass(e.zoneType)}">${escapeHtml(e.zoneType)}</span> <strong style="margin-left:4px;">${escapeHtml(e.zoneName)}</strong></td>
              <td>${escapeHtml(e.bossName || e.item.sourceText || '—')}</td>
              <td>
                <div class="item-cell" data-inspect-id="${e.item.id}" data-inspect-spec="${escapeHtml(e.wanters[0].specId)}" data-inspect-preset="${escapeHtml(e.wanters[0].presetId)}" data-inspect-slot="${escapeHtml(e.slot)}">
                  <img class="item-icon" src="${iconUrl(e.item.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
                  <div>
                    <a class="item-name ${qualityClass(e.item.quality)}" href="${escapeHtml(wowheadUrl(e.item.id, e.item.name))}" target="_blank" rel="noopener" ${wowheadItemDataAttr(e.item) ? `data-wowhead="${escapeHtml(wowheadItemDataAttr(e.item))}"` : ''} data-whtticon="false" data-drawer-link="1">${escapeHtml(e.item.name)}</a>
                    <div class="item-sub">${e.item.ilvl ? `ilvl ${e.item.ilvl}` : ''}</div>
                  </div>
                </div>
              </td>
              <td><span class="slot-badge">${escapeHtml(SLOT_LABELS[e.slot])}</span></td>
              <td style="text-align:center;"><span class="tag ${e.wanters.length >= 4 ? 'tag-upgrade' : 'tag-wowsims'} mono">${e.wanters.length}</span></td>
              <td>
                ${e.wanters.map((w) => {
                  const col = CLASS_COLORS[w.classKey] || '#cbd5e1';
                  return `
                    <span class="spec-chip" data-jump-spec="${escapeHtml(w.specId)}" data-jump-preset="${escapeHtml(w.presetId)}" style="color:${col};border-color:${col}44;">
                      ${escapeHtml(w.className)} ${escapeHtml(w.specName)} <span style="color:var(--text-2);font-weight:500;">(${escapeHtml(w.presetName)})</span>
                      ${w.lootPrio ? `<span style="color:#fcd34d;">[${escapeHtml(w.lootPrio)}]</span>` : ''}
                    </span>
                  `;
                }).join('')}
              </td>
              ${raiders.length ? `
                <td>
                  ${needers.length ? needers.slice(0, 8).map((n) => {
                    const r = n.raider;
                    const c = n.cmp;
                    const col = CLASS_COLORS[r.classKey] || '#cbd5e1';
                    const hasDelta = c?.comparable && Math.abs(c.deltaOutput) > 0.05;
                    const deltaLabel = hasDelta
                      ? `${c.deltaOutput > 0 ? '+' : ''}${formatOutputNumber(c.deltaOutput, c.unit)} ${c.unit}${c.hasEffect ? '*' : ''}`
                      : '';
                    const deltaColor = c?.deltaOutput > 0.05 ? '#4ade80' : '#fda4af';
                    const tip = c?.comparable
                      ? `${r.name}: ${deltaLabel || '0'} vs ${n.equippedName} (${c.deltaEp >= 0 ? '+' : ''}${formatOutputNumber(c.deltaEp, 'EP')} EP)`
                      : `${r.name} (Replaces ${n.equippedName})`;
                    return `<span class="spec-chip needer-chip" data-jump-raider="${escapeHtml(r.name)}" style="color:${col};border-color:${col}44;" title="${escapeHtml(tip)}"><span>${escapeHtml(r.name)}</span>${deltaLabel ? `<span class="needer-delta" style="color:${deltaColor};">${escapeHtml(deltaLabel)}</span>` : ''}</span>`;
                  }).join('') + (needers.length > 8 ? `<span class="tag tag-wowsims">+${needers.length - 8} more</span>` : '')
                    : '<span style="color:var(--text-2);font-size:11.5px;">All covered / none</span>'}
                </td>
              ` : ''}
            </tr>
          `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;

  root.querySelectorAll('[data-zonetype]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.bossFilterZoneType = btn.dataset.zonetype;
      state.bossFilterZone = 'All';
      notify();
    });
  });
  root.querySelector('#zoneSelect')?.addEventListener('change', (e) => { state.bossFilterZone = e.target.value; notify(); });
  root.querySelector('#phaseSelect')?.addEventListener('change', (e) => { state.bossFilterPhase = e.target.value; notify(); });
  root.querySelectorAll('[data-jump-spec]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedSpecId = el.dataset.jumpSpec;
      state.selectedPresetId = el.dataset.jumpPreset;
      state.view = 'bis';
      saveLastSpec();
      notify();
    });
  });
  root.querySelectorAll('[data-jump-raider]').forEach((el) => {
    el.addEventListener('click', () => {
      state.rosterDetailName = el.dataset.jumpRaider;
      state.view = 'roster';
      notify();
    });
  });
  root.querySelectorAll('[data-inspect-slot]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;
      if (e.target.closest('a[data-drawer-link]')) e.preventDefault();
      ctx.openItemDrawer(el.dataset.inspectSpec, el.dataset.inspectPreset, el.dataset.inspectSlot);
    });
  });
}
