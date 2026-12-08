export const SLOT_ORDER = [
  'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
  'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2',
  'main_hand', 'off_hand', 'ranged',
];

export const SLOT_LABELS = {
  head: 'Head',
  neck: 'Neck',
  shoulder: 'Shoulder',
  back: 'Back',
  chest: 'Chest',
  wrist: 'Wrist',
  hands: 'Hands',
  waist: 'Waist',
  legs: 'Legs',
  feet: 'Feet',
  finger1: 'Ring 1',
  finger2: 'Ring 2',
  trinket1: 'Trinket 1',
  trinket2: 'Trinket 2',
  main_hand: 'Main Hand',
  off_hand: 'Off Hand',
  ranged: 'Ranged / Relic',
};

export const CLASS_ORDER = [
  'warrior', 'paladin', 'hunter', 'rogue', 'priest', 'shaman', 'mage', 'warlock', 'druid',
];

export const CLASS_NAMES = {
  warrior: 'Warrior',
  paladin: 'Paladin',
  hunter: 'Hunter',
  rogue: 'Rogue',
  priest: 'Priest',
  shaman: 'Shaman',
  mage: 'Mage',
  warlock: 'Warlock',
  druid: 'Druid',
};

export const CLASS_COLORS = {
  warrior: '#C69B6D',
  paladin: '#F48CBA',
  hunter:  '#AAD372',
  rogue:   '#FFF468',
  priest:  '#FFFFFF',
  shaman:  '#0070DD',
  mage:    '#3FC7EB',
  warlock: '#8788EE',
  druid:   '#FF7C0A',
};

export function classIconUrl(classKey) {
  return `https://wow.zamimg.com/images/wow/icons/medium/classicon_${classKey}.jpg`;
}

export const SPEC_ICONS = {
  'warrior/dps':         'ability_warrior_innerrage',
  'warrior/protection':  'ability_warrior_defensivestance',
  'paladin/holy':        'spell_holy_holybolt',
  'paladin/protection':  'spell_holy_devotionaura',
  'paladin/retribution': 'spell_holy_auraoflight',
  'hunter/dps':          'ability_marksmanship',
  'rogue/dps':           'ability_rogue_eviscerate',
  'priest/dps':          'spell_shadow_shadowform',
  'priest/healer':       'spell_holy_renew',
  'shaman/elemental':    'spell_nature_lightning',
  'shaman/enhancement':  'spell_nature_lightningshield',
  'shaman/restoration':  'spell_nature_magicimmunity',
  'mage/dps':            'spell_fire_firebolt02',
  'warlock/dps':         'spell_shadow_deathcoil',
  'druid/balance':       'spell_nature_starfall',
  'druid/feralbear':     'ability_racial_bearform',
  'druid/feralcat':      'ability_druid_catform',
  'druid/restoration':   'spell_nature_healingtouch',
};

export const ROLES = ['All', 'Tank', 'Healer', 'Melee DPS', 'Ranged DPS'];

export const CONSUME_COLUMNS = [
  { key: 'flask', label: 'Flask' },
  { key: 'elixir', label: 'Elixirs' },
  { key: 'food', label: 'Food' },
  { key: 'mh_imbue', label: 'MH Imbue' },
  { key: 'oh_imbue', label: 'OH Imbue' },
  { key: 'offensive_pot', label: 'Offensive Pot' },
  { key: 'resource_pot', label: 'Resource Pot' },
  { key: 'conjured', label: 'Conjured' },
  { key: 'explosive', label: 'Explosive' },
  { key: 'extra', label: 'Extras' },
];

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function iconUrl(iconName) {
  const clean = String(iconName || 'inv_misc_questionmark').toLowerCase().replace(/\.jpg$|\.png$/i, '');
  return `https://wow.zamimg.com/images/wow/icons/medium/${clean}.jpg`;
}

export function qualityClass(q) {
  const n = Number(q);
  if (n >= 0 && n <= 5) return `q${n}`;
  return 'q1';
}

export function sourceTagClass(sourceType) {
  switch (sourceType) {
    case 'Raid': return 'tag-raid';
    case 'Dungeon': return 'tag-dungeon';
    case 'Crafted': return 'tag-crafted';
    case 'Quest':
    case 'Reputation': return 'tag-quest';
    case 'Custom': return 'tag-custom';
    default: return 'tag-wowsims';
  }
}

export function wowheadUrl(itemId, name) {
  if (itemId && Number(itemId) > 0) {
    return `https://www.wowhead.com/forever/item=${Number(itemId)}`;
  }
  return `https://www.wowhead.com/forever/search?q=${encodeURIComponent(name || '')}`;
}

export function wowheadSpellUrl(spellId, name) {
  if (spellId && Number(spellId) > 0) {
    return `https://www.wowhead.com/forever/spell=${Number(spellId)}`;
  }
  return `https://www.wowhead.com/forever/search?q=${encodeURIComponent(name || '')}`;
}

export function wowheadItemDataAttr(item, enchantEffectId = 0) {
  if (!item?.id || Number(item.id) <= 0) return '';
  let attr = `domain=forever&dataEnv=16&lvl=60&item=${Number(item.id)}`;
  if (item.ilvl && Number(item.ilvl) > 0) attr += `&ilvl=${Number(item.ilvl)}`;
  if (enchantEffectId && Number(enchantEffectId) > 0) attr += `&ench=${Number(enchantEffectId)}`;
  return attr;
}

export function wowheadSpellDataAttr(spellId) {
  if (!spellId || Number(spellId) <= 0) return '';
  return `domain=forever&dataEnv=16&lvl=60&spell=${Number(spellId)}`;
}

export function wowheadTalentUrl(spellId, rank = 1, definitionId = 0) {
  if (!spellId || Number(spellId) <= 0) return 'https://www.wowhead.com/forever';
  const params = new URLSearchParams();
  if (definitionId && Number(definitionId) > 0) params.set('def', String(Number(definitionId)));
  if (rank && Number(rank) > 0) params.set('rank', String(Number(rank)));
  const qs = params.toString();
  return `https://www.wowhead.com/forever/spell=${Number(spellId)}${qs ? `?${qs}` : ''}`;
}

export function wowheadTalentDataAttr(spellId, rank = 1, definitionId = 0) {
  if (!spellId || Number(spellId) <= 0) return '';
  let attr = `domain=forever&dataEnv=16&lvl=60&spell=${Number(spellId)}`;
  if (definitionId && Number(definitionId) > 0) attr += `&def=${Number(definitionId)}`;
  if (rank && Number(rank) > 0) attr += `&rank=${Number(rank)}`;
  return attr;
}

export function computeTalentSplit(talentsString) {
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

export function parseArmorySplit(splitStr) {
  const m = String(splitStr || '').match(/(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function compareTalentSplits(armorySplitStr, targetSplitStr) {
  const armoryNums = parseArmorySplit(armorySplitStr);
  const targetNums = parseArmorySplit(targetSplitStr);
  if (!armoryNums || !targetNums) {
    return { status: 'unknown', armoryNums, targetNums, armoryTotal: 0, targetTotal: 0, label: '', title: '' };
  }
  const armoryTotal = armoryNums[0] + armoryNums[1] + armoryNums[2];
  const targetTotal = targetNums[0] + targetNums[1] + targetNums[2];
  const armoryDom = armoryNums.indexOf(Math.max(...armoryNums));
  const targetDom = targetNums.indexOf(Math.max(...targetNums));
  const diffSum = Math.abs(armoryNums[0] - targetNums[0]) + Math.abs(armoryNums[1] - targetNums[1]) + Math.abs(armoryNums[2] - targetNums[2]);
  const aFmt = armoryNums.join('/');
  const tFmt = targetNums.join('/');

  if ((targetTotal >= 45 && armoryTotal < 45) || armoryDom !== targetDom) {
    return {
      status: 'offspec',
      armoryNums,
      targetNums,
      armoryTotal,
      targetTotal,
      label: 'Off-Spec?',
      title: `Armory (${aFmt}) vs Target (${tFmt})`,
    };
  }
  if (diffSum <= 6) {
    return {
      status: 'match',
      armoryNums,
      targetNums,
      armoryTotal,
      targetTotal,
      label: 'Spec Match',
      title: `Matches target split (${tFmt})`,
    };
  }
  return {
    status: 'variant',
    armoryNums,
    targetNums,
    armoryTotal,
    targetTotal,
    label: 'Variant',
    title: `Armory (${aFmt}) vs Target (${tFmt})`,
  };
}
