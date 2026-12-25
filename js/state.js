import { SLOT_ORDER } from './constants.js?v=forever19';

const STORAGE_OWNED = 'wowforever_bis_owned_v1';
const STORAGE_DENSITY = 'wowforever_bis_density_v1';
const STORAGE_OVERRIDES = 'wowforever_bis_local_overrides_v1';
const STORAGE_ROSTER_OVERRIDES = 'wowforever_bis_roster_overrides_v1';
const STORAGE_LAST_SPEC = 'wowforever_bis_last_spec_v1';
const STORAGE_LAST_CHAR = 'wowforever_bis_last_char_v1';
const STORAGE_SIDEBAR_COLLAPSED = 'wowforever_bis_sidebar_collapsed_v1';
const STORAGE_GH_CONFIG = 'wowforever_bis_gh_officer_v1';
const STORAGE_CUSTOM_EP = 'wowforever_bis_custom_ep_v1';

export const state = {
  rawData: null,
  data: null,
  talentsData: null,
  itemStats: null,
  changelog: null,
  rawRoster: null,
  roster: null,
  view: 'bis',
  bisSubView: 'sheet', // 'sheet' | 'talents' | 'table'
  weightsPanelOpen: false,
  customEpWeights: {},
  selectedEpPresetBySpec: {},
  talentDraftSpecId: '',
  talentDraftBaseString: '',
  talentDraftString: '',
  talentDraftLabel: '',
  roleFilter: 'All',
  selectedSpecId: '',
  selectedPresetId: '',
  selectedCharacterName: '',
  rosterDetailName: '',
  rosterScope: '55plus', // '55plus' | '60only' | 'all'
  rosterClassFilter: 'All',
  rosterRankFilter: 'All',
  rosterSortField: 'gearscore',
  rosterSortDir: 'desc',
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
  localRosterOverrides: { ignoredAlts: [], specPins: {} },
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
  try {
    const ro = JSON.parse(localStorage.getItem(STORAGE_ROSTER_OVERRIDES) || '{}') || {};
    state.localRosterOverrides = { ignoredAlts: Array.isArray(ro.ignoredAlts) ? ro.ignoredAlts : [], specPins: ro.specPins || {} };
  } catch { state.localRosterOverrides = { ignoredAlts: [], specPins: {} }; }
  try { state.ghConfig = { repo: '', branch: 'main', token: '', ...(JSON.parse(localStorage.getItem(STORAGE_GH_CONFIG) || '{}') || {}) }; } catch {}
  try { state.compact = localStorage.getItem(STORAGE_DENSITY) === '1'; } catch {}
  try { state.sidebarCollapsed = localStorage.getItem(STORAGE_SIDEBAR_COLLAPSED) === '1'; } catch {}
  try { state.customEpWeights = JSON.parse(localStorage.getItem(STORAGE_CUSTOM_EP) || '{}') || {}; } catch { state.customEpWeights = {}; }
  try {
    const savedSpec = localStorage.getItem(STORAGE_LAST_SPEC);
    if (savedSpec) state.selectedSpecId = savedSpec;
  } catch {}
  try {
    const savedChar = localStorage.getItem(STORAGE_LAST_CHAR);
    if (savedChar) state.selectedCharacterName = savedChar;
  } catch {}
}

export function saveSelectedChar() {
  try { localStorage.setItem(STORAGE_LAST_CHAR, state.selectedCharacterName || ''); } catch {}
}

export function saveRosterOverrides() {
  try { localStorage.setItem(STORAGE_ROSTER_OVERRIDES, JSON.stringify(state.localRosterOverrides)); } catch {}
  rebuildMergedRoster();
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

export function matchArmoryItem(eq, target) {
  if (!eq || !target) return false;
  if (eq.id > 0 && target.id > 0 && Number(eq.id) === Number(target.id)) return true;
  if (eq.name && target.name && eq.name.toLowerCase() === target.name.toLowerCase()) return true;
  return false;
}

export function evaluateRaiderAgainstPreset(raider, preset) {
  const slotStatus = {};
  let bisCount = 0;
  let altCount = 0;
  let trackedSlots = 0;
  let enchantsHave = 0;
  let enchantsNeeded = 0;

  if (!raider || !preset?.slots) {
    return { slotStatus, bisCount, altCount, trackedSlots, enchantsHave, enchantsNeeded };
  }

  const gear = raider.gear || {};
  for (const sk of SLOT_ORDER) {
    const tSlot = preset.slots[sk];
    if (!tSlot?.item) continue;
    trackedSlots++;
    const eq = gear[sk] || null;
    const pairKey = sk === 'finger1' ? 'finger2' : sk === 'finger2' ? 'finger1' : sk === 'trinket1' ? 'trinket2' : sk === 'trinket2' ? 'trinket1' : '';
    const eqPair = pairKey ? (gear[pairKey] || null) : null;

    if (matchArmoryItem(eq, tSlot.item) || matchArmoryItem(eqPair, tSlot.item)) {
      slotStatus[sk] = 'bis';
      bisCount++;
    } else if (tSlot.alts?.some((a) => matchArmoryItem(eq, a) || matchArmoryItem(eqPair, a))) {
      slotStatus[sk] = 'alt';
      altCount++;
    } else {
      slotStatus[sk] = 'upgrade';
    }

    if (tSlot.enchant) {
      enchantsNeeded++;
      if (eq && (eq.enchantId > 0 || eq.enchantName)) enchantsHave++;
    }
  }

  return { slotStatus, bisCount, altCount, trackedSlots, enchantsHave, enchantsNeeded };
}

export function rebuildMergedRoster() {
  if (!state.rawRoster) return;
  const cloned = structuredClone(state.rawRoster);
  const ignoredSet = new Set((state.localRosterOverrides?.ignoredAlts || []).map((n) => String(n).trim().toLowerCase()).filter(Boolean));
  const pins = state.localRosterOverrides?.specPins || {};
  const specsById = new Map((state.data?.specs || []).map((s) => [s.id, s]));

  if (ignoredSet.size) {
    cloned.raiders = (cloned.raiders || []).filter((r) => !ignoredSet.has(r.name.toLowerCase()));
    cloned.allMembers = (cloned.allMembers || []).map((m) => (
      ignoredSet.has(m.name.toLowerCase()) ? { ...m, ignored: true } : m
    ));
  }

  for (const raider of cloned.raiders || []) {
    const pin = pins[raider.name] || pins[raider.name.toLowerCase()];
    if (pin?.specId) {
      raider.specId = pin.specId;
      raider.specPinned = true;
      if (pin.presetId) raider.presetId = pin.presetId;
    }
    const sp = specsById.get(raider.specId);
    const pr = sp?.presets?.find((p) => p.id === raider.presetId)
      || sp?.presets?.find((p) => p.phase === 'Pre-Raid')
      || sp?.presets?.[0];
    if (pr) {
      raider.presetId = pr.id;
      const ev = evaluateRaiderAgainstPreset(raider, pr);
      raider.readiness = {
        bisCount: ev.bisCount,
        altCount: ev.altCount,
        trackedSlots: ev.trackedSlots,
        enchantsHave: ev.enchantsHave,
        enchantsNeeded: ev.enchantsNeeded,
      };
    }
  }

  const gsVals = cloned.raiders.map((r) => r.gearscore).filter((x) => x > 0);
  const ilvlVals = cloned.raiders.map((r) => r.avgIlvl).filter((x) => x > 0);
  const eHave = cloned.raiders.reduce((a, r) => a + (r.readiness?.enchantsHave || 0), 0);
  const eNeed = cloned.raiders.reduce((a, r) => a + (r.readiness?.enchantsNeeded || 0), 0);
  cloned.summary = {
    ...(cloned.summary || {}),
    level60Count: cloned.raiders.filter((r) => r.level === 60).length,
    scannedCount: cloned.raiders.length,
    avgGearscore: gsVals.length ? Math.round(gsVals.reduce((a, b) => a + b, 0) / gsVals.length) : 0,
    avgIlvl: ilvlVals.length ? Math.round((ilvlVals.reduce((a, b) => a + b, 0) / ilvlVals.length) * 10) / 10 : 0,
    avgEnchantPct: eNeed ? Math.round((eHave / eNeed) * 100) : 0,
  };

  state.roster = cloned;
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

export function encodeTalentShareHash(specId, presetId, talentString) {
  const params = new URLSearchParams({
    spec: specId,
    preset: presetId || '',
    view: 'talents',
    t: talentString || '',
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
  if (params.get('view') === 'talents') {
    state.view = 'bis';
    state.bisSubView = 'talents';
    const rawT = params.get('t') || '';
    if (/^[0-9-]+$/.test(rawT)) {
      state.talentDraftSpecId = spec.id;
      state.talentDraftBaseString = preset?.talents || spec.talents?.[0]?.talents || rawT;
      state.talentDraftString = rawT;
      state.talentDraftLabel = 'Shared Build';
    }
  }
  return true;
}
