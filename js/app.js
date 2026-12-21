import {
  CLASS_COLORS,
  CLASS_NAMES,
  CLASS_ORDER,
  SLOT_LABELS,
  SPEC_ICONS,
  classIconUrl,
  escapeHtml,
  iconUrl,
  qualityClass,
  sourceTagClass,
  wowheadItemDataAttr,
  wowheadUrl,
} from './constants.js?v=forever17';
import { downloadAddonDumpJson, downloadAddonDumpLua } from './exportDump.js?v=forever17';
import { exportWorkbook } from './exportXlsx.js?v=forever17';
import { compareItems, formatDeltaBadge, formatOutputNumber, getActiveEpWeights, scoreEnchant, scoreItem } from './statWeights.js?v=forever17';
import {
  applyShareHashIfPresent,
  loadPersistedState,
  notify,
  rebuildMergedData,
  rebuildMergedRoster,
  saveDensity,
  saveLastSpec,
  saveSidebarCollapsed,
  state,
  subscribe,
} from './state.js?v=forever17';
import { renderBisGrid } from './views/bisGrid.js?v=forever17';
import { renderBossLoot } from './views/bossLoot.js?v=forever17';
import { renderChangelog } from './views/changelog.js?v=forever17';
import { renderConsumables } from './views/consumables.js?v=forever17';
import { renderGuildRoster } from './views/guildRoster.js?v=forever17';
import { renderOverrideStudio } from './views/overrideStudio.js?v=forever17';

const appEl = document.getElementById('app');
const viewRoot = document.getElementById('viewRoot');
const globalSearch = document.getElementById('globalSearch');
const clearSearchBtn = document.getElementById('clearSearchBtn');
const densityBtn = document.getElementById('densityBtn');
const densityLabel = document.getElementById('densityLabel');
const exportXlsxBtn = document.getElementById('exportXlsxBtn');
const dumpDropdown = document.getElementById('dumpDropdown');
const addonDumpBtn = document.getElementById('addonDumpBtn');
const addonDumpMenu = document.getElementById('addonDumpMenu');
const downloadDumpJsonBtn = document.getElementById('downloadDumpJsonBtn');
const downloadDumpLuaBtn = document.getElementById('downloadDumpLuaBtn');
const copyDumpUrlBtn = document.getElementById('copyDumpUrlBtn');
const itemDrawer = document.getElementById('itemDrawer');
const drawerBackdrop = document.getElementById('drawerBackdrop');
const drawerCloseBtn = document.getElementById('drawerCloseBtn');
const drawerTitleGroup = document.getElementById('drawerTitleGroup');
const drawerBody = document.getElementById('drawerBody');
const toastStack = document.getElementById('toastStack');
const sidebarClassTree = document.getElementById('sidebarClassTree');
const sidebarRolePills = document.getElementById('sidebarRolePills');
const sidebarCollapseBtn = document.getElementById('sidebarCollapseBtn');
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const sidebarBackdrop = document.getElementById('sidebarBackdrop');
const officerModeBtn = document.getElementById('officerModeBtn');
const topBreadcrumb = document.getElementById('topBreadcrumb');

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  toastStack.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function openItemDrawer(specId, presetId, slot, altIdx = null) {
  const spec = state.data.specs.find((s) => s.id === specId);
  const preset = spec?.presets.find((p) => p.id === presetId);
  const sl = preset?.slots?.[slot];
  const it = altIdx !== null && altIdx !== undefined ? sl?.alts?.[altIdx] : sl?.item;
  if (!it) return;

  const isAlt = altIdx !== null && altIdx !== undefined;
  const alsoWantedBy = [];
  for (const sp of state.data.specs) {
    for (const pr of sp.presets) {
      const match = Object.values(pr.slots || {}).some((x) => x?.item && ((it.id && x.item.id === it.id) || x.item.name === it.name));
      if (match) alsoWantedBy.push(`${sp.className} ${sp.specName} (${pr.name})`);
    }
  }

  const overlayRaider = state.selectedCharacterName && state.roster?.raiders?.length
    ? state.roster.raiders.find((r) => r.name.toLowerCase() === state.selectedCharacterName.toLowerCase()) || null
    : null;
  const activeWeights = getActiveEpWeights(spec, preset);
  const itemScore = activeWeights ? scoreItem(it.id, slot, activeWeights) : null;
  const encScore = (!isAlt && sl.enchant?.effectId && activeWeights) ? scoreEnchant(sl.enchant.effectId, activeWeights) : null;
  const eqItem = overlayRaider?.gear?.[slot] || null;
  const vsEqCmp = (overlayRaider && activeWeights) ? compareItems(it.id, eqItem?.id || 0, slot, activeWeights) : null;

  drawerTitleGroup.innerHTML = `
    <img class="item-icon" style="width:36px;height:36px;" src="${iconUrl(it.icon)}" alt="" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_misc_questionmark.jpg'" />
    <div>
      <div id="drawerTitle" class="item-name ${qualityClass(it.quality)}" style="font-size:15px;">${escapeHtml(it.name)}</div>
      <div style="font-size:11.5px;color:var(--text-2);">${escapeHtml(SLOT_LABELS[slot])}${isAlt ? ` · ${preset?.phase === 'Phase 1' ? 'Ranked Alt' : 'Pre-Raid Alt'} #${altIdx + 1}` : ''} ${it.ilvl ? `· iLvl ${it.ilvl}` : ''} · ${it.id ? `Item #${it.id}` : 'Custom'}</div>
    </div>
  `;

  drawerBody.innerHTML = `
    <div class="kv-grid">
      <div class="kv-key">Stats</div>
      <div>${escapeHtml(it.statsSummary || 'See tooltip / Wowhead')}</div>
      <div class="kv-key">Source</div>
      <div><span class="tag ${sourceTagClass(it.sourceType)}">${escapeHtml(it.sourceType)}</span> ${escapeHtml(it.sourceText || 'Unknown')}</div>
      ${!isAlt ? `<div class="kv-key">Enchant</div><div style="color:#4ade80;">${escapeHtml(sl.enchant?.name || 'None')}${encScore?.known && encScore.output > 0 ? ` <span class="dps-badge dps-up">+${formatOutputNumber(encScore.output, encScore.unit)} ${escapeHtml(encScore.unit)}</span>` : ''}</div>` : ''}
      ${!isAlt && sl.lootPrio ? `<div class="kv-key">Loot Prio</div><div><span class="tag tag-upgrade">${escapeHtml(sl.lootPrio)}</span></div>` : ''}
      ${!isAlt && sl.note ? `<div class="kv-key">Guild Note</div><div>${escapeHtml(sl.note)}</div>` : ''}
      <div class="kv-key">Origin</div>
      <div><span class="tag ${it.origin === 'custom' ? 'tag-custom' : it.origin === 'wowhead' ? 'tag-wowhead' : it.origin === 'sixtysim' ? 'tag-sixtysim' : it.origin === 'xnwlk' ? 'tag-xnwlk' : 'tag-wowsims'}">${isAlt ? escapeHtml(it.badge || 'Ranked Alt') : (it.origin === 'custom' ? 'Guild Override' : it.origin === 'wowhead' ? 'Wowhead Forever' : it.origin === 'sixtysim' ? 'SixtySim P1 BiS' : it.origin === 'xnwlk' ? 'XnWLK Warlock BiS' : 'WoWSims Preset')}</span></div>
    </div>

    ${itemScore?.known ? `
      <div class="ep-breakdown-card">
        <div class="ep-breakdown-head">
          <div>
            <strong>Stat Weights Score (${escapeHtml(activeWeights.name)})</strong>
            ${vsEqCmp?.comparable ? `<span style="margin-left:8px;">vs ${escapeHtml(overlayRaider.name)}: ${formatDeltaBadge(vsEqCmp.deltaOutput, vsEqCmp.unit, vsEqCmp.hasEffect, { showZero: true, deltaEp: vsEqCmp.deltaEp })}</span>` : ''}
          </div>
          <div class="mono" style="font-size:12px;">
            <strong style="color:#fcd34d;">${formatOutputNumber(itemScore.ep, 'EP')} EP</strong>
            <span style="color:var(--text-2);">(~${formatOutputNumber(itemScore.output, itemScore.unit)} ${escapeHtml(itemScore.unit)}${itemScore.hasEffect ? '*' : ''})</span>
          </div>
        </div>
        ${itemScore.breakdown.length ? `
          <table class="ep-breakdown-table">
            <thead><tr><th>Stat</th><th style="text-align:right;">Amount</th><th style="text-align:right;">Weight</th><th style="text-align:right;">EP</th></tr></thead>
            <tbody>
              ${itemScore.breakdown.map((b) => `
                <tr>
                  <td>${escapeHtml(b.label)}</td>
                  <td class="mono" style="text-align:right;">${Number.isInteger(b.value) ? b.value : b.value.toFixed(2)}</td>
                  <td class="mono" style="text-align:right;color:var(--text-2);">${b.weight.toFixed(2)}</td>
                  <td class="mono" style="text-align:right;color:#86efac;">${b.ep.toFixed(1)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        ` : `<div style="font-size:11.5px;color:var(--text-2);">No weighted base stats for this spec.</div>`}
        ${itemScore.hasEffect ? `<div style="font-size:11px;color:#fcd34d;margin-top:6px;">* Includes proc / on-use effect — static EP weights do not sim procs.</div>` : ''}
      </div>
    ` : ''}

    ${!isAlt && sl.alts?.length ? `
      <div>
        <div style="font-size:11px;font-weight:700;color:var(--text-2);text-transform:uppercase;margin-bottom:6px;">${preset?.phase === 'Phase 1' ? 'Ranked Alternatives' : 'Pre-Raid Alternatives'}</div>
        <div class="alts-stack">
          ${sl.alts.map((alt, i) => `
            <div class="alt-row" data-drawer-alt="${i}">
              <span class="alt-num">#${i + 1}</span>
              <img class="item-icon item-icon-sm" src="${iconUrl(alt.icon)}" alt="" />
              <div style="min-width:0;flex:1;">
                <div class="item-name ${qualityClass(alt.quality)}" style="font-size:12px;">${escapeHtml(alt.name)}</div>
                <div class="alt-meta">${escapeHtml(alt.sourceText || '')}</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    ` : ''}

    <div>
      <div style="font-size:11px;font-weight:700;color:var(--text-2);text-transform:uppercase;margin-bottom:6px;">BiS For (${alsoWantedBy.length} preset${alsoWantedBy.length === 1 ? '' : 's'})</div>
      <div style="display:flex;flex-wrap:wrap;gap:4px;">
        ${alsoWantedBy.length ? alsoWantedBy.map((lbl) => `<span class="spec-chip">${escapeHtml(lbl)}</span>`).join('') : '<span style="color:var(--text-2);font-size:12px;">Ranked alternative / runner-up option.</span>'}
      </div>
    </div>

    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:4px;">
      <a class="btn btn-primary" href="${escapeHtml(wowheadUrl(it.id, it.name))}" target="_blank" rel="noopener" ${wowheadItemDataAttr(it, !isAlt ? (sl.enchant?.effectId || 0) : 0) ? `data-wowhead="${escapeHtml(wowheadItemDataAttr(it, !isAlt ? (sl.enchant?.effectId || 0) : 0))}"` : ''} data-whtticon="false">Open on Wowhead Forever &#8599;</a>
      ${(preset.guideUrl || spec.wowheadGuideUrl) ? `<a class="btn" href="${escapeHtml(preset.guideUrl || spec.wowheadGuideUrl)}" target="_blank" rel="noopener">Wowhead BiS Guide &#8599;</a>` : ''}
      <a class="btn" href="${escapeHtml(spec.wowsimsUrl)}" target="_blank" rel="noopener">Open ${escapeHtml(spec.specName)} Sim &#8599;</a>
    </div>
  `;

  drawerBody.querySelectorAll('[data-drawer-alt]').forEach((el) => {
    el.addEventListener('click', () => openItemDrawer(specId, presetId, slot, Number(el.dataset.drawerAlt)));
  });

  itemDrawer.classList.remove('hidden');
  itemDrawer.setAttribute('aria-hidden', 'false');
  window.$WowheadPower?.refreshLinks?.();
}

function closeItemDrawer() {
  itemDrawer.classList.add('hidden');
  itemDrawer.setAttribute('aria-hidden', 'true');
}

function shortRole(role) {
  if (role === 'Melee DPS') return 'MDPS';
  if (role === 'Ranged DPS') return 'RDPS';
  if (role === 'Healer') return 'Heal';
  return role;
}

function renderSidebar() {
  if (!state.data) return;
  const specs = state.data.specs;
  if (!specs.some((s) => s.id === state.selectedSpecId)) {
    state.selectedSpecId = specs[0]?.id || '';
  }
  const activeSpec = specs.find((s) => s.id === state.selectedSpecId);
  if (activeSpec) {
    state.collapsedClasses.delete(activeSpec.classKey);
    if (!activeSpec.presets.some((p) => p.id === state.selectedPresetId)) {
      state.selectedPresetId = activeSpec.presets[0]?.id || '';
    }
  }

  const miniRoles = [
    { val: 'All', lbl: 'All' },
    { val: 'Tank', lbl: 'Tank' },
    { val: 'Healer', lbl: 'Heal' },
    { val: 'DPS', lbl: 'DPS' },
  ];
  sidebarRolePills.innerHTML = miniRoles.map((r) => `
    <button class="role-mini ${state.roleFilter === r.val ? 'active' : ''}" data-srole="${r.val}" type="button">${r.lbl}</button>
  `).join('');

  sidebarRolePills.querySelectorAll('[data-srole]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.roleFilter = btn.dataset.srole;
      notify();
    });
  });

  const matchRole = (s) => {
    if (state.roleFilter === 'All') return true;
    if (state.roleFilter === 'DPS') return s.role.includes('DPS');
    return s.role === state.roleFilter;
  };

  sidebarClassTree.innerHTML = CLASS_ORDER.map((classKey) => {
    const classSpecs = specs.filter((s) => s.classKey === classKey && matchRole(s));
    if (!classSpecs.length) return '';
    const isExpanded = !state.collapsedClasses.has(classKey) || state.roleFilter !== 'All';
    const hasActive = classSpecs.some((s) => s.id === state.selectedSpecId);
    const cColor = CLASS_COLORS[classKey] || '#cbd5e1';

    return `
      <div class="class-group ${isExpanded ? 'expanded' : ''}">
        <button class="class-btn ${hasActive ? 'has-active' : ''}" data-class-toggle="${classKey}" type="button" title="${escapeHtml(CLASS_NAMES[classKey])}">
          <img class="class-crest" src="${classIconUrl(classKey)}" alt="" loading="lazy" />
          <span class="nav-label" style="color:${cColor};">${escapeHtml(CLASS_NAMES[classKey])}</span>
          <span class="class-chevron">&#9654;</span>
        </button>
        <div class="spec-submenu">
          ${classSpecs.map((sp) => {
            const isAct = sp.id === state.selectedSpecId;
            const specIcon = SPEC_ICONS[sp.id] || 'inv_misc_questionmark';
            const showPresets = isAct && state.view === 'bis' && sp.presets.length > 1;
            return `
              <button class="spec-nav-btn ${isAct ? 'active' : ''}" data-sidebar-spec="${escapeHtml(sp.id)}" style="--spec-color:${cColor};" type="button">
                <span class="spec-nav-left">
                  <img class="spec-mini-icon" src="${iconUrl(specIcon)}" alt="" loading="lazy" />
                  <span style="${isAct ? `color:${cColor};` : ''}">${escapeHtml(sp.specName)}</span>
                </span>
                <span class="spec-role-tag">${escapeHtml(shortRole(sp.role))}</span>
              </button>
              ${showPresets ? `
                <div class="preset-submenu">
                  ${sp.presets.map((pr) => `
                    <button class="preset-nav-btn ${pr.id === state.selectedPresetId ? 'active' : ''}" data-sidebar-preset="${escapeHtml(pr.id)}" data-sidebar-spec-id="${escapeHtml(sp.id)}" style="--spec-color:${cColor};" type="button">
                      <span class="preset-dot"></span>
                      <span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(pr.name)}</span>
                    </button>
                  `).join('')}
                </div>
              ` : ''}
            `;
          }).join('')}
        </div>
      </div>
    `;
  }).join('');

  sidebarClassTree.querySelectorAll('[data-class-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ck = btn.dataset.classToggle;
      if (state.sidebarCollapsed) {
        state.sidebarCollapsed = false;
        saveSidebarCollapsed();
        applySidebarState();
        state.collapsedClasses.delete(ck);
      } else if (state.collapsedClasses.has(ck)) {
        state.collapsedClasses.delete(ck);
      } else {
        state.collapsedClasses.add(ck);
      }
      renderSidebar();
    });
  });

  sidebarClassTree.querySelectorAll('[data-sidebar-spec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.allSpecsOverview = false;
      state.selectedSpecId = btn.dataset.sidebarSpec;
      const sp = state.data.specs.find((s) => s.id === state.selectedSpecId);
      state.selectedPresetId = sp?.presets[0]?.id || '';
      state.talentDraftSpecId = '';
      if (sp) state.collapsedClasses.delete(sp.classKey);
      if (state.view !== 'bis' && state.view !== 'consumables') state.view = 'bis';
      state.mobileSidebarOpen = false;
      saveLastSpec();
      notify();
    });
  });

  sidebarClassTree.querySelectorAll('[data-sidebar-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.allSpecsOverview = false;
      state.selectedSpecId = btn.dataset.sidebarSpecId;
      state.selectedPresetId = btn.dataset.sidebarPreset;
      state.talentDraftSpecId = '';
      state.view = 'bis';
      state.mobileSidebarOpen = false;
      saveLastSpec();
      notify();
    });
  });
}

function renderHeaderMeta() {
  const data = state.data;
  if (!data) return;
  document.getElementById('guildTitle').textContent = data.meta?.guildName || "OrgrimmarBanden's War Room";
  const syncBadge = document.getElementById('syncBadge');
  syncBadge.innerHTML = `<a href="${escapeHtml(data.commit?.url || '#')}" target="_blank" rel="noopener">wowsims@${escapeHtml(data.commit?.short || '—')}</a> · Live`;

  document.getElementById('tabBadgeSpecs').textContent = String(data.stats?.presetCount || data.specs.length);
  const rosterBadge = document.getElementById('tabBadgeRoster');
  if (rosterBadge) rosterBadge.textContent = String(state.roster?.raiders?.length || '—');
  const latestChanges = state.changelog?.entries?.[0]?.changes?.length || 0;
  document.getElementById('tabBadgeChanges').textContent = String(latestChanges);

  const activeSpec = data.specs.find((s) => s.id === state.selectedSpecId);
  const viewNames = {
    bis: activeSpec
      ? `${activeSpec.className} › ${activeSpec.specName}${state.bisSubView === 'talents' && !state.allSpecsOverview ? ' › Talents' : ''}`
      : 'BiS Lists',
    consumables: activeSpec ? `Consumables › ${activeSpec.className} ${activeSpec.specName}` : 'Consumables & Prep',
    bossLoot: 'Boss Loot Matrix ("Who Needs This?")',
    roster: state.rosterDetailName ? `Guild Roster › ${state.rosterDetailName}` : 'Orgrimmarbanden Guild Roster (55+)',
    changelog: 'WoWSims Meta Changelog',
    overrides: 'Officer Mode › Guild Overrides',
  };
  topBreadcrumb.textContent = viewNames[state.view] || 'BiS Lists';

  const ann = data.meta?.announcement;
  const annBar = document.getElementById('announcementBar');
  if (ann) {
    annBar.textContent = ann;
    annBar.classList.remove('hidden');
  } else {
    annBar.classList.add('hidden');
  }
}

function applyDensityClass() {
  document.body.classList.toggle('density-compact', state.compact);
  densityLabel.textContent = state.compact ? 'Comfortable' : 'Compact';
}

function applySidebarState() {
  appEl.classList.toggle('sidebar-collapsed', state.sidebarCollapsed);
  appEl.classList.toggle('mobile-sidebar-open', state.mobileSidebarOpen);
}

function renderActiveView() {
  if (!state.data) return;
  applySidebarState();
  document.querySelectorAll('.nav-item[data-view]').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.view === state.view);
  });
  officerModeBtn.classList.toggle('active', state.view === 'overrides');
  clearSearchBtn.classList.toggle('hidden', !state.searchQuery);

  renderSidebar();
  const ctx = { openItemDrawer, toast };
  switch (state.view) {
    case 'bis': renderBisGrid(viewRoot, ctx); break;
    case 'consumables': renderConsumables(viewRoot, ctx); break;
    case 'bossLoot': renderBossLoot(viewRoot, ctx); break;
    case 'roster': renderGuildRoster(viewRoot, ctx); break;
    case 'changelog': renderChangelog(viewRoot, ctx); break;
    case 'overrides': renderOverrideStudio(viewRoot, ctx); break;
    default: renderBisGrid(viewRoot, ctx);
  }
  window.$WowheadPower?.refreshLinks?.();
}

async function init() {
  loadPersistedState();
  applyDensityClass();
  applySidebarState();

  try {
    const [bisRes, talentsRes, itemStatsRes, logRes, rosterRes] = await Promise.all([
      fetch('data/bis-data.json', { cache: 'no-store' }),
      fetch('data/talents-data.json', { cache: 'no-store' }).catch(() => null),
      fetch('data/item-stats.json', { cache: 'no-store' }).catch(() => null),
      fetch('data/changelog.json', { cache: 'no-store' }),
      fetch('data/guild-roster.json', { cache: 'no-store' }).catch(() => null),
    ]);
    if (!bisRes.ok) throw new Error(`Failed to load data/bis-data.json (${bisRes.status})`);
    state.rawData = await bisRes.json();
    state.talentsData = talentsRes && talentsRes.ok ? await talentsRes.json() : null;
    state.itemStats = itemStatsRes && itemStatsRes.ok ? await itemStatsRes.json() : null;
    state.changelog = logRes.ok ? await logRes.json() : { entries: [], recentCommits: [] };
    state.rawRoster = rosterRes && rosterRes.ok ? await rosterRes.json() : null;
    rebuildMergedData();
    rebuildMergedRoster();
    applyShareHashIfPresent();
    renderHeaderMeta();
    renderActiveView();
  } catch (err) {
    viewRoot.innerHTML = `
      <div class="card">
        <h3>Failed to load BiS Data</h3>
        <p style="color:var(--red);">${escapeHtml(err.message)}</p>
        <p style="color:var(--text-2);">Run <code class="mono">powershell -ExecutionPolicy Bypass -File scripts/sync-wowsims.ps1</code> and serve via <code class="mono">start-local.ps1</code>.</p>
      </div>
    `;
  }
}

subscribe(() => {
  renderHeaderMeta();
  renderActiveView();
});

document.querySelectorAll('.nav-item[data-view]').forEach((tab) => {
  tab.addEventListener('click', () => {
    state.view = tab.dataset.view;
    state.mobileSidebarOpen = false;
    notify();
  });
});

officerModeBtn.addEventListener('click', () => {
  state.view = 'overrides';
  state.mobileSidebarOpen = false;
  notify();
});

sidebarCollapseBtn.addEventListener('click', () => {
  state.sidebarCollapsed = !state.sidebarCollapsed;
  saveSidebarCollapsed();
  applySidebarState();
});

document.querySelector('.brand-glyph')?.addEventListener('click', () => {
  if (state.sidebarCollapsed) {
    state.sidebarCollapsed = false;
    saveSidebarCollapsed();
    applySidebarState();
  }
});

mobileMenuBtn.addEventListener('click', () => {
  state.mobileSidebarOpen = !state.mobileSidebarOpen;
  applySidebarState();
});
sidebarBackdrop.addEventListener('click', () => {
  state.mobileSidebarOpen = false;
  applySidebarState();
});

globalSearch.addEventListener('input', (e) => {
  state.searchQuery = e.target.value;
  notify();
});

clearSearchBtn.addEventListener('click', () => {
  globalSearch.value = '';
  state.searchQuery = '';
  notify();
});

densityBtn.addEventListener('click', () => {
  state.compact = !state.compact;
  saveDensity();
  applyDensityClass();
});

exportXlsxBtn.addEventListener('click', () => {
  exportWorkbook(state.data, state.changelog, toast, state.roster);
});

const closeDumpMenu = () => {
  addonDumpMenu?.classList.add('hidden');
  addonDumpBtn?.setAttribute('aria-expanded', 'false');
};

addonDumpBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  const isHidden = addonDumpMenu.classList.toggle('hidden');
  addonDumpBtn.setAttribute('aria-expanded', String(!isHidden));
});

downloadDumpJsonBtn?.addEventListener('click', () => {
  closeDumpMenu();
  downloadAddonDumpJson(state.data, state.roster, toast);
});

downloadDumpLuaBtn?.addEventListener('click', () => {
  closeDumpMenu();
  downloadAddonDumpLua(state.data, state.roster, toast);
});

copyDumpUrlBtn?.addEventListener('click', () => {
  closeDumpMenu();
  const url = new URL('data/dump.json', window.location.href).href;
  navigator.clipboard?.writeText(url);
  toast('Live dump.json endpoint URL copied!');
});

document.addEventListener('click', (e) => {
  if (dumpDropdown && !dumpDropdown.contains(e.target)) closeDumpMenu();
});

drawerBackdrop.addEventListener('click', closeItemDrawer);
drawerCloseBtn.addEventListener('click', closeItemDrawer);

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'o') {
    e.preventDefault();
    state.view = state.view === 'overrides' ? 'bis' : 'overrides';
    notify();
    return;
  }
  if (e.key === '/' && document.activeElement !== globalSearch && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
    e.preventDefault();
    globalSearch.focus();
  } else if (e.key === 'Escape') {
    closeDumpMenu();
    closeItemDrawer();
    if (state.mobileSidebarOpen) {
      state.mobileSidebarOpen = false;
      applySidebarState();
    }
  }
});

window.addEventListener('hashchange', () => {
  if (applyShareHashIfPresent()) notify();
});

init();
