import { SLOT_ORDER } from './constants.js?v=forever11';
import { evaluateRaiderAgainstPreset } from './state.js?v=forever11';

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

  const bisLists = {};
  const itemIndex = {};
  const ensureItemEntry = (it, slot) => {
    if (!it?.id || Number(it.id) <= 0) return null;
    const key = String(Number(it.id));
    if (!itemIndex[key]) {
      itemIndex[key] = {
        id: Number(it.id),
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
    }
    return itemIndex[key];
  };

  for (const spec of data.specs) {
    bisLists[spec.id] = {
      id: spec.id,
      classKey: spec.classKey,
      className: spec.className,
      specName: spec.specName,
      role: spec.role,
      presets: (spec.presets || []).map((pr) => {
        const slotsOut = {};
        for (const sk of SLOT_ORDER) {
          const sl = pr.slots?.[sk];
          if (!sl?.item) continue;
          const bisEntry = ensureItemEntry(sl.item, sk);
          if (bisEntry) {
            bisEntry.bisFor.push({
              specId: spec.id,
              presetId: pr.id,
              presetName: pr.name,
              lootPrio: sl.lootPrio || '',
            });
          }
          for (const alt of sl.alts || []) {
            const altEntry = ensureItemEntry(alt, sk);
            if (altEntry) {
              altEntry.altFor.push({
                specId: spec.id,
                presetId: pr.id,
                presetName: pr.name,
              });
            }
          }
          slotsOut[sk] = {
            itemId: Number(sl.item.id || 0),
            name: sl.item.name || '',
            ilvl: Number(sl.item.ilvl || 0),
            enchantEffectId: sl.enchant ? Number(sl.enchant.effectId || 0) : 0,
            enchantSpellId: sl.enchant ? Number(sl.enchant.spellId || 0) : 0,
            enchantName: sl.enchant?.name || '',
            altIds: (sl.alts || []).map((a) => Number(a.id || 0)).filter((id) => id > 0),
            lootPrio: sl.lootPrio || '',
            note: sl.note || '',
          };
        }
        return {
          id: pr.id,
          name: pr.name,
          phase: pr.phase || '',
          origin: pr.origin || 'wowsims',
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

  const pushMember = (mem, full = null) => {
    const key = String(mem.name || '').toLowerCase();
    if (!key || seenMembers.has(key)) return;
    seenMembers.add(key);

    let equippedItemIds = {};
    let missingBisItemIds = [];
    if (full) {
      for (const sk of SLOT_ORDER) {
        const eq = full.gear?.[sk];
        if (eq?.id > 0) equippedItemIds[sk] = Number(eq.id);
      }
      const sp = specsById.get(full.specId);
      const pr = sp?.presets?.find((p) => p.id === full.presetId) || sp?.presets?.[0];
      if (pr) {
        const ev = evaluateRaiderAgainstPreset(full, pr);
        for (const sk of SLOT_ORDER) {
          const tItem = pr.slots?.[sk]?.item;
          if (!tItem?.id) continue;
          const st = ev.slotStatus[sk];
          if (st !== 'bis') {
            missingBisItemIds.push(Number(tItem.id));
            const idxEntry = ensureItemEntry(tItem, sk);
            if (idxEntry) {
              idxEntry.raidersMissing.push({
                name: full.name,
                classKey: full.classKey,
                specId: full.specId || '',
                status: st || 'upgrade',
              });
            }
          }
        }
      }
    }

    guildMembers.push({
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
    });
  };

  for (const m of roster?.allMembers || []) {
    pushMember(m, raidersBySlug.get(String(m.name || '').toLowerCase()) || null);
  }
  for (const r of roster?.raiders || []) {
    pushMember(r, r);
  }

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    guild: data.meta?.guildName || roster?.guildName || "OrgrimmarBanden's War Room",
    realm: roster?.realm || 'forever/eu/pvp',
    wowsimsCommit: data.commit?.short || '',
    armorySyncedAt: roster?.generatedAt || '',
    stats: {
      specCount: data.specs.length,
      presetCount: data.stats?.presetCount || Object.values(bisLists).reduce((a, s) => a + s.presets.length, 0),
      raiderCount: roster?.raiders?.length || 0,
      memberCount: guildMembers.length,
      indexedItems: Object.keys(itemIndex).length,
    },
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
  return `-- Auto-generated by OrgrimmarBanden's War Room\n-- Generated: ${dump.generatedAt}\nOrgrimmarBandenDump = ${toLuaValue(dump, 0)}\n`;
}

export function downloadAddonDumpJson(data, roster, toast) {
  const dump = buildAddonDump(data, roster);
  if (!dump) {
    toast?.('Data not loaded yet.');
    return;
  }
  downloadBlob('orgrimmarbanden-dump.json', JSON.stringify(dump, null, 2), 'application/json;charset=utf-8');
  toast?.(`Downloaded addon JSON dump (${dump.stats.memberCount} members, ${dump.stats.presetCount} BiS lists, ${dump.stats.indexedItems} items)!`);
}

export function downloadAddonDumpLua(data, roster, toast) {
  const dump = buildAddonDump(data, roster);
  if (!dump) {
    toast?.('Data not loaded yet.');
    return;
  }
  downloadBlob('OrgrimmarBandenDump.lua', serializeDumpToLua(dump), 'text/plain;charset=utf-8');
  toast?.(`Downloaded OrgrimmarBandenDump.lua (${dump.stats.memberCount} members, ${dump.stats.presetCount} BiS lists)!`);
}
