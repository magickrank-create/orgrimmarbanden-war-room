#!/usr/bin/env node
/**
 * Zero-dependency Node 20+ ESM mirror of scripts/sync-wowsims.ps1.
 * Syncs WoW Forever BiS presets, items, enchants, and consumables from github.com/wowsims/forever,
 * merges data/overrides.json, and writes data/bis-data.json, data/changelog.json, and data/previous-snapshot.json.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const RAW_BASE = 'https://raw.githubusercontent.com/wowsims/forever/master/';
const HEADERS = { 'User-Agent': 'wow-forever-bis-sync' };

const SLOT_NAMES = [
  'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
  'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2',
  'main_hand', 'off_hand', 'ranged',
];

const PROFESSION_MAP = {
  1: 'Alchemy', 2: 'Blacksmithing', 3: 'Enchanting', 4: 'Engineering',
  5: 'Herbalism', 6: 'Inscription', 8: 'Leatherworking', 9: 'Mining',
  10: 'Skinning', 11: 'Tailoring',
};

const STAT_LABELS = {
  0: 'Str', 1: 'Agi', 2: 'Sta', 3: 'Int', 4: 'Heal', 5: 'SP',
  6: 'Arcane SP', 7: 'Fire SP', 8: 'Frost SP', 9: 'Holy SP',
  10: 'Nature SP', 11: 'Shadow SP', 12: 'Spell Pen', 13: 'Spi',
  14: 'AP', 15: 'RAP', 16: 'Feral AP', 17: 'Hit', 18: 'Crit',
  19: 'Haste', 20: 'ArP', 21: 'Exp', 22: 'Def', 23: 'Block%',
  24: 'Block Val', 25: 'Dodge', 26: 'Parry', 27: 'Armor', 28: 'Bonus Armor',
  29: 'HP', 30: 'Mana', 31: 'MP5',
};

const RAID_ZONE_NAMES = new Set([
  'The Barrow Deeps', 'Barrow Deeps', 'Hyjal Summit', 'Mount Hyjal', "Onyxia's Lair", 'Molten Core',
  'Blackwing Lair', "Zul'Gurub", "Ruins of Ahn'Qiraj", "Temple of Ahn'Qiraj",
  'Naxxramas', 'Karazhan Crypts', 'Karazhan',
]);

const SPEC_CATALOG = {
  'druid/balance':       { classKey: 'druid',   className: 'Druid',   specName: 'Balance',      role: 'Ranged DPS' },
  'druid/feralbear':     { classKey: 'druid',   className: 'Druid',   specName: 'Feral (Tank)', role: 'Tank' },
  'druid/feralcat':      { classKey: 'druid',   className: 'Druid',   specName: 'Feral (Cat)',  role: 'Melee DPS' },
  'druid/restoration':   { classKey: 'druid',   className: 'Druid',   specName: 'Restoration',  role: 'Healer' },
  'hunter/dps':          { classKey: 'hunter',  className: 'Hunter',  specName: 'Hunter DPS',   role: 'Ranged DPS' },
  'mage/dps':            { classKey: 'mage',    className: 'Mage',    specName: 'Mage DPS',     role: 'Ranged DPS' },
  'paladin/holy':        { classKey: 'paladin', className: 'Paladin', specName: 'Holy',         role: 'Healer' },
  'paladin/protection':  { classKey: 'paladin', className: 'Paladin', specName: 'Protection',   role: 'Tank' },
  'paladin/retribution': { classKey: 'paladin', className: 'Paladin', specName: 'Retribution',  role: 'Melee DPS' },
  'priest/dps':          { classKey: 'priest',  className: 'Priest',  specName: 'Shadow',       role: 'Ranged DPS' },
  'priest/healer':       { classKey: 'priest',  className: 'Priest',  specName: 'Holy / Disc',  role: 'Healer' },
  'rogue/dps':           { classKey: 'rogue',   className: 'Rogue',   specName: 'Rogue DPS',    role: 'Melee DPS' },
  'shaman/elemental':    { classKey: 'shaman',  className: 'Shaman',  specName: 'Elemental',    role: 'Ranged DPS' },
  'shaman/enhancement':  { classKey: 'shaman',  className: 'Shaman',  specName: 'Enhancement',  role: 'Melee DPS' },
  'shaman/restoration':  { classKey: 'shaman',  className: 'Shaman',  specName: 'Restoration',  role: 'Healer' },
  'warlock/dps':         { classKey: 'warlock', className: 'Warlock', specName: 'Warlock DPS',  role: 'Ranged DPS' },
  'warrior/dps':         { classKey: 'warrior', className: 'Warrior', specName: 'Fury / Arms',  role: 'Melee DPS' },
  'warrior/protection':  { classKey: 'warrior', className: 'Warrior', specName: 'Protection',   role: 'Tank' },
};

const SLOT_ITEM_TYPE_MAP = {
  head: 1, neck: 2, shoulder: 3, back: 4, chest: 5, wrist: 6,
  hands: 7, waist: 8, legs: 9, feet: 10, finger1: 11, finger2: 11,
  trinket1: 12, trinket2: 12, main_hand: 13, off_hand: 13, ranged: 14,
};
const ARMOR_SLOT_ITEM_TYPES = new Set([1, 3, 5, 6, 7, 8, 9, 10]);

const SPEC_ELIGIBILITY = {
  'druid/balance':       { classId: 11, armor: [1, 2],       weapons: [2, 4, 5, 8],       ranged: [6],          weights: { 3: 1.2, 5: 1.0, 6: 0.4, 10: 0.6, 17: 10, 18: 8, 19: 6, 13: 0.3, 31: 0.5, 12: 0.4, 2: 0.1 } },
  'druid/feralbear':     { classId: 11, armor: [2],          weapons: [4, 6, 8],          ranged: [6],          weights: { 1: 2.2, 2: 2.4, 0: 1.2, 28: 0.4, 27: 0.15, 22: 2.2, 25: 2.5, 17: 4.0, 21: 4.0, 14: 0.6, 18: 1.5, dps: 4.0 } },
  'druid/feralcat':      { classId: 11, armor: [2],          weapons: [4, 6, 8],          ranged: [6],          weights: { 0: 2.2, 1: 2.0, 14: 1.0, 16: 1.0, 17: 8.0, 18: 7.5, 19: 5.0, 20: 0.6, 21: 7.0, dps: 8.0 } },
  'druid/restoration':   { classId: 11, armor: [1, 2],       weapons: [2, 4, 5, 8],       ranged: [6],          weights: { 4: 1.0, 3: 0.8, 13: 0.7, 31: 1.4, 18: 4.0, 19: 4.0, 2: 0.1 } },
  'hunter/dps':          { classId: 3,  armor: [2, 3],       weapons: [1, 2, 3, 6, 8, 9], ranged: [1, 2, 3],    weights: { 1: 2.4, 15: 1.0, 14: 0.8, 17: 9.0, 18: 8.0, 19: 5.5, 20: 0.5, 3: 0.4, 31: 0.4, dps: 9.0 } },
  'mage/dps':            { classId: 8,  armor: [1],          weapons: [2, 5, 8, 9],       ranged: [5],          weights: { 5: 1.0, 7: 0.7, 8: 0.7, 6: 0.5, 3: 0.9, 17: 10, 18: 8.5, 19: 7.0, 12: 0.4, 13: 0.2 } },
  'paladin/holy':        { classId: 2,  armor: [1, 2, 3, 4], weapons: [1, 4, 5, 7, 8, 9], ranged: [7],          weights: { 4: 1.0, 3: 0.9, 31: 1.3, 18: 5.5, 19: 4.5, 13: 0.3, 2: 0.1 } },
  'paladin/protection':  { classId: 2,  armor: [4],          weapons: [1, 4, 7, 9],       ranged: [7],          weights: { 2: 2.2, 0: 1.3, 1: 1.0, 22: 2.5, 25: 2.5, 26: 2.5, 23: 2.0, 24: 1.2, 27: 0.1, 28: 0.3, 5: 0.8, 9: 0.8, 17: 5.0, 21: 5.0, dps: 6.0 } },
  'paladin/retribution': { classId: 2,  armor: [2, 3, 4],    weapons: [1, 4, 6, 9],       ranged: [7],          weights: { 0: 2.2, 1: 1.7, 14: 1.0, 5: 0.7, 9: 0.7, 17: 8.0, 18: 7.5, 19: 5.5, 21: 6.5, 20: 0.4, dps: 12.0 } },
  'priest/dps':          { classId: 5,  armor: [1],          weapons: [2, 4, 5, 8],       ranged: [5],          weights: { 5: 1.0, 11: 0.95, 3: 0.8, 13: 0.4, 17: 10, 18: 6.5, 19: 6.5, 31: 0.5, 12: 0.3 } },
  'priest/healer':       { classId: 5,  armor: [1],          weapons: [2, 4, 5, 8],       ranged: [5],          weights: { 4: 1.0, 3: 0.8, 13: 0.75, 31: 1.3, 18: 4.5, 19: 4.5, 2: 0.1 } },
  'rogue/dps':           { classId: 4,  armor: [2],          weapons: [2, 3, 4, 9],       ranged: [1, 2, 3, 4], weights: { 1: 2.2, 0: 1.1, 14: 1.0, 17: 8.5, 18: 7.5, 19: 6.0, 21: 8.0, 20: 0.5, dps: 11.0 } },
  'shaman/elemental':    { classId: 7,  armor: [1, 2, 3],    weapons: [1, 2, 3, 4, 5, 7, 8], ranged: [8],       weights: { 5: 1.0, 10: 0.85, 7: 0.4, 3: 0.9, 17: 10, 18: 8.5, 19: 7.0, 31: 0.4, 12: 0.4 } },
  'shaman/enhancement':  { classId: 7,  armor: [2, 3],       weapons: [1, 2, 3, 4, 8],    ranged: [8],          weights: { 0: 2.0, 1: 1.8, 14: 1.0, 5: 0.6, 17: 8.0, 18: 7.5, 19: 6.0, 21: 6.5, 3: 0.4, dps: 11.0 } },
  'shaman/restoration':  { classId: 7,  armor: [1, 2, 3],    weapons: [1, 2, 4, 5, 7, 8], ranged: [8],          weights: { 4: 1.0, 3: 0.85, 31: 1.4, 18: 4.5, 19: 5.0, 13: 0.4, 2: 0.1 } },
  'warlock/dps':         { classId: 9,  armor: [1],          weapons: [2, 5, 8, 9],       ranged: [5],          weights: { 5: 1.0, 11: 0.85, 7: 0.7, 3: 0.8, 17: 10, 18: 8.0, 19: 6.5, 12: 0.4, 2: 0.2 } },
  'warrior/dps':         { classId: 1,  armor: [2, 3, 4],    weapons: [1, 2, 3, 4, 6, 8, 9], ranged: [1, 2, 3, 4], weights: { 0: 2.2, 1: 1.7, 14: 1.0, 17: 8.5, 18: 7.5, 19: 6.0, 21: 7.5, 20: 0.45, dps: 12.5 } },
  'warrior/protection':  { classId: 1,  armor: [4],          weapons: [1, 2, 4, 7, 9],    ranged: [1, 2, 3, 4], weights: { 2: 2.4, 0: 1.3, 1: 1.2, 22: 2.6, 25: 2.5, 26: 2.5, 23: 2.2, 24: 1.4, 27: 0.12, 28: 0.35, 17: 5.0, 21: 5.5, 14: 0.5, dps: 5.0 } },
};

const STAT_NAME_TO_ID = {
  StatStrength: '0', StatAgility: '1', StatStamina: '2', StatIntellect: '3',
  StatHealingPower: '4', StatSpellDamage: '5', StatArcaneDamage: '6', StatFireDamage: '7',
  StatFrostDamage: '8', StatHolyDamage: '9', StatNatureDamage: '10', StatShadowDamage: '11',
  StatSpellPiercing: '12', StatSpirit: '13', StatAttackPower: '14', StatRangedAttackPower: '15',
  StatFeralAttackPower: '16', StatHitRating: '17', StatCritRating: '18', StatHasteRating: '19',
  StatArmorPenetration: '20', StatExpertiseRating: '21', StatDefenseRating: '22', StatBlockRating: '23',
  StatBlockValue: '24', StatDodgeRating: '25', StatParryRating: '26', StatArmor: '27',
  StatBonusArmor: '28', StatHealth: '29', StatMana: '30', StatMP5: '31',
  StatPhysicalDamage: '37', StatArmorNoMods: '38', StatHP5: '39',
};

const PSEUDO_STAT_NAME_TO_KEY = {
  PseudoStatMainHandDps: 'mhDps',
  PseudoStatOffHandDps: 'ohDps',
  PseudoStatRangedDps: 'rangedDps',
};

const SPEC_EP_META = {
  'druid/balance':       { unit: 'DPS', dpsPerEp: 0.90 },
  'druid/feralbear':     { unit: 'EP',  dpsPerEp: 1.00 },
  'druid/feralcat':      { unit: 'DPS', dpsPerEp: 1.00 },
  'druid/restoration':   { unit: 'HPS', dpsPerEp: 0.45 },
  'hunter/dps':          { unit: 'DPS', dpsPerEp: 1.25 },
  'mage/dps':            { unit: 'DPS', dpsPerEp: 0.90 },
  'paladin/holy':        { unit: 'HPS', dpsPerEp: 0.45 },
  'paladin/protection':  { unit: 'EP',  dpsPerEp: 1.00 },
  'paladin/retribution': { unit: 'DPS', dpsPerEp: 0.28 },
  'priest/dps':          { unit: 'DPS', dpsPerEp: 0.90 },
  'priest/healer':       { unit: 'HPS', dpsPerEp: 0.45 },
  'rogue/dps':           { unit: 'DPS', dpsPerEp: 0.28 },
  'shaman/elemental':    { unit: 'DPS', dpsPerEp: 0.90 },
  'shaman/enhancement':  { unit: 'DPS', dpsPerEp: 0.28 },
  'shaman/restoration':  { unit: 'HPS', dpsPerEp: 0.45 },
  'warlock/dps':         { unit: 'DPS', dpsPerEp: 0.90 },
  'warrior/dps':         { unit: 'DPS', dpsPerEp: 0.28 },
  'warrior/protection':  { unit: 'EP',  dpsPerEp: 1.00 },
};

const FALLBACK_EP_WEIGHTS = {
  'mage/dps': [
    { name: 'Fire',   stats: { 5: 1.0, 7: 1.0, 17: 1.35, 18: 0.90, 19: 1.05, 3: 0.30, 12: 0.50 }, pseudo: {} },
    { name: 'Frost',  stats: { 5: 1.0, 8: 1.0, 17: 1.35, 18: 0.80, 19: 1.10, 3: 0.30, 12: 0.50 }, pseudo: {} },
    { name: 'Arcane', stats: { 5: 1.0, 6: 1.0, 17: 1.30, 18: 0.85, 19: 1.15, 3: 0.45, 31: 0.25 }, pseudo: {} },
  ],
  'warlock/dps': [
    { name: 'Shadow / Affliction', stats: { 5: 1.0, 11: 0.95, 17: 1.35, 18: 0.85, 19: 1.05, 3: 0.25, 12: 0.50 }, pseudo: {} },
    { name: 'Destruction (Fire)',  stats: { 5: 1.0, 7: 0.95,  17: 1.35, 18: 0.95, 19: 1.00, 3: 0.25, 12: 0.50 }, pseudo: {} },
  ],
  'paladin/protection': [
    { name: 'Balanced Tank', stats: { 2: 1.15, 22: 0.65, 25: 0.60, 26: 0.60, 23: 0.55, 24: 0.45, 27: 0.15, 28: 0.15, 5: 0.85, 9: 0.70, 0: 0.45, 17: 0.50, 21: 0.60 }, pseudo: { mhDps: 2.20 } },
  ],
  'shaman/restoration': [
    { name: 'Raid Healing', stats: { 4: 1.0, 31: 1.60, 3: 0.55, 18: 0.65, 19: 0.65, 13: 0.25 }, pseudo: {} },
  ],
  'druid/restoration': [
    { name: 'Raid Healing', stats: { 4: 1.0, 31: 1.40, 13: 0.80, 3: 0.45, 19: 0.55, 18: 0.45 }, pseudo: {} },
  ],
  'paladin/holy': [
    { name: 'Raid Healing', stats: { 4: 1.0, 18: 0.85, 3: 0.75, 31: 1.40, 19: 0.55, 13: 0.15 }, pseudo: {} },
  ],
};

const SIXTYSIM_BUILD_MAP = {
  'druid/balance':       [{ build: 'balance', label: 'SixtySim P1 - Balance' }],
  'druid/feralbear':     [{ build: 'feral_bear_balanced', label: 'SixtySim P1 - Bear (Balanced)' }, { build: 'feral_bear_mitigation', label: 'SixtySim P1 - Bear (Mitigation)' }, { build: 'feral_bear', label: 'SixtySim P1 - Bear (Threat)' }],
  'druid/feralcat':      [{ build: 'feral', label: 'SixtySim P1 - Feral Cat' }],
  'druid/restoration':   [{ build: 'resto_druid', label: 'SixtySim P1 - Resto (Single-Target)' }, { build: 'resto_druid_party', label: 'SixtySim P1 - Resto (Party)' }],
  'hunter/dps':          [{ build: 'survival_weave', label: 'SixtySim P1 - SV Weave' }, { build: 'survival_melee', label: 'SixtySim P1 - SV Melee' }, { build: 'marksmanship', label: 'SixtySim P1 - MM' }, { build: 'beast_mastery', label: 'SixtySim P1 - BM' }],
  'mage/dps':            [{ build: 'arcane', label: 'SixtySim P1 - Arcane' }, { build: 'fire', label: 'SixtySim P1 - Fire' }, { build: 'frost', label: 'SixtySim P1 - Frost' }, { build: 'frostfire', label: 'SixtySim P1 - Frostfire' }],
  'paladin/holy':        [{ build: 'holy', label: 'SixtySim P1 - Holy (Single-Target)' }, { build: 'holy_party', label: 'SixtySim P1 - Holy (Party)' }],
  'paladin/protection':  [{ build: 'prot_paladin_balanced', label: 'SixtySim P1 - Prot (Balanced)' }, { build: 'prot_paladin', label: 'SixtySim P1 - Prot (Threat)' }, { build: 'prot_paladin_mitigation', label: 'SixtySim P1 - Prot (Mitigation)' }],
  'paladin/retribution': [{ build: 'retribution', label: 'SixtySim P1 - Retribution' }],
  'priest/dps':          [{ build: 'shadow', label: 'SixtySim P1 - Shadow' }],
  'priest/healer':       [{ build: 'priest_healer', label: 'SixtySim P1 - Holy (Single-Target)' }, { build: 'disc_priest', label: 'SixtySim P1 - Discipline (Single-Target)' }],
  'rogue/dps':           [{ build: 'subtlety', label: 'SixtySim P1 - Subtlety' }, { build: 'combat_swords', label: 'SixtySim P1 - Combat' }, { build: 'mutilate', label: 'SixtySim P1 - Assassination' }],
  'shaman/elemental':    [{ build: 'elemental', label: 'SixtySim P1 - Elemental' }],
  'shaman/enhancement':  [{ build: 'enhancement', label: 'SixtySim P1 - Enhancement' }],
  'shaman/restoration':  [{ build: 'resto_shaman', label: 'SixtySim P1 - Resto (Single-Target)' }, { build: 'resto_shaman_party', label: 'SixtySim P1 - Resto (Party)' }],
  'warlock/dps':         [{ build: 'affliction', label: 'SixtySim P1 - Affliction' }, { build: 'destruction_succubus', label: 'SixtySim P1 - Destruction' }, { build: 'demonology', label: 'SixtySim P1 - Demonology' }],
  'warrior/dps':         [{ build: 'fury', label: 'SixtySim P1 - Fury' }, { build: 'fury_2h', label: 'SixtySim P1 - Fury 2H' }, { build: 'arms', label: 'SixtySim P1 - Arms' }],
  'warrior/protection':  [{ build: 'prot_warrior_balanced', label: 'SixtySim P1 - Prot (Balanced)' }, { build: 'prot_warrior_mitigation', label: 'SixtySim P1 - Prot (Mitigation)' }, { build: 'prot_warrior', label: 'SixtySim P1 - Prot (Threat)' }],
};
const AP_NORMALIZED_SPECS = new Set(['warrior/dps', 'paladin/retribution', 'rogue/dps', 'shaman/enhancement']);

let sixtySimWeightsCache = null;
async function loadSixtySimWeights() {
  if (sixtySimWeightsCache) return sixtySimWeightsCache;
  const byBuild = new Map();
  try {
    const docSw = await fetchJson('https://sixtysim.com/data/sims/stat-weights.json');
    for (const r of docSw.rows || []) {
      if (r.gear_set === 'Phase 1' && r.fight === 'bench3' && r.faction === 'horde' && r.weight !== null && r.weight !== undefined) {
        if (!byBuild.has(r.build)) byBuild.set(r.build, []);
        byBuild.get(r.build).push(r);
      }
    }
    console.log(`      Loaded SixtySim Horde P1 stat weights for ${byBuild.size} builds.`);
  } catch (err) {
    console.warn(`Could not fetch SixtySim stat-weights.json: ${err.message}`);
  }
  sixtySimWeightsCache = byBuild;
  return byBuild;
}

async function buildSixtySimEpProfiles(sid) {
  const cfgs = SIXTYSIM_BUILD_MAP[sid];
  if (!cfgs) return [];
  const byBuild = await loadSixtySimWeights();
  if (!byBuild.size) return [];
  const epMeta = SPEC_EP_META[sid] || { unit: 'DPS', dpsPerEp: 0.50 };
  const out = [];
  for (const cfg of cfgs) {
    const rows = byBuild.get(cfg.build);
    if (!rows?.length) continue;
    const stats = {};
    const pseudo = {};
    let pctHit = null; let pctCrit = null; let pctHaste = null;
    for (const r of rows) {
      const stName = String(r.stat || '');
      const wVal = Number(r.weight);
      if (!wVal) continue;
      const perStr = String(r.per || 'point');
      if (STAT_NAME_TO_ID[stName] !== undefined) {
        const idKey = STAT_NAME_TO_ID[stName];
        let scaled = wVal;
        if (perStr === '1 %') {
          if (idKey === '17' || idKey === '19') scaled = wVal / 10.0;
          else if (idKey === '18') scaled = wVal / 14.0;
        }
        stats[idKey] = Math.round(scaled * 1000) / 1000;
      } else if (PSEUDO_STAT_NAME_TO_KEY[stName]) {
        pseudo[PSEUDO_STAT_NAME_TO_KEY[stName]] = Math.round(wVal * 1000) / 1000;
      } else if (/HitPercent$/.test(stName)) {
        const c = Math.round((wVal / 10.0) * 1000) / 1000;
        if (pctHit === null || c > pctHit) pctHit = c;
      } else if (/CritPercent$/.test(stName)) {
        const c = Math.round((wVal / 14.0) * 1000) / 1000;
        if (pctCrit === null || c > pctCrit) pctCrit = c;
      } else if (/HastePercent$/.test(stName)) {
        const c = Math.round((wVal / 10.0) * 1000) / 1000;
        if (pctHaste === null || c > pctHaste) pctHaste = c;
      }
    }
    if (stats['17'] === undefined && pctHit !== null) stats['17'] = pctHit;
    if (stats['18'] === undefined && pctCrit !== null) stats['18'] = pctCrit;
    if (stats['19'] === undefined && pctHaste !== null) stats['19'] = pctHaste;

    if (AP_NORMALIZED_SPECS.has(sid) && stats['14'] > 0 && Math.abs(stats['14'] - 1.0) > 0.05) {
      const apBase = stats['14'];
      for (const k of Object.keys(stats)) stats[k] = Math.round((stats[k] / apBase) * 1000) / 1000;
      for (const k of Object.keys(pseudo)) pseudo[k] = Math.round((pseudo[k] / apBase) * 1000) / 1000;
    }
    if (Object.keys(stats).length || Object.keys(pseudo).length) {
      out.push({
        name: cfg.label,
        unit: epMeta.unit,
        dpsPerEp: epMeta.dpsPerEp,
        source: 'sixtysim',
        stats,
        pseudo,
      });
    }
  }
  return out;
}

async function fetchText(url) {
  const hdrs = { ...HEADERS };
  if (url.startsWith('https://api.github.com/') && process.env.GITHUB_TOKEN) {
    hdrs.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }
  const res = await fetch(url, { headers: hdrs });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function fetchJson(url) {
  return JSON.parse(await fetchText(url));
}

function toSlug(name) {
  if (!name) return '';
  return String(name)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function toTitleLabel(raw) {
  const clean = raw
    .replace(/\.(gear|build)\.(siml|json)$/i, '')
    .replace(/\.(siml|json)$/i, '')
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
  const map = {
    prebis: 'Pre-BiS', preraid: 'Pre-Raid', p1: 'Phase 1', bis: 'BiS',
    '2h': '2H', bm: 'BM', mm: 'MM', sv: 'SV', sm: 'SM',
    aff: 'Affliction', destro: 'Destro', demo: 'Demo',
  };
  return clean
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => map[w.toLowerCase()] || (w[0].toUpperCase() + w.slice(1)))
    .join(' ');
}

function computeTalentSplit(talentsString) {
  if (!talentsString || !String(talentsString).trim()) return '';
  const parts = String(talentsString).split('-');
  const totals = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (parts[i]) {
      let sum = 0;
      for (const ch of parts[i]) {
        if (ch >= '0' && ch <= '9') sum += Number(ch);
      }
      totals[i] = sum;
    }
  }
  return totals.join('/');
}

const TALENT_MATCH_IGNORE = new Set([
  'pre', 'preraid', 'prebis', 'raid', 'bis', 'p1', 'phase', '1',
  'cheap', 'budget', 'default', 'guild', 'starter', 'item', 'swap',
]);
const TALENT_MATCH_ALIASES = {
  turret: ['mm', 'marksmanship', 'turret'],
  weave: ['sv', 'survival', 'weave'],
  melee: ['melee', 'sv'],
  backstab: ['bs', 'backstab'],
  mutilate: ['muti', 'mutilate', 'asn'],
  slow: ['ss', 'sinister', 'combat'],
  main: ['ss', 'combat'],
  subtlety: ['sub', 'death', 'mark', 'hemo'],
  demo: ['demo', 'demonology'],
  aff: ['aff', 'affliction'],
  sm: ['sm', 'ruin'],
  ruin: ['ruin'],
};

function selectTalentForPreset(label, gearVar, gearVarToTalent, talentsList) {
  if (talentsList?.length) {
    const lTokens = (label.toLowerCase().match(/[a-z0-9]+/g) || []).filter((t) => !TALENT_MATCH_IGNORE.has(t));
    const expanded = new Set();
    for (const tk of lTokens) {
      expanded.add(tk);
      if (TALENT_MATCH_ALIASES[tk]) TALENT_MATCH_ALIASES[tk].forEach((al) => expanded.add(al));
    }

    let bestScore = -1;
    let bestTalent = '';
    for (const entry of talentsList) {
      const eTokens = entry.name.toLowerCase().match(/[a-z0-9]+/g) || [];
      const matched = eTokens.reduce((acc, et) => acc + (expanded.has(et) ? 1 : 0), 0);
      if (matched > 0) {
        let sc = matched * 4 - (eTokens.length - matched);
        if (entry.name.toLowerCase() === label.toLowerCase()) sc += 20;
        if (sc > bestScore) { bestScore = sc; bestTalent = entry.talents; }
      }
    }
    if (bestTalent) return bestTalent;
  }
  if (gearVar && gearVarToTalent.has(gearVar)) return gearVarToTalent.get(gearVar);
  return talentsList?.[0]?.talents || '';
}

function getItemIlvl(item) {
  return Number(item?.scalingOptions?.['0']?.ilvl || 0);
}

function getItemStatsSummary(item) {
  const parts = [];
  const s0 = item?.scalingOptions?.['0'];
  if (s0?.unroundedDps > 0) parts.push(`${Number(s0.unroundedDps).toFixed(1)} DPS`);
  if (s0?.stats) {
    for (const [k, v] of Object.entries(s0.stats)) {
      if (v && STAT_LABELS[k]) parts.push(`+${v} ${STAT_LABELS[k]}`);
    }
  }
  if (item?.itemEffects?.[0]?.buffName) {
    const bn = String(item.itemEffects[0].buffName).replace(/\s*\(\d+\)$/, '');
    if (bn) parts.push(`Effect: ${bn}`);
  }
  return parts.slice(0, 6).join(' | ');
}

async function main() {
  console.log('[1/5] Fetching commit & tree from github.com/wowsims/forever...');
  const [commitInfo, treeInfo] = await Promise.all([
    fetchJson('https://api.github.com/repos/wowsims/forever/commits/master'),
    fetchJson('https://api.github.com/repos/wowsims/forever/git/trees/master?recursive=1'),
  ]);

  const commitSha = commitInfo.sha;
  const commitDate = commitInfo.commit.committer.date;
  const commitMsg = String(commitInfo.commit.message).split('\n')[0];
  const commitUrl = commitInfo.html_url;

  console.log('[2/5] Downloading db.json & consumables_auto_gen.ts...');
  const [db, consumablesTsRaw] = await Promise.all([
    fetchJson(`${RAW_BASE}assets/database/db.json`),
    fetchText(`${RAW_BASE}ui/features/settings/model/consumables_auto_gen.ts`),
  ]);

  const consumableConstToId = new Map();
  for (const m of consumablesTsRaw.matchAll(/export const (\w+)\s*=\s*\{\s*id:\s*(\d+)\s*\}/g)) {
    consumableConstToId.set(m[1], Number(m[2]));
  }

  const zonesById = new Map((db.zones || []).map((z) => [Number(z.id), z.name]));
  const npcsById = new Map((db.npcs || []).map((n) => [Number(n.id), n]));
  const factionsById = new Map((db.factions || []).map((f) => [Number(f.id), f.name]));
  const randomSuffixesById = new Map();
  const randomSuffixesBySlug = new Map();
  for (const rs of db.randomSuffixes || []) {
    randomSuffixesById.set(Number(rs.id), rs);
    const slug = toSlug(rs.name);
    if (slug && !randomSuffixesBySlug.has(slug)) randomSuffixesBySlug.set(slug, rs);
  }

  const spellIconsById = new Map();
  for (const si of db.spellIcons || []) {
    if (si.icon) spellIconsById.set(Number(si.id), si.icon);
  }

  const itemIconsById = new Map();
  const itemIconsByName = new Map();
  for (const ii of db.itemIcons || []) {
    if (ii.icon) {
      itemIconsById.set(Number(ii.id), ii.icon);
      const iname = String(ii.name || '').toLowerCase();
      if (iname && !itemIconsByName.has(iname)) itemIconsByName.set(iname, ii.icon);
    }
  }

  const itemsById = new Map();
  const itemsBySlug = new Map();
  const itemsByName = new Map();
  const itemsByType = new Map();
  for (const item of db.items || []) {
    const id = Number(item.id);
    itemsById.set(id, item);
    if (item.type > 0) {
      if (!itemsByType.has(item.type)) itemsByType.set(item.type, []);
      itemsByType.get(item.type).push(item);
    }
    if (item.icon && !itemIconsById.has(id)) itemIconsById.set(id, item.icon);
    const slug = toSlug(item.name);
    if (slug) {
      if (!itemsBySlug.has(slug)) itemsBySlug.set(slug, []);
      itemsBySlug.get(slug).push(item);
    }
    const lower = String(item.name || '').toLowerCase();
    if (lower && !itemsByName.has(lower)) itemsByName.set(lower, item);
  }

  const enchantsByEffectId = new Map();
  const enchantsBySlug = new Map();
  const enchantsByName = new Map();
  for (const enc of db.enchants || []) {
    const eid = Number(enc.effectId);
    enchantsByEffectId.set(eid, enc);
    const slug = toSlug(enc.name);
    for (const c of [slug, slug.replace(/^enchant_/, '')]) {
      if (c) {
        if (!enchantsBySlug.has(c)) enchantsBySlug.set(c, []);
        enchantsBySlug.get(c).push(enc);
      }
    }
    const lower = String(enc.name || '').toLowerCase();
    if (lower && !enchantsByName.has(lower)) enchantsByName.set(lower, enc);
  }

  const consumablesById = new Map();
  const consumablesBySlug = new Map();
  const consumablesByName = new Map();
  for (const c of db.consumables || []) {
    consumablesById.set(Number(c.id), c);
    const slug = toSlug(c.name);
    if (slug && !consumablesBySlug.has(slug)) consumablesBySlug.set(slug, c);
    const lower = String(c.name || '').toLowerCase();
    if (lower && !consumablesByName.has(lower)) consumablesByName.set(lower, c);
  }
  for (const item of db.items || []) {
    const slug = toSlug(item.name);
    if (slug && !consumablesBySlug.has(slug)) consumablesBySlug.set(slug, item);
  }

  function isAllianceOnlyItem(item) {
    if (!item) return false;
    if (Number(item.factionRestriction || 0) === 1) return true;
    let hasAlliSrc = false; let hasHordeSrc = false; let hasNeutralSrc = false; let isPvp = false;
    for (const s of item.sources || []) {
      if (s.quest) {
        const f = Number(s.quest.faction || 0);
        if (f === 1) hasAlliSrc = true; else if (f === 2) hasHordeSrc = true; else hasNeutralSrc = true;
      } else if (s.soldBy) {
        const f = Number(s.soldBy.faction || 0);
        if (f === 1) hasAlliSrc = true; else if (f === 2) hasHordeSrc = true; else hasNeutralSrc = true;
      } else if (s.rep) {
        const f = Number(s.rep.factionId || 0);
        if (f === 1) hasAlliSrc = true; else if (f === 2) hasHordeSrc = true; else hasNeutralSrc = true;
      } else if (s.pvp) {
        isPvp = true;
      } else if (s.drop || s.crafted) {
        hasNeutralSrc = true;
      }
    }
    if (hasAlliSrc && !hasHordeSrc && !hasNeutralSrc) return true;
    const nm = String(item.name || '');
    if (/^(Premier\s+)?(Grand Marshal|Field Marshal|Marshal|Lieutenant Commander|Knight-Captain|Knight-Lieutenant|Knight-Champion|Sergeant Major|Master Sergeant|Highlander|Stormpike|Silverwing|Sentinel)'?s\b|\bInsignia of the Alliance\b/i.test(nm)) {
      return true;
    }
    if (isPvp && /^(Premier\s+)?(Knight|Corporal|Private|Caretaker|Protector)'?s\b/i.test(nm)) {
      return true;
    }
    return false;
  }

  function isHordeTaggedItem(item) {
    if (!item) return false;
    if (Number(item.factionRestriction || 0) === 2) return true;
    let hasAlliSrc = false; let hasHordeSrc = false; let isPvp = false;
    for (const s of item.sources || []) {
      if (s.quest) {
        const f = Number(s.quest.faction || 0);
        if (f === 1) hasAlliSrc = true; else if (f === 2) hasHordeSrc = true;
      } else if (s.soldBy) {
        const f = Number(s.soldBy.faction || 0);
        if (f === 1) hasAlliSrc = true; else if (f === 2) hasHordeSrc = true;
      } else if (s.rep) {
        const f = Number(s.rep.factionId || 0);
        if (f === 1) hasAlliSrc = true; else if (f === 2) hasHordeSrc = true;
      } else if (s.pvp) {
        isPvp = true;
      }
    }
    if (hasHordeSrc && !hasAlliSrc) return true;
    const nm = String(item.name || '');
    if (isPvp && (/^(Premier\s+)?(High Warlord|Warlord|General|Lieutenant General|Champion|Centurion|Legionnaire|Blood Guard|Stone Guard|First Sergeant|Senior Sergeant|Sergeant|Grunt|Scout|Defiler|Outrider|Frostwolf|Battle Healer)'?s\b|\bInsignia of the Horde\b/i.test(nm))) {
      return true;
    }
    return false;
  }

  function getItemMirrorSig(item) {
    const sc0 = item?.scalingOptions?.['0'];
    if (!sc0?.stats || !Object.keys(sc0.stats).length) return '';
    const parts = Object.keys(sc0.stats).sort((a, b) => Number(a) - Number(b)).map((k) => `${k}=${sc0.stats[k]}`);
    return `${item.type || 0}|${item.armorType || 0}|${item.weaponType || 0}|${sc0.ilvl || 0}|${parts.join(',')}`;
  }

  const hordeBySig = new Map();
  for (const item of db.items || []) {
    if (isHordeTaggedItem(item)) {
      const sig = getItemMirrorSig(item);
      if (sig && !hordeBySig.has(sig)) hordeBySig.set(sig, item);
    }
  }
  const allianceToHordeMirror = new Map();
  for (const item of db.items || []) {
    if (isAllianceOnlyItem(item)) {
      const sig = getItemMirrorSig(item);
      if (sig && hordeBySig.has(sig)) allianceToHordeMirror.set(Number(item.id), hordeBySig.get(sig));
    }
  }
  const HORDE_MIRROR_OVERRIDES = { 12548: 12544 }; // Magni's Will -> Thrall's Resolve
  for (const [ak, hk] of Object.entries(HORDE_MIRROR_OVERRIDES)) {
    if (itemsById.has(hk) && !allianceToHordeMirror.has(Number(ak))) {
      allianceToHordeMirror.set(Number(ak), itemsById.get(hk));
    }
  }
  console.log(`      Mapped ${allianceToHordeMirror.size} Alliance->Horde item mirrors.`);

  function resolveItemSource(item) {
    if (!item?.sources?.length) {
      return { sourceType: 'Other', zoneName: 'World / Unknown', bossName: '', sourceText: 'World / Unknown' };
    }
    let best = null;
    let bestScore = -1;
    for (const src of item.sources) {
      let cand = null;
      let score = 0;
      if (src.drop) {
        const d = src.drop;
        const zName = zonesById.get(Number(d.zoneId)) || '';
        const npcName = npcsById.get(Number(d.npcId))?.name || d.otherName || '';
        const isRaid = RAID_ZONE_NAMES.has(zName);
        score = isRaid ? 100 : zName ? 80 : 40;
        const sType = isRaid ? 'Raid' : zName ? 'Dungeon' : 'World Drop';
        const txt = zName && npcName ? `${zName} - ${npcName}` : (zName || npcName || 'World Drop');
        cand = { sourceType: sType, zoneName: zName || 'World Drop', bossName: npcName, sourceText: txt };
      } else if (src.quest) {
        const qName = src.quest.name || 'Quest';
        const zName = zonesById.get(Number(src.quest.zoneId)) || 'Quest';
        const qf = Number(src.quest.faction || 0);
        score = 70 + (qf === 2 ? 5 : qf === 1 ? -5 : 0);
        cand = { sourceType: 'Quest', zoneName: zName, bossName: qName, sourceText: `Quest: ${qName} (${zName})` };
      } else if (src.rep) {
        const fName = factionsById.get(Number(src.rep.factionId)) || 'Reputation';
        const rf = Number(src.rep.factionId || 0);
        score = 65 + (rf === 2 ? 5 : rf === 1 ? -5 : 0);
        cand = { sourceType: 'Reputation', zoneName: fName, bossName: 'Quartermaster', sourceText: `Rep: ${fName}` };
      } else if (src.crafted) {
        const prof = PROFESSION_MAP[Number(src.crafted.profession)] || 'Crafted';
        score = 60;
        cand = { sourceType: 'Crafted', zoneName: `Crafted (${prof})`, bossName: prof, sourceText: `Crafted - ${prof}` };
      } else if (src.soldBy) {
        const npc = src.soldBy.npcName || 'Vendor';
        const zName = zonesById.get(Number(src.soldBy.zoneId)) || 'Vendor';
        const vf = Number(src.soldBy.faction || 0);
        score = 50 + (vf === 2 ? 5 : vf === 1 ? -5 : 0);
        cand = { sourceType: 'Vendor', zoneName: zName, bossName: npc, sourceText: `Vendor: ${npc} (${zName})` };
      }
      if (cand && score > bestScore) { best = cand; bestScore = score; }
    }
    return best || { sourceType: 'Other', zoneName: 'World / Special', bossName: '', sourceText: 'World / Special' };
  }

  function formatResolvedItem(item, suffix = null, origin = 'wowsims') {
    if (!item) return null;
    const src = resolveItemSource(item);
    return {
      id: Number(item.id),
      name: suffix ? `${item.name} ${suffix.name}` : item.name,
      icon: item.icon || 'inv_misc_questionmark',
      quality: Number(item.quality ?? 1),
      ilvl: getItemIlvl(item),
      phase: Number(item.phase ?? 1),
      ...src,
      statsSummary: getItemStatsSummary(item),
      origin,
    };
  }

  function formatResolvedEnchant(enc, origin = 'wowsims') {
    if (!enc) return null;
    return {
      effectId: Number(enc.effectId),
      name: enc.name,
      icon: enc.icon || 'spell_holy_greaterheal',
      spellId: Number(enc.spellId || 0),
      origin,
    };
  }

  function formatResolvedConsumable(con, origin = 'wowsims') {
    if (!con) return null;
    const cid = Number(con.id);
    const cname = String(con.name || '').toLowerCase();
    const icon = con.icon || itemIconsById.get(cid) || itemsById.get(cid)?.icon || itemIconsByName.get(cname) || 'inv_potion_51';
    return {
      id: cid,
      name: con.name,
      icon,
      origin,
    };
  }

  const ITEM_SLUG_ALIASES = {
    horn_of_veho: 275736,               // Horn of Ve'han renamed in db.json while feralbear bear.gear.siml kept old slug
    brilliant_watchers_signet: 275982,  // Renamed to Warden's Signet of Brilliance in db.json
  };

  const SPEC_CONSUMABLE_FALLBACKS = {
    'rogue/dps': { flask: 274274 },          // Flask of Natural Aggression
    'warrior/dps': { flask: 274274 },        // Flask of Natural Aggression
    'warrior/protection': { flask: 13510 },  // Flask of the Titans
  };

  const unresolvedItems = new Set();
  const unresolvedEnchants = new Set();

  function resolveItemSlug(slug) {
    let s = String(slug || '').trim().toLowerCase();
    if (!s) return null;
    if (ITEM_SLUG_ALIASES[s] && itemsById.has(ITEM_SLUG_ALIASES[s])) {
      return itemsById.get(ITEM_SLUG_ALIASES[s]);
    }
    let targetIlvl = null;
    const ilvlMatch = s.match(/^(.+)_ilvl(\d+)$/);
    if (ilvlMatch) {
      s = ilvlMatch[1]; targetIlvl = Number(ilvlMatch[2]);
      if (ITEM_SLUG_ALIASES[s] && itemsById.has(ITEM_SLUG_ALIASES[s])) {
        return itemsById.get(ITEM_SLUG_ALIASES[s]);
      }
    }
    const idMatch = s.match(/^(.+)_(\d{3,6})$/);
    if (idMatch && itemsById.has(Number(idMatch[2]))) return itemsById.get(Number(idMatch[2]));
    if (/^\d+$/.test(s) && itemsById.has(Number(s))) return itemsById.get(Number(s));
    const list = itemsBySlug.get(s);
    if (list?.length) {
      if (targetIlvl) {
        const hit = list.find((c) => getItemIlvl(c) === targetIlvl);
        if (hit) return hit;
      }
      return [...list].sort((a, b) => getItemIlvl(b) - getItemIlvl(a))[0];
    }
    unresolvedItems.add(slug);
    return null;
  }

  function resolveEnchantSlug(slug) {
    let s = String(slug || '').trim().toLowerCase();
    if (!s) return null;
    const idMatch = s.match(/^(.+)_(\d{3,6})$/);
    if (idMatch) {
      const eid = Number(idMatch[2]);
      if (enchantsByEffectId.has(eid)) return enchantsByEffectId.get(eid);
      s = idMatch[1];
    }
    if (/^\d+$/.test(s) && enchantsByEffectId.has(Number(s))) return enchantsByEffectId.get(Number(s));
    for (const candidate of [s, s.replace(/^enchant_/, '')]) {
      const list = enchantsBySlug.get(candidate);
      if (list?.length) return list[0];
    }
    unresolvedEnchants.add(slug);
    return null;
  }

  function resolveConsumableSlug(slug) {
    const s = String(slug || '').trim().toLowerCase();
    if (!s || s === 'none') return null;
    if (/^\d+$/.test(s)) return consumablesById.get(Number(s)) || itemsById.get(Number(s)) || null;
    return consumablesBySlug.get(s) || itemsBySlug.get(s)?.[0] || null;
  }

  function parseSimlDocument(text) {
    const res = { talents: '', uses: [], gearLines: [], consumables: {} };
    let section = '';
    let pendingKey = '';
    let pendingBuf = '';

    const flushConsume = () => {
      if (!pendingKey) return;
      const normKey = pendingKey === 'mh_weapon_imbue'
        ? 'mh_class_imbue'
        : pendingKey === 'oh_weapon_imbue'
          ? 'oh_class_imbue'
          : pendingKey;
      const bufText = pendingBuf;
      pendingKey = '';
      pendingBuf = '';

      if (normKey === 'potions' || normKey === 'conjured_items') return;

      const seenIds = new Set();
      const list = [];
      for (const v of bufText.split(/\s*,\s*/)) {
        const vt = v.trim();
        if (!vt) continue;
        const fmt = formatResolvedConsumable(resolveConsumableSlug(vt), 'wowsims');
        if (fmt && !seenIds.has(Number(fmt.id))) {
          seenIds.add(Number(fmt.id));
          list.push(fmt);
        }
      }
      if (list.length) res.consumables[normKey] = (normKey === 'elixir' || normKey === 'extra') ? list : list[0];
    };

    for (const rawLine of text.split(/\r?\n/)) {
      const clean = rawLine.replace(/\/\/.*$/, '');
      const trimmed = clean.trim();
      if (!trimmed) continue;
      const tMatch = trimmed.match(/^talents\s+"([^"]+)"/);
      if (tMatch) { flushConsume(); res.talents = tMatch[1]; continue; }
      const uMatch = trimmed.match(/^use\s+"([^"]+)"/);
      if (uMatch) { flushConsume(); res.uses.push(uMatch[1]); continue; }
      const sMatch = trimmed.match(/^([a-zA-Z0-9_]+):$/);
      if (sMatch) { flushConsume(); section = sMatch[1].toLowerCase(); continue; }
      if (!/^\s/.test(rawLine) && /^(siml|spec|talents|use)\b/.test(trimmed)) { flushConsume(); section = ''; continue; }
      const firstTok = trimmed.split(/\s+/)[0].toLowerCase();
      if (!/^\s/.test(rawLine) && SLOT_NAMES.includes(firstTok)) { flushConsume(); res.gearLines.push(trimmed); continue; }
      if (section === 'gear') res.gearLines.push(trimmed);
      else if (section === 'consumables') {
        if (pendingKey && /^(flask|food|elixir|extra|conjured|conjured_items|potions|resource_pot|offensive_pot|defensive_pot|mh_imbue|oh_imbue|mh_weapon_imbue|oh_weapon_imbue|swap_mh_imbue|explosive)\s+/.test(trimmed)) {
          flushConsume();
        }
        if (pendingKey) {
          pendingBuf = `${pendingBuf} ${trimmed}`;
        } else {
          const kv = trimmed.match(/^([a-z_]+)\s+(.+)$/);
          if (kv) {
            pendingKey = kv[1].toLowerCase();
            pendingBuf = kv[2].trim();
          }
        }
        if (pendingKey && !pendingBuf.trimEnd().endsWith(',')) {
          flushConsume();
        }
      }
    }
    flushConsume();
    return res;
  }

  function parseSimlGearLines(lines) {
    const slots = {};
    for (const line of lines) {
      const clean = line.replace(/\/\/.*$/, '').trim();
      if (!clean) continue;
      const tokens = clean.split(/\s+/);
      if (tokens.length < 2) continue;
      const slot = tokens[0].toLowerCase();
      if (!SLOT_NAMES.includes(slot)) continue;
      const [itemExpr, enchantExpr = ''] = tokens.slice(1).join(' ').split(/\s*\+\s*/, 2);
      const [itemSlug, sufSlug] = itemExpr.trim().split(/\s+/);
      let suffix = null;
      if (sufSlug) {
        const sLow = sufSlug.toLowerCase();
        const sm = sLow.match(/^(.+)_(\d+)$/);
        suffix = (sm && randomSuffixesById.get(Number(sm[2]))) || randomSuffixesBySlug.get(sLow) || null;
      }
      let itemObj = resolveItemSlug(itemSlug);
      const encObj = enchantExpr ? resolveEnchantSlug(enchantExpr.trim()) : null;
      if (itemObj) {
        let slotNote = '';
        let needsHordeSwap = false;
        if (isAllianceOnlyItem(itemObj)) {
          const iid = Number(itemObj.id);
          if (allianceToHordeMirror.has(iid)) itemObj = allianceToHordeMirror.get(iid);
          else {
            needsHordeSwap = true;
            slotNote = `Horde BiS swap (WoWSims listed Alliance-only ${itemObj.name})`;
          }
        }
        slots[slot] = {
          item: formatResolvedItem(itemObj, suffix, 'wowsims'),
          enchant: encObj ? formatResolvedEnchant(encObj, 'wowsims') : null,
          alts: [], note: slotNote, lootPrio: '',
          ...(needsHordeSwap ? { needsHordeSwap: true } : {}),
        };
      }
    }
    return slots;
  }

  function parseJsonGear(gearObj) {
    const slots = {};
    const arr = gearObj?.items || [];
    for (let i = 0; i < Math.min(arr.length, SLOT_NAMES.length); i++) {
      const entry = arr[i];
      const id = Number(entry?.id || 0);
      if (!id || !itemsById.has(id)) continue;
      let itemObj = itemsById.get(id);
      const suffix = entry.randomSuffix ? randomSuffixesById.get(Number(entry.randomSuffix)) || null : null;
      const encObj = entry.enchant ? enchantsByEffectId.get(Number(entry.enchant)) || null : null;
      let slotNote = '';
      let needsHordeSwap = false;
      if (isAllianceOnlyItem(itemObj)) {
        if (allianceToHordeMirror.has(id)) itemObj = allianceToHordeMirror.get(id);
        else {
          needsHordeSwap = true;
          slotNote = `Horde BiS swap (WoWSims listed Alliance-only ${itemObj.name})`;
        }
      }
      slots[SLOT_NAMES[i]] = {
        item: formatResolvedItem(itemObj, suffix, 'wowsims'),
        enchant: encObj ? formatResolvedEnchant(encObj, 'wowsims') : null,
        alts: [], note: slotNote, lootPrio: '',
        ...(needsHordeSwap ? { needsHordeSwap: true } : {}),
      };
    }
    return slots;
  }

  function parsePresetsTsConsumables(tsText) {
    const cons = {};
    const m = tsText.match(/(?:export\s+)?const\s+BiSConsumables\s*=\s*ConsumesSpec\.create\(\s*\{([\s\S]*?)\}\s*\)/)
      || tsText.match(/ConsumesSpec\.create\(\s*\{([\s\S]*?)\}\s*\)/);
    if (!m) return cons;
    const body = m[1];
    const singleMap = {
      flaskId: 'flask', foodId: 'food', conjuredId: 'conjured', explosiveId: 'explosive',
      mhImbueId: 'mh_imbue', mhWeaponImbueId: 'mh_class_imbue', ohImbueId: 'oh_imbue',
      ohWeaponImbueId: 'oh_class_imbue', swapMhImbueId: 'swap_mh_imbue',
      resourcePotId: 'resource_pot', offensivePotId: 'offensive_pot', defensivePotId: 'defensive_pot',
    };
    for (const [prop, key] of Object.entries(singleMap)) {
      const pm = body.match(new RegExp(`${prop}\\s*:\\s*Consumables\\.(\\w+)\\.id`));
      if (pm && consumableConstToId.has(pm[1])) {
        const cid = consumableConstToId.get(pm[1]);
        const cObj = consumablesById.get(cid) || itemsById.get(cid);
        if (cObj) cons[key] = formatResolvedConsumable(cObj, 'wowsims');
      }
    }
    for (const [arrProp, key] of [['elixirIds', 'elixir'], ['extraIds', 'extra']]) {
      const am = body.match(new RegExp(`${arrProp}\\s*:\\s*\\[([\\s\\S]*?)\\]`));
      if (am) {
        const arr = [];
        for (const cm of am[1].matchAll(/Consumables\.(\w+)\.id/g)) {
          if (consumableConstToId.has(cm[1])) {
            const cid = consumableConstToId.get(cm[1]);
            const cObj = consumablesById.get(cid) || itemsById.get(cid);
            if (cObj) arr.push(formatResolvedConsumable(cObj, 'wowsims'));
          }
        }
        if (arr.length) cons[key] = arr;
      }
    }
    return cons;
  }

  function classifyPhase(label, slots) {
    const l = label.toLowerCase();
    if (/pre[-_ ]?(raid|bis)|budget|cheap/.test(l)) return /budget|cheap/.test(l) ? 'Pre-Raid (Budget)' : 'Pre-Raid';
    if (/\bp1\b|phase\s*1|\bphase1\b|\braid\b/.test(l)) return 'Phase 1';
    let raidCount = 0; let epic65Count = 0;
    for (const s of Object.values(slots || {})) {
      if (s.item) {
        if (s.item.sourceType === 'Raid') raidCount++;
        if (Number(s.item.quality || 0) >= 4 && Number(s.item.ilvl || 0) >= 65) epic65Count++;
      }
    }
    if (raidCount > 0) return 'Phase 1';
    if (/\bbis\b/.test(l) && epic65Count >= 4) return 'Phase 1';
    return 'Pre-Raid';
  }

  function extractBalancedSpan(text, openIdx, openCh, closeCh) {
    if (openIdx < 0 || openIdx >= text.length || text[openIdx] !== openCh) return null;
    let depth = 0;
    for (let i = openIdx; i < text.length; i++) {
      if (text[i] === openCh) depth++;
      else if (text[i] === closeCh) {
        depth--;
        if (depth === 0) return { body: text.slice(openIdx + 1, i), endIdx: i };
      }
    }
    return null;
  }

  function parseStatsFromMapBlock(exprText) {
    const stats = {};
    const pseudo = {};
    const fm = exprText.match(/Stats\.fromMap\s*\(/);
    if (!fm) return { stats, pseudo };
    const outer = extractBalancedSpan(exprText, fm.index + fm[0].length - 1, '(', ')');
    if (!outer) return { stats, pseudo };
    const inner = outer.body;
    const b1 = inner.indexOf('{');
    if (b1 >= 0) {
      const span1 = extractBalancedSpan(inner, b1, '{', '}');
      if (span1) {
        for (const sm of span1.body.matchAll(/\[Stat\.(\w+)\]\s*:\s*(-?\d+(?:\.\d+)?)/g)) {
          const id = STAT_NAME_TO_ID[sm[1]];
          if (id !== undefined) stats[id] = Math.round(Number(sm[2]) * 1000) / 1000;
        }
        const b2 = inner.indexOf('{', span1.endIdx + 1);
        if (b2 >= 0) {
          const span2 = extractBalancedSpan(inner, b2, '{', '}');
          if (span2) {
            for (const pm of span2.body.matchAll(/\[PseudoStat\.(\w+)\]\s*:\s*(-?\d+(?:\.\d+)?)/g)) {
              const key = PSEUDO_STAT_NAME_TO_KEY[pm[1]];
              if (key) pseudo[key] = Math.round(Number(pm[2]) * 1000) / 1000;
            }
          }
        }
      }
    }
    return { stats, pseudo };
  }

  let feralEpCache = null;
  async function getFeralEpVars() {
    if (feralEpCache) return feralEpCache;
    const vars = {};
    try {
      const ftxt = await fetchText(`${RAW_BASE}ui/specs/druid/feral_ep.ts`);
      for (const vm of ftxt.matchAll(/(?:export\s+)?const\s+(CatEp|BearEp)\s*=/g)) {
        vars[vm[1]] = parseStatsFromMapBlock(ftxt.slice(vm.index + vm[0].length));
      }
      if (vars.CatEp && vars.BearEp) {
        const hyStats = {};
        for (const [k, v] of Object.entries(vars.CatEp.stats)) hyStats[k] = Math.round(v * 0.5 * 1000) / 1000;
        for (const [k, v] of Object.entries(vars.BearEp.stats)) hyStats[k] = Math.round(((hyStats[k] || 0) + v * 0.5) * 1000) / 1000;
        const hyPseudo = {};
        for (const [k, v] of Object.entries(vars.CatEp.pseudo)) hyPseudo[k] = Math.round(v * 0.5 * 1000) / 1000;
        for (const [k, v] of Object.entries(vars.BearEp.pseudo)) hyPseudo[k] = Math.round(((hyPseudo[k] || 0) + v * 0.5) * 1000) / 1000;
        vars.HybridEp = { stats: hyStats, pseudo: hyPseudo };
      }
    } catch {}
    feralEpCache = vars;
    return vars;
  }

  async function parsePresetsTsEpWeights(tsText, sid) {
    const epList = [];
    const epVarToName = new Map();
    const epMeta = SPEC_EP_META[sid] || { unit: 'DPS', dpsPerEp: 0.50 };
    const varAliases = {};
    if (sid.startsWith('druid/feral')) {
      Object.assign(varAliases, await getFeralEpVars());
      for (const am of tsText.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*(CatEp|BearEp|HybridEp)\s*;/g)) {
        if (varAliases[am[2]]) varAliases[am[1]] = varAliases[am[2]];
      }
    }

    const seenEpNames = new Set();
    for (const em of tsText.matchAll(/(?:(?:export\s+)?const\s+(\w+)\s*=\s*)?(?:PresetUtils\.)?makePresetEpWeights\s*\(/g)) {
      const vName = em[1];
      const openIdx = em.index + em[0].length - 1;
      const span = extractBalancedSpan(tsText, openIdx, '(', ')');
      if (!span) continue;
      const nm = span.body.trim().match(/^['"]([^'"]+)['"]\s*,\s*([\s\S]+)$/);
      if (!nm) continue;
      const epName = nm[1].trim();
      const expr = nm[2].trim();
      let parsed = null;
      if (expr.includes('Stats.fromMap')) parsed = parseStatsFromMapBlock(expr);
      else {
        const rm = expr.match(/^(\w+)/);
        if (rm && varAliases[rm[1]]) parsed = varAliases[rm[1]];
      }
      if (!parsed) continue;
      if (!Object.keys(parsed.stats).length && !Object.keys(parsed.pseudo).length) continue;
      if (vName) epVarToName.set(vName, epName);
      if (seenEpNames.has(epName)) continue;
      seenEpNames.add(epName);
      epList.push({
        name: epName,
        unit: epMeta.unit,
        dpsPerEp: epMeta.dpsPerEp,
        source: 'wowsims',
        stats: parsed.stats,
        pseudo: parsed.pseudo,
      });
    }

    if (!epList.length && FALLBACK_EP_WEIGHTS[sid]) {
      for (const fb of FALLBACK_EP_WEIGHTS[sid]) {
        epList.push({
          name: fb.name,
          unit: epMeta.unit,
          dpsPerEp: epMeta.dpsPerEp,
          source: 'calibrated',
          stats: { ...fb.stats },
          pseudo: { ...fb.pseudo },
        });
      }
    }
    return { list: epList, varToName: epVarToName };
  }

  function matchEpPresetName(presetName, epList) {
    if (!epList?.length) return '';
    const pLow = String(presetName || '').toLowerCase();
    let bestName = epList[0].name;
    let bestScore = -1;
    for (const ep of epList) {
      const eLow = ep.name.toLowerCase();
      if (eLow === pLow) return ep.name;
      let score = 0;
      for (const tok of eLow.split(/[^a-z0-9]+/)) {
        if (tok.length >= 2 && pLow.includes(tok)) score += 10;
      }
      if ((/\bhc\b|holy/.test(pLow)) && eLow.includes('holy')) score += 8;
      if (pLow.includes('disc') && eLow.includes('disc')) score += 8;
      if (pLow.includes('aff') && /affliction|shadow/.test(eLow)) score += 8;
      if (pLow.includes('destro') && /fire|destro/.test(eLow)) score += 8;
      if (pLow.includes('demo') && /shadow|fire/.test(eLow)) score += 4;
      if (/combat|sinister|\bss\b|venom|sword/.test(pLow) && eLow.includes('sinister')) score += 8;
      if (/backstab|\bbs\b|dagger/.test(pLow) && eLow.includes('dagger')) score += 8;
      if (/muti|asn/.test(pLow) && eLow.includes('assassination')) score += 8;
      if (/sub|hemo/.test(pLow) && eLow.includes('subtlety')) score += 8;
      if (score > bestScore) { bestScore = score; bestName = ep.name; }
    }
    return bestName;
  }

  console.log('[3/5] Discovering specs and fetching presets...');
  const specPaths = new Map();
  for (const node of treeInfo.tree || []) {
    if (node.type !== 'blob') continue;
    const m = node.path.match(/^ui\/specs\/([^/]+\/[^/]+)\/(.+)$/);
    if (m) {
      if (!specPaths.has(m[1])) specPaths.set(m[1], []);
      specPaths.get(m[1]).push(node.path);
    }
  }

  const specsOut = [];
  let totalPresets = 0;
  let totalGearItems = 0;

  for (const sid of [...specPaths.keys()].sort()) {
    const files = specPaths.get(sid);
    if (sid.endsWith('/shared')) continue;
    if (!files.includes(`ui/specs/${sid}/spec.ts`) && !files.includes(`ui/specs/${sid}/presets.ts`)) continue;
    const meta = SPEC_CATALOG[sid] || {
      classKey: sid.split('/')[0],
      className: toTitleLabel(sid.split('/')[0]),
      specName: toTitleLabel(sid.split('/')[1]),
      role: 'DPS',
    };
    const presetsTsRaw = files.includes(`ui/specs/${sid}/presets.ts`)
      ? await fetchText(`${RAW_BASE}ui/specs/${sid}/presets.ts`)
      : '';
    const presetsTs = presetsTsRaw.replace(/^[ \t]*\/\/.*$/gm, '');

    const defaultConsumes = parsePresetsTsConsumables(presetsTs);
    let defaultsParsed = null;
    if (files.includes(`ui/specs/${sid}/defaults.siml`)) {
      defaultsParsed = parseSimlDocument(await fetchText(`${RAW_BASE}ui/specs/${sid}/defaults.siml`));
      for (const u of defaultsParsed.uses) {
        const up = `ui/specs/${sid}/${u}`;
        if (files.includes(up)) {
          const sub = parseSimlDocument(await fetchText(`${RAW_BASE}${up}`));
          if (!defaultsParsed.talents && sub.talents) defaultsParsed.talents = sub.talents;
          if (!defaultsParsed.gearLines.length && sub.gearLines.length) defaultsParsed.gearLines = sub.gearLines;
          if (!Object.keys(defaultsParsed.consumables).length && Object.keys(sub.consumables).length) defaultsParsed.consumables = sub.consumables;
        }
      }
      Object.assign(defaultConsumes, defaultsParsed.consumables);
    }
    if (SPEC_CONSUMABLE_FALLBACKS[sid]) {
      for (const [fk, cid] of Object.entries(SPEC_CONSUMABLE_FALLBACKS[sid])) {
        if (!defaultConsumes[fk]) {
          const cObj = consumablesById.get(Number(cid)) || itemsById.get(Number(cid));
          if (cObj) defaultConsumes[fk] = formatResolvedConsumable(cObj, 'wowsims');
        }
      }
    }

    const gearLabelMap = new Map();
    const gearVarMap = new Map();
    for (const gm of presetsTs.matchAll(/import\s+(\w+)\s+from\s+['"]\.\/(gear_sets\/[^'"]+)['"]/g)) {
      const lm = presetsTs.match(new RegExp(`(?:export\\s+)?const\\s+(\\w+)\\s*=\\s*PresetUtils\\.makePresetGear\\(\\s*['"]([^'"]+)['"]\\s*,\\s*${gm[1]}(?:\\s*,\\s*\\{[^}]*group\\s*:\\s*['"]([^'"]+)['"])?`));
      if (lm) {
        gearVarMap.set(`ui/specs/${sid}/${gm[2]}`, lm[1]);
        gearLabelMap.set(`ui/specs/${sid}/${gm[2]}`, lm[3] ? `${lm[3]} - ${lm[2]}` : lm[2]);
      }
    }

    const talentsList = [];
    const talentVarToString = new Map();
    const talentNameByString = new Map();
    const seenTalentStrings = new Set();
    const addTalentEntry = (tName, tStr) => {
      if (!tStr || seenTalentStrings.has(tStr)) return;
      seenTalentStrings.add(tStr);
      talentNameByString.set(tStr, tName);
      talentsList.push({ name: tName, talents: tStr, split: computeTalentSplit(tStr) });
    };

    for (const tm of presetsTs.matchAll(/(?:(?:export\s+)?const\s+(\w+)\s*=\s*(?:PresetUtils\.)?)?makePresetTalents\(\s*['"]([^'"]+)['"]\s*,\s*SavedTalents\.create\(\s*\{\s*talentsString\s*:\s*['"]([^'"]+)['"]/g)) {
      if (tm[1]) talentVarToString.set(tm[1], tm[3]);
      addTalentEntry(tm[2], tm[3]);
    }
    for (const tm of presetsTs.matchAll(/(?:(?:export\s+)?const\s+(\w+)\s*=\s*(?:PresetUtils\.)?)?makePresetTalents\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]\s*\)/g)) {
      if (tm[1] && tm[3]) talentVarToString.set(tm[1], tm[3]);
      addTalentEntry(tm[2], tm[3]);
    }
    for (const tm of presetsTs.matchAll(/(?:(?:export\s+)?const\s+(\w+)\s*=\s*(?:PresetUtils\.)?)?makePresetTalents\(\s*['"]([^'"]+)['"]\s*,\s*Defaults\.talents\s*\)/g)) {
      const tStr = defaultsParsed?.talents || '';
      if (tm[1] && tStr) talentVarToString.set(tm[1], tStr);
      addTalentEntry(tm[2], tStr);
    }
    for (const tm of presetsTs.matchAll(/const\s+(\w+)\s*=\s*\{\s*name\s*:\s*['"]([^'"]+)['"]\s*,\s*data\s*:\s*SavedTalents\.create\(\s*\{\s*talentsString\s*:\s*['"]([^'"]+)['"]/g)) {
      if (tm[1]) talentVarToString.set(tm[1], tm[3]);
      addTalentEntry(tm[2], tm[3]);
    }

    const buildVarToData = new Map();
    for (const im of presetsTs.matchAll(/import\s+(\w+)\s+from\s+['"]\.\/(builds\/[^'"]+)['"]/g)) {
      const bPath = `ui/specs/${sid}/${im[2]}`;
      if (bPath.endsWith('.siml') && files.includes(bPath)) {
        const bp = parseSimlDocument(await fetchText(`${RAW_BASE}${bPath}`));
        if (bp.talents) buildVarToData.set(im[1], { talents: bp.talents, path: bPath });
      } else if (bPath.endsWith('.build.json') && files.includes(bPath)) {
        const bj = await fetchJson(`${RAW_BASE}${bPath}`);
        const ts = bj?.player?.talentsString || '';
        if (ts) buildVarToData.set(im[1], { talents: ts, path: bPath, json: bj });
      }
    }
    for (const tm of presetsTs.matchAll(/(?:export\s+)?const\s+(\w+)\s*=\s*talentsOf\(\s*['"]([^'"]+)['"]\s*,\s*(\w+)\s*\)/g)) {
      const bd = buildVarToData.get(tm[3]);
      if (bd) {
        talentVarToString.set(tm[1], bd.talents);
        addTalentEntry(tm[2], bd.talents);
      }
    }

    const gearVarToTalent = new Map();
    const officialBuilds = [];
    const epParsed = await parsePresetsTsEpWeights(presetsTs, sid);
    const epVarToName = epParsed.varToName;
    const buildNameToEp = new Map();
    const gearVarToEp = new Map();

    for (const bm of presetsTs.matchAll(/makePresetBuild\(\s*['"]([^'"]+)['"]\s*,\s*\{([\s\S]*?)\}\s*\)/g)) {
      const bName = bm[1];
      const grpM = bm[2].match(/\bgroup\s*:\s*['"]([^'"]+)['"]/);
      const gm2 = bm[2].match(/\bgear\s*:\s*(\w+)/);
      const tm2 = bm[2].match(/\btalents\s*:\s*(\w+)/);
      const em2 = bm[2].match(/\bepWeights\s*:\s*(\w+)/);
      const gVar = gm2?.[1] || '';
      const eVar = em2?.[1] || '';
      const epName = eVar ? (epVarToName.get(eVar) || '') : '';
      if (epName) {
        buildNameToEp.set(bName, epName);
        if (gVar && !gearVarToEp.has(gVar)) gearVarToEp.set(gVar, epName);
      }
      const tStr = tm2?.[1] ? (talentVarToString.get(tm2[1]) || '') : '';
      if (gVar && tStr && !gearVarToTalent.has(gVar)) gearVarToTalent.set(gVar, tStr);
      officialBuilds.push({ name: bName, group: grpM?.[1] || '', gearVar: gVar, epName, talents: tStr, talentName: talentNameByString.get(tStr) || bName });
    }
    for (const bm of presetsTs.matchAll(/\bbuild\(\s*['"]([^'"]+)['"]\s*,\s*(\w+)(?:\s*,\s*(?:\{[^}]*\bgear\s*:\s*(\w+)[^}]*\}|(\w+)))?\s*\)/g)) {
      const bName = bm[1];
      const bd = buildVarToData.get(bm[2]);
      const gVar = bm[3] || bm[4] || '';
      if (bd) {
        addTalentEntry(bName, bd.talents);
        if (gVar && !gearVarToTalent.has(gVar)) gearVarToTalent.set(gVar, bd.talents);
        officialBuilds.push({ name: bName, group: '', gearVar: gVar, talents: bd.talents, talentName: talentNameByString.get(bd.talents) || bName });
      }
    }
    for (const bm of presetsTs.matchAll(/makePresetBuildFromJSON\(\s*['"]([^'"]+)['"]\s*,\s*[^,]+,\s*(\w+)(?:\s*,\s*\{[^}]*\bgear\s*:\s*(\w+)[^}]*\})?/g)) {
      const bd = buildVarToData.get(bm[2]);
      if (bd?.talents) addTalentEntry(bm[1].replace(/\s+Testing$/, ''), bd.talents);
    }

    for (const f of [...files].sort()) {
      const sm = f.match(/\/builds\/([^/]+)\.siml$/);
      const bm = f.match(/\/builds\/([^/]+)\.build\.json$/);
      if (sm) {
        const bp = parseSimlDocument(await fetchText(`${RAW_BASE}${f}`));
        addTalentEntry(toTitleLabel(sm[1]), bp.talents);
      } else if (bm) {
        const bj = await fetchJson(`${RAW_BASE}${f}`);
        addTalentEntry(toTitleLabel(bm[1]).replace(/\s+Testing$/, ''), bj?.player?.talentsString || '');
      }
    }

    if (defaultsParsed?.talents) {
      addTalentEntry('Default', defaultsParsed.talents);
    }

    const presetsList = [];
    let gearFiles = files.filter((f) => /\/gear_sets\/.*\.(gear\.siml|gear\.json)$/.test(f) && !/_item_swap\./.test(f)).sort();
    if (gearVarMap.size > 0) {
      const refGear = gearFiles.filter((f) => gearVarMap.has(f));
      if (refGear.length > 0) gearFiles = refGear;
    }
    const labelCounts = new Map();
    for (const gf of gearFiles) {
      const l = gearLabelMap.get(gf) || toTitleLabel(path.basename(gf));
      labelCounts.set(l, (labelCounts.get(l) || 0) + 1);
    }
    const resolvedGearSets = [];
    const gearSlotsByVar = new Map();
    for (const gf of gearFiles) {
      const raw = await fetchText(`${RAW_BASE}${gf}`);
      const slots = gf.endsWith('.gear.siml')
        ? parseSimlGearLines(parseSimlDocument(raw).gearLines)
        : parseJsonGear(JSON.parse(raw));
      if (Object.keys(slots).length >= 4) {
        const fileName = path.basename(gf);
        const mapped = gearLabelMap.get(gf);
        let fallbackLabel = toTitleLabel(fileName);
        const bisM = fileName.match(/^bis_(.+)\.gear\.(json|siml)$/i);
        const preM = fileName.match(/^prebis_(.+)\.gear\.(json|siml)$/i);
        if (bisM) fallbackLabel = `Phase 1 ${toTitleLabel(bisM[1])}`;
        else if (preM) fallbackLabel = `Pre-BiS ${toTitleLabel(preM[1])}`;
        const label = (mapped && labelCounts.get(mapped) === 1) ? mapped : fallbackLabel;
        const gVar = gearVarMap.get(gf) || '';
        if (gVar) gearSlotsByVar.set(gVar, slots);
        resolvedGearSets.push({ path: gf, label, gVar, slots });
      }
    }

    const distinctPlaystyleBuilds = officialBuilds.filter((ob) => (
      ob.gearVar && gearSlotsByVar.has(ob.gearVar) && !/^(Pre-?BiS|Pre-?Raid|BiS|Default)$/i.test(ob.name)
    ));
    const coveredGearVars = new Set();
    const seenPresetNames = new Set();

    if (distinctPlaystyleBuilds.length >= 2) {
      for (const ob of distinctPlaystyleBuilds) {
        if (seenPresetNames.has(ob.name)) continue;
        seenPresetNames.add(ob.name);
        coveredGearVars.add(ob.gearVar);
        const clonedSlots = { ...gearSlotsByVar.get(ob.gearVar) };
        const pTal = ob.talents || talentsList[0]?.talents || '';
        const pTalName = talentNameByString.get(pTal) || ob.talentName;
        totalPresets++;
        totalGearItems += Object.keys(clonedSlots).length;
        const matchedEp = ob.epName || buildNameToEp.get(ob.name) || gearVarToEp.get(ob.gearVar) || matchEpPresetName(ob.name, epParsed.list);
        presetsList.push({
          id: toSlug(`${sid}_${ob.name}`),
          name: ob.name,
          phase: classifyPhase(ob.name, clonedSlots),
          talents: pTal,
          talentName: pTalName,
          talentSplit: computeTalentSplit(pTal),
          epPresetName: matchedEp,
          note: '',
          origin: 'wowsims',
          slots: clonedSlots,
          consumables: { ...defaultConsumes },
        });
      }
    }

    for (const gs of resolvedGearSets) {
      if (gs.gVar && coveredGearVars.has(gs.gVar)) continue;
      if (seenPresetNames.has(gs.label)) continue;
      seenPresetNames.add(gs.label);
      const pickedTalent = selectTalentForPreset(gs.label, gs.gVar, gearVarToTalent, talentsList);
      const tName = talentNameByString.get(pickedTalent) || talentsList[0]?.name || '';
      totalPresets++;
      totalGearItems += Object.keys(gs.slots).length;
      const matchedEp = (gs.gVar && gearVarToEp.get(gs.gVar)) || buildNameToEp.get(gs.label) || matchEpPresetName(gs.label, epParsed.list);
      presetsList.push({
        id: toSlug(`${sid}_${gs.label}`),
        name: gs.label,
        phase: classifyPhase(gs.label, gs.slots),
        talents: pickedTalent,
        talentName: tName,
        talentSplit: computeTalentSplit(pickedTalent),
        epPresetName: matchedEp,
        note: '',
        origin: 'wowsims',
        slots: gs.slots,
        consumables: { ...defaultConsumes },
      });
    }

    if (sid === 'priest/healer' && presetsList.length === 1 && talentsList.length >= 2) {
      const baseSlots = presetsList[0].slots;
      presetsList.length = 0;
      totalPresets--;
      totalGearItems -= Object.keys(baseSlots).length;
      for (const pt of talentsList) {
        const pName = `${pt.name} (Pre-Raid)`;
        const clonedSlots = { ...baseSlots };
        totalPresets++;
        totalGearItems += Object.keys(clonedSlots).length;
        presetsList.push({
          id: toSlug(`${sid}_${pName}`),
          name: pName,
          phase: 'Pre-Raid',
          talents: pt.talents,
          talentName: pt.name,
          talentSplit: pt.split,
          epPresetName: matchEpPresetName(pName, epParsed.list),
          note: '',
          origin: 'wowsims',
          slots: clonedSlots,
          consumables: { ...defaultConsumes },
        });
      }
    }

    const hasDefaultNamed = presetsList.some((p) => /^(Default|Phase 1 BiS)/i.test(p.name));
    const usesDefaultsEquip = /DefaultsJson\.player\.equipment/.test(presetsTs);
    if ((!hasDefaultNamed && (usesDefaultsEquip || presetsList.length <= 1)) && defaultsParsed?.gearLines.length) {
      const slots = parseSimlGearLines(defaultsParsed.gearLines);
      if (Object.keys(slots).length) {
        const dm = presetsTs.match(/makePresetGear\(\s*['"]([^'"]+)['"]\s*,\s*DefaultsJson\.player\.equipment/);
        const defPresetName = dm ? dm[1] : 'Default BiS';
        const defTal = defaultsParsed.talents || talentsList[0]?.talents || '';
        const tName = talentNameByString.get(defTal) || '';
        totalPresets++;
        totalGearItems += Object.keys(slots).length;
        presetsList.unshift({
          id: toSlug(`${sid}_${defPresetName}`),
          name: defPresetName,
          phase: classifyPhase(defPresetName, slots),
          talents: defTal,
          talentName: tName,
          talentSplit: computeTalentSplit(defTal),
          epPresetName: matchEpPresetName(defPresetName, epParsed.list),
          note: 'From defaults.siml',
          origin: 'wowsims',
          slots,
          consumables: { ...defaultConsumes },
        });
      }
    }

    const sixtyEp = await buildSixtySimEpProfiles(sid);
    if (sixtyEp.length) {
      const onlyCalibrated = epParsed.list.length > 0 && epParsed.list.every((e) => e.source === 'calibrated');
      epParsed.list = onlyCalibrated ? sixtyEp : [...epParsed.list, ...sixtyEp];
    }

    specsOut.push({
      id: sid,
      ...meta,
      wowsimsUrl: `https://www.wowsims.com/forever/${sid}/`,
      note: '',
      talents: talentsList,
      epWeights: epParsed.list,
      defaultConsumables: defaultConsumes,
      presets: presetsList,
    });
  }

  console.log('[3.5/5] Merging Wowhead Forever Healer BiS guides (data/wowhead-healers.json)...');
  try {
    const whDoc = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, 'data', 'wowhead-healers.json'), 'utf8'));
    for (const [specId, whSpec] of Object.entries(whDoc.specs || {})) {
      const targetSpec = specsOut.find((s) => s.id === specId);
      if (!targetSpec) continue;
      if (whSpec.guideUrl) targetSpec.wowheadGuideUrl = whSpec.guideUrl;
      if (whSpec.enchantsGuideUrl) targetSpec.wowheadEnchantsUrl = whSpec.enchantsGuideUrl;
      if (whSpec.note) targetSpec.note = whSpec.note;

      if (whSpec.consumables) {
        const cMap = { flask: 'flask', food: 'food', resourcePot: 'resource_pot', offensivePot: 'offensive_pot', conjured: 'conjured', mhImbue: 'mh_imbue', ohImbue: 'oh_imbue', explosive: 'explosive' };
        for (const [k, target] of Object.entries(cMap)) {
          if (whSpec.consumables[k] && !targetSpec.defaultConsumables[target]) {
            const cn = String(whSpec.consumables[k]).toLowerCase();
            const hit = consumablesByName.get(cn) || itemsByName.get(cn);
            if (hit) targetSpec.defaultConsumables[target] = formatResolvedConsumable(hit, 'wowhead');
          }
        }
        if (whSpec.consumables.elixirs && !targetSpec.defaultConsumables.elixir) {
          const elArr = whSpec.consumables.elixirs
            .map((en) => consumablesByName.get(String(en).toLowerCase()))
            .filter(Boolean)
            .map((hit) => formatResolvedConsumable(hit, 'wowhead'));
          if (elArr.length) targetSpec.defaultConsumables.elixir = elArr;
        }
      }

      if (whSpec.replaceExistingPresets) {
        for (const oldPr of targetSpec.presets) {
          totalPresets--;
          totalGearItems -= Object.keys(oldPr.slots || {}).length;
        }
        targetSpec.presets.length = 0;
      }

      for (const wp of whSpec.presets || []) {
        const pSlots = {};
        for (const [sk, ws] of Object.entries(wp.slots || {})) {
          let rawItem = itemsById.get(Number(ws.itemId));
          if (!rawItem) continue;
          if (isAllianceOnlyItem(rawItem) && allianceToHordeMirror.has(Number(rawItem.id))) {
            rawItem = allianceToHordeMirror.get(Number(rawItem.id));
          }
          const resolvedItem = formatResolvedItem(rawItem, null, 'wowhead');
          const resolvedEnc = ws.enchantEffectId && enchantsByEffectId.has(Number(ws.enchantEffectId))
            ? formatResolvedEnchant(enchantsByEffectId.get(Number(ws.enchantEffectId)), 'wowhead')
            : null;
          const altsArr = (ws.altIds || [])
            .map((aid) => {
              const rawA = itemsById.get(Number(aid));
              if (!rawA) return null;
              if (isAllianceOnlyItem(rawA)) return allianceToHordeMirror.get(Number(aid)) || null;
              return rawA;
            })
            .filter(Boolean)
            .map((rawAlt) => ({ ...formatResolvedItem(rawAlt, null, 'wowhead'), badge: 'Wowhead Alt' }));
          pSlots[sk] = {
            item: resolvedItem,
            enchant: resolvedEnc,
            alts: altsArr,
            note: ws.note || '',
            lootPrio: '',
          };
        }
        const pTal = wp.talents || '';
        const pName = wp.name;
        targetSpec.presets.push({
          id: toSlug(`${specId}_${pName}`),
          name: pName,
          phase: wp.phase || 'Pre-Raid',
          talents: pTal,
          talentName: wp.talentName || pName,
          talentSplit: computeTalentSplit(pTal),
          note: wp.note || '',
          origin: 'wowhead',
          guideUrl: wp.guideUrl || whSpec.guideUrl || '',
          enchantsGuideUrl: wp.enchantsGuideUrl || whSpec.enchantsGuideUrl || '',
          slots: pSlots,
          consumables: { ...targetSpec.defaultConsumables },
        });
        totalPresets++;
        totalGearItems += Object.keys(pSlots).length;
      }
    }
  } catch { /* optional wowhead-healers */ }

  console.log('[3.55/5] Syncing XnWLK Warlock BiS (github.com/XNWLK/BIS)...');
  try {
    const xnHtml = await fetchText('https://raw.githubusercontent.com/XNWLK/BIS/main/index.html');
    const xnMatch = xnHtml.match(/<script[^>]*id="data"[^>]*>([\s\S]*?)<\/script>/);
    if (xnMatch) {
      const xnDoc = JSON.parse(xnMatch[1]);
      const warlockSpec = specsOut.find((s) => s.id === 'warlock/dps');
      if (warlockSpec && xnDoc) {
        const xnEnchants = xnDoc.enchants || {};
        const xnSlotMap = { mainHand: 'main_hand', offHand: 'off_hand' };
        const addedXn = [];

        const matchXnTalent = (bKey) => {
          const pat = /wrack/i.test(bKey) ? /wrack|aff/i
            : /fire/i.test(bKey) ? /fire/i
            : /demo/i.test(bKey) ? /shadow|demo/i
            : /destro/i;
          const hit = (warlockSpec.talents || []).find((te) => pat.test(te.name));
          return hit?.talents || warlockSpec.talents?.[0]?.talents || '';
        };

        const convertXnGroup = (buildsArr, phaseLabel, hashPrefix) => {
          if (!Array.isArray(buildsArr)) return;
          const sortedB = [...buildsArr].sort((a, b) => Number(b.dps || 0) - Number(a.dps || 0));
          for (const b of sortedB) {
            const bKey = String(b.key || '');
            const bShort = String(b.short || bKey);
            const bName = `${bShort} (${phaseLabel})`;
            const gUrl = `https://xnwlk.github.io/BIS/#${hashPrefix}${bKey.replace(/_/g, '-')}`;
            const isPre = phaseLabel !== 'Phase 1';

            const pSlots = {};
            for (const [rawSk, rawId] of Object.entries(b.slots || {})) {
              const sk = xnSlotMap[rawSk] || rawSk;
              const iid = Number(rawId);
              if (!itemsById.has(iid)) continue;
              let rawIt = itemsById.get(iid);
              let needsSwap = false;
              if (isAllianceOnlyItem(rawIt)) {
                if (allianceToHordeMirror.has(iid)) rawIt = allianceToHordeMirror.get(iid);
                else needsSwap = true;
              }
              const resolvedItem = formatResolvedItem(rawIt, null, 'xnwlk');

              let resolvedEnc = null;
              const eLabel = b.ench?.[rawSk];
              if (eLabel) {
                let eid = Number(xnEnchants[eLabel]?.id || 0);
                if (!eid && eLabel === 'Minor Speed') eid = 911;
                if (eid > 0 && enchantsByEffectId.has(eid)) {
                  resolvedEnc = formatResolvedEnchant(enchantsByEffectId.get(eid), 'xnwlk');
                }
              }

              const altsArr = [];
              const ao = b.alts?.[rawSk];
              if (ao) {
                const candIds = [];
                if (!isPre && ao.up?.id) candIds.push(Number(ao.up.id));
                for (const ae of ao.alts || []) {
                  if (ae?.id) candIds.push(Number(ae.id));
                }
                const seenAltIds = new Set([Number(resolvedItem.id)]);
                for (const aidInt of candIds) {
                  if (altsArr.length >= 2) break;
                  let rawAlt = itemsById.get(aidInt);
                  if (!rawAlt) continue;
                  if (isAllianceOnlyItem(rawAlt)) {
                    rawAlt = allianceToHordeMirror.get(aidInt);
                    if (!rawAlt) continue;
                  }
                  const afmt = formatResolvedItem(rawAlt, null, 'xnwlk');
                  if (isPre && afmt.sourceType === 'Raid') continue;
                  if (seenAltIds.has(Number(afmt.id))) continue;
                  seenAltIds.add(Number(afmt.id));
                  afmt.badge = 'XnWLK Alt';
                  altsArr.push(afmt);
                }
              }

              pSlots[sk] = {
                item: resolvedItem,
                enchant: resolvedEnc,
                alts: altsArr,
                note: '',
                lootPrio: '',
                ...(needsSwap ? { needsHordeSwap: true } : {}),
              };
            }

            const epName = /wrack/i.test(bKey) ? 'SixtySim P1 - Affliction'
              : /demo/i.test(bKey) ? 'SixtySim P1 - Demonology'
              : 'SixtySim P1 - Destruction';

            addedXn.push({
              id: toSlug(`warlock/dps_${bName}`),
              name: bName,
              phase: phaseLabel,
              talents: matchXnTalent(bKey),
              talentName: bShort,
              talentSplit: String(b.spec || ''),
              epPresetName: epName,
              note: `XnWLK Warlock Sim (${b.dps} DPS - ${b.name})`,
              origin: 'xnwlk',
              guideUrl: gUrl,
              enchantsGuideUrl: '',
              slots: pSlots,
              consumables: { ...warlockSpec.defaultConsumables },
            });
          }
        };

        convertXnGroup(xnDoc.p1?.builds, 'Phase 1', 'p1-');
        convertXnGroup(xnDoc.builds, 'Pre-Raid', '');

        if (addedXn.length) {
          for (const oldPr of warlockSpec.presets) {
            totalPresets--;
            totalGearItems -= Object.keys(oldPr.slots || {}).length;
          }
          warlockSpec.presets.length = 0;
          for (const xp of addedXn) {
            warlockSpec.presets.push(xp);
            totalPresets++;
            totalGearItems += Object.keys(xp.slots).length;
          }
          console.log(`      Synced ${addedXn.length} XnWLK Warlock presets (Phase 1 + Pre-Raid).`);
        }
      }
    }
  } catch (err) {
    console.warn(`Could not sync XnWLK Warlock BiS: ${err.message}`);
  }

  console.log('[3.6/5] Merging Phase 1 Raid BiS presets (data/phase1-bis.json)...');
  let sixtySimCredit = '';
  try {
    const p1Doc = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, 'data', 'phase1-bis.json'), 'utf8'));
    if (p1Doc.credit) sixtySimCredit = String(p1Doc.credit);
    for (const [specId, p1Spec] of Object.entries(p1Doc.specs || {})) {
      const targetSpec = specsOut.find((s) => s.id === specId);
      if (!targetSpec) continue;
      if (targetSpec.presets.some((p) => (p.origin === 'wowsims' || p.origin === 'xnwlk') && p.phase === 'Phase 1')) continue;

      const addedP1 = [];
      for (const wp of p1Spec.presets || []) {
        const pOrigin = wp.origin || 'sixtysim';
        const altBadge = pOrigin === 'wowhead' ? 'Wowhead Alt' : 'SixtySim Alt';
        const pSlots = {};
        for (const [sk, ws] of Object.entries(wp.slots || {})) {
          let rawItem = itemsById.get(Number(ws.itemId));
          if (!rawItem) continue;
          let needsSwap = false;
          if (isAllianceOnlyItem(rawItem)) {
            if (allianceToHordeMirror.has(Number(rawItem.id))) rawItem = allianceToHordeMirror.get(Number(rawItem.id));
            else needsSwap = true;
          }
          const resolvedItem = formatResolvedItem(rawItem, null, pOrigin);
          const resolvedEnc = ws.enchantEffectId && enchantsByEffectId.has(Number(ws.enchantEffectId))
            ? formatResolvedEnchant(enchantsByEffectId.get(Number(ws.enchantEffectId)), pOrigin)
            : null;
          const altsArr = (ws.altIds || [])
            .map((aid) => {
              const rawA = itemsById.get(Number(aid));
              if (!rawA) return null;
              if (isAllianceOnlyItem(rawA)) return allianceToHordeMirror.get(Number(aid)) || null;
              return rawA;
            })
            .filter(Boolean)
            .map((rawAlt) => ({ ...formatResolvedItem(rawAlt, null, pOrigin), badge: altBadge }));
          pSlots[sk] = {
            item: resolvedItem,
            enchant: resolvedEnc,
            alts: altsArr,
            note: ws.note || '',
            lootPrio: '',
            ...(needsSwap ? { needsHordeSwap: true } : {}),
          };
        }
        const pTal = wp.talents || '';
        const pName = wp.name;
        addedP1.push({
          id: toSlug(`${specId}_${pName}`),
          name: pName,
          phase: wp.phase || 'Phase 1',
          talents: pTal,
          talentName: wp.talentName || pName,
          talentSplit: wp.talentSplit || computeTalentSplit(pTal),
          epPresetName: wp.epPresetName || '',
          note: wp.note || '',
          origin: pOrigin,
          guideUrl: wp.guideUrl || '',
          enchantsGuideUrl: wp.enchantsGuideUrl || '',
          slots: pSlots,
          consumables: { ...targetSpec.defaultConsumables },
        });
        totalPresets++;
        totalGearItems += Object.keys(pSlots).length;
      }
      targetSpec.presets.unshift(...addedP1);
    }
  } catch { /* optional phase1-bis */ }

  const phaseRank = (ph) => (ph === 'Phase 1' ? 0 : ph === 'Pre-Raid' ? 1 : 2);
  for (const sp of specsOut) {
    if (sp.presets.length > 1) {
      sp.presets.sort((a, b) => phaseRank(a.phase) - phaseRank(b.phase));
    }
  }

  console.log('[4/5] Merging custom guild overrides...');
  let overridesMeta = { guildName: "OrgrimmarBanden's War Room", raidLaunchDate: '2026-12-09', announcement: '' };
  try {
    const ov = JSON.parse(await fs.readFile(path.join(PROJECT_ROOT, 'data', 'overrides.json'), 'utf8'));
    if (ov.meta) overridesMeta = ov.meta;
    for (const [specId, specOv] of Object.entries(ov.specOverrides || {})) {
      const targetSpec = specsOut.find((s) => s.id === specId);
      if (!targetSpec) continue;
      if (specOv.note) targetSpec.note = specOv.note;
      for (const [pName, pOv] of Object.entries(specOv.presets || {})) {
        let preset = targetSpec.presets.find((p) => p.name === pName);
        if (!preset) {
          preset = {
            id: toSlug(`${specId}_${pName}`),
            name: pName,
            phase: pOv.phase || 'Pre-Raid',
            talents: pOv.talents || '',
            talentName: pOv.talentName || pName,
            talentSplit: computeTalentSplit(pOv.talents || ''),
            note: pOv.note || '',
            origin: 'custom',
            slots: {},
            consumables: { ...targetSpec.defaultConsumables },
          };
          targetSpec.presets.push(preset);
          totalPresets++;
        }
        if (pOv.talents) {
          preset.talents = pOv.talents;
          preset.talentSplit = computeTalentSplit(pOv.talents);
        }
        if (pOv.talentName) preset.talentName = pOv.talentName;
        if (pOv.note) preset.note = pOv.note;
        for (const [slotKey, sOv] of Object.entries(pOv.slots || {})) {
          let resolvedItem = null;
          if (sOv.itemId && itemsById.has(Number(sOv.itemId))) {
            resolvedItem = formatResolvedItem(itemsById.get(Number(sOv.itemId)), null, 'custom');
          } else if (sOv.itemName) {
            const hit = itemsByName.get(sOv.itemName.toLowerCase());
            resolvedItem = hit ? formatResolvedItem(hit, null, 'custom') : {
              id: 0, name: sOv.itemName, icon: 'inv_misc_questionmark', quality: 3, ilvl: 0,
              phase: 1, sourceType: 'Custom', zoneName: 'Guild Override', bossName: '', sourceText: 'Guild Override',
              statsSummary: '', origin: 'custom',
            };
          }
          let resolvedEnc = null;
          if (sOv.enchantName) {
            const hit = enchantsByName.get(sOv.enchantName.toLowerCase());
            resolvedEnc = hit ? formatResolvedEnchant(hit, 'custom') : {
              effectId: 0, name: sOv.enchantName, icon: 'spell_holy_greaterheal', spellId: 0, origin: 'custom',
            };
          }
          if (resolvedItem || preset.slots[slotKey]) {
            const cur = preset.slots[slotKey] || { item: null, enchant: null, alts: [], note: '', lootPrio: '' };
            if (resolvedItem) cur.item = resolvedItem;
            if (resolvedEnc) cur.enchant = resolvedEnc;
            if (sOv.note !== undefined) cur.note = sOv.note;
            if (sOv.lootPrio !== undefined) cur.lootPrio = sOv.lootPrio;
            if (Array.isArray(sOv.alts) && sOv.alts.length) {
              cur.alts = sOv.alts.map((ae) => {
                const an = typeof ae === 'string' ? ae : (ae?.itemName || '');
                if (!an) return null;
                const hit = itemsByName.get(an.toLowerCase());
                const fmt = hit ? formatResolvedItem(hit, null, 'custom') : {
                  id: 0, name: an, icon: 'inv_misc_questionmark', quality: 3, ilvl: 0,
                  phase: 1, sourceType: 'Custom', zoneName: 'Guild Override', bossName: '', sourceText: 'Guild Override',
                  statsSummary: '', origin: 'custom',
                };
                fmt.badge = 'Guild Alt';
                return fmt;
              }).filter(Boolean);
            }
            preset.slots[slotKey] = cur;
          }
        }
        if (pOv.consumables) {
          const cMap = {
            flask: 'flask', food: 'food', resourcePot: 'resource_pot', offensivePot: 'offensive_pot',
            conjured: 'conjured', mhImbue: 'mh_imbue', ohImbue: 'oh_imbue', explosive: 'explosive',
          };
          for (const [k, target] of Object.entries(cMap)) {
            if (pOv.consumables[k]) {
              const hit = consumablesByName.get(pOv.consumables[k].toLowerCase());
              preset.consumables[target] = hit ? formatResolvedConsumable(hit, 'custom') : {
                id: 0, name: pOv.consumables[k], icon: 'inv_potion_51', origin: 'custom',
              };
            }
          }
          if (pOv.consumables.elixirs) {
            preset.consumables.elixir = pOv.consumables.elixirs.map((en) => {
              const hit = consumablesByName.get(en.toLowerCase());
              return hit ? formatResolvedConsumable(hit, 'custom') : { id: 0, name: en, icon: 'inv_potion_51', origin: 'custom' };
            });
          }
        }
      }
    }
  } catch { /* optional overrides */ }

  for (const sp of specsOut) {
    const seenT = new Set(sp.talents.map((t) => t.talents));
    for (const pr of sp.presets) {
      if (pr.talents && !seenT.has(pr.talents)) {
        seenT.add(pr.talents);
        sp.talents.push({ name: pr.talentName || pr.name, talents: pr.talents, split: computeTalentSplit(pr.talents) });
      }
    }
  }

  console.log('[4.2/5] Fetching 9-class talent trees from wowsims/forever -> data/talents-data.json...');
  const talentClasses = ['warrior', 'paladin', 'hunter', 'rogue', 'priest', 'shaman', 'mage', 'warlock', 'druid'];
  const talentsByClass = {};
  for (const ck of talentClasses) {
    const rawTrees = await fetchJson(`${RAW_BASE}ui/sim/talents/trees/${ck}.json`);
    let maxRow = 0;
    let maxCol = 0;
    const treesOut = rawTrees.map((tr) => ({
      name: tr.name,
      backgroundUrl: tr.backgroundUrl,
      talents: (tr.talents || []).map((t) => {
        const r = Number(t.location?.rowIdx || 0);
        const c = Number(t.location?.colIdx || 0);
        if (r > maxRow) maxRow = r;
        if (c > maxCol) maxCol = c;
        const sid = Number(t.spellId || 0);
        return {
          fieldName: t.fieldName,
          name: t.fancyName,
          row: r,
          col: c,
          maxPoints: Number(t.maxPoints || 1),
          spellId: sid,
          definitionId: Number(t.definitionId || 0),
          icon: spellIconsById.get(sid) || 'inv_misc_questionmark',
          prereq: t.prereqLocation ? { row: Number(t.prereqLocation.rowIdx), col: Number(t.prereqLocation.colIdx) } : null,
        };
      }),
    }));
    talentsByClass[ck] = { rows: maxRow + 1, cols: maxCol + 1, trees: treesOut };
  }

  console.log('[4.5/5] Computing Phase-aware Ranked Alt #1-#4 recommendations...');
  const pairedSlot = {
    finger1: 'finger2', finger2: 'finger1',
    trinket1: 'trinket2', trinket2: 'trinket1',
    main_hand: 'off_hand', off_hand: 'main_hand',
  };
  const CASTER_SPECS = new Set(['druid/balance', 'mage/dps', 'priest/dps', 'shaman/elemental', 'warlock/dps']);
  const HEALER_SPECS = new Set(['druid/restoration', 'paladin/holy', 'priest/healer', 'shaman/restoration']);
  const TANK_SPECS = new Set(['druid/feralbear', 'paladin/protection', 'warrior/protection']);
  const PHYS_PURE_SPECS = new Set(['rogue/dps', 'warrior/dps', 'hunter/dps', 'druid/feralcat']);
  const PHYS_HYBRID_SPECS = new Set(['paladin/retribution', 'shaman/enhancement']);
  const PREMIER_HWL_RE = /^Premier High Warlord's\b/i;

  const getSpecRoleBucket = (specId) => {
    if (CASTER_SPECS.has(specId)) return 'Caster';
    if (HEALER_SPECS.has(specId)) return 'Healer';
    if (TANK_SPECS.has(specId)) return 'Tank';
    if (specId === 'hunter/dps') return 'Hunter';
    return 'Melee';
  };

  const isRaidSource = (item) => {
    if (!item?.sources?.length) return false;
    let hasRaid = false; let hasNonRaid = false;
    for (const src of item.sources) {
      if (src.drop?.zoneId && RAID_ZONE_NAMES.has(zonesById.get(Number(src.drop.zoneId)))) hasRaid = true;
      else hasNonRaid = true;
    }
    return hasRaid && !hasNonRaid;
  };

  const isRaidOrHighPhase1 = (item) => {
    if (isRaidSource(item)) return true;
    const ph = Number(item?.phase ?? 1);
    const ilvl = getItemIlvl(item);
    const q = Number(item?.quality ?? 0);
    const srcs = item?.sources || [];
    const noSrc = srcs.length === 0;
    const hasPvpOnly = srcs.length > 0 && srcs.every((s) => Boolean(s?.pvp));
    return ph === 1 && ilvl >= 65 && q >= 4 && (noSrc || hasPvpOnly);
  };

  const passesRoleFilter = (cand, specId, slotKey) => {
    const s = cand?.scalingOptions?.['0']?.stats || {};
    const num = (k) => Number(s[k] || 0);
    const sp = num('5') + num('6') + num('7') + num('8') + num('9') + num('10') + num('11');
    const heal = num('4');
    const hasHealOnly = heal > 0 && num('5') < heal * 0.6;
    const hasPhys = num('0') > 0 || num('1') > 0 || num('14') > 0 || num('15') > 0 || num('16') > 0 || num('20') > 0 || num('21') > 0 || num('37') > 0;
    const hasTank = num('22') > 0 || num('23') > 0 || num('24') > 0 || num('25') > 0 || num('26') > 0;

    if (CASTER_SPECS.has(specId)) {
      if ((hasPhys && sp <= 0) || (hasTank && sp <= 0) || hasHealOnly) return false;
      if ((slotKey === 'main_hand' || slotKey === 'off_hand') && sp <= 0 && num('3') <= 0) return false;
    } else if (HEALER_SPECS.has(specId)) {
      if ((hasPhys || hasTank) && heal <= 0) return false;
      if (heal <= 0 && num('31') <= 0 && num('13') <= 0 && num('3') <= 0) return false;
    } else if (PHYS_PURE_SPECS.has(specId)) {
      if ((sp > 0 || heal > 0 || num('31') > 0) && !hasPhys) return false;
      if (hasTank && !hasPhys) return false;
    } else if (PHYS_HYBRID_SPECS.has(specId)) {
      if (hasHealOnly) return false;
      if (hasTank && !hasPhys) return false;
      if ((heal > 0 || num('31') > 0) && !hasPhys && sp <= 0) return false;
    } else if (TANK_SPECS.has(specId)) {
      if (hasHealOnly) return false;
      if (specId !== 'paladin/protection' && (sp > 0 || heal > 0 || num('31') > 0) && !hasPhys && !hasTank) return false;
    }
    return true;
  };

  const scoreItemWithEp = (cand, epObj, slotKey, isCasterOrHealer) => {
    const s0 = cand?.scalingOptions?.['0'];
    let baseScore = 0;
    if (s0?.stats && epObj?.stats) {
      for (const [k, v] of Object.entries(s0.stats)) {
        const w = Number(epObj.stats[String(k)] || 0);
        if (w) baseScore += Number(v) * w;
      }
    }
    if (!isCasterOrHealer && s0?.unroundedDps > 0 && epObj?.pseudo) {
      let pw = 0;
      if (slotKey === 'main_hand') pw = Number(epObj.pseudo.mhDps || 0);
      else if (slotKey === 'off_hand') pw = Number(epObj.pseudo.ohDps || 0);
      else if (slotKey === 'ranged') pw = Number(epObj.pseudo.rangedDps || 0);
      if (pw) baseScore += Number(s0.unroundedDps) * pw;
    }
    const ilvl = getItemIlvl(cand);
    return { baseScore, score: baseScore + ilvl * 0.01 };
  };

  // Pre-build sim-proven trinket pool by role bucket and phase bucket
  const trinketPool = {};
  for (const sp of specsOut) {
    const rb = getSpecRoleBucket(sp.id);
    if (!trinketPool[rb]) trinketPool[rb] = { 'Phase 1': new Map(), 'Pre-Raid': new Map() };
    for (const pr of sp.presets) {
      const pb = pr.phase === 'Phase 1' ? 'Phase 1' : 'Pre-Raid';
      for (const tk of ['trinket1', 'trinket2']) {
        const it = pr.slots?.[tk]?.item;
        if (!it || !it.id) continue;
        const raw = itemsById.get(Number(it.id));
        if (!raw || isAllianceOnlyItem(raw)) continue;
        const key = it.name.toLowerCase();
        const existing = trinketPool[rb][pb].get(key);
        if (existing) {
          existing.count += 1;
        } else {
          trinketPool[rb][pb].set(key, { id: Number(it.id), item: it, raw, count: 1, ilvl: getItemIlvl(raw) });
        }
      }
    }
  }
  const sortedTrinketPool = {};
  for (const [rb, phases] of Object.entries(trinketPool)) {
    sortedTrinketPool[rb] = {};
    for (const [pb, mp] of Object.entries(phases)) {
      sortedTrinketPool[rb][pb] = [...mp.values()].sort((a, b) => (b.count - a.count) || (b.ilvl - a.ilvl));
    }
  }

  for (const sp of specsOut) {
    const elig = SPEC_ELIGIBILITY[sp.id];
    if (!elig) continue;
    const roleBucket = getSpecRoleBucket(sp.id);
    const isCasterOrHealer = CASTER_SPECS.has(sp.id) || HEALER_SPECS.has(sp.id);
    const epList = Array.isArray(sp.epWeights) ? sp.epWeights : [];

    for (const pr of sp.presets) {
      const isPreRaid = pr.phase !== 'Phase 1';
      const phaseBucket = isPreRaid ? 'Pre-Raid' : 'Phase 1';
      const epObj = (pr.epPresetName && epList.find((e) => e.name === pr.epPresetName)) || epList[0] || { stats: elig.weights, pseudo: {} };

      for (const [slotKey, sl] of Object.entries(pr.slots)) {
        if (!sl?.item) continue;
        const bisItem = sl.item;
        const bisRaw = bisItem.id ? itemsById.get(Number(bisItem.id)) : null;
        const bisHand = Number(bisRaw?.handType || 0);
        const bisWepType = Number(bisRaw?.weaponType || 0);
        const bisRangedType = Number(bisRaw?.rangedWeaponType || 0);

        const altsList = [...(sl.alts || [])];
        const seen = new Set([bisItem.name.toLowerCase()]);
        const pSlot = pairedSlot[slotKey];
        if (pSlot && pr.slots[pSlot]?.item) seen.add(pr.slots[pSlot].item.name.toLowerCase());
        altsList.forEach((a) => seen.add(a.name.toLowerCase()));

        const wantAlts = sl.needsHordeSwap ? 5 : 4;
        const bisIsPremierHwl = PREMIER_HWL_RE.test(bisItem.name);
        let premierHwlCount = altsList.filter((a) => PREMIER_HWL_RE.test(a.name)).length;

        const tryPushAlt = (candFmt, badge) => {
          if (altsList.length >= wantAlts) return false;
          if (!candFmt || !candFmt.name) return false;
          const cn = candFmt.name.toLowerCase();
          if (seen.has(cn)) return false;
          if (candFmt.id && isAllianceOnlyItem(itemsById.get(Number(candFmt.id)))) return false;
          if (isPreRaid && candFmt.sourceType === 'Raid') return false;
          if (PREMIER_HWL_RE.test(candFmt.name)) {
            if (bisIsPremierHwl || premierHwlCount >= 1) return false;
            premierHwlCount += 1;
          }
          altsList.push({ ...candFmt, badge });
          seen.add(cn);
          return true;
        };

        const samePhaseSibs = sp.presets.filter((p) => p.id !== pr.id && p.phase === pr.phase);
        const preRaidSibs = sp.presets.filter((p) => p.id !== pr.id && p.phase !== 'Phase 1');

        const matchesWeaponCompatibility = (candRaw) => {
          if (!candRaw) return true;
          if (slotKey === 'main_hand') {
            const ht = Number(candRaw.handType || 0); const wt = Number(candRaw.weaponType || 0);
            if (bisHand === 4 && ht !== 4) return false;
            if ((bisHand === 1 || bisHand === 2) && ht !== 1 && ht !== 2) return false;
            if (wt > 0 && !elig.weapons.includes(wt)) return false;
            if (sp.id === 'rogue/dps') {
              if (bisWepType === 2 && wt !== 2) return false;
              if (bisWepType > 0 && bisWepType !== 2 && wt === 2) return false;
            }
          } else if (slotKey === 'off_hand') {
            const ht = Number(candRaw.handType || 0); const wt = Number(candRaw.weaponType || 0);
            if (bisWepType === 7) { if (wt !== 7) return false; }
            else if (bisWepType === 5) { if (wt !== 5) return false; }
            else {
              if (ht !== 2 && ht !== 3) return false;
              if (wt > 0 && !elig.weapons.includes(wt)) return false;
            }
          } else if (slotKey === 'ranged') {
            const rwt = Number(candRaw.rangedWeaponType || 0);
            if ([6, 7, 8].includes(bisRangedType)) { if (rwt !== bisRangedType) return false; }
            else if (rwt > 0 && !elig.ranged.includes(rwt)) return false;
          }
          return true;
        };

        if (slotKey === 'trinket1' || slotKey === 'trinket2') {
          const tKeys = slotKey === 'trinket1' ? ['trinket1', 'trinket2'] : ['trinket2', 'trinket1'];
          // 1) Same-spec, same-phase sibling presets (both trinket slots)
          for (const sib of samePhaseSibs) {
            for (const tk of tKeys) {
              if (altsList.length >= wantAlts) break;
              const sibSlot = sib.slots?.[tk];
              if (!sibSlot?.item || sibSlot.needsHordeSwap) continue;
              tryPushAlt(sibSlot.item, 'Sim Alt');
            }
          }
          // 2) Same-role, same-phase sim-proven trinket pool
          if (altsList.length < wantAlts) {
            for (const entry of (sortedTrinketPool[roleBucket]?.[phaseBucket] || [])) {
              if (altsList.length >= wantAlts) break;
              if (entry.raw.classAllowlist?.length && !entry.raw.classAllowlist.includes(elig.classId)) continue;
              if (isPreRaid && isRaidOrHighPhase1(entry.raw)) continue;
              tryPushAlt(entry.item, isPreRaid ? 'Sim Alt' : 'Phase 1 Alt');
            }
          }
          // 3) Same-spec Pre-Raid sibling presets (both trinket slots)
          if (altsList.length < wantAlts) {
            for (const sib of preRaidSibs) {
              for (const tk of tKeys) {
                if (altsList.length >= wantAlts) break;
                const sibSlot = sib.slots?.[tk];
                if (!sibSlot?.item || sibSlot.needsHordeSwap) continue;
                tryPushAlt(sibSlot.item, 'Pre-Raid Alt');
              }
            }
          }
          // 4) Same-role Pre-Raid sim-proven trinket pool (prevents wrong-role Hit trinkets)
          if (!isPreRaid && altsList.length < wantAlts) {
            for (const entry of (sortedTrinketPool[roleBucket]?.['Pre-Raid'] || [])) {
              if (altsList.length >= wantAlts) break;
              if (entry.raw.classAllowlist?.length && !entry.raw.classAllowlist.includes(elig.classId)) continue;
              tryPushAlt(entry.item, 'Pre-Raid Alt');
            }
          }
          // 5) Fallback: EP-scored trinkets
          if (altsList.length < wantAlts && SLOT_ITEM_TYPE_MAP[slotKey]) {
            const pool = itemsByType.get(12) || [];
            const scored = [];
            for (const cand of pool) {
              const cn = String(cand.name || '').toLowerCase();
              if (seen.has(cn)) continue;
              if (isAllianceOnlyItem(cand)) continue;
              if (Number(cand.phase ?? 1) > 1) continue;
              if (Number(cand.quality ?? 1) < 3) continue;
              if (getItemIlvl(cand) < 48 && Number(cand.reqLvl || 0) < 45) continue;
              if (cand.classAllowlist?.length && !cand.classAllowlist.includes(elig.classId)) continue;
              if (isPreRaid && isRaidOrHighPhase1(cand)) continue;
              if (!passesRoleFilter(cand, sp.id, slotKey)) continue;
              const { baseScore, score } = scoreItemWithEp(cand, epObj, slotKey, isCasterOrHealer);
              if (baseScore <= 0) continue;
              scored.push({ cand, score });
            }
            scored.sort((a, b) => b.score - a.score);
            for (const { cand } of scored.slice(0, 20)) {
              if (altsList.length >= wantAlts) break;
              const fmt = formatResolvedItem(cand, null, 'wowsims');
              tryPushAlt(fmt, fmt.sourceType === 'Raid' ? 'Raid Alt' : 'EP Alt');
            }
          }
        } else if (slotKey === 'ranged' && [6, 7, 8].includes(bisRangedType)) {
          // Class relics (Idol / Libram / Totem)
          for (const sib of samePhaseSibs) {
            if (altsList.length >= wantAlts) break;
            const sibSlot = sib.slots?.[slotKey];
            if (!sibSlot?.item || sibSlot.needsHordeSwap) continue;
            tryPushAlt(sibSlot.item, 'Sim Alt');
          }
          if (altsList.length < wantAlts) {
            for (const sib of preRaidSibs) {
              if (altsList.length >= wantAlts) break;
              const sibSlot = sib.slots?.[slotKey];
              if (!sibSlot?.item || sibSlot.needsHordeSwap) continue;
              tryPushAlt(sibSlot.item, 'Pre-Raid Alt');
            }
          }
          if (altsList.length < wantAlts) {
            const relics = (itemsByType.get(14) || []).filter((cand) => {
              if (seen.has(String(cand.name || '').toLowerCase())) return false;
              if (isAllianceOnlyItem(cand)) return false;
              if (Number(cand.phase ?? 1) > 1) return false;
              if (Number(cand.quality ?? 1) < 3) return false;
              if (cand.classAllowlist?.length && !cand.classAllowlist.includes(elig.classId)) return false;
              if (Number(cand.rangedWeaponType || 0) !== bisRangedType) return false;
              if (isPreRaid && isRaidOrHighPhase1(cand)) return false;
              return true;
            }).sort((a, b) => getItemIlvl(b) - getItemIlvl(a));
            for (const cand of relics) {
              if (altsList.length >= wantAlts) break;
              const fmt = formatResolvedItem(cand, null, 'wowsims');
              tryPushAlt(fmt, isPreRaid ? 'Pre-Raid Alt' : 'Phase 1 Alt');
            }
          }
        } else if (altsList.length < wantAlts && SLOT_ITEM_TYPE_MAP[slotKey]) {
          // Regular gear, weapons, shields, off-hands, non-relic ranged
          const samePhaseSibIds = new Set();
          for (const sib of samePhaseSibs) {
            const sibSlot = sib.slots?.[slotKey];
            if (!sibSlot?.item || sibSlot.needsHordeSwap) continue;
            const sibRaw = sibSlot.item.id ? itemsById.get(Number(sibSlot.item.id)) : null;
            if (isAllianceOnlyItem(sibRaw)) continue;
            if (!matchesWeaponCompatibility(sibRaw)) continue;
            samePhaseSibIds.add(sibSlot.item.name.toLowerCase());
          }

          const targetType = SLOT_ITEM_TYPE_MAP[slotKey];
          const pool = itemsByType.get(targetType) || [];
          const scored = [];
          const isShield = slotKey === 'off_hand' && bisWepType === 7;

          for (const cand of pool) {
            const cn = String(cand.name || '').toLowerCase();
            if (seen.has(cn)) continue;
            if (isAllianceOnlyItem(cand)) continue;
            if (Number(cand.phase ?? 1) > 1) continue;
            if (Number(cand.quality ?? 1) < 3) continue;
            if (getItemIlvl(cand) < 48 && Number(cand.reqLvl || 0) < 45) continue;
            if (cand.classAllowlist?.length && !cand.classAllowlist.includes(elig.classId)) continue;
            if (ARMOR_SLOT_ITEM_TYPES.has(targetType)) {
              const at = Number(cand.armorType || 0);
              if (at > 0 && !elig.armor.includes(at)) continue;
            }
            if (!matchesWeaponCompatibility(cand)) continue;
            if (isPreRaid && isRaidOrHighPhase1(cand)) continue;
            if (!passesRoleFilter(cand, sp.id, slotKey)) continue;
            const { baseScore, score } = scoreItemWithEp(cand, epObj, slotKey, isCasterOrHealer);
            if (baseScore <= 0 && !isShield) continue;
            const finalScore = score + (samePhaseSibIds.has(cn) ? 0.001 : 0);
            scored.push({ cand, score: finalScore, isSib: samePhaseSibIds.has(cn) });
          }

          scored.sort((a, b) => b.score - a.score);
          for (const { cand, isSib } of scored.slice(0, 30)) {
            if (altsList.length >= wantAlts) break;
            const fmt = formatResolvedItem(cand, null, 'wowsims');
            const badge = isSib ? 'Sim Alt' : (fmt.sourceType === 'Raid' ? 'Raid Alt' : 'EP Alt');
            tryPushAlt(fmt, badge);
          }

          // Edge-case fallback: sibling presets if EP pool didn't fill wantAlts
          if (altsList.length < wantAlts) {
            for (const sib of [...samePhaseSibs, ...preRaidSibs]) {
              if (altsList.length >= wantAlts) break;
              const sibSlot = sib.slots?.[slotKey];
              if (!sibSlot?.item || sibSlot.needsHordeSwap) continue;
              const sibRaw = sibSlot.item.id ? itemsById.get(Number(sibSlot.item.id)) : null;
              if (!matchesWeaponCompatibility(sibRaw)) continue;
              tryPushAlt(sibSlot.item, sib.phase === pr.phase ? 'Sim Alt' : 'Pre-Raid Alt');
            }
          }
        }

        if (sl.needsHordeSwap) {
          delete sl.needsHordeSwap;
          if (altsList.length) {
            const prom = { ...altsList.shift() };
            delete prom.badge;
            sl.item = prom;
          }
        }
        sl.alts = altsList.slice(0, 4);
      }
    }
  }

  console.log('[5/5] Writing bis-data.json, changelog.json, previous-snapshot.json...');
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const bisData = {
    generatedAt: nowIso,
    sourceRepo: 'https://github.com/wowsims/forever',
    sixtysimCredit: sixtySimCredit || 'Phase 1 sim data & stat weights credited to SixtySim (sixtysim.com).',
    commit: { sha: commitSha, short: commitSha.slice(0, 7), date: commitDate, message: commitMsg, url: commitUrl },
    meta: overridesMeta,
    stats: {
      specCount: specsOut.length,
      presetCount: totalPresets,
      gearSlotItems: totalGearItems,
      unresolvedItems: unresolvedItems.size,
      unresolvedEnch: unresolvedEnchants.size,
    },
    specs: specsOut,
  };

  const newSnap = {};
  for (const sp of specsOut) {
    for (const pr of sp.presets) {
      for (const [sk, sl] of Object.entries(pr.slots)) {
        newSnap[`${sp.id}|${pr.name}|${sk}`] = `${sl.item?.name || ''}|${sl.enchant?.name || ''}`;
      }
    }
  }

  const dataDir = path.join(PROJECT_ROOT, 'data');
  await fs.mkdir(dataDir, { recursive: true });
  const snapPath = path.join(dataDir, 'previous-snapshot.json');
  const logPath = path.join(dataDir, 'changelog.json');

  let existingEntries = [];
  try { existingEntries = JSON.parse(await fs.readFile(logPath, 'utf8')).entries || []; } catch {}

  const diffs = [];
  try {
    const oldSnap = JSON.parse(await fs.readFile(snapPath, 'utf8'));
    for (const [k, newVal] of Object.entries(newSnap)) {
      const oldVal = oldSnap[k] || '';
      if (oldVal !== newVal) {
        const [specId, preset, slot] = k.split('|');
        const [oItem, oEnc] = oldVal.split('|');
        const [nItem, nEnc] = newVal.split('|');
        diffs.push({
          specId, preset, slot,
          before: oldVal ? `${oItem}${oEnc ? ` + ${oEnc}` : ''}`.trim() : '(Added)',
          after: `${nItem}${nEnc ? ` + ${nEnc}` : ''}`.trim(),
        });
      }
    }
  } catch {}

  if (diffs.length || !existingEntries.length) {
    existingEntries.unshift({
      id: `${nowIso}-${commitSha.slice(0, 7)}`,
      timestamp: nowIso,
      commitSha: commitSha.slice(0, 7),
      commitUrl,
      commitMsg,
      summary: diffs.length
        ? `${diffs.length} slot/enchant update(s) synced from wowsims/forever.`
        : `Initial baseline sync: ${specsOut.length} specs, ${totalPresets} presets, ${totalGearItems} equipped slots.`,
      changes: diffs.slice(0, 250),
    });
  }

  const recentCommitsRaw = await fetchJson('https://api.github.com/repos/wowsims/forever/commits?per_page=15');
  const recentCommits = recentCommitsRaw.map((c) => ({
    sha: c.sha.slice(0, 7),
    date: c.commit.committer.date,
    author: c.commit.author.name,
    message: String(c.commit.message).split('\n')[0],
    url: c.html_url,
  }));

  const talentsData = {
    generatedAt: nowIso,
    commit: commitSha.slice(0, 7),
    maxPoints: 51,
    classes: talentsByClass,
  };

  for (const sp of specsOut) {
    const validEpNames = new Set((sp.epWeights || []).map((e) => e.name));
    for (const pr of sp.presets) {
      if (!pr.epPresetName || !validEpNames.has(pr.epPresetName)) {
        pr.epPresetName = matchEpPresetName(pr.name, sp.epWeights);
      }
    }
  }

  const slimItems = {};
  for (const it of db.items || []) {
    const sc0 = it.scalingOptions?.['0'];
    const st = sc0?.stats && Object.keys(sc0.stats).length ? sc0.stats : null;
    let dpsVal = 0;
    if (sc0?.unroundedDps > 0) dpsVal = Math.round(Number(sc0.unroundedDps) * 100) / 100;
    else if (sc0?.weaponDamageMax > 0 && it.weaponSpeed > 0) {
      dpsVal = Math.round((((Number(sc0.weaponDamageMin || 0) + Number(sc0.weaponDamageMax)) / 2) / Number(it.weaponSpeed)) * 100) / 100;
    }
    const hasEff = Boolean(it.itemEffects?.length);
    if (st || dpsVal > 0 || hasEff) {
      const obj = {};
      if (st) obj.s = st;
      if (dpsVal > 0) obj.d = dpsVal;
      if (hasEff) obj.e = 1;
      if (it.handType > 0) obj.h = Number(it.handType);
      if (it.rangedWeaponType > 0) obj.r = Number(it.rangedWeaponType);
      slimItems[String(it.id)] = obj;
    }
  }
  const slimEnchants = {};
  for (const enc of db.enchants || []) {
    if (enc.stats && Object.keys(enc.stats).length) {
      slimEnchants[String(enc.effectId)] = enc.stats;
    }
  }
  const itemStatsDoc = { generatedAt: nowIso, items: slimItems, enchants: slimEnchants };

  await fs.writeFile(path.join(dataDir, 'bis-data.json'), JSON.stringify(bisData));
  await fs.writeFile(path.join(dataDir, 'talents-data.json'), JSON.stringify(talentsData));
  await fs.writeFile(path.join(dataDir, 'item-stats.json'), JSON.stringify(itemStatsDoc));
  await fs.writeFile(logPath, JSON.stringify({ updatedAt: nowIso, entries: existingEntries.slice(0, 50), recentCommits }));
  await fs.writeFile(snapPath, JSON.stringify(newSnap));
  console.log(`Sync complete! Specs: ${specsOut.length}, Presets: ${totalPresets}, Items: ${totalGearItems}, ItemStats: ${Object.keys(slimItems).length}/${Object.keys(slimEnchants).length}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
