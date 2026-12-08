import { CLASS_COLORS, classIconUrl, escapeHtml, iconUrl, wowheadItemDataAttr, wowheadUrl } from '../constants.js?v=forever5';
import { notify, saveLastSpec, state } from '../state.js?v=forever5';

let plannerHours = 3;
let plannerWipes = 4;

function getSpecConsumes(spec) {
  return (Object.keys(spec?.defaultConsumables || {}).length ? spec.defaultConsumables : spec?.presets?.[0]?.consumables) || {};
}

function buildShoppingList(spec, hours, wipes) {
  const c = getSpecConsumes(spec);
  const list = [];
  if (c.flask) list.push({ ...c.flask, qty: Math.max(1, Math.ceil(hours / 2)), reason: '2h duration (persists through death)' });
  if (Array.isArray(c.elixir)) {
    for (const el of c.elixir) list.push({ ...el, qty: hours + wipes, reason: '1h duration + wipe buffer' });
  }
  if (c.food) list.push({ ...c.food, qty: Math.ceil((hours * 4) + wipes), reason: '15–30m buff + wipes' });
  if (c.mh_imbue) list.push({ ...c.mh_imbue, qty: Math.max(1, Math.ceil(hours / 0.5 / 5)), reason: 'MH weapon buff' });
  if (c.oh_imbue) list.push({ ...c.oh_imbue, qty: Math.max(1, Math.ceil(hours / 0.5 / 5)), reason: 'OH weapon buff' });
  if (c.offensive_pot) list.push({ ...c.offensive_pot, qty: hours * 6 + wipes * 2, reason: 'Pre-pot + combat potion (~6/hr)' });
  if (c.resource_pot) list.push({ ...c.resource_pot, qty: hours * 6 + wipes * 2, reason: 'Mana / Rage potion (~6/hr)' });
  if (c.conjured) list.push({ ...c.conjured, qty: hours * 4 + wipes, reason: 'Rune / conjured cooldown' });
  if (c.explosive) list.push({ ...c.explosive, qty: hours * 8 + wipes * 2, reason: 'Boss pull & AoE packs' });
  if (Array.isArray(c.extra)) {
    for (const ex of c.extra) list.push({ ...ex, qty: hours * 2 + wipes, reason: 'Extra / Zanza / Juju / Blasted Lands' });
  }
  return list;
}

function renderConsumeTile(categoryLabel, item) {
  if (!item) return '';
  const whAttr = wowheadItemDataAttr(item);
  return `
    <a class="consume-tile" href="${escapeHtml(wowheadUrl(item.id, item.name))}" target="_blank" rel="noopener" ${whAttr ? `data-wowhead="${escapeHtml(whAttr)}"` : ''} data-whtticon="false" style="text-decoration:none;">
      <img class="item-icon item-icon-lg" src="${iconUrl(item.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_potion_51.jpg'" />
      <div style="min-width:0;">
        <div class="consume-cat">${escapeHtml(categoryLabel)}</div>
        <div class="consume-name">${escapeHtml(item.name)}</div>
      </div>
    </a>
  `;
}

function renderMatrixCell(items) {
  const list = (Array.isArray(items) ? items : [items]).filter(Boolean);
  if (!list.length) return '<span style="color:var(--text-2)">—</span>';
  return list.map((it) => {
    const whAttr = wowheadItemDataAttr(it);
    return `
      <a href="${escapeHtml(wowheadUrl(it.id, it.name))}" target="_blank" rel="noopener" ${whAttr ? `data-wowhead="${escapeHtml(whAttr)}"` : ''} data-whtticon="false" style="display:flex;align-items:center;gap:6px;margin:2px 0;color:var(--text-0);">
        <img class="item-icon item-icon-sm" src="${iconUrl(it.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_potion_51.jpg'" />
        <span style="font-size:12px;">${escapeHtml(it.name)}</span>
      </a>
    `;
  }).join('');
}

export function renderConsumables(root, ctx) {
  const specs = state.data.specs;
  if (!specs.some((s) => s.id === state.selectedSpecId)) {
    state.selectedSpecId = specs[0]?.id || '';
  }
  const activeSpec = specs.find((s) => s.id === state.selectedSpecId) || specs[0];
  const c = getSpecConsumes(activeSpec);
  const shopping = activeSpec ? buildShoppingList(activeSpec, plannerHours, plannerWipes) : [];
  const cColor = CLASS_COLORS[activeSpec?.classKey] || '#f59e0b';

  const headerControls = `
    <div class="panel panel-pad">
      <div class="ribbon-row" style="margin-bottom:0;">
        <div class="pill-group">
          <button class="pill ${state.consumablesViewMode === 'loadout' ? 'active' : ''}" data-cmode="loadout" type="button">
            Spec Loadout &amp; Shopping List
          </button>
          <button class="pill ${state.consumablesViewMode === 'matrix' ? 'active' : ''}" data-cmode="matrix" type="button">
            All-Specs Quick Matrix
          </button>
        </div>
        <div class="pill-group">
          <span style="color:var(--text-2);font-size:12px;">Active Spec:</span>
          <select id="consSpecSelect" style="background:var(--bg-0);border:1px solid var(--border);color:var(--text-0);border-radius:6px;padding:5px 9px;font-size:12.5px;">
            ${specs.map((s) => `<option value="${escapeHtml(s.id)}" ${s.id === activeSpec?.id ? 'selected' : ''}>${escapeHtml(s.className)} — ${escapeHtml(s.specName)}</option>`).join('')}
          </select>
        </div>
      </div>
    </div>
  `;

  if (state.consumablesViewMode === 'matrix') {
    const q = state.searchQuery.trim().toLowerCase();
    const filteredSpecs = specs.filter((spec) => {
      if (state.roleFilter !== 'All' && spec.role !== state.roleFilter) return false;
      if (!q) return true;
      const sc = getSpecConsumes(spec);
      const names = Object.values(sc).flat().map((x) => x?.name || '').join(' ').toLowerCase();
      return `${spec.className} ${spec.specName} ${names}`.toLowerCase().includes(q);
    });

    root.innerHTML = `
      ${headerControls}
      <div class="sheet-wrap sheet-wrap-tall">
        <table class="sheet">
          <thead>
            <tr>
              <th>Class / Spec</th>
              <th>Flask &amp; Elixirs</th>
              <th>Food</th>
              <th>Weapon Imbues (MH / OH)</th>
              <th>Potions, Runes &amp; Extras</th>
            </tr>
          </thead>
          <tbody>
            ${filteredSpecs.map((spec) => {
              const sc = getSpecConsumes(spec);
              const col = CLASS_COLORS[spec.classKey] || '#cbd5e1';
              return `
                <tr>
                  <td>
                    <span class="spec-chip" data-jump-spec="${escapeHtml(spec.id)}" style="color:${col};border-color:${col}44;">
                      ${escapeHtml(spec.className)} — ${escapeHtml(spec.specName)}
                    </span>
                  </td>
                  <td>${renderMatrixCell([sc.flask, ...(Array.isArray(sc.elixir) ? sc.elixir : [])])}</td>
                  <td>${renderMatrixCell(sc.food)}</td>
                  <td>${renderMatrixCell([sc.mh_imbue, sc.oh_imbue])}</td>
                  <td>${renderMatrixCell([sc.offensive_pot, sc.resource_pot, sc.conjured, sc.explosive, ...(Array.isArray(sc.extra) ? sc.extra : [])])}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  } else {
    const coreTiles = [
      renderConsumeTile('Flask', c.flask),
      renderConsumeTile('Food Buff', c.food),
      ...(Array.isArray(c.elixir) ? c.elixir.map((el) => renderConsumeTile('Elixir', el)) : []),
    ].filter(Boolean).join('');

    const imbueTiles = [
      renderConsumeTile('Main Hand Imbue', c.mh_imbue),
      renderConsumeTile('Off Hand Imbue', c.oh_imbue),
    ].filter(Boolean).join('');

    const combatTiles = [
      renderConsumeTile('Offensive Potion', c.offensive_pot),
      renderConsumeTile('Resource Potion', c.resource_pot),
      renderConsumeTile('Conjured / Rune', c.conjured),
      renderConsumeTile('Explosive', c.explosive),
      ...(Array.isArray(c.extra) ? c.extra.map((ex) => renderConsumeTile('Extra Buff', ex)) : []),
    ].filter(Boolean).join('');

    root.innerHTML = `
      ${headerControls}
      <div class="spec-header-card">
        <div class="spec-title">
          <img class="class-crest" style="width:26px;height:26px;" src="${classIconUrl(activeSpec.classKey)}" alt="" />
          <span style="color:${cColor}">${escapeHtml(activeSpec.className)} — ${escapeHtml(activeSpec.specName)}</span>
          <span class="tag tag-wowsims">${escapeHtml(activeSpec.role)}</span>
        </div>
        <div class="spec-actions">
          <button class="btn btn-sm" id="jumpSpecBisBtn" type="button">Open BiS Gear Sheet &#8594;</button>
        </div>
      </div>

      <div class="loadout-grid">
        <div class="consume-cards-col">
          <div class="card">
            <h3>Core Raid Buffs (Flask, Elixirs &amp; Food)</h3>
            ${coreTiles ? `<div class="consume-list">${coreTiles}</div>` : '<p style="color:var(--text-2);margin:0;">No core flask/food/elixirs specified for this spec.</p>'}
          </div>

          <div class="card">
            <h3>Weapon Imbues &amp; Enhancements</h3>
            ${imbueTiles ? `<div class="consume-list">${imbueTiles}</div>` : '<p style="color:var(--text-2);margin:0;">No temporary weapon imbues specified (or uses Windfury Totem).</p>'}
          </div>

          <div class="card">
            <h3>Combat Potions, Runes &amp; Raid Utility</h3>
            ${combatTiles ? `<div class="consume-list">${combatTiles}</div>` : '<p style="color:var(--text-2);margin:0;">No combat potions or extras specified.</p>'}
          </div>
        </div>

        <div class="card" style="position:sticky;top:64px;">
          <h3>Raid Night Shopping List</h3>
          <div class="form-row">
            <div class="field" style="flex:1;min-width:95px;">
              <label for="calcHoursInput">Raid Hours</label>
              <input id="calcHoursInput" type="number" min="1" max="12" value="${plannerHours}" />
            </div>
            <div class="field" style="flex:1;min-width:95px;">
              <label for="calcWipesInput">Est. Wipes</label>
              <input id="calcWipesInput" type="number" min="0" max="40" value="${plannerWipes}" />
            </div>
            <button class="btn btn-primary" id="copyShoppingBtn" type="button">Copy for Discord</button>
          </div>
          ${shopping.length ? `
            <div style="display:flex;flex-direction:column;gap:6px;">
              ${shopping.map((item) => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 10px;background:var(--bg-0);border:1px solid var(--border);border-radius:7px;">
                  <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                    <img class="item-icon" src="${iconUrl(item.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_potion_51.jpg'" />
                    <div style="min-width:0;">
                      <div style="font-weight:600;font-size:12px;">${escapeHtml(item.name)}</div>
                      <div style="font-size:10.5px;color:var(--text-2);">${escapeHtml(item.reason)}</div>
                    </div>
                  </div>
                  <span class="tag tag-upgrade mono">x${item.qty}</span>
                </div>
              `).join('')}
            </div>
          ` : '<p style="color:var(--text-2)">No consumables synced for this spec yet.</p>'}
        </div>
      </div>
    `;
  }

  root.querySelectorAll('[data-cmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.consumablesViewMode = btn.dataset.cmode;
      notify();
    });
  });
  root.querySelector('#consSpecSelect')?.addEventListener('change', (e) => {
    state.selectedSpecId = e.target.value;
    const sp = state.data.specs.find((s) => s.id === state.selectedSpecId);
    if (sp) {
      state.collapsedClasses.delete(sp.classKey);
      state.selectedPresetId = sp.presets[0]?.id || '';
      saveLastSpec();
    }
    notify();
  });
  root.querySelector('#jumpSpecBisBtn')?.addEventListener('click', () => {
    state.view = 'bis';
    notify();
  });
  root.querySelector('#calcHoursInput')?.addEventListener('change', (e) => { plannerHours = Math.max(1, Number(e.target.value) || 3); notify(); });
  root.querySelector('#calcWipesInput')?.addEventListener('change', (e) => { plannerWipes = Math.max(0, Number(e.target.value) || 0); notify(); });
  root.querySelector('#copyShoppingBtn')?.addEventListener('click', () => {
    const text = `**${activeSpec.className} — ${activeSpec.specName} (${plannerHours}h, ${plannerWipes} wipes)**\n`
      + shopping.map((s) => `- ${s.qty}x ${s.name}`).join('\n');
    navigator.clipboard?.writeText(text);
    ctx.toast('Shopping list copied for Discord / AH!');
  });
  root.querySelectorAll('[data-jump-spec]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedSpecId = el.dataset.jumpSpec;
      state.view = 'bis';
      saveLastSpec();
      notify();
    });
  });
}
