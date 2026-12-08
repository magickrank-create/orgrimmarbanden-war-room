import { SLOT_ORDER } from './constants.js?v=forever12';
import { evaluateRaiderAgainstPreset, matchArmoryItem, state } from './state.js?v=forever12';
import {
  STAT_LABELS,
  compareItems,
  evaluateSetUpgrades,
  getActiveEpWeights,
  getItemStatData,
  scoreEnchant,
  scoreItem,
} from './statWeights.js?v=forever12';

const round1 = (v) => Math.round(Number(v) * 10) / 10;

function downloadBlob(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(a.href);
}

export function buildAddonDump(data, roster = null) {
  if (!data?.specs?.length) return null;

  const specsById = new Map(data.specs.map((s) => [s.id, s]));
  const raidersBySlug = new Map();
  for (const r of roster?.raiders || []) {
    raidersBySlug.set(String(r.name || '').toLowerCase(), r);
  }

  const allEnchantStats = state.itemStats?.enchants || {};
  const bisLists = {};
  const itemIndex = {};
  const scopedItemStats = {};
  const scopedEnchantStats = {};

  const recordScopedStats = (itemId, encEffectId = 0) => {
    const iid = Number(itemId || 0);
    if (iid > 0) {
      const iKey = String(iid);
      if (!scopedItemStats[iKey]) {
        const vec = getItemStatData(iid);
        if (vec) scopedItemStats[iKey] = vec;
      }
    }
    const eid = Number(encEffectId || 0);
    if (eid > 0) {
      const eKey = String(eid);
      if (!scopedEnchantStats[eKey] && allEnchantStats[eKey]) {
        scopedEnchantStats[eKey] = allEnchantStats[eKey];
      }
    }
  };

  const ensureItemEntry = (it, slot) => {
    if (!it?.id || Number(it.id) <= 0) return null;
    const id = Number(it.id);
    recordScopedStats(id, 0);
    const key = String(id);
    if (!itemIndex[key]) {
      const vec = getItemStatData(id);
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

  for (const spec of data.specs) {
    const epWeightsOut = (spec.epWeights || []).map((ew) => {
      const active = getActiveEpWeights(spec, { epPresetName: ew.name });
      const useEw = active && active.name === ew.name ? active : ew;
      return {
        name: useEw.name || '',
        unit: useEw.unit || 'DPS',
        dpsPerEp: Number(useEw.dpsPerEp || 1),
        source: useEw.source || 'wowsims',
        stats: useEw.stats || {},
        pseudo: useEw.pseudo || {},
      };
    });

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
          const itemSc = scoreItem(itemId, sk, weights);
          const bisEntry = ensureItemEntry(sl.item, sk);
          if (bisEntry) {
            const bf = {
              specId: spec.id,
              presetId: pr.id,
              presetName: pr.name,
              lootPrio: sl.lootPrio || '',
            };
            if (itemSc.known) {
              bf.itemEp = round1(itemSc.ep);
              bf.itemOutput = round1(itemSc.output);
              bf.unit = itemSc.unit;
            }
            bisEntry.bisFor.push(bf);
          }

          const altIds = [];
          const altDeltas = [];
          for (const alt of sl.alts || []) {
            const aid = Number(alt.id || 0);
            const altSc = scoreItem(aid, sk, weights);
            const altCmp = compareItems(aid, itemId, sk, weights);
            const altEntry = ensureItemEntry(alt, sk);
            if (altEntry) {
              const af = {
                specId: spec.id,
                presetId: pr.id,
                presetName: pr.name,
              };
              if (altSc.known) {
                af.itemEp = round1(altSc.ep);
                af.itemOutput = round1(altSc.output);
                af.unit = altSc.unit;
              }
              if (altCmp.comparable) af.deltaVsBis = round1(altCmp.deltaOutput);
              altEntry.altFor.push(af);
            }
            if (aid > 0) {
              altIds.push(aid);
              if (altCmp.comparable) {
                altDeltas.push({
                  itemId: aid,
                  deltaOutput: round1(altCmp.deltaOutput),
                  deltaEp: round1(altCmp.deltaEp),
                  hasEffect: Boolean(altCmp.hasEffect),
                });
              }
            }
          }

          const eid = sl.enchant ? Number(sl.enchant.effectId || 0) : 0;
          recordScopedStats(itemId, eid);
          const encSc = scoreEnchant(eid, weights);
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
            slotObj.itemEp = round1(itemSc.ep);
            slotObj.itemOutput = round1(itemSc.output);
            if (itemSc.hasEffect) slotObj.hasEffect = true;
          }
          if (encSc.known) {
            slotObj.enchantEp = round1(encSc.ep);
            slotObj.enchantOutput = round1(encSc.output);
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
  const seenMembers = new Set();
  const pairMap = { finger1: 'finger2', finger2: 'finger1', trinket1: 'trinket2', trinket2: 'trinket1' };

  const pushMember = (mem, full = null) => {
    const key = String(mem.name || '').toLowerCase();
    if (!key || seenMembers.has(key)) return;
    seenMembers.add(key);

    const equippedItemIds = {};
    const missingBisItemIds = [];
    const slotUpgrades = {};
    let topUpgrades = [];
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
        const ev = evaluateRaiderAgainstPreset(full, pr);
        const weights = sp ? getActiveEpWeights(sp, pr) : null;
        const setEval = weights ? evaluateSetUpgrades(pr, full, weights, 'raider') : null;
        if (weights) {
          mEpName = weights.name || '';
          mUnit = weights.unit || 'DPS';
        }
        if (setEval) {
          remOut = round1(setEval.totalDeltaOutput);
          remEp = round1(setEval.totalDeltaEp);
          topUpgrades = (setEval.topUpgrades || []).slice(0, 3).map((u) => ({
            slot: u.slot,
            itemId: Number(u.item.id || 0),
            name: u.item.name || '',
            deltaOutput: round1(u.deltaOutput),
            deltaEp: round1(u.deltaEp),
            unit: u.unit,
            hasEffect: Boolean(u.hasEffect),
          }));
        }

        for (const sk of SLOT_ORDER) {
          const tItem = pr.slots?.[sk]?.item;
          if (!tItem?.id) continue;
          const tid = Number(tItem.id);
          const st = ev.slotStatus[sk];
          if (st !== 'bis') {
            missingBisItemIds.push(tid);
            const sCmp = setEval?.perSlot?.[sk];
            if (sCmp?.comparable) {
              slotUpgrades[sk] = {
                targetItemId: tid,
                equippedItemId: Number(sCmp.baseItem?.id || 0),
                status: st || 'upgrade',
                deltaOutput: round1(sCmp.deltaOutput),
                deltaEp: round1(sCmp.deltaEp),
                unit: sCmp.unit,
                hasEffect: Boolean(sCmp.hasEffect),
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
                const s1 = scoreItem(Number(eq1.id || 0), sk, weights);
                const s2 = scoreItem(Number(eq2.id || 0), pairKey, weights);
                if (s1.known && s2.known && s2.ep < s1.ep) {
                  dropBase = eq2;
                  dropSlot = pairKey;
                }
              }
            }
            const dropBaseId = Number(dropBase?.id || 0);
            const dropCmp = weights && !matchArmoryItem(dropBase, tItem)
              ? compareItems(tid, dropBaseId, dropSlot, weights)
              : null;

            const idxEntry = ensureItemEntry(tItem, sk);
            if (idxEntry) {
              const rm = {
                name: full.name,
                classKey: full.classKey,
                specId: full.specId || '',
                status: st || 'upgrade',
                equippedItemId: dropBaseId,
                equippedName: dropBase?.name || 'Empty',
              };
              if (dropCmp?.comparable) {
                rm.deltaOutput = round1(dropCmp.deltaOutput);
                rm.deltaEp = round1(dropCmp.deltaEp);
                rm.unit = dropCmp.unit;
                if (dropCmp.hasEffect) rm.hasEffect = true;
              }
              idxEntry.raidersMissing.push(rm);
            }
          }
        }
      }
    }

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
      memObj.remainingOutput = remOut;
      memObj.remainingEp = remEp;
      memObj.slotUpgrades = slotUpgrades;
      memObj.topUpgrades = topUpgrades;
    }
    guildMembers.push(memObj);
  };

  for (const m of roster?.allMembers || []) {
    pushMember(m, raidersBySlug.get(String(m.name || '').toLowerCase()) || null);
  }
  for (const r of roster?.raiders || []) {
    pushMember(r, r);
  }

  for (const entry of Object.values(itemIndex)) {
    if (entry.raidersMissing.length > 1) {
      entry.raidersMissing.sort((a, b) => (b.deltaOutput ?? -999999) - (a.deltaOutput ?? -999999));
    }
  }

  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    guild: data.meta?.guildName || roster?.guildName || "OrgrimmarBanden's War Room",
    realm: roster?.realm || 'forever/eu/pvp',
    wowsimsCommit: data.commit?.short || '',
    armorySyncedAt: roster?.generatedAt || '',
    itemStatsEndpoint: 'data/item-stats.json',
    stats: {
      specCount: data.specs.length,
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
}

const LUA_KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while',
]);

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
    const items = val.map((v) => `${nextPad}${toLuaValue(v, indent + 1)}`);
    return `{\n${items.join(',\n')}\n${pad}}`;
  }
  const entries = Object.entries(val).filter(([, v]) => v !== undefined && v !== null);
  if (!entries.length) return '{}';
  const rows = entries.map(([k, v]) => `${nextPad}${luaKey(k)} = ${toLuaValue(v, indent + 1)}`);
  return `{\n${rows.join(',\n')}\n${pad}}`;
}

export function serializeDumpToLua(dump) {
  return `-- Auto-generated by OrgrimmarBanden's War Room (Schema v2: includes Stat Weights & +DPS/+HPS/+EP upgrades)\n-- Generated: ${dump.generatedAt}\nOrgrimmarBandenDump = ${toLuaValue(dump, 0)}\n`;
}

export function downloadAddonDumpJson(data, roster, toast) {
  const dump = buildAddonDump(data, roster);
  if (!dump) {
    toast?.('Data not loaded yet.');
    return;
  }
  downloadBlob('orgrimmarbanden-dump.json', JSON.stringify(dump, null, 2), 'application/json;charset=utf-8');
  toast?.(`Downloaded Schema v2 JSON dump (${dump.stats.memberCount} members, ${dump.stats.presetCount} BiS lists, stat weights & +DPS upgrades)!`);
}

export function downloadAddonDumpLua(data, roster, toast) {
  const dump = buildAddonDump(data, roster);
  if (!dump) {
    toast?.('Data not loaded yet.');
    return;
  }
  downloadBlob('OrgrimmarBandenDump.lua', serializeDumpToLua(dump), 'text/plain;charset=utf-8');
  toast?.(`Downloaded Schema v2 OrgrimmarBandenDump.lua (${dump.stats.memberCount} members, stat weights & +DPS upgrades)!`);
}
