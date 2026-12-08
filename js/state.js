import { SLOT_ORDER } from './constants.js?v=forever2';

const STORAGE_OWNED = 'wowforever_bis_owned_v1';
const STORAGE_DENSITY = 'wowforever_bis_density_v1';
const STORAGE_OVERRIDES = 'wowforever_bis_local_overrides_v1';
const STORAGE_LAST_SPEC = 'wowforever_bis_last_spec_v1';
const STORAGE_SIDEBAR_COLLAPSED = 'wowforever_bis_sidebar_collapsed_v1';
const STORAGE_GH_CONFIG = 'wowforever_bis_gh_officer_v1';

export const state = {
  rawData: null,
  data: null,
  changelog: null,
  view: 'bis',
  roleFilter: 'All',
  selectedSpecId: '',
  selectedPresetId: '',
  collapsedClasses: new Set(),
  sidebarCollapsed: false,
  mobileSidebarOpen: false,
  compareMode: false,
  comparePresetId: '',
  allSpecsOverview: false,
  consumablesViewMode: 'loadout', // 'loadout' | 'matrix'
  searchQuery: '',
  compact: false,
  owned: {},
  localOverrides: {},
  ghConfig: { repo: '', branch: 'main', token: '' },
  bossFilterZoneType: 'All',
  bossFilterZone: 'All',
  bossFilterPhase: 'All',
  sortField: 'default',
  sortDir: 'asc',
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function notify() { listeners.forEach((fn) => fn(state)); }

export function loadPersistedState() {
  try { state.owned = JSON.parse(localStorage.getItem(STORAGE_OWNED) || '{}') || {}; } catch { state.owned = {}; }
  try { state.localOverrides = JSON.parse(localStorage.getItem(STORAGE_OVERRIDES) || '{}') || {}; } catch { state.localOverrides = {}; }
  try { state.ghConfig = { repo: '', branch: 'main', token: '', ...(JSON.parse(localStorage.getItem(STORAGE_GH_CONFIG) || '{}') || {}) }; } catch {}
  try { state.compact = localStorage.getItem(STORAGE_DENSITY) === '1'; } catch {}
  try { state.sidebarCollapsed = localStorage.getItem(STORAGE_SIDEBAR_COLLAPSED) === '1'; } catch {}
  try {
    const savedSpec = localStorage.getItem(STORAGE_LAST_SPEC);
    if (savedSpec) state.selectedSpecId = savedSpec;
  } catch {}
}

export function saveOwned() {
  try { localStorage.setItem(STORAGE_OWNED, JSON.stringify(state.owned)); } catch {}
}

export function saveDensity() {
  try { localStorage.setItem(STORAGE_DENSITY, state.compact ? '1' : '0'); } catch {}
}

export function saveSidebarCollapsed() {
  try { localStorage.setItem(STORAGE_SIDEBAR_COLLAPSED, state.sidebarCollapsed ? '1' : '0'); } catch {}
}

export function saveGhConfig() {
  try { localStorage.setItem(STORAGE_GH_CONFIG, JSON.stringify(state.ghConfig)); } catch {}
}

export function saveLocalOverrides() {
  try { localStorage.setItem(STORAGE_OVERRIDES, JSON.stringify(state.localOverrides)); } catch {}
  rebuildMergedData();
}

export function saveLastSpec() {
  try { localStorage.setItem(STORAGE_LAST_SPEC, state.selectedSpecId); } catch {}
}

export function getPresetOwned(specId, presetId) {
  const key = `${specId}::${presetId}`;
  if (!state.owned[key]) state.owned[key] = { items: {}, enchants: {} };
  return state.owned[key];
}

export function toggleOwnedSlot(specId, presetId, slot, kind = 'items') {
  const entry = getPresetOwned(specId, presetId);
  entry[kind][slot] = !entry[kind][slot];
  if (!entry[kind][slot]) delete entry[kind][slot];
  saveOwned();
  notify();
}

export function rebuildMergedData() {
  if (!state.rawData) return;
  const cloned = structuredClone(state.rawData);
  for (const [specId, specOv] of Object.entries(state.localOverrides || {})) {
    const spec = cloned.specs.find((s) => s.id === specId);
    if (!spec) continue;
    for (const [presetName, pOv] of Object.entries(specOv || {})) {
      let preset = spec.presets.find((p) => p.name === presetName);
      if (!preset) {
        preset = {
          id: `${specId}_${presetName}`.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          name: presetName,
          phase: pOv.phase || 'Custom',
          talents: pOv.talents || '',
          note: pOv.note || '',
          origin: 'custom',
          slots: {},
          consumables: { ...(spec.defaultConsumables || {}) },
        };
        spec.presets.push(preset);
      }
      if (pOv.note !== undefined) preset.note = pOv.note;
      for (const [slotKey, sOv] of Object.entries(pOv.slots || {})) {
        const cur = preset.slots[slotKey] || { item: null, enchant: null, alts: [], note: '', lootPrio: '' };
        if (sOv.itemName) {
          cur.item = {
            ...(cur.item || { id: 0, icon: 'inv_misc_questionmark', quality: 4, ilvl: 0, phase: 1, sourceType: 'Custom', zoneName: 'Officer Override', bossName: '', sourceText: 'Officer Override', statsSummary: '' }),
            ...(sOv.itemId ? { id: Number(sOv.itemId) } : {}),
            name: sOv.itemName,
            sourceText: sOv.sourceText || cur.item?.sourceText || 'Officer Override',
            origin: 'custom',
          };
        }
        if (sOv.enchantName !== undefined) {
          cur.enchant = sOv.enchantName
            ? { effectId: cur.enchant?.effectId || 0, name: sOv.enchantName, icon: cur.enchant?.icon || 'spell_holy_greaterheal', origin: 'custom' }
            : null;
        }
        if (sOv.note !== undefined) cur.note = sOv.note;
        if (sOv.lootPrio !== undefined) cur.lootPrio = sOv.lootPrio;
        if (Array.isArray(sOv.alts) && sOv.alts.length) {
          cur.alts = sOv.alts.map((altName) => ({
            id: 0,
            name: typeof altName === 'string' ? altName : (altName?.itemName || ''),
            icon: 'inv_misc_questionmark',
            quality: 3,
            ilvl: 0,
            sourceType: 'Custom',
            zoneName: 'Guild Override',
            sourceText: 'Guild Override',
            statsSummary: '',
            badge: 'Guild Alt',
            origin: 'custom',
          })).filter((a) => a.name);
        }
        preset.slots[slotKey] = cur;
      }
    }
  }
  state.data = cloned;
}

export function encodeShareHash(specId, presetId) {
  const entry = getPresetOwned(specId, presetId);
  let itemMask = 0;
  let encMask = 0;
  SLOT_ORDER.forEach((slot, idx) => {
    if (entry.items[slot]) itemMask |= (1 << idx);
    if (entry.enchants[slot]) encMask |= (1 << idx);
  });
  const params = new URLSearchParams({
    spec: specId,
    preset: presetId,
    i: itemMask.toString(36),
    e: encMask.toString(36),
  });
  return `${window.location.origin}${window.location.pathname}#${params.toString()}`;
}

export function applyShareHashIfPresent() {
  const hash = window.location.hash.replace(/^#/, '');
  if (!hash) return false;
  if (hash === 'officer') {
    state.view = 'overrides';
    return true;
  }
  const params = new URLSearchParams(hash);
  const specId = params.get('spec');
  const presetId = params.get('preset');
  if (!specId || !state.data) return false;
  const spec = state.data.specs.find((s) => s.id === specId);
  if (!spec) return false;
  state.selectedSpecId = spec.id;
  state.collapsedClasses.delete(spec.classKey);
  const preset = spec.presets.find((p) => p.id === presetId) || spec.presets[0];
  if (preset) {
    state.selectedPresetId = preset.id;
    const iMask = parseInt(params.get('i') || '0', 36);
    const eMask = parseInt(params.get('e') || '0', 36);
    if (iMask || eMask) {
      const entry = getPresetOwned(spec.id, preset.id);
      SLOT_ORDER.forEach((slot, idx) => {
        if (iMask & (1 << idx)) entry.items[slot] = true;
        if (eMask & (1 << idx)) entry.enchants[slot] = true;
      });
      saveOwned();
    }
  }
  return true;
}
