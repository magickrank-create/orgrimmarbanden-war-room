#!/usr/bin/env node
/**
 * Builds combined addon dump files (Schema v2): data/dump.json & data/dump.lua
 * from data/bis-data.json, data/guild-roster.json, and data/item-stats.json,
 * including WoWSims EP stat weights, item/enchant stat vectors, and +DPS/+HPS/+EP gains.
 * Zero npm dependencies.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const SLOT_ORDER = [
  'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
  'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2',
  'main_hand', 'off_hand', 'ranged',
];

const STAT_LABELS = {
  0: 'Strength', 1: 'Agility', 2: 'Stamina', 3: 'Intellect',
  4: 'Healing Power', 5: 'Spell Power', 6: 'Arcane SP', 7: 'Fire SP',
  8: 'Frost SP', 9: 'Holy SP', 10: 'Nature SP', 11: 'Shadow SP',
  12: 'Spell Pen', 13: 'Spirit', 14: 'Attack Power', 15: 'Ranged AP',
  16: 'Feral AP', 17: 'Hit Rating', 18: 'Crit Rating', 19: 'Haste Rating',
  20: 'Armor Pen', 21: 'Expertise', 22: 'Defense', 23: 'Block Rating',
  24: 'Block Value', 25: 'Dodge', 26: 'Parry', 27: 'Armor',
  28: 'Bonus Armor', 29: 'Health', 30: 'Mana', 31: 'MP5',
  37: 'Physical Dmg', 38: 'Armor (No Mods)', 39: 'HP5',
  mhDps: 'MH Weapon DPS', ohDps: 'OH Weapon DPS', rangedDps: 'Ranged DPS',
};

const LUA_KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
]);

const round1 = (v) => Math.round(Number(v) * 10) / 10;

function matchItem(eq, target) {
  if (!eq || !target) return false;
  if (Number(eq.id) > 0 && Number(target.id) > 0 && Number(eq.id) === Number(target.id)) return true;
  if (eq.name && target.name && eq.name.toLowerCase() === target.name.toLowerCase()) return true;
  return false;
}

function getActiveEpWeights(spec, preset) {
  const list = spec?.epWeights;
  if (!list?.length) return null;
  if (preset?.epPresetName) {
    const hit = list.find((e) => e.name === preset.epPresetName);
    if (hit) return hit;
  }
  return list[0];
}

function scoreItem(itemId, slot, weights, allItemStats) {
  const unit = weights?.unit || 'DPS';
  if (!weights) return { known: false, ep: 0, output: 0, unit, hasEffect: false };
  const mult = Number(weights.dpsPerEp || 1);
  if (!itemId || Number(itemId) <= 0) return { known: true, ep: 0, output: 0, unit, hasEffect: false };
  const vec = allItemStats[String(Number(itemId))];
  if (!vec) return { known: false, ep: 0, output: 0, unit, hasEffect: false };

  let ep = 0;
  for (const [k, v] of Object.entries(vec.s || {})) {
    const w = Number(weights.stats?.[k] || 0);
    if (v && w) ep += Number(v) * w;
  }
  if (vec.d > 0) {
    const pKey = slot === 'main_hand' ? 'mhDps' : slot === 'off_hand' ? 'ohDps' : slot === 'ranged' ? 'rangedDps' : '';
    const w = pKey ? Number(weights.pseudo?.[pKey] || 0) : 0;
    if (w) ep += Number(vec.d) * w;
  }
  return { known: true, ep: round1(ep), output: round1(ep * mult), unit, hasEffect: Boolean(vec.e) };
}

function scoreEnchant(effectId, weights, allEnchantStats) {
  if (!weights || !effectId || Number(effectId) <= 0) return { known: false, ep: 0, output: 0 };
  const st = allEnchantStats[String(Number(effectId))];
  if (!st) return { known: false, ep: 0, output: 0 };
  let ep = 0;
  for (const [k, v] of Object.entries(st)) {
    const w = Number(weights.stats?.[k] || 0);
    if (v && w) ep += Number(v) * w;
  }
  const mult = Number(weights.dpsPerEp || 1);
  return { known: true, ep: round1(ep), output: round1(ep * mult) };
}

function compareItems(targetId, baseId, slot, weights, allItemStats) {
  const unit = weights?.unit || 'DPS';
  if (!weights) return { comparable: false, deltaEp: 0, deltaOutput: 0, unit, hasEffect: false };
  const tId = Number(targetId || 0);
  const bId = Number(baseId || 0);
  if (tId > 0 && tId === bId) {
    const sc = scoreItem(tId, slot, weights, allItemStats);
    return { comparable: true, deltaEp: 0, deltaOutput: 0, unit, hasEffect: sc.hasEffect };
  }
  const tSc = scoreItem(tId, slot, weights, allItemStats);
  const bSc = scoreItem(bId, slot, weights, allItemStats);
  if (!tSc.known || (bId > 0 && !bSc.known)) {
    return { comparable: false, deltaEp: 0, deltaOutput: 0, unit, hasEffect: tSc.hasEffect || bSc.hasEffect };
  }
  return {
    comparable: true,
    deltaEp: round1(tSc.ep - bSc.ep),
    deltaOutput: round1(tSc.output - bSc.output),
    unit,
    hasEffect: tSc.hasEffect || bSc.hasEffect,
  };
}

function resolveBaselineSlotItem(sk, preset, gear) {
  const pairMap = { finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1' };
  const tItem = preset?.slots?.[sk]?.item || null;
  const eqSame = gear?.[sk] || null;
  const pairKey = pairMap[sk];
  if (!pairKey || !tItem) return eqSame;
  const eqPair = gear?.[pairKey] || null;
  if (matchItem(eqSame, tItem) || matchItem(eqPair, tItem)) return tItem;
  const pairTarget = preset?.slots?.[pairKey]?.item || null;
  if (pairTarget && matchItem(eqSame, pairTarget) && !matchItem(eqPair, pairTarget)) return eqPair;
  return eqSame;
}

function evaluateRaider(raider, preset) {
  const slotStatus = {};
  const gear = raider?.gear || {};
  for (const sk of SLOT_ORDER) {
    const tSlot = preset?.slots?.[sk];
    if (!tSlot?.item) continue;
    const eq = gear[sk] || null;
    const pairKey = sk === 'finger1' ? 'finger2' : sk === 'finger2' ? 'finger1' : sk === 'trinket1' ? 'trinket2' : sk === 'trinket2' ? 'trinket1' : '';
    const eqPair = pairKey ? (gear[pairKey] || null) : null;
    if (matchItem(eq, tSlot.item) || matchItem(eqPair, tSlot.item)) slotStatus[sk] = 'bis';
    else if (tSlot.alts?.some((a) => matchItem(eq, a) || matchItem(eqPair, a))) slotStatus[sk] = 'alt';
    else slotStatus[sk] = 'upgrade';
  }
  return slotStatus;
}

function luaEscapeStr(str) {
  return `"${String(str)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')}"`;
}

function luaKey(k) {
  if (/^\d+$/.test(k)) return `[${k}]`;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) && !LUA_KEYWORDS.has(k)) return k;
  return `[${luaEscapeStr(k)}]`;
}

function toLuaValue(val, indent = 0) {
  if (val === null || val === undefined) return 'nil';
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '0';
  if (typeof val === 'string') return luaEscapeStr(val);

  const pad = '  '.repeat(indent);
  const nextPad = '  '.repeat(indent + 1);
  if (Array.isArray(val)) {
    if (!val.length) return '{}';
    return `{\n${val.map((v) => `${nextPad}${toLuaValue(v, indent + 1)}`).join(',\n')}\n${pad}}`;
  }
  const entries = Object.entries(val).filter(([, v]) => v !== undefined && v !== null);
  if (!entries.length) return '{}';
  return `{\n${entries.map(([k, v]) => `${nextPad}${luaKey(k)} = ${toLuaValue(v, indent + 1)}`).join(',\n')}\n${pad}}`;
}

async function main() {
  const dataDir = path.join(PROJECT_ROOT, 'data');
  const data = JSON.parse(await fs.readFile(path.join(dataDir, 'bis-data.json'), 'utf8'));
  let roster = null;
  try { roster = JSON.parse(await fs.readFile(path.join(dataDir, 'guild-roster.json'), 'utf8')); } catch {}
  let allItemStats = {};
  let allEnchantStats = {};
  try {
    const ist = JSON.parse(await fs.readFile(path.join(dataDir, 'item-stats.json'), 'utf8'));
    allItemStats = ist.items || {};
    allEnchantStats = ist.enchants || {};
  } catch {}

  const specsById = new Map((data.specs || []).map((s) => [s.id, s]));
  const raidersBySlug = new Map((roster?.raiders || []).map((r) => [String(r.name || '').toLowerCase(), r]));

  const bisLists = {};
  const itemIndex = {};
  const scopedItemStats = {};
  const scopedEnchantStats = {};

  const recordScopedStats = (itemId, encEffectId = 0) => {
    const iKey = itemId > 0 ? String(Number(itemId)) : '';
    if (iKey && !scopedItemStats[iKey] && allItemStats[iKey]) scopedItemStats[iKey] = allItemStats[iKey];
    const eKey = encEffectId > 0 ? String(Number(encEffectId)) : '';
    if (eKey && !scopedEnchantStats[eKey] && allEnchantStats[eKey]) scopedEnchantStats[eKey] = allEnchantStats[eKey];
  };

  const ensureItemEntry = (it, slot) => {
    const id = Number(it?.id || 0);
    if (id <= 0) return null;
    recordScopedStats(id, 0);
    const key = String(id);
    if (!itemIndex[key]) {
      const vec = allItemStats[key];
      const entry = {
        id,
        name: it.name || '',
        slot: slot || '',
        ilvl: Number(it.ilvl || 0),
        quality: Number(it.quality ?? 1),
        sourceType: it.sourceType || '',
        sourceText: it.sourceText || '',
        bisFor: [],
        altFor: [],
        raidersMissing: [],
      };
      if (vec?.s) entry.stats = vec.s;
      if (vec?.d > 0) entry.weaponDps = Number(vec.d);
      if (vec?.e) entry.hasEffect = true;
      itemIndex[key] = entry;
    }
    return itemIndex[key];
  };

  for (const spec of data.specs || []) {
    const epWeightsOut = (spec.epWeights || []).map((ew) => ({
      name: ew.name || '',
      unit: ew.unit || 'DPS',
      dpsPerEp: Number(ew.dpsPerEp || 1),
      source: ew.source || 'wowsims',
      stats: ew.stats || {},
      pseudo: ew.pseudo || {},
    }));

    bisLists[spec.id] = {
      id: spec.id,
      classKey: spec.classKey,
      className: spec.className,
      specName: spec.specName,
      role: spec.role,
      epWeights: epWeightsOut,
      presets: (spec.presets || []).map((pr) => {
        const weights = getActiveEpWeights(spec, pr);
        const slotsOut = {};
        for (const sk of SLOT_ORDER) {
          const sl = pr.slots?.[sk];
          if (!sl?.item) continue;
          const itemId = Number(sl.item.id || 0);
          const itemSc = scoreItem(itemId, sk, weights, allItemStats);
          const bisEntry = ensureItemEntry(sl.item, sk);
          if (bisEntry) {
            const bf = { specId: spec.id, presetId: pr.id, presetName: pr.name, lootPrio: sl.lootPrio || '' };
            if (itemSc.known) {
              bf.itemEp = itemSc.ep;
              bf.itemOutput = itemSc.output;
              bf.unit = itemSc.unit;
            }
            bisEntry.bisFor.push(bf);
          }

          const altIds = [];
          const altDeltas = [];
          for (const alt of sl.alts || []) {
            const aid = Number(alt.id || 0);
            const altSc = scoreItem(aid, sk, weights, allItemStats);
            const altCmp = compareItems(aid, itemId, sk, weights, allItemStats);
            const altEntry = ensureItemEntry(alt, sk);
            if (altEntry) {
              const af = { specId: spec.id, presetId: pr.id, presetName: pr.name };
              if (altSc.known) {
                af.itemEp = altSc.ep;
                af.itemOutput = altSc.output;
                af.unit = altSc.unit;
              }
              if (altCmp.comparable) af.deltaVsBis = altCmp.deltaOutput;
              altEntry.altFor.push(af);
            }
            if (aid > 0) {
              altIds.push(aid);
              if (altCmp.comparable) {
                altDeltas.push({
                  itemId: aid,
                  deltaOutput: altCmp.deltaOutput,
                  deltaEp: altCmp.deltaEp,
                  hasEffect: Boolean(altCmp.hasEffect),
                });
              }
            }
          }

          const eid = sl.enchant ? Number(sl.enchant.effectId || 0) : 0;
          recordScopedStats(itemId, eid);
          const encSc = scoreEnchant(eid, weights, allEnchantStats);
          const slotObj = {
            itemId,
            name: sl.item.name || '',
            ilvl: Number(sl.item.ilvl || 0),
            enchantEffectId: eid,
            enchantSpellId: sl.enchant ? Number(sl.enchant.spellId || 0) : 0,
            enchantName: sl.enchant?.name || '',
            altIds,
            lootPrio: sl.lootPrio || '',
            note: sl.note || '',
          };
          if (itemSc.known) {
            slotObj.itemEp = itemSc.ep;
            slotObj.itemOutput = itemSc.output;
            if (itemSc.hasEffect) slotObj.hasEffect = true;
          }
          if (encSc.known) {
            slotObj.enchantEp = encSc.ep;
            slotObj.enchantOutput = encSc.output;
          }
          if (altDeltas.length) slotObj.altDeltas = altDeltas;
          slotsOut[sk] = slotObj;
        }

        return {
          id: pr.id,
          name: pr.name,
          phase: pr.phase || '',
          origin: pr.origin || 'wowsims',
          epPresetName: weights?.name || '',
          outputUnit: weights?.unit || 'DPS',
          talentName: pr.talentName || '',
          talentSplit: pr.talentSplit || '',
          talents: pr.talents || '',
          slots: slotsOut,
        };
      }),
    };
  }

  const guildMembers = [];
  const seen = new Set();
  const pairMap = { finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1' };

  const pushMember = (mem, full = null) => {
    const key = String(mem.name || '').toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);

    const equippedItemIds = {};
    const missingBisItemIds = [];
    const slotUpgrades = {};
    const topList = [];
    let remOut = 0;
    let remEp = 0;
    let mEpName = '';
    let mUnit = 'DPS';

    if (full) {
      for (const sk of SLOT_ORDER) {
        const eq = full.gear?.[sk];
        if (eq?.id > 0) {
          equippedItemIds[sk] = Number(eq.id);
          recordScopedStats(Number(eq.id), Number(eq.enchantId || 0));
        }
      }
      const sp = specsById.get(full.specId);
      const pr = sp?.presets?.find((p) => p.id === full.presetId) || sp?.presets?.[0];
      if (pr) {
        const weights = getActiveEpWeights(sp, pr);
        if (weights) {
          mEpName = weights.name || '';
          mUnit = weights.unit || 'DPS';
        }
        const stMap = evaluateRaider(full, pr);
        for (const sk of SLOT_ORDER) {
          const tItem = pr.slots?.[sk]?.item;
          if (!tItem?.id) continue;
          const tid = Number(tItem.id);
          const st = stMap[sk] || 'upgrade';
          if (st !== 'bis') {
            missingBisItemIds.push(tid);

            const baseEq = resolveBaselineSlotItem(sk, pr, full.gear || {});
            const baseId = Number(baseEq?.id || 0);
            const cmp = compareItems(tid, baseId, sk, weights, allItemStats);
            if (cmp.comparable) {
              if (cmp.deltaOutput > 0.05) {
                remOut += cmp.deltaOutput;
                remEp += cmp.deltaEp;
                topList.push({
                  slot: sk,
                  itemId: tid,
                  name: tItem.name || '',
                  deltaOutput: cmp.deltaOutput,
                  deltaEp: cmp.deltaEp,
                  unit: cmp.unit,
                  hasEffect: Boolean(cmp.hasEffect),
                });
              }
              slotUpgrades[sk] = {
                targetItemId: tid,
                equippedItemId: baseId,
                status: st,
                deltaOutput: cmp.deltaOutput,
                deltaEp: cmp.deltaEp,
                unit: cmp.unit,
                hasEffect: Boolean(cmp.hasEffect),
              };
            }

            let dropBase = full.gear?.[sk] || null;
            let dropSlot = sk;
            const pairKey = pairMap[sk];
            if (pairKey) {
              const eq1 = full.gear?.[sk] || null;
              const eq2 = full.gear?.[pairKey] || null;
              if (!eq1) { dropBase = null; dropSlot = sk; }
              else if (!eq2) { dropBase = null; dropSlot = pairKey; }
              else if (weights) {
                const s1 = scoreItem(Number(eq1.id || 0), sk, weights, allItemStats);
                const s2 = scoreItem(Number(eq2.id || 0), pairKey, weights, allItemStats);
                if (s1.known && s2.known && s2.ep < s1.ep) {
                  dropBase = eq2;
                  dropSlot = pairKey;
                }
              }
            }
            const dropBaseId = Number(dropBase?.id || 0);
            const dropCmp = compareItems(tid, dropBaseId, dropSlot, weights, allItemStats);

            const idxEntry = ensureItemEntry(tItem, sk);
            if (idxEntry) {
              const rm = {
                name: full.name,
                classKey: full.classKey,
                specId: full.specId || '',
                status: st,
                equippedItemId: dropBaseId,
                equippedName: dropBase?.name || 'Empty',
              };
              if (dropCmp.comparable) {
                rm.deltaOutput = dropCmp.deltaOutput;
                rm.deltaEp = dropCmp.deltaEp;
                rm.unit = dropCmp.unit;
                if (dropCmp.hasEffect) rm.hasEffect = true;
              }
              idxEntry.raidersMissing.push(rm);
            }
          }
        }
      }
    }

    topList.sort((a, b) => b.deltaOutput - a.deltaOutput);
    const memObj = {
      name: mem.name,
      level: Number(mem.level || 0),
      race: mem.race || '',
      className: mem.className || '',
      classKey: mem.classKey || '',
      rank: mem.rank || '',
      gearscore: Number(full?.gearscore || mem.gearscore || 0),
      avgIlvl: Number(full?.avgIlvl || 0),
      ignored: !!mem.ignored,
      armorySpec: full?.armorySpec || '',
      talentSplit: full?.talentSplit || '',
      specId: full?.specId || '',
      presetId: full?.presetId || '',
      specPinned: !!full?.specPinned,
      readiness: full?.readiness || null,
      equippedItemIds,
      missingBisItemIds,
    };
    if (full) {
      memObj.epPresetName = mEpName;
      memObj.outputUnit = mUnit;
      memObj.remainingOutput = round1(remOut);
      memObj.remainingEp = round1(remEp);
      memObj.slotUpgrades = slotUpgrades;
      memObj.topUpgrades = topList.slice(0, 3);
    }
    guildMembers.push(memObj);
  };

  for (const m of roster?.allMembers || []) pushMember(m, raidersBySlug.get(String(m.name || '').toLowerCase()) || null);
  for (const r of roster?.raiders || []) pushMember(r, r);

  for (const entry of Object.values(itemIndex)) {
    if (entry.raidersMissing.length > 1) {
      entry.raidersMissing.sort((a, b) => (b.deltaOutput ?? -999999) - (a.deltaOutput ?? -999999));
    }
  }

  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const dump = {
    schemaVersion: 2,
    generatedAt: nowIso,
    guild: data.meta?.guildName || roster?.guildName || "OrgrimmarBanden's War Room",
    realm: roster?.realm || 'forever/eu/pvp',
    wowsimsCommit: data.commit?.short || '',
    armorySyncedAt: roster?.generatedAt || '',
    itemStatsEndpoint: 'data/item-stats.json',
    stats: {
      specCount: (data.specs || []).length,
      presetCount: data.stats?.presetCount || Object.values(bisLists).reduce((a, s) => a + s.presets.length, 0),
      raiderCount: roster?.raiders?.length || 0,
      memberCount: guildMembers.length,
      indexedItems: Object.keys(itemIndex).length,
      scopedStatItems: Object.keys(scopedItemStats).length,
    },
    statLabels: STAT_LABELS,
    itemStats: scopedItemStats,
    enchantStats: scopedEnchantStats,
    guildMembers,
    bisLists,
    itemIndex,
  };

  const luaText = `-- Auto-generated by OrgrimmarBanden's War Room (Schema v2: includes Stat Weights & +DPS/+HPS/+EP upgrades)\n-- Generated: ${nowIso}\nOrgrimmarBandenDump = ${toLuaValue(dump, 0)}\n`;
  await fs.writeFile(path.join(dataDir, 'dump.json'), JSON.stringify(dump));
  await fs.writeFile(path.join(dataDir, 'dump.lua'), luaText);
  console.log(`Built Schema v2 data/dump.json & data/dump.lua: ${dump.stats.memberCount} members, ${dump.stats.presetCount} BiS lists, ${dump.stats.indexedItems} indexed items.`);
}

main().catch((err) => { console.error(err); process.exit(1); });
