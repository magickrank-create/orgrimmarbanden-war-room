import { CLASS_COLORS, classIconUrl, escapeHtml, iconUrl, wowheadItemDataAttr, wowheadUrl } from '../constants.js?v=forever13';
import { notify, saveLastSpec, state } from '../state.js?v=forever13';

let plannerHours = 3;
let plannerWipes = 4;

// Items limited to 1 in bags (Blasted Lands turn-ins & Zanza elixirs)
const UNIQUE_BAG_IDS = new Set([8410, 8411, 8412, 8423, 8424, 20079, 20080, 20081]);
// Conjured unique-in-bag items supplied by Warlocks
const CONJURED_UNIQUE_IDS = new Set([9421, 13701]);
// 5-charge caster/healer weapon oils
const FIVE_CHARGE_OIL_IDS = new Set([20747, 20748, 20749, 20750]);
// Rogue / weapon poisons
const POISON_IDS = new Set([8928, 8985, 20844]);
// Duration-specific categories
const THIRTY_MIN_ELIXIR_IDS = new Set([9088]);
const CLASSIC_15M_FOOD_IDS = new Set([20452, 13933, 13935, 13931]);
const TEN_MIN_EXTRA_IDS = new Set([12460, 12217, 5206]);
const FIFTEEN_MIN_EXTRA_IDS = new Set([17048, 21151, 1072]);
const THIRTY_MIN_EXTRA_IDS = new Set([12451]);
const SAPPER_IDS = new Set([10646]);

function asArray(val) {
  if (!val) return [];
  return Array.isArray(val) ? val.filter(Boolean) : [val];
}

function getSpecConsumes(spec) {
  return (Object.keys(spec?.defaultConsumables || {}).length ? spec.defaultConsumables : spec?.presets?.[0]?.consumables) || {};
}

function classifyImbue(item, hours, isSwap = false) {
  const id = Number(item.id || 0);
  const name = String(item.name || '');
  if (CONJURED_UNIQUE_IDS.has(id)) {
    return { qty: 1, unique: true, badge: 'Unique (1)', reason: 'Conjured by Warlock (30m MH imbue)' };
  }
  if (FIVE_CHARGE_OIL_IDS.has(id) || /(wizard|mana) oil/i.test(name)) {
    return { qty: Math.max(1, Math.ceil((hours * 2) / 5)), reason: '5 charges/oil (30m each)' };
  }
  if (POISON_IDS.has(id) || /poison/i.test(name)) {
    return { qty: Math.max(2, hours * 2), reason: 'Weapon poison (charge-based + spares)' };
  }
  if (isSwap) {
    return { qty: Math.max(1, hours), reason: 'Optional swap imbue (30m)' };
  }
  return { qty: hours * 2, reason: '1 charge · 30m duration' };
}

function classifyExtra(item, hours, wipes) {
  const id = Number(item.id || 0);
  if (UNIQUE_BAG_IDS.has(id)) {
    return { qty: 1, unique: true, badge: 'Unique (1)', reason: 'Unique in bags (1h buff — pop 1 pre-raid + 1 spare)' };
  }
  if (CONJURED_UNIQUE_IDS.has(id)) {
    return { qty: 1, unique: true, badge: 'Unique (1)', reason: 'Conjured by Warlock (Unique in bags)' };
  }
  if (SAPPER_IDS.has(id)) {
    return { qty: hours * 4 + wipes, reason: '5m CD Engineering explosive' };
  }
  if (TEN_MIN_EXTRA_IDS.has(id)) {
    return { qty: hours * 4 + wipes, reason: '10m buff (boss pulls + wipes)' };
  }
  if (FIFTEEN_MIN_EXTRA_IDS.has(id)) {
    return { qty: hours * 3 + wipes, reason: '15m buff + wipes' };
  }
  if (THIRTY_MIN_EXTRA_IDS.has(id)) {
    return { qty: hours * 2 + wipes, reason: '30m buff + wipe buffer' };
  }
  return { qty: hours + wipes, reason: '1h duration + wipe buffer' };
}

function buildShoppingList(spec, hours, wipes) {
  const c = getSpecConsumes(spec);
  const raw = [];
  const push = (item, entry) => {
    if (!item?.name) return;
    raw.push({ ...item, ...entry });
  };

  if (c.flask) {
    push(c.flask, { qty: Math.max(1, Math.ceil(hours / 2)), reason: '2h duration (persists through death)' });
  }
  for (const el of asArray(c.elixir)) {
    const id = Number(el.id || 0);
    if (THIRTY_MIN_ELIXIR_IDS.has(id)) {
      push(el, { qty: hours * 2 + wipes, reason: '30m duration + wipe buffer' });
    } else {
      push(el, { qty: hours + wipes, reason: '1h duration + wipe buffer' });
    }
  }
  if (c.food) {
    const is15m = CLASSIC_15M_FOOD_IDS.has(Number(c.food.id || 0));
    push(c.food, {
      qty: is15m ? (hours * 3 + wipes) : (hours * 2 + wipes),
      reason: is15m ? '15m buff (boss pulls + wipes)' : '30m buff + wipes',
    });
  }
  if (c.mh_imbue) push(c.mh_imbue, classifyImbue(c.mh_imbue, hours, false));
  if (c.oh_imbue) push(c.oh_imbue, classifyImbue(c.oh_imbue, hours, false));
  if (c.mh_class_imbue) push(c.mh_class_imbue, classifyImbue(c.mh_class_imbue, hours, false));
  if (c.oh_class_imbue) push(c.oh_class_imbue, classifyImbue(c.oh_class_imbue, hours, false));
  if (c.swap_mh_imbue) push(c.swap_mh_imbue, classifyImbue(c.swap_mh_imbue, hours, true));

  const potCount = [c.offensive_pot, c.resource_pot, c.defensive_pot].filter(Boolean).length;
  const potQty = potCount >= 2 ? (hours * 3 + wipes) : (hours * 5 + wipes);
  const potReason = potCount >= 2 ? 'Shares 2m potion CD' : '2m potion CD (~5/hr + wipes)';
  if (c.offensive_pot) push(c.offensive_pot, { qty: potQty, reason: potReason });
  if (c.resource_pot) push(c.resource_pot, { qty: potQty, reason: potReason });
  if (c.defensive_pot) push(c.defensive_pot, { qty: potQty, reason: potReason });

  for (const cj of [...asArray(c.conjured), ...asArray(c.conjured_items)]) {
    const id = Number(cj.id || 0);
    if (CONJURED_UNIQUE_IDS.has(id)) {
      push(cj, { qty: 1, unique: true, badge: 'Unique (1)', reason: 'Conjured by Warlock (Unique in bags)' });
    } else if (id === 7676) {
      push(cj, { qty: hours * 4 + wipes, reason: '5m CD energy restore' });
    } else {
      push(cj, { qty: hours * 3 + wipes, reason: '2m rune / conjured CD' });
    }
  }

  if (c.explosive) {
    push(c.explosive, { qty: hours * 6 + wipes, reason: '1m CD boss & AoE pulls' });
  }
  for (const ex of [...asArray(c.extra), ...asArray(c.potions)]) {
    push(ex, classifyExtra(ex, hours, wipes));
  }

  const deduped = [];
  const byKey = new Map();
  for (const item of raw) {
    const key = Number(item.id) > 0 ? `id:${Number(item.id)}` : `name:${item.name.toLowerCase()}`;
    const prev = byKey.get(key);
    if (prev) {
      if (prev.unique || item.unique) {
        prev.qty = 1;
        prev.unique = true;
        prev.badge = prev.badge || item.badge || 'Unique (1)';
      } else {
        prev.qty += item.qty;
      }
    } else {
      const clone = { ...item };
      byKey.set(key, clone);
      deduped.push(clone);
    }
  }
  return deduped;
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
  const list = items.flatMap((x) => asArray(x));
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
      if (state.roleFilter !== 'All' && (state.roleFilter === 'DPS' ? !spec.role.includes('DPS') : spec.role !== state.roleFilter)) return false;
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
                  <td>${renderMatrixCell([sc.flask, ...asArray(sc.elixir)])}</td>
                  <td>${renderMatrixCell([sc.food])}</td>
                  <td>${renderMatrixCell([sc.mh_imbue, sc.oh_imbue, sc.mh_class_imbue, sc.oh_class_imbue, sc.swap_mh_imbue])}</td>
                  <td>${renderMatrixCell([sc.offensive_pot, sc.resource_pot, sc.defensive_pot, ...asArray(sc.conjured), ...asArray(sc.conjured_items), sc.explosive, ...asArray(sc.extra), ...asArray(sc.potions)])}</td>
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
      ...asArray(c.elixir).map((el) => renderConsumeTile('Elixir', el)),
    ].filter(Boolean).join('');

    const imbueTiles = [
      renderConsumeTile(c.mh_class_imbue ? 'MH Oil / Stone' : 'Main Hand Imbue', c.mh_imbue),
      renderConsumeTile(c.oh_class_imbue ? 'OH Oil / Stone' : 'Off Hand Imbue', c.oh_imbue),
      renderConsumeTile('MH Class / Scroll Imbue', c.mh_class_imbue),
      renderConsumeTile('OH Class / Scroll Imbue', c.oh_class_imbue),
      renderConsumeTile('Swap MH Imbue', c.swap_mh_imbue),
    ].filter(Boolean).join('');

    const combatTiles = [
      renderConsumeTile('Offensive Potion', c.offensive_pot),
      renderConsumeTile('Resource Potion', c.resource_pot),
      renderConsumeTile('Defensive Potion', c.defensive_pot),
      ...[...asArray(c.conjured), ...asArray(c.conjured_items)].map((cj) => renderConsumeTile('Conjured / Rune', cj)),
      renderConsumeTile('Explosive', c.explosive),
      ...[...asArray(c.extra), ...asArray(c.potions)].map((ex) => renderConsumeTile('Extra Buff', ex)),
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
              ${shopping.map((item) => {
                const whAttr = wowheadItemDataAttr(item);
                const badgeClass = item.unique ? 'tag-dungeon' : 'tag-upgrade';
                const badgeText = item.badge || `x${item.qty}`;
                return `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 10px;background:var(--bg-0);border:1px solid var(--border);border-radius:7px;">
                    <div style="display:flex;align-items:center;gap:9px;min-width:0;">
                      <img class="item-icon" src="${iconUrl(item.icon)}" alt="" loading="lazy" onerror="this.src='https://wow.zamimg.com/images/wow/icons/medium/inv_potion_51.jpg'" />
                      <div style="min-width:0;">
                        <a href="${escapeHtml(wowheadUrl(item.id, item.name))}" target="_blank" rel="noopener" ${whAttr ? `data-wowhead="${escapeHtml(whAttr)}"` : ''} data-whtticon="false" style="font-weight:600;font-size:12px;color:var(--text-0);text-decoration:none;display:block;">${escapeHtml(item.name)}</a>
                        <div style="font-size:10.5px;color:var(--text-2);">${escapeHtml(item.reason)}</div>
                      </div>
                    </div>
                    <span class="tag ${badgeClass} mono">${escapeHtml(badgeText)}</span>
                  </div>
                `;
              }).join('')}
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
      + shopping.map((s) => `- ${s.qty}x ${s.name}${s.unique ? ' (Unique in bags)' : ''}`).join('\n');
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
