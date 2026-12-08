#!/usr/bin/env node
/**
 * Zero-dependency Node 20+ ESM mirror of scripts/sync-armory.ps1.
 * Politely syncs Orgrimmarbanden guild roster & Level 55+ gear from armorywowforever.com,
 * computes BiS/Alt readiness against data/bis-data.json, and writes data/guild-roster.json.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const ARMORY_BASE = 'https://armorywowforever.com';
const GUILD_URL = `${ARMORY_BASE}/g/forever/eu/pvp/orgrimmarbanden`;
const MIN_LEVEL = 55;
const DELAY_MS = 1100;

const LEFT_SLOTS = { 0: 'head', 1: 'neck', 2: 'shoulder', 3: 'back', 4: 'chest', 7: 'wrist' };
const RIGHT_SLOTS = { 0: 'hands', 1: 'waist', 2: 'legs', 3: 'feet', 4: 'finger1', 5: 'finger2', 6: 'trinket1', 7: 'trinket2' };
const BOTTOM_SLOTS = { 0: 'main_hand', 1: 'off_hand', 2: 'ranged' };
const QUALITY_MAP = { POOR: 0, COMMON: 1, UNCOMMON: 2, RARE: 3, EPIC: 4, LEGENDARY: 5 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function decodeHtml(s) {
  if (!s) return '';
  return String(s)
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

async function fetchHtml(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'OrgrimmarBanden-WarRoom/1.0 (+https://magickrank-create.github.io/orgrimmarbanden-war-room/)',
          Accept: 'text/html,application/xhtml+xml',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(1500 * attempt);
    }
  }
}

function mapSpecId(classKey, armorySpec, stats) {
  const sp = String(armorySpec || '').toLowerCase();
  switch (classKey) {
    case 'warrior': return sp.includes('protection') ? 'warrior/protection' : 'warrior/dps';
    case 'paladin':
      if (sp.includes('holy')) return 'paladin/holy';
      if (sp.includes('protection')) return 'paladin/protection';
      return 'paladin/retribution';
    case 'hunter': return 'hunter/dps';
    case 'rogue': return 'rogue/dps';
    case 'priest': return sp.includes('shadow') ? 'priest/dps' : 'priest/healer';
    case 'shaman':
      if (sp.includes('elemental')) return 'shaman/elemental';
      if (sp.includes('enhancement')) return 'shaman/enhancement';
      return 'shaman/restoration';
    case 'mage': return 'mage/dps';
    case 'warlock': return 'warlock/dps';
    case 'druid':
      if (sp.includes('balance')) return 'druid/balance';
      if (sp.includes('restoration')) return 'druid/restoration';
      return (Number(stats?.armor || 0) >= 4000 || Number(stats?.defense || 0) >= 305)
        ? 'druid/feralbear'
        : 'druid/feralcat';
    default: return '';
  }
}

function parseGearColumn(blockHtml, indexMap, gearOut) {
  const chunks = blockHtml.split(/(?=<div class="gear(?:\s|"))/);
  let idx = -1;
  for (const chunk of chunks) {
    if (!/^<div class="gear(?:\s|")/.test(chunk)) continue;
    idx++;
    const slotKey = indexMap[idx];
    if (!slotKey) continue;
    if (/^<div class="gear empty"/.test(chunk)) { gearOut[slotKey] = null; continue; }

    const itemId = Number(chunk.match(/wowhead\.com\/forever\/item=(\d+)/)?.[1] || 0);
    const qStr = chunk.match(/q-border-([A-Z]+)/)?.[1] || 'COMMON';
    const quality = QUALITY_MAP[qStr] ?? 1;
    const icon = (chunk.match(/\/icons\/(?:large|medium|small)\/([a-zA-Z0-9_-]+)\.(?:jpg|png)/)?.[1] || 'inv_misc_questionmark').toLowerCase();
    const name = decodeHtml(
      chunk.match(/class="gear-name[^"]*"[^>]*>([^<]+)<\/a>/)?.[1]
      || chunk.match(/alt="([^"]+)"/)?.[1]
      || '',
    );
    const ilvl = Number(chunk.match(/<span class="ilvl">(\d+)<\/span>/)?.[1] || 0);
    const enchantId = Number(chunk.match(/data-wowhead="[^"]*ench=(\d+)/)?.[1] || 0);
    const enchantName = decodeHtml(chunk.match(/<span class="gear-ench">([^<]+)<\/span>/)?.[1] || '');

    gearOut[slotKey] = (name || itemId > 0)
      ? { id: itemId, name, icon, quality, ilvl, enchantId, enchantName }
      : null;
  }
}

function parseCharacterPage(html) {
  const avatarUrl = html.match(/<div class="portrait">\s*<img src="([^"]+)"/)?.[1] || '';
  const gearscore = Number(html.match(/<dt>Gearscore<\/dt>\s*<dd>(\d+)<\/dd>/)?.[1] || 0);
  const avgIlvl = Number(html.match(/<dt>Item level<\/dt>\s*<dd>(\d+)<\/dd>/)?.[1] || 0);
  const specMatch = html.match(/<button class="spec"[^>]*>\s*<b>([^<]+)<\/b>\s*<span>([^<]+)<\/span>/);
  const armorySpec = decodeHtml(specMatch?.[1] || '');
  const talentSplit = decodeHtml(specMatch?.[2] || '');

  const stats = {};
  for (const m of html.matchAll(/<div class="big[^"]*">\s*<b>([^<]+)<\/b>\s*<span>([^<]+)<\/span>/g)) {
    const val = m[1].replace(/[,%\s]/g, '');
    const key = m[2].trim().toLowerCase().replace(/\s+/g, '_');
    if (key && /^\d+$/.test(val)) stats[key] = Number(val);
  }
  for (const m of html.matchAll(/<div class="stat-row">\s*<span>([^<]+)<\/span>\s*<b>([^<]+)<\/b>/g)) {
    const key = m[1].trim().toLowerCase().replace(/\s+/g, '_');
    const val = decodeHtml(m[2]);
    if (key && stats[key] === undefined) {
      const num = val.replace(/,/g, '');
      stats[key] = /^\d+$/.test(num) ? Number(num) : val;
    }
  }
  const updatedText = decodeHtml(html.match(/<div class="foot">\s*<span>([^<]+)<\/span>/)?.[1] || '');

  const gear = {};
  const leftIdx = html.indexOf('<div class="col left">');
  const centerIdx = html.indexOf('<div class="center">');
  const rightIdx = html.indexOf('<div class="col right">');
  const bottomIdx = html.indexOf('<div class="bottom">');
  let endPaper = html.indexOf('<section class="band-starry summary-band">');
  if (endPaper < 0) endPaper = html.length;

  if (leftIdx >= 0 && centerIdx > leftIdx) parseGearColumn(html.slice(leftIdx, centerIdx), LEFT_SLOTS, gear);
  if (rightIdx >= 0 && bottomIdx > rightIdx) parseGearColumn(html.slice(rightIdx, bottomIdx), RIGHT_SLOTS, gear);
  if (bottomIdx >= 0 && endPaper > bottomIdx) parseGearColumn(html.slice(bottomIdx, endPaper), BOTTOM_SLOTS, gear);

  return { avatarUrl, gearscore, avgIlvl, armorySpec, talentSplit, stats, updatedText, gear };
}

function matchSlotItem(eq, target) {
  if (!eq || !target) return false;
  if (eq.id > 0 && target.id > 0 && Number(eq.id) === Number(target.id)) return true;
  if (eq.name && target.name && eq.name.toLowerCase() === target.name.toLowerCase()) return true;
  return false;
}

async function main() {
  console.log('[1/4] Loading bis-data.json and overrides.json...');
  const bisData = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, 'data', 'bis-data.json'), 'utf8'));
  const specsById = new Map((bisData.specs || []).map((s) => [s.id, s]));

  const ignoredAlts = new Set();
  const specPins = new Map();
  try {
    const ov = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, 'data', 'overrides.json'), 'utf8'));
    for (const n of ov.rosterOverrides?.ignoredAlts || []) {
      if (n) ignoredAlts.add(String(n).trim().toLowerCase());
    }
    for (const [k, v] of Object.entries(ov.rosterOverrides?.specPins || {})) {
      specPins.set(k.toLowerCase(), v);
    }
  } catch {}

  function computeReadinessForRaider(gear, targetPreset) {
    let bisCount = 0; let altCount = 0; let trackedSlots = 0; let enchantsHave = 0; let enchantsNeeded = 0;
    if (targetPreset?.slots) {
      for (const [sk, tSlot] of Object.entries(targetPreset.slots)) {
        if (!tSlot?.item) continue;
        trackedSlots++;
        const eq = gear?.[sk] || null;
        const pairKey = sk === 'finger1' ? 'finger2' : sk === 'finger2' ? 'finger1' : sk === 'trinket1' ? 'trinket2' : sk === 'trinket2' ? 'trinket1' : '';
        const eqPair = pairKey ? (gear?.[pairKey] || null) : null;
        if (matchSlotItem(eq, tSlot.item) || matchSlotItem(eqPair, tSlot.item)) bisCount++;
        else if (tSlot.alts?.some((a) => matchSlotItem(eq, a) || matchSlotItem(eqPair, a))) altCount++;
        if (tSlot.enchant) {
          enchantsNeeded++;
          if (eq && (eq.enchantId > 0 || eq.enchantName)) enchantsHave++;
        }
      }
    }
    return { bisCount, altCount, trackedSlots, enchantsHave, enchantsNeeded };
  }

  console.log(`[2/4] Fetching guild roster from ${GUILD_URL}...`);
  const rosterOutPath = path.join(PROJECT_ROOT, 'data', 'guild-roster.json');
  let guildHtml = '';
  try {
    guildHtml = await fetchHtml(GUILD_URL);
  } catch (err) {
    console.warn(`Armory unreachable from this runner (${err.message}); preserving committed data/guild-roster.json and recomputing BiS readiness.`);
    try {
      const existing = JSON.parse(await fs.readFile(rosterOutPath, 'utf8'));
      existing.raiders = (existing.raiders || [])
        .filter((r) => !ignoredAlts.has(r.name.toLowerCase()))
        .map((r) => {
          const pin = specPins.get(r.name.toLowerCase()) || null;
          const specId = pin?.specId || mapSpecId(r.classKey, r.armorySpec, r.stats);
          const sp = specsById.get(specId);
          let pr = null;
          if (sp?.presets?.length) {
            if (pin?.presetId) pr = sp.presets.find((p) => p.id === pin.presetId);
            if (!pr) pr = sp.presets.find((p) => p.phase === 'Pre-Raid') || sp.presets[0];
          }
          return {
            ...r,
            specId,
            presetId: pr?.id || '',
            specPinned: Boolean(pin),
            readiness: computeReadinessForRaider(r.gear, pr),
          };
        });
      existing.allMembers = (existing.allMembers || []).map((m) => ({
        ...m,
        ignored: ignoredAlts.has(m.name.toLowerCase()),
      }));
      await fs.writeFile(rosterOutPath, JSON.stringify(existing));
      console.log(`Recomputed BiS readiness for ${existing.raiders.length} cached raiders.`);
    } catch {
      console.warn('No existing data/guild-roster.json found; skipping Armory sync.');
    }
    return;
  }
  const re = /<a class="member" role="row" href="([^"]+)">[\s\S]*?<img[^>]+>([^<]+)<\/span>[\s\S]*?<span class="c-level" role="cell">(\d+)<\/span>\s*<span class="c-race" role="cell">([^<]+)<\/span>\s*<span class="c-class" role="cell">([^<]+)<\/span>\s*<span class="c-rank" role="cell">([^<]+)<\/span>\s*<span class="c-gs" role="cell">([^<]+)<\/span>/g;

  const allMembers = [];
  for (const m of guildHtml.matchAll(re)) {
    const href = m[1];
    const name = decodeHtml(m[2]);
    const level = Number(m[3]);
    const race = decodeHtml(m[4]);
    const className = decodeHtml(m[5]);
    const rank = decodeHtml(m[6]);
    const gsRaw = m[7].replace(/[^\d]/g, '');
    allMembers.push({
      name,
      slug: href,
      armoryUrl: `${ARMORY_BASE}${href}`,
      level,
      race,
      className,
      classKey: className.toLowerCase(),
      rank,
      gearscore: gsRaw ? Number(gsRaw) : 0,
      ignored: ignoredAlts.has(name.toLowerCase()),
    });
  }

  const targets = allMembers.filter((m) => m.level >= MIN_LEVEL && !m.ignored);
  console.log(`[3/4] Scanning ${targets.length} Level ${MIN_LEVEL}+ raiders (${allMembers.length} total members)...`);
  const raiders = [];
  let failedCount = 0;

  for (let i = 0; i < targets.length; i++) {
    const mem = targets[i];
    if (i > 0) await sleep(DELAY_MS);
    try {
      const charHtml = await fetchHtml(mem.armoryUrl);
      const parsed = parseCharacterPage(charHtml);
      const pin = specPins.get(mem.name.toLowerCase()) || null;
      const specId = pin?.specId || mapSpecId(mem.classKey, parsed.armorySpec, parsed.stats);
      const targetSpec = specsById.get(specId);
      let targetPreset = null;
      if (targetSpec?.presets?.length) {
        if (pin?.presetId) targetPreset = targetSpec.presets.find((p) => p.id === pin.presetId);
        if (!targetPreset) targetPreset = targetSpec.presets.find((p) => p.phase === 'Pre-Raid') || targetSpec.presets[0];
      }

      const readiness = computeReadinessForRaider(parsed.gear, targetPreset);

      raiders.push({
        name: mem.name,
        slug: mem.slug,
        armoryUrl: mem.armoryUrl,
        level: mem.level,
        race: mem.race,
        className: mem.className,
        classKey: mem.classKey,
        rank: mem.rank,
        avatarUrl: parsed.avatarUrl,
        gearscore: parsed.gearscore || mem.gearscore,
        avgIlvl: parsed.avgIlvl,
        armorySpec: parsed.armorySpec,
        talentSplit: parsed.talentSplit,
        specId,
        presetId: targetPreset?.id || '',
        specPinned: Boolean(pin),
        stats: parsed.stats,
        updatedText: parsed.updatedText,
        readiness,
        gear: parsed.gear,
      });
    } catch (err) {
      failedCount++;
      console.warn(`Failed ${mem.name}: ${err.message}`);
    }
  }

  const gsVals = raiders.map((r) => r.gearscore).filter((x) => x > 0);
  const ilvlVals = raiders.map((r) => r.avgIlvl).filter((x) => x > 0);
  const totEnchHave = raiders.reduce((a, r) => a + r.readiness.enchantsHave, 0);
  const totEnchNeed = raiders.reduce((a, r) => a + r.readiness.enchantsNeeded, 0);

  const outDoc = {
    generatedAt: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    guildName: 'Orgrimmarbanden',
    realm: 'EU PvP (WoW Forever)',
    armoryGuildUrl: GUILD_URL,
    minLevelScanned: MIN_LEVEL,
    summary: {
      totalMembers: allMembers.length,
      level60Count: allMembers.filter((m) => m.level === 60 && !m.ignored).length,
      scannedCount: raiders.length,
      failedCount,
      avgGearscore: gsVals.length ? Math.round(gsVals.reduce((a, b) => a + b, 0) / gsVals.length) : 0,
      avgIlvl: ilvlVals.length ? Math.round((ilvlVals.reduce((a, b) => a + b, 0) / ilvlVals.length) * 10) / 10 : 0,
      avgEnchantPct: totEnchNeed ? Math.round((totEnchHave / totEnchNeed) * 100) : 0,
    },
    raiders,
    allMembers,
  };

  await fs.writeFile(path.join(PROJECT_ROOT, 'data', 'guild-roster.json'), JSON.stringify(outDoc));
  console.log(`Armory sync complete! Scanned=${raiders.length}, Failed=${failedCount}, AvgGS=${outDoc.summary.avgGearscore}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
