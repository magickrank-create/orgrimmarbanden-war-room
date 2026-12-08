import { SLOT_LABELS, escapeHtml } from './constants.js?v=forever11';
import { matchArmoryItem, state } from './state.js?v=forever11';

export const STORAGE_CUSTOM_EP = 'wowforever_bis_custom_ep_v1';

export const STAT_LABELS = {
  '0': 'Strength',
  '1': 'Agility',
  '2': 'Stamina',
  '3': 'Intellect',
  '4': 'Healing Power',
  '5': 'Spell Power',
  '6': 'Arcane SP',
  '7': 'Fire SP',
  '8': 'Frost SP',
  '9': 'Holy SP',
  '10': 'Nature SP',
  '11': 'Shadow SP',
  '12': 'Spell Pen',
  '13': 'Spirit',
  '14': 'Attack Power',
  '15': 'Ranged AP',
  '16': 'Feral AP',
  '17': 'Hit Rating',
  '18': 'Crit Rating',
  '19': 'Haste Rating',
  '20': 'Armor Pen',
  '21': 'Expertise',
  '22': 'Defense',
  '23': 'Block Rating',
  '24': 'Block Value',
  '25': 'Dodge',
  '26': 'Parry',
  '27': 'Armor',
  '28': 'Bonus Armor',
  '29': 'Health',
  '30': 'Mana',
  '31': 'MP5',
  '37': 'Physical Dmg',
  '38': 'Armor (No Mods)',
  '39': 'HP5',
  mhDps: 'MH Weapon DPS',
  ohDps: 'OH Weapon DPS',
  rangedDps: 'Ranged DPS',
};

export function loadCustomEpWeights() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_CUSTOM_EP) || '{}') || {};
  } catch {
    return {};
  }
}

export function saveCustomEpWeights() {
  try {
    localStorage.setItem(STORAGE_CUSTOM_EP, JSON.stringify(state.customEpWeights || {}));
  } catch {}
}

export function getSpecEpPresets(spec) {
  return Array.isArray(spec?.epWeights) ? spec.epWeights : [];
}

function getEpKey(specId, epName) {
  return `${specId}::${epName}`;
}

export function hasCustomEpWeights(specId, epName) {
  const key = getEpKey(specId, epName);
  const ov = state.customEpWeights?.[key];
  if (!ov) return false;
  return Boolean(
    (ov.stats && Object.keys(ov.stats).length)
    || (ov.pseudo && Object.keys(ov.pseudo).length)
    || ov.dpsPerEp !== undefined
  );
}

export function setCustomEpWeight(specId, epName, kind, key, value) {
  if (!specId || !epName) return;
  const num = Number(value);
  if (!Number.isFinite(num)) return;
  const mapKey = getEpKey(specId, epName);
  if (!state.customEpWeights) state.customEpWeights = {};
  const entry = state.customEpWeights[mapKey] || { stats: {}, pseudo: {} };
  if (kind === 'stat') {
    entry.stats = { ...(entry.stats || {}), [String(key)]: num };
  } else if (kind === 'pseudo') {
    entry.pseudo = { ...(entry.pseudo || {}), [String(key)]: num };
  } else if (kind === 'dpsPerEp') {
    entry.dpsPerEp = Math.max(0.01, num);
  }
  state.customEpWeights[mapKey] = entry;
  saveCustomEpWeights();
}

export function resetCustomEpWeights(specId, epName) {
  const mapKey = getEpKey(specId, epName);
  if (state.customEpWeights && mapKey in state.customEpWeights) {
    delete state.customEpWeights[mapKey];
    saveCustomEpWeights();
  }
}

export function getActiveEpWeights(spec, preset = null) {
  const list = getSpecEpPresets(spec);
  if (!list.length) return null;

  const userPicked = state.selectedEpPresetBySpec?.[spec.id];
  const base = (userPicked && list.find((e) => e.name === userPicked))
    || (preset?.epPresetName && list.find((e) => e.name === preset.epPresetName))
    || list[0];

  const ov = state.customEpWeights?.[getEpKey(spec.id, base.name)];
  const stats = { ...(base.stats || {}), ...(ov?.stats || {}) };
  const pseudo = { ...(base.pseudo || {}), ...(ov?.pseudo || {}) };
  const dpsPerEp = ov?.dpsPerEp !== undefined ? Number(ov.dpsPerEp) : Number(base.dpsPerEp || 1);

  return {
    name: base.name,
    unit: base.unit || 'DPS',
    dpsPerEp,
    source: base.source || 'wowsims',
    isCustom: hasCustomEpWeights(spec.id, base.name),
    stats,
    pseudo,
    baseStats: base.stats || {},
    basePseudo: base.pseudo || {},
    baseDpsPerEp: Number(base.dpsPerEp || 1),
  };
}

export function getItemStatData(itemId) {
  if (!itemId || !state.itemStats?.items) return null;
  return state.itemStats.items[String(Number(itemId))] || null;
}

export function scoreItem(itemId, slot, weights) {
  if (!weights) return { known: false, ep: 0, output: 0, unit: 'DPS', hasEffect: false, breakdown: [] };
  const unit = weights.unit || 'DPS';
  const mult = Number(weights.dpsPerEp || 1);
  if (!itemId || Number(itemId) <= 0) {
    return { known: true, ep: 0, output: 0, unit, hasEffect: false, breakdown: [] };
  }
  const vec = getItemStatData(itemId);
  if (!vec) {
    return { known: false, ep: 0, output: 0, unit, hasEffect: false, breakdown: [] };
  }

  let ep = 0;
  const breakdown = [];
  if (vec.s) {
    for (const [statId, rawVal] of Object.entries(vec.s)) {
      const val = Number(rawVal || 0);
      const w = Number(weights.stats?.[statId] || 0);
      if (val && w) {
        const contrib = val * w;
        ep += contrib;
        breakdown.push({
          key: statId,
          label: STAT_LABELS[statId] || `Stat #${statId}`,
          value: val,
          weight: w,
          ep: contrib,
        });
      }
    }
  }

  if (vec.d > 0) {
    let pKey = '';
    if (slot === 'main_hand') pKey = 'mhDps';
    else if (slot === 'off_hand') pKey = 'ohDps';
    else if (slot === 'ranged') pKey = 'rangedDps';
    const w = pKey ? Number(weights.pseudo?.[pKey] || 0) : 0;
    if (w) {
      const contrib = Number(vec.d) * w;
      ep += contrib;
      breakdown.push({
        key: pKey,
        label: STAT_LABELS[pKey] || pKey,
        value: Number(vec.d),
        weight: w,
        ep: contrib,
      });
    }
  }

  breakdown.sort((a, b) => Math.abs(b.ep) - Math.abs(a.ep));
  return {
    known: true,
    ep,
    output: ep * mult,
    unit,
    hasEffect: Boolean(vec.e),
    breakdown,
  };
}

export function scoreEnchant(effectId, weights) {
  if (!weights || !effectId || Number(effectId) <= 0 || !state.itemStats?.enchants) {
    return { known: false, ep: 0, output: 0, unit: weights?.unit || 'DPS', breakdown: [] };
  }
  const st = state.itemStats.enchants[String(Number(effectId))];
  if (!st) return { known: false, ep: 0, output: 0, unit: weights.unit || 'DPS', breakdown: [] };

  let ep = 0;
  const breakdown = [];
  for (const [statId, rawVal] of Object.entries(st)) {
    const val = Number(rawVal || 0);
    const w = Number(weights.stats?.[statId] || 0);
    if (val && w) {
      const contrib = val * w;
      ep += contrib;
      breakdown.push({
        key: statId,
        label: STAT_LABELS[statId] || `Stat #${statId}`,
        value: val,
        weight: w,
        ep: contrib,
      });
    }
  }
  breakdown.sort((a, b) => Math.abs(b.ep) - Math.abs(a.ep));
  return {
    known: true,
    ep,
    output: ep * Number(weights.dpsPerEp || 1),
    unit: weights.unit || 'DPS',
    breakdown,
  };
}

export function compareItems(targetItemId, baselineItemId, slot, weights) {
  const unit = weights?.unit || 'DPS';
  if (!weights) {
    return { comparable: false, deltaEp: 0, deltaOutput: 0, unit, hasEffect: false };
  }
  const tId = Number(targetItemId || 0);
  const bId = Number(baselineItemId || 0);
  if (tId > 0 && tId === bId) {
    const sc = scoreItem(tId, slot, weights);
    return { comparable: true, deltaEp: 0, deltaOutput: 0, unit, hasEffect: sc.hasEffect, targetScore: sc, baseScore: sc };
  }

  const targetScore = scoreItem(tId, slot, weights);
  const baseScore = scoreItem(bId, slot, weights);
  if (!targetScore.known || (bId > 0 && !baseScore.known)) {
    return {
      comparable: false,
      deltaEp: 0,
      deltaOutput: 0,
      unit,
      hasEffect: targetScore.hasEffect || baseScore.hasEffect,
      targetScore,
      baseScore,
    };
  }
  const deltaEp = targetScore.ep - baseScore.ep;
  const deltaOutput = targetScore.output - baseScore.output;
  return {
    comparable: true,
    deltaEp,
    deltaOutput,
    unit,
    hasEffect: targetScore.hasEffect || baseScore.hasEffect,
    targetScore,
    baseScore,
  };
}

/**
 * Resolves paired finger/trinket baseline items so a ring/trinket already worn in the opposite slot
 * does not double-count or compare against the same bis item.
 */
function resolveBaselineItemForSlot(slot, targetPreset, getBaselineItem, weights) {
  const pairMap = { finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1' };
  const targetItem = targetPreset.slots?.[slot]?.item || null;
  const eqSame = getBaselineItem(slot);
  const pairSlot = pairMap[slot];
  if (!pairSlot || !targetItem) return eqSame;

  const eqPair = getBaselineItem(pairSlot);
  if (matchArmoryItem(eqSame, targetItem) || matchArmoryItem(eqPair, targetItem)) {
    return targetItem;
  }

  const pairTarget = targetPreset.slots?.[pairSlot]?.item || null;
  if (pairTarget && matchArmoryItem(eqSame, pairTarget) && !matchArmoryItem(eqPair, pairTarget)) {
    return eqPair;
  }

  // If neither target is worn, pick the weaker equipped piece if one matches slot directly vs pair
  const s1 = scoreItem(eqSame?.id || 0, slot, weights);
  const s2 = scoreItem(eqPair?.id || 0, pairSlot, weights);
  if (pairTarget && eqSame && eqPair && !matchArmoryItem(eqPair, pairTarget) && !matchArmoryItem(eqSame, pairTarget)) {
    return (s1.known && s2.known && s2.ep < s1.ep && slot.endsWith('1')) ? eqSame : eqSame;
  }
  return eqSame;
}

export function evaluateSetUpgrades(targetPreset, baselineSource, weights, mode = 'raider') {
  const perSlot = {};
  const topUpgrades = [];
  let totalDeltaEp = 0;
  let totalDeltaOutput = 0;
  let anyEffects = false;
  let missingCount = 0;
  const unit = weights?.unit || 'DPS';

  if (!targetPreset?.slots || !weights || !baselineSource) {
    return { perSlot, totalDeltaEp, totalDeltaOutput, unit, anyEffects, missingCount, topUpgrades };
  }

  const getBaseItem = (sk) => (
    mode === 'raider'
      ? (baselineSource.gear?.[sk] || null)
      : (baselineSource.slots?.[sk]?.item || null)
  );

  for (const [slot, tSlot] of Object.entries(targetPreset.slots)) {
    if (!tSlot?.item) continue;
    const baseItem = resolveBaselineItemForSlot(slot, targetPreset, getBaseItem, weights);
    const cmp = compareItems(tSlot.item.id || 0, baseItem?.id || 0, slot, weights);
    perSlot[slot] = { ...cmp, targetItem: tSlot.item, baseItem };
    if (cmp.comparable) {
      if (mode === 'preset') {
        totalDeltaEp += cmp.deltaEp;
        totalDeltaOutput += cmp.deltaOutput;
        if (Math.abs(cmp.deltaOutput) > 0.05) {
          missingCount++;
          if (cmp.hasEffect) anyEffects = true;
        }
      } else if (cmp.deltaOutput > 0.05) {
        totalDeltaEp += cmp.deltaEp;
        totalDeltaOutput += cmp.deltaOutput;
        missingCount++;
        if (cmp.hasEffect) anyEffects = true;
      }
      if (cmp.deltaOutput > 0.05) {
        topUpgrades.push({
          slot,
          slotLabel: SLOT_LABELS[slot] || slot,
          item: tSlot.item,
          equipped: baseItem,
          deltaEp: cmp.deltaEp,
          deltaOutput: cmp.deltaOutput,
          unit,
          hasEffect: cmp.hasEffect,
        });
      }
    }
  }

  topUpgrades.sort((a, b) => b.deltaOutput - a.deltaOutput);
  return { perSlot, totalDeltaEp, totalDeltaOutput, unit, anyEffects, missingCount, topUpgrades };
}

export function formatOutputNumber(val, unit = 'DPS') {
  const abs = Math.abs(val);
  if (unit === 'EP' && abs >= 10) return Math.round(val).toString();
  if (abs >= 100) return val.toFixed(0);
  return val.toFixed(1);
}

export function formatDeltaBadge(deltaOutput, unit = 'DPS', hasEffect = false, { showZero = false, deltaEp = null, prefix = '' } = {}) {
  if (!Number.isFinite(deltaOutput)) return '';
  const roundedZero = Math.abs(deltaOutput) <= 0.05;
  if (roundedZero && !showZero) return '';

  const sign = deltaOutput > 0.05 ? '+' : deltaOutput < -0.05 ? '' : '';
  const cls = deltaOutput > 0.05 ? 'dps-up' : deltaOutput < -0.05 ? 'dps-down' : 'dps-even';
  const numStr = roundedZero ? '0.0' : formatOutputNumber(deltaOutput, unit);
  const star = hasEffect ? '*' : '';
  const epNote = deltaEp !== null && Number.isFinite(deltaEp)
    ? ` (${deltaEp >= 0 ? '+' : ''}${formatOutputNumber(deltaEp, 'EP')} EP)`
    : '';
  const effNote = hasEffect ? ' — Stats only; proc/on-use effect not simmed.' : '';
  const title = `Estimated ${prefix}${sign}${numStr} ${unit}${epNote}${effNote}`;

  return `<span class="dps-badge ${cls}" title="${escapeHtml(title)}">${prefix}${sign}${numStr} ${escapeHtml(unit)}${star}</span>`;
}
