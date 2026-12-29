<#
.SYNOPSIS
    Syncs WoW Forever BiS presets, items, enchants, and consumables from github.com/wowsims/forever,
    merges guild overrides from data/overrides.json, and records diffs to data/changelog.json.
#>
[CmdletBinding()]
param(
    [string]$ProjectRoot = ''
)

if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

# Ensure TLS 1.2+ on Windows PowerShell 5.1
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Add-Type -AssemblyName System.Web.Extensions
$Script:JsonSer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Script:JsonSer.MaxJsonLength = [int]::MaxValue
$Script:JsonSer.RecursionLimit = 256
$Script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$Headers = @{ 'User-Agent' = 'wow-forever-bis-sync' }
$RawBase = 'https://raw.githubusercontent.com/wowsims/forever/master/'

$SlotNames = @(
    'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
    'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2',
    'main_hand', 'off_hand', 'ranged'
)

$ProfessionMap = @{
    1 = 'Alchemy'; 2 = 'Blacksmithing'; 3 = 'Enchanting'; 4 = 'Engineering'
    5 = 'Herbalism'; 6 = 'Inscription'; 8 = 'Leatherworking'; 9 = 'Mining'
    10 = 'Skinning'; 11 = 'Tailoring'
}

$StatLabels = @{
    0 = 'Str'; 1 = 'Agi'; 2 = 'Sta'; 3 = 'Int'; 4 = 'Heal'; 5 = 'SP'
    6 = 'Arcane SP'; 7 = 'Fire SP'; 8 = 'Frost SP'; 9 = 'Holy SP'
    10 = 'Nature SP'; 11 = 'Shadow SP'; 12 = 'Spell Pen'; 13 = 'Spi'
    14 = 'AP'; 15 = 'RAP'; 16 = 'Feral AP'; 17 = 'Hit'; 18 = 'Crit'
    19 = 'Haste'; 20 = 'ArP'; 21 = 'Exp'; 22 = 'Def'; 23 = 'Block%'
    24 = 'Block Val'; 25 = 'Dodge'; 26 = 'Parry'; 27 = 'Armor'; 28 = 'Bonus Armor'
    29 = 'HP'; 30 = 'Mana'; 31 = 'MP5'
}

$RaidZoneNames = @(
    'The Barrow Deeps', 'Barrow Deeps', 'Hyjal Summit', 'Mount Hyjal', "Onyxia's Lair", 'Molten Core',
    'Blackwing Lair', "Zul'Gurub", "Ruins of Ahn'Qiraj", "Temple of Ahn'Qiraj",
    'Naxxramas', 'Karazhan Crypts', 'Karazhan'
)

$SpecCatalog = @{
    'druid/balance'       = @{ classKey = 'druid';   className = 'Druid';   specName = 'Balance';          role = 'Ranged DPS' }
    'druid/feralbear'     = @{ classKey = 'druid';   className = 'Druid';   specName = 'Feral (Tank)';     role = 'Tank' }
    'druid/feralcat'      = @{ classKey = 'druid';   className = 'Druid';   specName = 'Feral (Cat)';      role = 'Melee DPS' }
    'druid/restoration'   = @{ classKey = 'druid';   className = 'Druid';   specName = 'Restoration';      role = 'Healer' }
    'hunter/dps'          = @{ classKey = 'hunter';  className = 'Hunter';  specName = 'Hunter DPS';       role = 'Ranged DPS' }
    'mage/dps'            = @{ classKey = 'mage';    className = 'Mage';    specName = 'Mage DPS';         role = 'Ranged DPS' }
    'paladin/holy'        = @{ classKey = 'paladin'; className = 'Paladin'; specName = 'Holy';             role = 'Healer' }
    'paladin/protection'  = @{ classKey = 'paladin'; className = 'Paladin'; specName = 'Protection';       role = 'Tank' }
    'paladin/retribution' = @{ classKey = 'paladin'; className = 'Paladin'; specName = 'Retribution';      role = 'Melee DPS' }
    'priest/dps'          = @{ classKey = 'priest';  className = 'Priest';  specName = 'Shadow';           role = 'Ranged DPS' }
    'priest/healer'       = @{ classKey = 'priest';  className = 'Priest';  specName = 'Holy / Disc';      role = 'Healer' }
    'rogue/dps'           = @{ classKey = 'rogue';   className = 'Rogue';   specName = 'Rogue DPS';        role = 'Melee DPS' }
    'shaman/elemental'    = @{ classKey = 'shaman';  className = 'Shaman';  specName = 'Elemental';        role = 'Ranged DPS' }
    'shaman/enhancement'  = @{ classKey = 'shaman';  className = 'Shaman';  specName = 'Enhancement';      role = 'Melee DPS' }
    'shaman/restoration'  = @{ classKey = 'shaman';  className = 'Shaman';  specName = 'Restoration';      role = 'Healer' }
    'warlock/dps'         = @{ classKey = 'warlock'; className = 'Warlock'; specName = 'Warlock DPS';      role = 'Ranged DPS' }
    'warrior/dps'         = @{ classKey = 'warrior'; className = 'Warrior'; specName = 'Fury / Arms';      role = 'Melee DPS' }
    'warrior/protection'  = @{ classKey = 'warrior'; className = 'Warrior'; specName = 'Protection';       role = 'Tank' }
}

$SlotItemTypeMap = @{
    'head' = 1; 'neck' = 2; 'shoulder' = 3; 'back' = 4; 'chest' = 5; 'wrist' = 6
    'hands' = 7; 'waist' = 8; 'legs' = 9; 'feet' = 10; 'finger1' = 11; 'finger2' = 11
    'trinket1' = 12; 'trinket2' = 12; 'main_hand' = 13; 'off_hand' = 13; 'ranged' = 14
}
$ArmorSlotItemTypes = @(1, 3, 5, 6, 7, 8, 9, 10)

$SpecEligibility = @{
    'druid/balance'       = @{ classId = 11; armor = @(1,2);   weapons = @(2,4,5,8);       ranged = @(6);       weights = @{ '3'=1.2; '5'=1.0; '6'=0.4; '10'=0.6; '17'=10; '18'=8; '19'=6; '13'=0.3; '31'=0.5; '12'=0.4; '2'=0.1 } }
    'druid/feralbear'     = @{ classId = 11; armor = @(2);     weapons = @(4,6,8);         ranged = @(6);       weights = @{ '1'=2.2; '2'=2.4; '0'=1.2; '28'=0.4; '27'=0.15; '22'=2.2; '25'=2.5; '17'=4.0; '21'=4.0; '14'=0.6; '18'=1.5; 'dps'=4.0 } }
    'druid/feralcat'      = @{ classId = 11; armor = @(2);     weapons = @(4,6,8);         ranged = @(6);       weights = @{ '0'=2.2; '1'=2.0; '14'=1.0; '16'=1.0; '17'=8.0; '18'=7.5; '19'=5.0; '20'=0.6; '21'=7.0; 'dps'=8.0 } }
    'druid/restoration'   = @{ classId = 11; armor = @(1,2);   weapons = @(2,4,5,8);       ranged = @(6);       weights = @{ '4'=1.0; '3'=0.8; '13'=0.7; '31'=1.4; '18'=4.0; '19'=4.0; '2'=0.1 } }
    'hunter/dps'          = @{ classId = 3;  armor = @(2,3);   weapons = @(1,2,3,6,8,9);   ranged = @(1,2,3);   weights = @{ '1'=2.4; '15'=1.0; '14'=0.8; '17'=9.0; '18'=8.0; '19'=5.5; '20'=0.5; '3'=0.4; '31'=0.4; 'dps'=9.0 } }
    'mage/dps'            = @{ classId = 8;  armor = @(1);     weapons = @(2,5,8,9);       ranged = @(5);       weights = @{ '5'=1.0; '7'=0.7; '8'=0.7; '6'=0.5; '3'=0.9; '17'=10; '18'=8.5; '19'=7.0; '12'=0.4; '13'=0.2 } }
    'paladin/holy'        = @{ classId = 2;  armor = @(1,2,3,4); weapons = @(1,4,5,7,8,9); ranged = @(7);       weights = @{ '4'=1.0; '3'=0.9; '31'=1.3; '18'=5.5; '19'=4.5; '13'=0.3; '2'=0.1 } }
    'paladin/protection'  = @{ classId = 2;  armor = @(4);     weapons = @(1,4,7,9);       ranged = @(7);       weights = @{ '2'=2.2; '0'=1.3; '1'=1.0; '22'=2.5; '25'=2.5; '26'=2.5; '23'=2.0; '24'=1.2; '27'=0.1; '28'=0.3; '5'=0.8; '9'=0.8; '17'=5.0; '21'=5.0; 'dps'=6.0 } }
    'paladin/retribution' = @{ classId = 2;  armor = @(2,3,4); weapons = @(1,4,6,9);       ranged = @(7);       weights = @{ '0'=2.2; '1'=1.7; '14'=1.0; '5'=0.7; '9'=0.7; '17'=8.0; '18'=7.5; '19'=5.5; '21'=6.5; '20'=0.4; 'dps'=12.0 } }
    'priest/dps'          = @{ classId = 5;  armor = @(1);     weapons = @(2,4,5,8);       ranged = @(5);       weights = @{ '5'=1.0; '11'=0.95; '3'=0.8; '13'=0.4; '17'=10; '18'=6.5; '19'=6.5; '31'=0.5; '12'=0.3 } }
    'priest/healer'       = @{ classId = 5;  armor = @(1);     weapons = @(2,4,5,8);       ranged = @(5);       weights = @{ '4'=1.0; '3'=0.8; '13'=0.75; '31'=1.3; '18'=4.5; '19'=4.5; '2'=0.1 } }
    'rogue/dps'           = @{ classId = 4;  armor = @(2);     weapons = @(2,3,4,9);       ranged = @(1,2,3,4); weights = @{ '1'=2.2; '0'=1.1; '14'=1.0; '17'=8.5; '18'=7.5; '19'=6.0; '21'=8.0; '20'=0.5; 'dps'=11.0 } }
    'shaman/elemental'    = @{ classId = 7;  armor = @(1,2,3); weapons = @(1,2,3,4,5,7,8); ranged = @(8);       weights = @{ '5'=1.0; '10'=0.85; '7'=0.4; '3'=0.9; '17'=10; '18'=8.5; '19'=7.0; '31'=0.4; '12'=0.4 } }
    'shaman/enhancement'  = @{ classId = 7;  armor = @(2,3);   weapons = @(1,2,3,4,8);     ranged = @(8);       weights = @{ '0'=2.0; '1'=1.8; '14'=1.0; '5'=0.6; '17'=8.0; '18'=7.5; '19'=6.0; '21'=6.5; '3'=0.4; 'dps'=11.0 } }
    'shaman/restoration'  = @{ classId = 7;  armor = @(1,2,3); weapons = @(1,2,4,5,7,8);   ranged = @(8);       weights = @{ '4'=1.0; '3'=0.85; '31'=1.4; '18'=4.5; '19'=5.0; '13'=0.4; '2'=0.1 } }
    'warlock/dps'         = @{ classId = 9;  armor = @(1);     weapons = @(2,5,8,9);       ranged = @(5);       weights = @{ '5'=1.0; '11'=0.85; '7'=0.7; '3'=0.8; '17'=10; '18'=8.0; '19'=6.5; '12'=0.4; '2'=0.2 } }
    'warrior/dps'         = @{ classId = 1;  armor = @(2,3,4); weapons = @(1,2,3,4,6,8,9); ranged = @(1,2,3,4); weights = @{ '0'=2.2; '1'=1.7; '14'=1.0; '17'=8.5; '18'=7.5; '19'=6.0; '21'=7.5; '20'=0.45; 'dps'=12.5 } }
    'warrior/protection'  = @{ classId = 1;  armor = @(4);     weapons = @(1,2,4,7,9);     ranged = @(1,2,3,4); weights = @{ '2'=2.4; '0'=1.3; '1'=1.2; '22'=2.6; '25'=2.5; '26'=2.5; '23'=2.2; '24'=1.4; '27'=0.12; '28'=0.35; '17'=5.0; '21'=5.5; '14'=0.5; 'dps'=5.0 } }
}

$StatNameToId = @{
    'StatStrength'          = '0';  'StatAgility'           = '1';  'StatStamina'           = '2'
    'StatIntellect'         = '3';  'StatHealingPower'      = '4';  'StatSpellDamage'       = '5'
    'StatArcaneDamage'      = '6';  'StatFireDamage'        = '7';  'StatFrostDamage'       = '8'
    'StatHolyDamage'        = '9';  'StatNatureDamage'      = '10'; 'StatShadowDamage'      = '11'
    'StatSpellPiercing'     = '12'; 'StatSpirit'            = '13'; 'StatAttackPower'       = '14'
    'StatRangedAttackPower' = '15'; 'StatFeralAttackPower'  = '16'; 'StatHitRating'         = '17'
    'StatCritRating'        = '18'; 'StatHasteRating'       = '19'; 'StatArmorPenetration'  = '20'
    'StatExpertiseRating'   = '21'; 'StatDefenseRating'     = '22'; 'StatBlockRating'       = '23'
    'StatBlockValue'        = '24'; 'StatDodgeRating'       = '25'; 'StatParryRating'       = '26'
    'StatArmor'             = '27'; 'StatBonusArmor'        = '28'; 'StatHealth'            = '29'
    'StatMana'              = '30'; 'StatMP5'               = '31'; 'StatPhysicalDamage'    = '37'
    'StatArmorNoMods'       = '38'; 'StatHP5'               = '39'
}

$PseudoStatNameToKey = @{
    'PseudoStatMainHandDps' = 'mhDps'
    'PseudoStatOffHandDps'  = 'ohDps'
    'PseudoStatRangedDps'   = 'rangedDps'
}

$SpecEpMeta = @{
    'druid/balance'       = @{ unit = 'DPS'; dpsPerEp = 0.90 }
    'druid/feralbear'     = @{ unit = 'EP';  dpsPerEp = 1.00 }
    'druid/feralcat'      = @{ unit = 'DPS'; dpsPerEp = 1.00 }
    'druid/restoration'   = @{ unit = 'HPS'; dpsPerEp = 0.45 }
    'hunter/dps'          = @{ unit = 'DPS'; dpsPerEp = 1.25 }
    'mage/dps'            = @{ unit = 'DPS'; dpsPerEp = 0.90 }
    'paladin/holy'        = @{ unit = 'HPS'; dpsPerEp = 0.45 }
    'paladin/protection'  = @{ unit = 'EP';  dpsPerEp = 1.00 }
    'paladin/retribution' = @{ unit = 'DPS'; dpsPerEp = 0.28 }
    'priest/dps'          = @{ unit = 'DPS'; dpsPerEp = 0.90 }
    'priest/healer'       = @{ unit = 'HPS'; dpsPerEp = 0.45 }
    'rogue/dps'           = @{ unit = 'DPS'; dpsPerEp = 0.28 }
    'shaman/elemental'    = @{ unit = 'DPS'; dpsPerEp = 0.90 }
    'shaman/enhancement'  = @{ unit = 'DPS'; dpsPerEp = 0.28 }
    'shaman/restoration'  = @{ unit = 'HPS'; dpsPerEp = 0.45 }
    'warlock/dps'         = @{ unit = 'DPS'; dpsPerEp = 0.90 }
    'warrior/dps'         = @{ unit = 'DPS'; dpsPerEp = 0.28 }
    'warrior/protection'  = @{ unit = 'EP';  dpsPerEp = 1.00 }
}

$FallbackEpWeights = @{
    'mage/dps' = @(
        @{ name = 'Fire';   stats = @{ '5'=1.0; '7'=1.0; '17'=1.35; '18'=0.90; '19'=1.05; '3'=0.30; '12'=0.50 }; pseudo = @{} }
        @{ name = 'Frost';  stats = @{ '5'=1.0; '8'=1.0; '17'=1.35; '18'=0.80; '19'=1.10; '3'=0.30; '12'=0.50 }; pseudo = @{} }
        @{ name = 'Arcane'; stats = @{ '5'=1.0; '6'=1.0; '17'=1.30; '18'=0.85; '19'=1.15; '3'=0.45; '31'=0.25 }; pseudo = @{} }
    )
    'warlock/dps' = @(
        @{ name = 'Shadow / Affliction'; stats = @{ '5'=1.0; '11'=0.95; '17'=1.35; '18'=0.85; '19'=1.05; '3'=0.25; '12'=0.50 }; pseudo = @{} }
        @{ name = 'Destruction (Fire)';  stats = @{ '5'=1.0; '7'=0.95;  '17'=1.35; '18'=0.95; '19'=1.00; '3'=0.25; '12'=0.50 }; pseudo = @{} }
    )
    'paladin/protection' = @(
        @{ name = 'Balanced Tank'; stats = @{ '2'=1.15; '22'=0.65; '25'=0.60; '26'=0.60; '23'=0.55; '24'=0.45; '27'=0.15; '28'=0.15; '5'=0.85; '9'=0.70; '0'=0.45; '17'=0.50; '21'=0.60 }; pseudo = @{ 'mhDps'=2.20 } }
    )
    'shaman/restoration' = @(
        @{ name = 'Raid Healing'; stats = @{ '4'=1.0; '31'=1.60; '3'=0.55; '18'=0.65; '19'=0.65; '13'=0.25 }; pseudo = @{} }
    )
    'druid/restoration' = @(
        @{ name = 'Raid Healing'; stats = @{ '4'=1.0; '31'=1.40; '13'=0.80; '3'=0.45; '19'=0.55; '18'=0.45 }; pseudo = @{} }
    )
    'paladin/holy' = @(
        @{ name = 'Raid Healing'; stats = @{ '4'=1.0; '18'=0.85; '3'=0.75; '31'=1.40; '19'=0.55; '13'=0.15 }; pseudo = @{} }
    )
}

$SixtySimBuildMap = @{
    'druid/balance'       = @(@{ build = 'balance'; label = 'SixtySim P1 - Balance' })
    'druid/feralbear'     = @(@{ build = 'feral_bear_balanced'; label = 'SixtySim P1 - Bear (Balanced)' }, @{ build = 'feral_bear_mitigation'; label = 'SixtySim P1 - Bear (Mitigation)' }, @{ build = 'feral_bear'; label = 'SixtySim P1 - Bear (Threat)' })
    'druid/feralcat'      = @(@{ build = 'feral'; label = 'SixtySim P1 - Feral Cat' })
    'druid/restoration'   = @(@{ build = 'resto_druid'; label = 'SixtySim P1 - Resto (Single-Target)' }, @{ build = 'resto_druid_party'; label = 'SixtySim P1 - Resto (Party)' })
    'hunter/dps'          = @(@{ build = 'survival_weave'; label = 'SixtySim P1 - SV Weave' }, @{ build = 'survival_melee'; label = 'SixtySim P1 - SV Melee' }, @{ build = 'marksmanship'; label = 'SixtySim P1 - MM' }, @{ build = 'beast_mastery'; label = 'SixtySim P1 - BM' })
    'mage/dps'            = @(@{ build = 'arcane'; label = 'SixtySim P1 - Arcane' }, @{ build = 'fire'; label = 'SixtySim P1 - Fire' }, @{ build = 'frost'; label = 'SixtySim P1 - Frost' }, @{ build = 'frostfire'; label = 'SixtySim P1 - Frostfire' })
    'paladin/holy'        = @(@{ build = 'holy'; label = 'SixtySim P1 - Holy (Single-Target)' }, @{ build = 'holy_party'; label = 'SixtySim P1 - Holy (Party)' })
    'paladin/protection'  = @(@{ build = 'prot_paladin_balanced'; label = 'SixtySim P1 - Prot (Balanced)' }, @{ build = 'prot_paladin'; label = 'SixtySim P1 - Prot (Threat)' }, @{ build = 'prot_paladin_mitigation'; label = 'SixtySim P1 - Prot (Mitigation)' })
    'paladin/retribution' = @(@{ build = 'retribution'; label = 'SixtySim P1 - Retribution' })
    'priest/dps'          = @(@{ build = 'shadow'; label = 'SixtySim P1 - Shadow' })
    'priest/healer'       = @(@{ build = 'priest_healer'; label = 'SixtySim P1 - Holy (Single-Target)' }, @{ build = 'disc_priest'; label = 'SixtySim P1 - Discipline (Single-Target)' })
    'rogue/dps'           = @(@{ build = 'subtlety'; label = 'SixtySim P1 - Subtlety' }, @{ build = 'combat_swords'; label = 'SixtySim P1 - Combat' }, @{ build = 'mutilate'; label = 'SixtySim P1 - Assassination' })
    'shaman/elemental'    = @(@{ build = 'elemental'; label = 'SixtySim P1 - Elemental' })
    'shaman/enhancement'  = @(@{ build = 'enhancement'; label = 'SixtySim P1 - Enhancement' })
    'shaman/restoration'  = @(@{ build = 'resto_shaman'; label = 'SixtySim P1 - Resto (Single-Target)' }, @{ build = 'resto_shaman_party'; label = 'SixtySim P1 - Resto (Party)' })
    'warlock/dps'         = @(@{ build = 'affliction'; label = 'SixtySim P1 - Affliction' }, @{ build = 'destruction_succubus'; label = 'SixtySim P1 - Destruction' }, @{ build = 'demonology'; label = 'SixtySim P1 - Demonology' })
    'warrior/dps'         = @(@{ build = 'fury'; label = 'SixtySim P1 - Fury' }, @{ build = 'fury_2h'; label = 'SixtySim P1 - Fury 2H' }, @{ build = 'arms'; label = 'SixtySim P1 - Arms' })
    'warrior/protection'  = @(@{ build = 'prot_warrior_balanced'; label = 'SixtySim P1 - Prot (Balanced)' }, @{ build = 'prot_warrior_mitigation'; label = 'SixtySim P1 - Prot (Mitigation)' }, @{ build = 'prot_warrior'; label = 'SixtySim P1 - Prot (Threat)' })
}
$ApNormalizedSpecs = @('warrior/dps', 'paladin/retribution', 'rogue/dps', 'shaman/enhancement')

$Script:SixtySimWeightRows = $null
function Load-SixtySimWeights {
    if ($null -ne $Script:SixtySimWeightRows) { return $Script:SixtySimWeightRows }
    $byBuild = @{}
    try {
        $rawSw = Fetch-Text 'https://sixtysim.com/data/sims/stat-weights.json'
        $docSw = Parse-FastJson $rawSw
        if ($docSw -and $docSw.ContainsKey('rows')) {
            foreach ($r in $docSw['rows']) {
                if ([string]$r['gear_set'] -eq 'Phase 1' -and [string]$r['fight'] -eq 'bench3' -and [string]$r['faction'] -eq 'horde' -and $null -ne $r['weight']) {
                    $b = [string]$r['build']
                    if (-not $byBuild.ContainsKey($b)) { $byBuild[$b] = New-Object System.Collections.ArrayList }
                    [void]$byBuild[$b].Add($r)
                }
            }
        }
        Write-Host ("      Loaded SixtySim Horde P1 stat weights for {0} builds." -f $byBuild.Count)
    } catch {
        Write-Warning "Could not fetch SixtySim stat-weights.json: $_"
    }
    $Script:SixtySimWeightRows = $byBuild
    return $byBuild
}

function Build-SixtySimEpProfiles([string]$Sid) {
    $out = New-Object System.Collections.ArrayList
    if (-not $SixtySimBuildMap.ContainsKey($Sid)) { return @() }
    $byBuild = Load-SixtySimWeights
    if ($byBuild.Count -eq 0) { return @() }
    $epMeta = if ($SpecEpMeta.ContainsKey($Sid)) { $SpecEpMeta[$Sid] } else { @{ unit = 'DPS'; dpsPerEp = 0.50 } }
    foreach ($cfg in $SixtySimBuildMap[$Sid]) {
        $bKey = $cfg.build
        if (-not $byBuild.ContainsKey($bKey)) { continue }
        $statsMap = [ordered]@{}
        $pseudoMap = [ordered]@{}
        $pctHit = $null; $pctCrit = $null; $pctHaste = $null
        foreach ($r in $byBuild[$bKey]) {
            $stName = [string]$r['stat']
            $wVal = [double]$r['weight']
            if ($wVal -eq 0) { continue }
            $perStr = if ($r.ContainsKey('per')) { [string]$r['per'] } else { 'point' }
            if ($StatNameToId.ContainsKey($stName)) {
                $idKey = $StatNameToId[$stName]
                $scaled = $wVal
                if ($perStr -eq '1 %') {
                    if ($idKey -eq '17' -or $idKey -eq '19') { $scaled = $wVal / 10.0 }
                    elseif ($idKey -eq '18') { $scaled = $wVal / 14.0 }
                }
                $statsMap[$idKey] = [Math]::Round($scaled, 3)
            } elseif ($PseudoStatNameToKey.ContainsKey($stName)) {
                $pseudoMap[$PseudoStatNameToKey[$stName]] = [Math]::Round($wVal, 3)
            } elseif ($stName -match 'HitPercent$') {
                $cand = [Math]::Round($wVal / 10.0, 3)
                if ($null -eq $pctHit -or $cand -gt $pctHit) { $pctHit = $cand }
            } elseif ($stName -match 'CritPercent$') {
                $cand = [Math]::Round($wVal / 14.0, 3)
                if ($null -eq $pctCrit -or $cand -gt $pctCrit) { $pctCrit = $cand }
            } elseif ($stName -match 'HastePercent$') {
                $cand = [Math]::Round($wVal / 10.0, 3)
                if ($null -eq $pctHaste -or $cand -gt $pctHaste) { $pctHaste = $cand }
            }
        }
        if (-not $statsMap.Contains('17') -and $null -ne $pctHit) { $statsMap['17'] = $pctHit }
        if (-not $statsMap.Contains('18') -and $null -ne $pctCrit) { $statsMap['18'] = $pctCrit }
        if (-not $statsMap.Contains('19') -and $null -ne $pctHaste) { $statsMap['19'] = $pctHaste }

        if (($ApNormalizedSpecs -contains $Sid) -and $statsMap.Contains('14') -and [double]$statsMap['14'] -gt 0 -and [Math]::Abs([double]$statsMap['14'] - 1.0) -gt 0.05) {
            $apBase = [double]$statsMap['14']
            foreach ($k in @($statsMap.Keys)) { $statsMap[$k] = [Math]::Round([double]$statsMap[$k] / $apBase, 3) }
            foreach ($k in @($pseudoMap.Keys)) { $pseudoMap[$k] = [Math]::Round([double]$pseudoMap[$k] / $apBase, 3) }
        }
        if ($statsMap.Count -gt 0 -or $pseudoMap.Count -gt 0) {
            [void]$out.Add([ordered]@{
                name     = $cfg.label
                unit     = $epMeta.unit
                dpsPerEp = $epMeta.dpsPerEp
                source   = 'sixtysim'
                stats    = $statsMap
                pseudo   = $pseudoMap
            })
        }
    }
    return @($out)
}

function Parse-FastJson([string]$Text) {
    return $Script:JsonSer.DeserializeObject($Text)
}

function Write-Utf8NoBom([string]$Path, [string]$Content) {
    $dir = Split-Path -Parent $Path
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    [System.IO.File]::WriteAllText($Path, $Content, $Script:Utf8NoBom)
}

function Fetch-Text([string]$Url) {
    $wc = New-Object System.Net.WebClient
    $wc.Encoding = [System.Text.Encoding]::UTF8
    $wc.Headers.Add('User-Agent', 'wow-forever-bis-sync')
    return $wc.DownloadString($Url)
}

function To-Slug([string]$Name) {
    if ([string]::IsNullOrWhiteSpace($Name)) { return '' }
    $s = $Name.ToLowerInvariant()
    $s = $s -replace ("['" + [char]0x2019 + "]"), ''
    $s = $s -replace '[^a-z0-9]+', '_'
    return $s.Trim('_')
}

function To-TitleLabel([string]$Raw) {
    $clean = $Raw -replace '\.(gear|build)\.(siml|json)$', '' -replace '\.(siml|json)$', ''
    $clean = $clean -replace '_', ' '
    # Insert space before camelCase capitals
    $clean = [regex]::Replace($clean, '([a-z])([A-Z])', '$1 $2')
    $words = $clean.Split(' ', [System.StringSplitOptions]::RemoveEmptyEntries)
    $mapped = foreach ($w in $words) {
        switch ($w.ToLowerInvariant()) {
            'prebis'  { 'Pre-BiS' }
            'preraid' { 'Pre-Raid' }
            'p1'      { 'Phase 1' }
            'bis'     { 'BiS' }
            '2h'      { '2H' }
            'bm'      { 'BM' }
            'mm'      { 'MM' }
            'sv'      { 'SV' }
            'sm'      { 'SM' }
            'aff'     { 'Affliction' }
            'destro'  { 'Destro' }
            'demo'    { 'Demo' }
            default   { $w.Substring(0,1).ToUpperInvariant() + $w.Substring(1) }
        }
    }
    return ($mapped -join ' ')
}

function Compute-TalentSplit([string]$TalentsString) {
    if ([string]::IsNullOrWhiteSpace($TalentsString)) { return '' }
    $parts = $TalentsString -split '-'
    $totals = @(0, 0, 0)
    for ($i = 0; $i -lt 3; $i++) {
        if ($i -lt $parts.Count -and $parts[$i]) {
            $sum = 0
            foreach ($ch in $parts[$i].ToCharArray()) {
                if ($ch -ge '0' -and $ch -le '9') { $sum += ([int][char]$ch - 48) }
            }
            $totals[$i] = $sum
        }
    }
    return ($totals -join '/')
}

function Select-TalentForPreset([string]$Label, [string]$GearVar, $GearVarToTalent, $TalentsList) {
    if ($TalentsList -and $TalentsList.Count -gt 0) {
        $lTokens = @(([regex]::Matches($Label.ToLowerInvariant(), '[a-z0-9]+') | ForEach-Object { $_.Value }) | Where-Object {
            $_ -notin @('pre', 'preraid', 'prebis', 'raid', 'bis', 'p1', 'phase', '1', 'cheap', 'budget', 'default', 'guild', 'starter', 'item', 'swap')
        })
        $aliases = @{
            'turret' = @('mm', 'marksmanship', 'turret')
            'weave' = @('sv', 'survival', 'weave')
            'melee' = @('melee', 'sv')
            'backstab' = @('bs', 'backstab')
            'mutilate' = @('muti', 'mutilate', 'asn')
            'slow' = @('ss', 'sinister', 'combat')
            'main' = @('ss', 'combat')
            'subtlety' = @('sub', 'death', 'mark', 'hemo')
            'demo' = @('demo', 'demonology')
            'aff' = @('aff', 'affliction')
            'sm' = @('sm', 'ruin')
            'ruin' = @('ruin')
        }
        $expanded = New-Object System.Collections.Generic.HashSet[string]
        foreach ($tk in $lTokens) {
            [void]$expanded.Add($tk)
            if ($aliases.ContainsKey($tk)) {
                foreach ($al in $aliases[$tk]) { [void]$expanded.Add($al) }
            }
        }

        $bestScore = -1
        $bestTalent = ''
        foreach ($entry in $TalentsList) {
            $eTokens = @([regex]::Matches($entry.name.ToLowerInvariant(), '[a-z0-9]+') | ForEach-Object { $_.Value })
            $matched = 0
            foreach ($et in $eTokens) {
                if ($expanded.Contains($et)) { $matched++ }
            }
            if ($matched -gt 0) {
                $sc = $matched * 4 - ($eTokens.Count - $matched)
                if ($entry.name.ToLowerInvariant() -eq $Label.ToLowerInvariant()) { $sc += 20 }
                if ($sc -gt $bestScore) {
                    $bestScore = $sc
                    $bestTalent = $entry.talents
                }
            }
        }
        if ($bestTalent) { return $bestTalent }
    }
    if ($GearVar -and $GearVarToTalent.ContainsKey($GearVar)) {
        return $GearVarToTalent[$GearVar]
    }
    if ($TalentsList -and $TalentsList.Count -gt 0) { return $TalentsList[0].talents }
    return ''
}

Write-Host '[1/5] Fetching latest commit and repository tree from github.com/wowsims/forever...'
$commitInfo = Parse-FastJson (Fetch-Text 'https://api.github.com/repos/wowsims/forever/commits/master')
$treeInfo   = Parse-FastJson (Fetch-Text 'https://api.github.com/repos/wowsims/forever/git/trees/master?recursive=1')

$commitSha  = [string]$commitInfo['sha']
$commitDate = [string]$commitInfo['commit']['committer']['date']
$commitMsg  = ([string]$commitInfo['commit']['message']).Split("`n")[0]
$commitUrl  = [string]$commitInfo['html_url']
Write-Host ("      Commit: {0} ({1}) - {2}" -f $commitSha.Substring(0,7), $commitDate, $commitMsg)

Write-Host '[2/5] Downloading and indexing assets/database/db.json & consumables_auto_gen.ts...'
$dbRaw = Fetch-Text ($RawBase + 'assets/database/db.json')
$db = Parse-FastJson $dbRaw
$consumablesTsRaw = Fetch-Text ($RawBase + 'ui/features/settings/model/consumables_auto_gen.ts')

$consumableConstToId = @{}
foreach ($m in [regex]::Matches($consumablesTsRaw, 'export const (\w+)\s*=\s*\{\s*id:\s*(\d+)\s*\}')) {
    $consumableConstToId[$m.Groups[1].Value] = [int]$m.Groups[2].Value
}

$zonesById = @{}
foreach ($z in $db['zones']) { $zonesById[[int]$z['id']] = [string]$z['name'] }

$npcsById = @{}
foreach ($n in $db['npcs']) { $npcsById[[int]$n['id']] = $n }

$factionsById = @{}
foreach ($f in $db['factions']) { $factionsById[[int]$f['id']] = [string]$f['name'] }

$randomSuffixesById = @{}
$randomSuffixesBySlug = @{}
foreach ($rs in $db['randomSuffixes']) {
    $id = [int]$rs['id']
    $randomSuffixesById[$id] = $rs
    $slug = To-Slug ([string]$rs['name'])
    if ($slug -and -not $randomSuffixesBySlug.ContainsKey($slug)) { $randomSuffixesBySlug[$slug] = $rs }
}

$spellIconsById = @{}
if ($db.ContainsKey('spellIcons')) {
    foreach ($si in $db['spellIcons']) {
        $ic = if ($si.ContainsKey('icon')) { [string]$si['icon'] } else { '' }
        if ($ic) { $spellIconsById[[int]$si['id']] = $ic }
    }
}

$itemIconsById = @{}
$itemIconsByName = @{}
if ($db.ContainsKey('itemIcons')) {
    foreach ($ii in $db['itemIcons']) {
        $ic = [string]$ii['icon']
        if ($ic) {
            $itemIconsById[[int]$ii['id']] = $ic
            $iname = ([string]$ii['name']).ToLowerInvariant()
            if ($iname -and -not $itemIconsByName.ContainsKey($iname)) { $itemIconsByName[$iname] = $ic }
        }
    }
}

$itemsById = @{}
$itemsBySlug = @{}
$itemsByName = @{}
$itemsByType = @{}
foreach ($item in $db['items']) {
    $id = [int]$item['id']
    $itemsById[$id] = $item
    $itype = if ($item.ContainsKey('type')) { [int]$item['type'] } else { 0 }
    if ($itype -gt 0) {
        if (-not $itemsByType.ContainsKey($itype)) { $itemsByType[$itype] = New-Object System.Collections.ArrayList }
        [void]$itemsByType[$itype].Add($item)
    }
    if ($item.ContainsKey('icon') -and $item['icon'] -and -not $itemIconsById.ContainsKey($id)) {
        $itemIconsById[$id] = [string]$item['icon']
    }
    $name = [string]$item['name']
    $slug = To-Slug $name
    if ($slug) {
        if (-not $itemsBySlug.ContainsKey($slug)) { $itemsBySlug[$slug] = New-Object System.Collections.ArrayList }
        [void]$itemsBySlug[$slug].Add($item)
    }
    $lower = $name.ToLowerInvariant()
    if ($lower -and -not $itemsByName.ContainsKey($lower)) { $itemsByName[$lower] = $item }
}

$enchantsByEffectId = @{}
$enchantsBySlug = @{}
$enchantsByName = @{}
foreach ($enc in $db['enchants']) {
    $eid = [int]$enc['effectId']
    $enchantsByEffectId[$eid] = $enc
    $name = [string]$enc['name']
    $slug = To-Slug $name
    foreach ($candidate in @($slug, ($slug -replace '^enchant_', ''))) {
        if ($candidate) {
            if (-not $enchantsBySlug.ContainsKey($candidate)) { $enchantsBySlug[$candidate] = New-Object System.Collections.ArrayList }
            [void]$enchantsBySlug[$candidate].Add($enc)
        }
    }
    $lower = $name.ToLowerInvariant()
    if ($lower -and -not $enchantsByName.ContainsKey($lower)) { $enchantsByName[$lower] = $enc }
}

$consumablesById = @{}
$consumablesBySlug = @{}
$consumablesByName = @{}
foreach ($c in $db['consumables']) {
    $cid = [int]$c['id']
    $consumablesById[$cid] = $c
    $name = [string]$c['name']
    $slug = To-Slug $name
    if ($slug -and -not $consumablesBySlug.ContainsKey($slug)) { $consumablesBySlug[$slug] = $c }
    $lower = $name.ToLowerInvariant()
    if ($lower -and -not $consumablesByName.ContainsKey($lower)) { $consumablesByName[$lower] = $c }
}
# Some items used as consumables/weapon imbues also live in items
foreach ($item in $db['items']) {
    $cid = [int]$item['id']
    if (-not $consumablesById.ContainsKey($cid)) {
        $name = [string]$item['name']
        $slug = To-Slug $name
        if ($slug -and -not $consumablesBySlug.ContainsKey($slug)) { $consumablesBySlug[$slug] = $item }
    }
}

Write-Host ("      Indexed {0} items, {1} enchants, {2} consumables, {3} zones." -f $itemsById.Count, $enchantsByEffectId.Count, $consumablesById.Count, $zonesById.Count)

function Is-AllianceOnlyItem($item) {
    if (-not $item) { return $false }
    if ($item.ContainsKey('factionRestriction') -and [int]$item['factionRestriction'] -eq 1) { return $true }
    $hasAlliSrc = $false; $hasHordeSrc = $false; $hasNeutralSrc = $false; $isPvp = $false
    if ($item.ContainsKey('sources') -and $item['sources']) {
        foreach ($s in $item['sources']) {
            if ($s.ContainsKey('quest')) {
                $f = if ($s['quest'].ContainsKey('faction')) { [int]$s['quest']['faction'] } else { 0 }
                if ($f -eq 1) { $hasAlliSrc = $true } elseif ($f -eq 2) { $hasHordeSrc = $true } else { $hasNeutralSrc = $true }
            } elseif ($s.ContainsKey('soldBy')) {
                $f = if ($s['soldBy'].ContainsKey('faction')) { [int]$s['soldBy']['faction'] } else { 0 }
                if ($f -eq 1) { $hasAlliSrc = $true } elseif ($f -eq 2) { $hasHordeSrc = $true } else { $hasNeutralSrc = $true }
            } elseif ($s.ContainsKey('rep')) {
                $f = if ($s['rep'].ContainsKey('factionId')) { [int]$s['rep']['factionId'] } else { 0 }
                if ($f -eq 1) { $hasAlliSrc = $true } elseif ($f -eq 2) { $hasHordeSrc = $true } else { $hasNeutralSrc = $true }
            } elseif ($s.ContainsKey('pvp')) {
                $isPvp = $true
            } elseif ($s.ContainsKey('drop') -or $s.ContainsKey('crafted')) {
                $hasNeutralSrc = $true
            }
        }
    }
    if ($hasAlliSrc -and -not $hasHordeSrc -and -not $hasNeutralSrc) { return $true }
    $nm = [string]$item['name']
    if ($nm -match "^(Premier\s+)?(Grand Marshal|Field Marshal|Marshal|Lieutenant Commander|Knight-Captain|Knight-Lieutenant|Knight-Champion|Sergeant Major|Master Sergeant|Highlander|Stormpike|Silverwing|Sentinel)'?s\b|\bInsignia of the Alliance\b") {
        return $true
    }
    if ($isPvp -and $nm -match "^(Premier\s+)?(Knight|Corporal|Private|Caretaker|Protector)'?s\b") {
        return $true
    }
    return $false
}

function Is-HordeTaggedItem($item) {
    if (-not $item) { return $false }
    if ($item.ContainsKey('factionRestriction') -and [int]$item['factionRestriction'] -eq 2) { return $true }
    $hasAlliSrc = $false; $hasHordeSrc = $false; $isPvp = $false
    if ($item.ContainsKey('sources') -and $item['sources']) {
        foreach ($s in $item['sources']) {
            if ($s.ContainsKey('quest')) {
                $f = if ($s['quest'].ContainsKey('faction')) { [int]$s['quest']['faction'] } else { 0 }
                if ($f -eq 1) { $hasAlliSrc = $true } elseif ($f -eq 2) { $hasHordeSrc = $true }
            } elseif ($s.ContainsKey('soldBy')) {
                $f = if ($s['soldBy'].ContainsKey('faction')) { [int]$s['soldBy']['faction'] } else { 0 }
                if ($f -eq 1) { $hasAlliSrc = $true } elseif ($f -eq 2) { $hasHordeSrc = $true }
            } elseif ($s.ContainsKey('rep')) {
                $f = if ($s['rep'].ContainsKey('factionId')) { [int]$s['rep']['factionId'] } else { 0 }
                if ($f -eq 1) { $hasAlliSrc = $true } elseif ($f -eq 2) { $hasHordeSrc = $true }
            } elseif ($s.ContainsKey('pvp')) {
                $isPvp = $true
            }
        }
    }
    if ($hasHordeSrc -and -not $hasAlliSrc) { return $true }
    $nm = [string]$item['name']
    if ($isPvp -and $nm -match "^(Premier\s+)?(High Warlord|Warlord|General|Lieutenant General|Champion|Centurion|Legionnaire|Blood Guard|Stone Guard|First Sergeant|Senior Sergeant|Sergeant|Grunt|Scout|Defiler|Outrider|Frostwolf|Battle Healer)'?s\b|\bInsignia of the Horde\b") {
        return $true
    }
    return $false
}

function Get-ItemMirrorSig($item) {
    if (-not $item.ContainsKey('scalingOptions') -or -not $item['scalingOptions'].ContainsKey('0')) { return '' }
    $sc0 = $item['scalingOptions']['0']
    if (-not $sc0.ContainsKey('stats') -or -not $sc0['stats'] -or $sc0['stats'].Count -eq 0) { return '' }
    $parts = foreach ($k in ($sc0['stats'].Keys | Sort-Object { [int]$_ })) { "$k=$($sc0['stats'][$k])" }
    $t  = if ($item.ContainsKey('type')) { [int]$item['type'] } else { 0 }
    $at = if ($item.ContainsKey('armorType')) { [int]$item['armorType'] } else { 0 }
    $wt = if ($item.ContainsKey('weaponType')) { [int]$item['weaponType'] } else { 0 }
    $il = if ($sc0.ContainsKey('ilvl')) { [int]$sc0['ilvl'] } else { 0 }
    return "$t|$at|$wt|$il|$($parts -join ',')"
}

$hordeBySig = @{}
foreach ($item in $db['items']) {
    if (Is-HordeTaggedItem $item) {
        $sig = Get-ItemMirrorSig $item
        if ($sig -and -not $hordeBySig.ContainsKey($sig)) { $hordeBySig[$sig] = $item }
    }
}
$allianceToHordeMirror = @{}
foreach ($item in $db['items']) {
    if (Is-AllianceOnlyItem $item) {
        $sig = Get-ItemMirrorSig $item
        if ($sig -and $hordeBySig.ContainsKey($sig)) {
            $allianceToHordeMirror[[int]$item['id']] = $hordeBySig[$sig]
        }
    }
}
$HordeMirrorOverrides = @{
    12548 = 12544  # Magni's Will -> Thrall's Resolve (same Blackrock Depths Princess quest)
}
foreach ($ak in $HordeMirrorOverrides.Keys) {
    if ($itemsById.ContainsKey($HordeMirrorOverrides[$ak]) -and -not $allianceToHordeMirror.ContainsKey($ak)) {
        $allianceToHordeMirror[$ak] = $itemsById[$HordeMirrorOverrides[$ak]]
    }
}
Write-Host ("      Mapped {0} Alliance->Horde item mirrors." -f $allianceToHordeMirror.Count)

function Get-ItemIlvl($item) {
    if ($item.ContainsKey('scalingOptions') -and $item['scalingOptions'].ContainsKey('0')) {
        $s0 = $item['scalingOptions']['0']
        if ($s0.ContainsKey('ilvl')) { return [int]$s0['ilvl'] }
    }
    return 0
}

function Get-ItemStatsSummary($item) {
    $parts = New-Object System.Collections.ArrayList
    if ($item.ContainsKey('scalingOptions') -and $item['scalingOptions'].ContainsKey('0')) {
        $s0 = $item['scalingOptions']['0']
        if ($s0.ContainsKey('unroundedDps') -and [double]$s0['unroundedDps'] -gt 0) {
            [void]$parts.Add(('{0:N1} DPS' -f [double]$s0['unroundedDps']))
        }
        if ($s0.ContainsKey('stats') -and $s0['stats']) {
            foreach ($k in $s0['stats'].Keys) {
                $idx = [int]$k
                $val = [int]$s0['stats'][$k]
                if ($val -ne 0 -and $StatLabels.ContainsKey($idx)) {
                    [void]$parts.Add(('+{0} {1}' -f $val, $StatLabels[$idx]))
                }
            }
        }
    }
    if ($item.ContainsKey('itemEffects') -and $item['itemEffects']) {
        foreach ($ef in $item['itemEffects']) {
            if ($ef.ContainsKey('buffName') -and $ef['buffName']) {
                $bn = [string]$ef['buffName'] -replace '\s*\(\d+\)$', ''
                if ($bn) { [void]$parts.Add("Effect: $bn") }
                break
            }
        }
    }
    if ($parts.Count -eq 0) { return '' }
    return ($parts[0..([Math]::Min(5, $parts.Count - 1))] -join ' | ')
}

function Resolve-ItemSource($item) {
    if (-not $item.ContainsKey('sources') -or -not $item['sources'] -or $item['sources'].Count -eq 0) {
        return @{ sourceType = 'Other'; zoneName = 'World / Unknown'; bossName = ''; sourceText = 'World / Unknown' }
    }
    # Prefer Raid drop > Dungeon drop > Quest > Reputation > Crafted > Vendor
    $best = $null
    $bestScore = -1
    foreach ($src in $item['sources']) {
        $candidate = $null
        $score = 0
        if ($src.ContainsKey('drop')) {
            $d = $src['drop']
            $zName = if ($d.ContainsKey('zoneId') -and $zonesById.ContainsKey([int]$d['zoneId'])) { $zonesById[[int]$d['zoneId']] } else { '' }
            $npcName = if ($d.ContainsKey('npcId') -and $npcsById.ContainsKey([int]$d['npcId'])) { [string]$npcsById[[int]$d['npcId']]['name'] } elseif ($d.ContainsKey('otherName')) { [string]$d['otherName'] } else { '' }
            $isRaid = $RaidZoneNames -contains $zName
            $score = if ($isRaid) { 100 } elseif ($zName) { 80 } else { 40 }
            $sType = if ($isRaid) { 'Raid' } elseif ($zName) { 'Dungeon' } else { 'World Drop' }
            $txt = if ($zName -and $npcName) { "$zName - $npcName" } elseif ($zName) { $zName } elseif ($npcName) { $npcName } else { 'World Drop' }
            $candidate = @{ sourceType = $sType; zoneName = $(if ($zName) { $zName } else { 'World Drop' }); bossName = $npcName; sourceText = $txt }
        } elseif ($src.ContainsKey('quest')) {
            $q = $src['quest']
            $qName = if ($q.ContainsKey('name')) { [string]$q['name'] } else { 'Quest' }
            $zName = if ($q.ContainsKey('zoneId') -and $zonesById.ContainsKey([int]$q['zoneId'])) { $zonesById[[int]$q['zoneId']] } else { 'Quest' }
            $qf = if ($q.ContainsKey('faction')) { [int]$q['faction'] } else { 0 }
            $score = 70 + $(if ($qf -eq 2) { 5 } elseif ($qf -eq 1) { -5 } else { 0 })
            $candidate = @{ sourceType = 'Quest'; zoneName = $zName; bossName = $qName; sourceText = "Quest: $qName ($zName)" }
        } elseif ($src.ContainsKey('rep')) {
            $r = $src['rep']
            $fName = if ($r.ContainsKey('factionId') -and $factionsById.ContainsKey([int]$r['factionId'])) { $factionsById[[int]$r['factionId']] } else { 'Reputation' }
            $rf = if ($r.ContainsKey('factionId')) { [int]$r['factionId'] } else { 0 }
            $score = 65 + $(if ($rf -eq 2) { 5 } elseif ($rf -eq 1) { -5 } else { 0 })
            $candidate = @{ sourceType = 'Reputation'; zoneName = $fName; bossName = 'Quartermaster'; sourceText = "Rep: $fName" }
        } elseif ($src.ContainsKey('crafted')) {
            $c = $src['crafted']
            $prof = if ($c.ContainsKey('profession') -and $ProfessionMap.ContainsKey([int]$c['profession'])) { $ProfessionMap[[int]$c['profession']] } else { 'Crafted' }
            $score = 60
            $candidate = @{ sourceType = 'Crafted'; zoneName = "Crafted ($prof)"; bossName = $prof; sourceText = "Crafted - $prof" }
        } elseif ($src.ContainsKey('soldBy')) {
            $sb = $src['soldBy']
            $npc = if ($sb.ContainsKey('npcName')) { [string]$sb['npcName'] } else { 'Vendor' }
            $zName = if ($sb.ContainsKey('zoneId') -and $zonesById.ContainsKey([int]$sb['zoneId'])) { $zonesById[[int]$sb['zoneId']] } else { 'Vendor' }
            $vf = if ($sb.ContainsKey('faction')) { [int]$sb['faction'] } else { 0 }
            $score = 50 + $(if ($vf -eq 2) { 5 } elseif ($vf -eq 1) { -5 } else { 0 })
            $candidate = @{ sourceType = 'Vendor'; zoneName = $zName; bossName = $npc; sourceText = "Vendor: $npc ($zName)" }
        }
        if ($candidate -and $score -gt $bestScore) {
            $best = $candidate
            $bestScore = $score
        }
    }
    if ($best) { return $best }
    return @{ sourceType = 'Other'; zoneName = 'World / Special'; bossName = ''; sourceText = 'World / Special' }
}

function Format-ResolvedItem($item, $suffix = $null, [string]$origin = 'wowsims') {
    if (-not $item) { return $null }
    $src = Resolve-ItemSource $item
    $name = [string]$item['name']
    if ($suffix) { $name = "$name $($suffix['name'])" }
    $id = [int]$item['id']
    return [ordered]@{
        id           = $id
        name         = $name
        icon         = [string]$item['icon']
        quality      = [int]$item['quality']
        ilvl         = (Get-ItemIlvl $item)
        phase        = $(if ($item.ContainsKey('phase')) { [int]$item['phase'] } else { 1 })
        sourceType   = $src.sourceType
        zoneName     = $src.zoneName
        bossName     = $src.bossName
        sourceText   = $src.sourceText
        statsSummary = (Get-ItemStatsSummary $item)
        origin       = $origin
    }
}

function Format-ResolvedEnchant($enc, [string]$origin = 'wowsims') {
    if (-not $enc) { return $null }
    return [ordered]@{
        effectId = [int]$enc['effectId']
        name     = [string]$enc['name']
        icon     = [string]$enc['icon']
        spellId  = $(if ($enc.ContainsKey('spellId')) { [int]$enc['spellId'] } else { 0 })
        origin   = $origin
    }
}

function Format-ResolvedConsumable($con, [string]$origin = 'wowsims') {
    if (-not $con) { return $null }
    $cid = [int]$con['id']
    $cname = ([string]$con['name']).ToLowerInvariant()
    $icon = if ($con.ContainsKey('icon') -and $con['icon']) {
        [string]$con['icon']
    } elseif ($itemIconsById.ContainsKey($cid)) {
        $itemIconsById[$cid]
    } elseif ($itemsById.ContainsKey($cid) -and $itemsById[$cid].ContainsKey('icon') -and $itemsById[$cid]['icon']) {
        [string]$itemsById[$cid]['icon']
    } elseif ($itemIconsByName.ContainsKey($cname)) {
        $itemIconsByName[$cname]
    } else {
        'inv_potion_51'
    }
    return [ordered]@{
        id     = $cid
        name   = [string]$con['name']
        icon   = $icon
        origin = $origin
    }
}

$ItemSlugAliases = @{
    'horn_of_veho'                = 275736  # Horn of Ve'han renamed in db.json while feralbear bear.gear.siml kept old slug
    'brilliant_watchers_signet'   = 275982  # Renamed to Warden's Signet of Brilliance in db.json
}

$SpecConsumableFallbacks = @{
    'rogue/dps'          = @{ flask = 274274 }  # Flask of Natural Aggression
    'warrior/dps'        = @{ flask = 274274 }  # Flask of Natural Aggression
    'warrior/protection' = @{ flask = 13510 }   # Flask of the Titans
}

$Script:UnresolvedItems = New-Object System.Collections.Generic.HashSet[string]
$Script:UnresolvedEnchants = New-Object System.Collections.Generic.HashSet[string]

function Resolve-ItemSlug([string]$Slug) {
    $s = $Slug.Trim().ToLowerInvariant()
    if (-not $s) { return $null }
    if ($ItemSlugAliases.ContainsKey($s) -and $itemsById.ContainsKey($ItemSlugAliases[$s])) {
        return $itemsById[$ItemSlugAliases[$s]]
    }

    # Check explicit _ilvlNN suffix
    $targetIlvl = $null
    if ($s -match '^(.+)_ilvl(\d+)$') {
        $s = $Matches[1]
        $targetIlvl = [int]$Matches[2]
        if ($ItemSlugAliases.ContainsKey($s) -and $itemsById.ContainsKey($ItemSlugAliases[$s])) {
            return $itemsById[$ItemSlugAliases[$s]]
        }
    }
    # Check explicit numeric ID suffix e.g. item_slug_12345
    $targetId = $null
    if ($s -match '^(.+)_(\d{3,6})$' -and $itemsById.ContainsKey([int]$Matches[2])) {
        return $itemsById[[int]$Matches[2]]
    }
    if ($s -match '^\d+$' -and $itemsById.ContainsKey([int]$s)) {
        return $itemsById[[int]$s]
    }
    if ($itemsBySlug.ContainsKey($s)) {
        $list = $itemsBySlug[$s]
        if ($targetIlvl) {
            foreach ($cand in $list) {
                if ((Get-ItemIlvl $cand) -eq $targetIlvl) { return $cand }
            }
        }
        # Prefer phase 1 / highest ilvl
        $sorted = @($list | Sort-Object { Get-ItemIlvl $_ } -Descending)
        return $sorted[0]
    }
    [void]$Script:UnresolvedItems.Add($Slug)
    return $null
}

function Resolve-EnchantSlug([string]$Slug) {
    $s = $Slug.Trim().ToLowerInvariant()
    if (-not $s) { return $null }

    $targetEid = $null
    if ($s -match '^(.+)_(\d{3,6})$') {
        $eid = [int]$Matches[2]
        if ($enchantsByEffectId.ContainsKey($eid)) { return $enchantsByEffectId[$eid] }
        $s = $Matches[1]
    }
    if ($s -match '^\d+$' -and $enchantsByEffectId.ContainsKey([int]$s)) {
        return $enchantsByEffectId[[int]$s]
    }
    foreach ($try in @($s, ($s -replace '^enchant_', ''))) {
        if ($enchantsBySlug.ContainsKey($try)) {
            return $enchantsBySlug[$try][0]
        }
    }
    [void]$Script:UnresolvedEnchants.Add($Slug)
    return $null
}

function Resolve-ConsumableSlug([string]$Slug) {
    $s = $Slug.Trim().ToLowerInvariant()
    if (-not $s -or $s -eq 'none') { return $null }
    if ($s -match '^\d+$') {
        $cid = [int]$s
        if ($consumablesById.ContainsKey($cid)) { return $consumablesById[$cid] }
        if ($itemsById.ContainsKey($cid)) { return $itemsById[$cid] }
    }
    if ($consumablesBySlug.ContainsKey($s)) { return $consumablesBySlug[$s] }
    if ($itemsBySlug.ContainsKey($s)) { return $itemsBySlug[$s][0] }
    return $null
}

function Parse-SimlGearLines([string[]]$Lines) {
    $slots = [ordered]@{}
    foreach ($line in $Lines) {
        $clean = ($line -replace '//.*$', '').Trim()
        if (-not $clean) { continue }
        $tokens = $clean -split '\s+'
        if ($tokens.Count -lt 2) { continue }
        $slot = $tokens[0].ToLowerInvariant()
        if ($SlotNames -notcontains $slot) { continue }
        $rest = ($tokens[1..($tokens.Count - 1)] -join ' ')
        $parts = $rest -split '\s*\+\s*', 2
        $itemExpr = $parts[0].Trim()
        $enchantExpr = if ($parts.Count -gt 1) { $parts[1].Trim() } else { '' }

        $itemTokens = $itemExpr -split '\s+'
        $itemSlug = $itemTokens[0]
        $suffix = $null
        if ($itemTokens.Count -gt 1) {
            $sufSlug = $itemTokens[1].ToLowerInvariant()
            if ($sufSlug -match '^(.+)_(\d+)$' -and $randomSuffixesById.ContainsKey([int]$Matches[2])) {
                $suffix = $randomSuffixesById[[int]$Matches[2]]
            } elseif ($randomSuffixesBySlug.ContainsKey($sufSlug)) {
                $suffix = $randomSuffixesBySlug[$sufSlug]
            }
        }
        $itemObj = Resolve-ItemSlug $itemSlug
        $encObj = if ($enchantExpr) { Resolve-EnchantSlug $enchantExpr } else { $null }
        if ($itemObj) {
            $slotNote = ''; $needsSwap = $false; $origAlliName = ''
            if (Is-AllianceOnlyItem $itemObj) {
                $iid = [int]$itemObj['id']
                if ($allianceToHordeMirror.ContainsKey($iid)) {
                    $itemObj = $allianceToHordeMirror[$iid]
                } else {
                    $needsSwap = $true
                    $origAlliName = [string]$itemObj['name']
                    $slotNote = "Horde BiS swap (WoWSims listed Alliance-only $origAlliName)"
                }
            }
            $slotEntry = [ordered]@{
                item     = (Format-ResolvedItem $itemObj $suffix 'wowsims')
                enchant  = $(if ($encObj) { Format-ResolvedEnchant $encObj 'wowsims' } else { $null })
                alts     = @()
                note     = $slotNote
                lootPrio = ''
            }
            if ($needsSwap) { $slotEntry['needsHordeSwap'] = $true }
            $slots[$slot] = $slotEntry
        }
    }
    return $slots
}

function Parse-JsonGear($GearObj) {
    $slots = [ordered]@{}
    if (-not $GearObj -or -not $GearObj.ContainsKey('items')) { return $slots }
    $arr = $GearObj['items']
    for ($i = 0; $i -lt [Math]::Min($arr.Count, $SlotNames.Count); $i++) {
        $entry = $arr[$i]
        if (-not $entry -or -not $entry.ContainsKey('id')) { continue }
        $id = [int]$entry['id']
        if ($id -le 0 -or -not $itemsById.ContainsKey($id)) { continue }
        $itemObj = $itemsById[$id]
        $suffix = $null
        if ($entry.ContainsKey('randomSuffix') -and $entry['randomSuffix']) {
            $rsId = [int]$entry['randomSuffix']
            if ($randomSuffixesById.ContainsKey($rsId)) { $suffix = $randomSuffixesById[$rsId] }
        }
        $encObj = $null
        if ($entry.ContainsKey('enchant') -and $entry['enchant']) {
            $eid = [int]$entry['enchant']
            if ($enchantsByEffectId.ContainsKey($eid)) { $encObj = $enchantsByEffectId[$eid] }
        }
        $slotNote = ''; $needsSwap = $false
        if (Is-AllianceOnlyItem $itemObj) {
            $iid = [int]$itemObj['id']
            if ($allianceToHordeMirror.ContainsKey($iid)) {
                $itemObj = $allianceToHordeMirror[$iid]
            } else {
                $needsSwap = $true
                $slotNote = "Horde BiS swap (WoWSims listed Alliance-only $([string]$itemObj['name']))"
            }
        }
        $slotEntry = [ordered]@{
            item     = (Format-ResolvedItem $itemObj $suffix 'wowsims')
            enchant  = $(if ($encObj) { Format-ResolvedEnchant $encObj 'wowsims' } else { $null })
            alts     = @()
            note     = $slotNote
            lootPrio = ''
        }
        if ($needsSwap) { $slotEntry['needsHordeSwap'] = $true }
        $slots[$SlotNames[$i]] = $slotEntry
    }
    return $slots
}

function Parse-SimlDocument([string]$Text) {
    $res = @{
        talents     = ''
        uses        = @()
        gearLines   = New-Object System.Collections.ArrayList
        consumables = [ordered]@{}
    }
    $lines = $Text -split "`r?`n"
    $section = ''
    $pending = @{ key = ''; buf = '' }
    $consumeKeyRe = '^(flask|food|elixir|extra|conjured|conjured_items|potions|resource_pot|offensive_pot|defensive_pot|mh_imbue|oh_imbue|mh_weapon_imbue|oh_weapon_imbue|swap_mh_imbue|explosive)\s+(.+)$'

    $flushConsume = {
        if (-not $pending.key) { return }
        $normKey = switch ($pending.key) {
            'mh_weapon_imbue' { 'mh_class_imbue' }
            'oh_weapon_imbue' { 'oh_class_imbue' }
            default { $pending.key }
        }
        $bufText = $pending.buf
        $pending.key = ''
        $pending.buf = ''

        # Skip sim option pools (not raid night shopping list items)
        if ($normKey -in @('potions', 'conjured_items')) { return }

        $vals = $bufText -split '\s*,\s*'
        $resolvedList = New-Object System.Collections.ArrayList
        $seenIds = New-Object System.Collections.Generic.HashSet[int]
        foreach ($v in $vals) {
            $vt = $v.Trim().TrimEnd(',')
            if (-not $vt) { continue }
            $cObj = Resolve-ConsumableSlug $vt
            if ($cObj) {
                $fmt = Format-ResolvedConsumable $cObj 'wowsims'
                if ($seenIds.Add([int]$fmt.id)) {
                    [void]$resolvedList.Add($fmt)
                }
            }
        }
        if ($resolvedList.Count -gt 0) {
            if ($normKey -in @('elixir', 'extra')) {
                $res.consumables[$normKey] = @($resolvedList.ToArray())
            } else {
                $res.consumables[$normKey] = $resolvedList[0]
            }
        }
    }

    foreach ($rawLine in $lines) {
        $noComment = ($rawLine -replace '//.*$', '')
        $trimmed = $noComment.Trim()
        if (-not $trimmed) { continue }

        if ($trimmed -match '^talents\s+"([^"]+)"') {
            & $flushConsume
            $res.talents = $Matches[1]
            continue
        }
        if ($trimmed -match '^use\s+"([^"]+)"') {
            & $flushConsume
            $res.uses += $Matches[1]
            continue
        }
        if ($trimmed -match '^([a-zA-Z0-9_]+):$') {
            & $flushConsume
            $section = $Matches[1].ToLowerInvariant()
            continue
        }
        if ($rawLine -notmatch '^\s' -and $trimmed -match '^(siml|spec|talents|use)\b') {
            & $flushConsume
            $section = ''
            continue
        }
        if ($rawLine -notmatch '^\s' -and $trimmed -match '^[a-z0-9_]+\s+[a-z0-9_]+') {
            # Standalone .gear.siml file has no "gear:" header
            if ($SlotNames -contains (($trimmed -split '\s+')[0].ToLowerInvariant())) {
                & $flushConsume
                [void]$res.gearLines.Add($trimmed)
                continue
            }
        }

        if ($section -eq 'gear') {
            [void]$res.gearLines.Add($trimmed)
        } elseif ($section -eq 'consumables') {
            if ($pending.key -and ($trimmed -match $consumeKeyRe)) {
                & $flushConsume
            }
            if ($pending.key) {
                $pending.buf = "$($pending.buf) $trimmed"
            } elseif ($trimmed -match '^([a-z_]+)\s+(.+)$') {
                $pending.key = $Matches[1].ToLowerInvariant()
                $pending.buf = $Matches[2].Trim()
            }
            if ($pending.key -and -not $pending.buf.TrimEnd().EndsWith(',')) {
                & $flushConsume
            }
        }
    }
    & $flushConsume
    return $res
}

function Parse-PresetsTsConsumables([string]$TsText) {
    $cons = [ordered]@{}
    # Prefer BiSConsumables if present (e.g. warrior/protection), else first ConsumesSpec.create({ ... })
    $m = [regex]::Match($TsText, '(?:export\s+)?const\s+BiSConsumables\s*=\s*ConsumesSpec\.create\(\s*\{([\s\S]*?)\}\s*\)')
    if (-not $m.Success) {
        $m = [regex]::Match($TsText, 'ConsumesSpec\.create\(\s*\{([\s\S]*?)\}\s*\)')
    }
    if (-not $m.Success) { return $cons }
    $body = $m.Groups[1].Value

    $singleMap = @{
        'flaskId'         = 'flask'
        'foodId'          = 'food'
        'conjuredId'      = 'conjured'
        'explosiveId'     = 'explosive'
        'mhImbueId'       = 'mh_imbue'
        'mhWeaponImbueId' = 'mh_class_imbue'
        'ohImbueId'       = 'oh_imbue'
        'ohWeaponImbueId' = 'oh_class_imbue'
        'swapMhImbueId'   = 'swap_mh_imbue'
        'resourcePotId'   = 'resource_pot'
        'offensivePotId'  = 'offensive_pot'
        'defensivePotId'  = 'defensive_pot'
    }
    foreach ($prop in $singleMap.Keys) {
        $pm = [regex]::Match($body, "$prop\s*:\s*Consumables\.(\w+)\.id")
        if ($pm.Success) {
            $cname = $pm.Groups[1].Value
            if ($consumableConstToId.ContainsKey($cname)) {
                $cid = $consumableConstToId[$cname]
                $cObj = if ($consumablesById.ContainsKey($cid)) { $consumablesById[$cid] } elseif ($itemsById.ContainsKey($cid)) { $itemsById[$cid] } else { $null }
                if ($cObj) { $cons[$singleMap[$prop]] = Format-ResolvedConsumable $cObj 'wowsims' }
            }
        }
    }
    foreach ($arrProp in @(@('elixirIds', 'elixir'), @('extraIds', 'extra'))) {
        $am = [regex]::Match($body, "$($arrProp[0])\s*:\s*\[([\s\S]*?)\]")
        if ($am.Success) {
            $arr = @()
            foreach ($cm in [regex]::Matches($am.Groups[1].Value, 'Consumables\.(\w+)\.id')) {
                $cname = $cm.Groups[1].Value
                if ($consumableConstToId.ContainsKey($cname)) {
                    $cid = $consumableConstToId[$cname]
                    $cObj = if ($consumablesById.ContainsKey($cid)) { $consumablesById[$cid] } elseif ($itemsById.ContainsKey($cid)) { $itemsById[$cid] } else { $null }
                    if ($cObj) { $arr += Format-ResolvedConsumable $cObj 'wowsims' }
                }
            }
            if ($arr.Count -gt 0) { $cons[$arrProp[1]] = $arr }
        }
    }
    return $cons
}

function Classify-Phase([string]$Label, $Slots) {
    $l = $Label.ToLowerInvariant()
    if ($l -match 'pre[-_ ]?(raid|bis)|budget|cheap') {
        if ($l -match 'budget|cheap') { return 'Pre-Raid (Budget)' }
        return 'Pre-Raid'
    }
    if ($l -match '\bp1\b|phase\s*1|\bphase1\b|\braid\b') { return 'Phase 1' }
    $raidCount = 0; $epic65Count = 0
    if ($Slots -and $Slots.Count -gt 0) {
        foreach ($slotKey in $Slots.Keys) {
            $s = $Slots[$slotKey]
            if ($s.item) {
                if ($s.item.sourceType -eq 'Raid') { $raidCount++ }
                if ([int]$s.item.quality -ge 4 -and [int]$s.item.ilvl -ge 65) { $epic65Count++ }
            }
        }
    }
    if ($raidCount -gt 0) { return 'Phase 1' }
    if ($l -match '\bbis\b' -and $epic65Count -ge 4) { return 'Phase 1' }
    return 'Pre-Raid'
}

function Extract-BalancedSpan([string]$Text, [int]$OpenIdx, [char]$OpenCh, [char]$CloseCh) {
    if ($OpenIdx -lt 0 -or $OpenIdx -ge $Text.Length -or $Text[$OpenIdx] -ne $OpenCh) { return $null }
    $depth = 0
    for ($i = $OpenIdx; $i -lt $Text.Length; $i++) {
        $ch = $Text[$i]
        if ($ch -eq $OpenCh) { $depth++ }
        elseif ($ch -eq $CloseCh) {
            $depth--
            if ($depth -eq 0) {
                return @{ body = $Text.Substring($OpenIdx + 1, $i - $OpenIdx - 1); endIdx = $i }
            }
        }
    }
    return $null
}

function Parse-StatsFromMapBlock([string]$ExprText) {
    $statsMap = [ordered]@{}
    $pseudoMap = [ordered]@{}
    $fm = [regex]::Match($ExprText, 'Stats\.fromMap\s*\(')
    if (-not $fm.Success) { return @{ stats = $statsMap; pseudo = $pseudoMap } }
    $outer = Extract-BalancedSpan $ExprText ($fm.Index + $fm.Length - 1) '(' ')'
    if (-not $outer) { return @{ stats = $statsMap; pseudo = $pseudoMap } }
    $inner = $outer.body

    $b1 = $inner.IndexOf('{')
    if ($b1 -ge 0) {
        $span1 = Extract-BalancedSpan $inner $b1 '{' '}'
        if ($span1) {
            foreach ($sm in [regex]::Matches($span1.body, '\[Stat\.(\w+)\]\s*:\s*(-?\d+(?:\.\d+)?)')) {
                $sName = $sm.Groups[1].Value
                $val = [Math]::Round([double]$sm.Groups[2].Value, 3)
                if ($StatNameToId.ContainsKey($sName)) {
                    $statsMap[$StatNameToId[$sName]] = $val
                }
            }
            $b2 = $inner.IndexOf('{', $span1.endIdx + 1)
            if ($b2 -ge 0) {
                $span2 = Extract-BalancedSpan $inner $b2 '{' '}'
                if ($span2) {
                    foreach ($pm in [regex]::Matches($span2.body, '\[PseudoStat\.(\w+)\]\s*:\s*(-?\d+(?:\.\d+)?)')) {
                        $pName = $pm.Groups[1].Value
                        $val = [Math]::Round([double]$pm.Groups[2].Value, 3)
                        if ($PseudoStatNameToKey.ContainsKey($pName)) {
                            $pseudoMap[$PseudoStatNameToKey[$pName]] = $val
                        }
                    }
                }
            }
        }
    }
    return @{ stats = $statsMap; pseudo = $pseudoMap }
}

$Script:FeralEpVars = $null
function Get-FeralEpVars {
    if ($Script:FeralEpVars) { return $Script:FeralEpVars }
    $vars = @{}
    try {
        $ftxt = Fetch-Text ($RawBase + 'ui/specs/druid/feral_ep.ts')
        foreach ($vm in [regex]::Matches($ftxt, '(?:export\s+)?const\s+(CatEp|BearEp)\s*=')) {
            $vName = $vm.Groups[1].Value
            $rest = $ftxt.Substring($vm.Index + $vm.Length)
            $vars[$vName] = Parse-StatsFromMapBlock $rest
        }
        if ($vars.ContainsKey('CatEp') -and $vars.ContainsKey('BearEp')) {
            $hyStats = [ordered]@{}
            foreach ($k in $vars['CatEp'].stats.Keys) { $hyStats[$k] = [Math]::Round($vars['CatEp'].stats[$k] * 0.5, 3) }
            foreach ($k in $vars['BearEp'].stats.Keys) {
                $prev = if ($hyStats.Contains($k)) { [double]$hyStats[$k] } else { 0.0 }
                $hyStats[$k] = [Math]::Round($prev + $vars['BearEp'].stats[$k] * 0.5, 3)
            }
            $hyPseudo = [ordered]@{}
            foreach ($k in $vars['CatEp'].pseudo.Keys) { $hyPseudo[$k] = [Math]::Round($vars['CatEp'].pseudo[$k] * 0.5, 3) }
            foreach ($k in $vars['BearEp'].pseudo.Keys) {
                $prev = if ($hyPseudo.Contains($k)) { [double]$hyPseudo[$k] } else { 0.0 }
                $hyPseudo[$k] = [Math]::Round($prev + $vars['BearEp'].pseudo[$k] * 0.5, 3)
            }
            $vars['HybridEp'] = @{ stats = $hyStats; pseudo = $hyPseudo }
        }
    } catch {}
    $Script:FeralEpVars = $vars
    return $vars
}

function Parse-PresetsTsEpWeights([string]$TsText, [string]$Sid) {
    $epList = New-Object System.Collections.ArrayList
    $epVarToName = @{}
    $epMeta = if ($SpecEpMeta.ContainsKey($Sid)) { $SpecEpMeta[$Sid] } else { @{ unit = 'DPS'; dpsPerEp = 0.50 } }

    $varAliases = @{}
    if ($Sid -like 'druid/feral*') {
        $fVars = Get-FeralEpVars
        foreach ($fk in $fVars.Keys) { $varAliases[$fk] = $fVars[$fk] }
        foreach ($am in [regex]::Matches($TsText, '(?:export\s+)?const\s+(\w+)\s*=\s*(CatEp|BearEp|HybridEp)\s*;')) {
            if ($fVars.ContainsKey($am.Groups[2].Value)) {
                $varAliases[$am.Groups[1].Value] = $fVars[$am.Groups[2].Value]
            }
        }
    }

    $seenEpNames = New-Object System.Collections.Generic.HashSet[string]
    foreach ($em in [regex]::Matches($TsText, '(?:(?:export\s+)?const\s+(\w+)\s*=\s*)?(?:PresetUtils\.)?makePresetEpWeights\s*\(')) {
        $vName = $em.Groups[1].Value
        $openIdx = $em.Index + $em.Length - 1
        $span = Extract-BalancedSpan $TsText $openIdx '(' ')'
        if (-not $span) { continue }
        $body = $span.body.Trim()
        $nm = [regex]::Match($body, "^['""]([^'""]+)['""]\s*,\s*([\s\S]+)$")
        if (-not $nm.Success) { continue }
        $epName = $nm.Groups[1].Value.Trim()
        $expr = $nm.Groups[2].Value.Trim()

        $parsed = $null
        if ($expr -match 'Stats\.fromMap') {
            $parsed = Parse-StatsFromMapBlock $expr
        } elseif ($expr -match '^(\w+)') {
            $refVar = $Matches[1]
            if ($varAliases.ContainsKey($refVar)) { $parsed = $varAliases[$refVar] }
        }
        if (-not $parsed) { continue }
        if ($parsed.stats.Count -eq 0 -and $parsed.pseudo.Count -eq 0) { continue }

        if ($vName) { $epVarToName[$vName] = $epName }
        if ($seenEpNames.Contains($epName)) { continue }
        [void]$seenEpNames.Add($epName)
        [void]$epList.Add([ordered]@{
            name     = $epName
            unit     = $epMeta.unit
            dpsPerEp = $epMeta.dpsPerEp
            source   = 'wowsims'
            stats    = $parsed.stats
            pseudo   = $parsed.pseudo
        })
    }

    if ($epList.Count -eq 0 -and $FallbackEpWeights.ContainsKey($Sid)) {
        foreach ($fb in $FallbackEpWeights[$Sid]) {
            $stOrd = [ordered]@{}
            foreach ($k in ($fb.stats.Keys | Sort-Object { [int]$_ })) { $stOrd[$k] = $fb.stats[$k] }
            $psOrd = [ordered]@{}
            foreach ($k in $fb.pseudo.Keys) { $psOrd[$k] = $fb.pseudo[$k] }
            [void]$epList.Add([ordered]@{
                name     = $fb.name
                unit     = $epMeta.unit
                dpsPerEp = $epMeta.dpsPerEp
                source   = 'calibrated'
                stats    = $stOrd
                pseudo   = $psOrd
            })
        }
    }

    return @{ list = @($epList); varToName = $epVarToName }
}

function Match-EpPresetName([string]$PresetName, $EpList) {
    if (-not $EpList -or $EpList.Count -eq 0) { return '' }
    $pLow = $PresetName.ToLowerInvariant()
    $bestName = $EpList[0].name
    $bestScore = -1
    foreach ($ep in $EpList) {
        $eLow = $ep.name.ToLowerInvariant()
        if ($eLow -eq $pLow) { return $ep.name }
        $score = 0
        foreach ($tok in ($eLow -split '[^a-z0-9]+')) {
            if ($tok.Length -lt 2) { continue }
            if ($pLow -match [regex]::Escape($tok)) { $score += 10 }
        }
        if ($pLow -match '\bhc\b|holy' -and $eLow -match 'holy') { $score += 8 }
        if ($pLow -match 'disc' -and $eLow -match 'disc') { $score += 8 }
        if ($pLow -match 'aff' -and $eLow -match 'affliction|shadow') { $score += 8 }
        if ($pLow -match 'destro' -and $eLow -match 'fire|destro') { $score += 8 }
        if ($pLow -match 'demo' -and $eLow -match 'shadow|fire') { $score += 4 }
        if ($pLow -match 'combat|sinister|ss|venom|sword' -and $eLow -match 'sinister') { $score += 8 }
        if ($pLow -match 'backstab|\bbs\b|dagger' -and $eLow -match 'dagger') { $score += 8 }
        if ($pLow -match 'muti|asn' -and $eLow -match 'assassination') { $score += 8 }
        if ($pLow -match 'sub|hemo' -and $eLow -match 'subtlety') { $score += 8 }
        if ($score -gt $bestScore) {
            $bestScore = $score
            $bestName = $ep.name
        }
    }
    return $bestName
}

Write-Host '[3/5] Discovering specs and fetching presets from wowsims/forever...'
$specPaths = @{}
foreach ($node in $treeInfo['tree']) {
    if ($node['type'] -ne 'blob') { continue }
    $p = [string]$node['path']
    if ($p -match '^ui/specs/([^/]+/[^/]+)/(.+)$') {
        $sid = $Matches[1]
        if (-not $specPaths.ContainsKey($sid)) { $specPaths[$sid] = New-Object System.Collections.ArrayList }
        [void]$specPaths[$sid].Add($p)
    }
}

$specsOut = New-Object System.Collections.ArrayList
$totalPresets = 0
$totalGearItems = 0

foreach ($sid in ($specPaths.Keys | Sort-Object)) {
    $files = $specPaths[$sid]
    if (($files -notcontains "ui/specs/$sid/spec.ts") -and ($files -notcontains "ui/specs/$sid/presets.ts")) { continue }
    if ($sid -match '/shared$') { continue }
    $meta = if ($SpecCatalog.ContainsKey($sid)) {
        $SpecCatalog[$sid]
    } else {
        $parts = $sid -split '/'
        @{ classKey = $parts[0]; className = (To-TitleLabel $parts[0]); specName = (To-TitleLabel $parts[1]); role = 'DPS' }
    }
    $presetsTs = ''
    if ($files -contains "ui/specs/$sid/presets.ts") {
        $presetsTs = Fetch-Text ($RawBase + "ui/specs/$sid/presets.ts")
        $presetsTs = [regex]::Replace($presetsTs, '(?m)^[ \t]*//.*$', '')
    }

    # Parse defaults.siml (+ any `use "..."`) FIRST so Defaults.talents is available
    $defaultConsumes = Parse-PresetsTsConsumables $presetsTs
    $defaultsSimlPath = "ui/specs/$sid/defaults.siml"
    $defaultsParsed = $null
    if ($files -contains $defaultsSimlPath) {
        $defaultsParsed = Parse-SimlDocument (Fetch-Text ($RawBase + $defaultsSimlPath))
        foreach ($u in $defaultsParsed.uses) {
            $uPath = "ui/specs/$sid/$u"
            if ($files -contains $uPath) {
                $sub = Parse-SimlDocument (Fetch-Text ($RawBase + $uPath))
                if (-not $defaultsParsed.talents -and $sub.talents) { $defaultsParsed.talents = $sub.talents }
                if ($defaultsParsed.gearLines.Count -eq 0 -and $sub.gearLines.Count -gt 0) { $defaultsParsed.gearLines = $sub.gearLines }
                if ($defaultsParsed.consumables.Count -eq 0 -and $sub.consumables.Count -gt 0) { $defaultsParsed.consumables = $sub.consumables }
            }
        }
        if ($defaultsParsed.consumables.Count -gt 0) {
            foreach ($ck in $defaultsParsed.consumables.Keys) {
                $defaultConsumes[$ck] = $defaultsParsed.consumables[$ck]
            }
        }
    }
    if ($SpecConsumableFallbacks.ContainsKey($sid)) {
        $fbMap = $SpecConsumableFallbacks[$sid]
        foreach ($fk in $fbMap.Keys) {
            if (-not $defaultConsumes.Contains($fk)) {
                $cid = [int]$fbMap[$fk]
                $cObj = if ($consumablesById.ContainsKey($cid)) { $consumablesById[$cid] } elseif ($itemsById.ContainsKey($cid)) { $itemsById[$cid] } else { $null }
                if ($cObj) { $defaultConsumes[$fk] = Format-ResolvedConsumable $cObj 'wowsims' }
            }
        }
    }

    # Parse presets.ts labels for gear files, talents, builds, and consumes
    $gearLabelMap = @{}
    $gearVarMap = @{}
    foreach ($gm in [regex]::Matches($presetsTs, "import\s+(\w+)\s+from\s+['""]\./(gear_sets/[^'""]+)['""]")) {
        $varName = $gm.Groups[1].Value
        $relPath = $gm.Groups[2].Value
        $lm = [regex]::Match($presetsTs, "(?:export\s+)?const\s+(\w+)\s*=\s*PresetUtils\.makePresetGear\(\s*['""]([^'""]+)['""]\s*,\s*$varName(?:\s*,\s*\{[^}]*group\s*:\s*['""]([^'""]+)['""])?")
        if ($lm.Success) {
            $gearVarMap["ui/specs/$sid/$relPath"] = $lm.Groups[1].Value
            $lbl = $lm.Groups[2].Value
            if ($lm.Groups[3].Success -and $lm.Groups[3].Value) {
                $lbl = "$($lm.Groups[3].Value) - $lbl"
            }
            $gearLabelMap["ui/specs/$sid/$relPath"] = $lbl
        }
    }

    $talentsList = New-Object System.Collections.ArrayList
    $talentVarToString = @{}
    $talentNameByString = @{}
    $seenTalentStrings = New-Object System.Collections.Generic.HashSet[string]
    $addTalentEntry = {
        param([string]$tName, [string]$tStr)
        if (-not $tStr) { return }
        if (-not $seenTalentStrings.Contains($tStr)) {
            [void]$seenTalentStrings.Add($tStr)
            $talentNameByString[$tStr] = $tName
            [void]$talentsList.Add([ordered]@{ name = $tName; talents = $tStr; split = (Compute-TalentSplit $tStr) })
        }
    }

    foreach ($tm in [regex]::Matches($presetsTs, "(?:(?:export\s+)?const\s+(\w+)\s*=\s*(?:PresetUtils\.)?)?makePresetTalents\(\s*['""]([^'""]+)['""]\s*,\s*SavedTalents\.create\(\s*\{\s*talentsString\s*:\s*['""]([^'""]+)['""]")) {
        $tVar = $tm.Groups[1].Value; $tName = $tm.Groups[2].Value; $tStr = $tm.Groups[3].Value
        if ($tVar) { $talentVarToString[$tVar] = $tStr }
        & $addTalentEntry $tName $tStr
    }
    foreach ($tm in [regex]::Matches($presetsTs, "(?:(?:export\s+)?const\s+(\w+)\s*=\s*(?:PresetUtils\.)?)?makePresetTalents\(\s*['""]([^'""]+)['""]\s*,\s*['""]([^'""]*)['""]\s*\)")) {
        $tVar = $tm.Groups[1].Value; $tName = $tm.Groups[2].Value; $tStr = $tm.Groups[3].Value
        if ($tVar -and $tStr) { $talentVarToString[$tVar] = $tStr }
        & $addTalentEntry $tName $tStr
    }
    foreach ($tm in [regex]::Matches($presetsTs, "(?:(?:export\s+)?const\s+(\w+)\s*=\s*(?:PresetUtils\.)?)?makePresetTalents\(\s*['""]([^'""]+)['""]\s*,\s*Defaults\.talents\s*\)")) {
        $tVar = $tm.Groups[1].Value; $tName = $tm.Groups[2].Value
        $tStr = if ($defaultsParsed -and $defaultsParsed.talents) { $defaultsParsed.talents } else { '' }
        if ($tVar -and $tStr) { $talentVarToString[$tVar] = $tStr }
        & $addTalentEntry $tName $tStr
    }
    foreach ($tm in [regex]::Matches($presetsTs, "const\s+(\w+)\s*=\s*\{\s*name\s*:\s*['""]([^'""]+)['""]\s*,\s*data\s*:\s*SavedTalents\.create\(\s*\{\s*talentsString\s*:\s*['""]([^'""]+)['""]")) {
        $tVar = $tm.Groups[1].Value; $tName = $tm.Groups[2].Value; $tStr = $tm.Groups[3].Value
        if ($tVar) { $talentVarToString[$tVar] = $tStr }
        & $addTalentEntry $tName $tStr
    }

    # Parse imported builds/*.siml and builds/*.build.json variables
    $buildVarToData = @{}
    foreach ($im in [regex]::Matches($presetsTs, "import\s+(\w+)\s+from\s+['""]\./(builds/[^'""]+)['""]")) {
        $vName = $im.Groups[1].Value
        $bPath = "ui/specs/$sid/$($im.Groups[2].Value)"
        if ($bPath -match '\.siml$' -and ($files -contains $bPath)) {
            $bp = Parse-SimlDocument (Fetch-Text ($RawBase + $bPath))
            if ($bp.talents) { $buildVarToData[$vName] = @{ talents = $bp.talents; path = $bPath } }
        } elseif ($bPath -match '\.build\.json$' -and ($files -contains $bPath)) {
            $bj = Parse-FastJson (Fetch-Text ($RawBase + $bPath))
            $ts = if ($bj.ContainsKey('player') -and $bj['player'].ContainsKey('talentsString')) { [string]$bj['player']['talentsString'] } else { '' }
            if ($ts) { $buildVarToData[$vName] = @{ talents = $ts; path = $bPath; json = $bj } }
        }
    }
    foreach ($tm in [regex]::Matches($presetsTs, "(?:export\s+)?const\s+(\w+)\s*=\s*talentsOf\(\s*['""]([^'""]+)['""]\s*,\s*(\w+)\s*\)")) {
        $tVar = $tm.Groups[1].Value; $tName = $tm.Groups[2].Value; $jVar = $tm.Groups[3].Value
        if ($buildVarToData.ContainsKey($jVar)) {
            $tStr = $buildVarToData[$jVar].talents
            $talentVarToString[$tVar] = $tStr
            & $addTalentEntry $tName $tStr
        }
    }

    $gearVarToTalent = @{}
    $officialBuilds = New-Object System.Collections.ArrayList
    $epParsed = Parse-PresetsTsEpWeights $presetsTs $sid
    $epVarToName = $epParsed.varToName
    $buildNameToEp = @{}
    $gearVarToEp = @{}

    foreach ($bm in [regex]::Matches($presetsTs, "makePresetBuild\(\s*['""]([^'""]+)['""]\s*,\s*\{([\s\S]*?)\}\s*\)")) {
        $bName = $bm.Groups[1].Value
        $bBody = $bm.Groups[2].Value
        $grpM = [regex]::Match($bBody, "\bgroup\s*:\s*['""]([^'""]+)['""]")
        $gm2 = [regex]::Match($bBody, "\bgear\s*:\s*(\w+)")
        $tm2 = [regex]::Match($bBody, "\btalents\s*:\s*(\w+)")
        $em2 = [regex]::Match($bBody, "\bepWeights\s*:\s*(\w+)")
        $bGroup = if ($grpM.Success) { $grpM.Groups[1].Value } else { '' }
        $gVar = if ($gm2.Success) { $gm2.Groups[1].Value } else { '' }
        $tVar = if ($tm2.Success) { $tm2.Groups[1].Value } else { '' }
        $eVar = if ($em2.Success) { $em2.Groups[1].Value } else { '' }
        $epName = if ($eVar -and $epVarToName.ContainsKey($eVar)) { $epVarToName[$eVar] } else { '' }
        if ($epName) {
            $buildNameToEp[$bName] = $epName
            if ($gVar -and -not $gearVarToEp.ContainsKey($gVar)) { $gearVarToEp[$gVar] = $epName }
        }
        $tStr = if ($tVar -and $talentVarToString.ContainsKey($tVar)) { $talentVarToString[$tVar] } else { '' }
        if ($gVar -and $tStr -and -not $gearVarToTalent.ContainsKey($gVar)) { $gearVarToTalent[$gVar] = $tStr }
        [void]$officialBuilds.Add(@{ name = $bName; group = $bGroup; gearVar = $gVar; epName = $epName; talents = $tStr; talentName = $(if ($tStr -and $talentNameByString.ContainsKey($tStr)) { $talentNameByString[$tStr] } else { $bName }) })
    }
    foreach ($bm in [regex]::Matches($presetsTs, "\bbuild\(\s*['""]([^'""]+)['""]\s*,\s*(\w+)(?:\s*,\s*(?:\{[^}]*\bgear\s*:\s*(\w+)[^}]*\}|(\w+)))?\s*\)")) {
        $bName = $bm.Groups[1].Value
        $sVar = $bm.Groups[2].Value
        $gVar = if ($bm.Groups[3].Success -and $bm.Groups[3].Value) { $bm.Groups[3].Value } elseif ($bm.Groups[4].Success) { $bm.Groups[4].Value } else { '' }
        if ($buildVarToData.ContainsKey($sVar)) {
            $tStr = $buildVarToData[$sVar].talents
            & $addTalentEntry $bName $tStr
            if ($gVar -and -not $gearVarToTalent.ContainsKey($gVar)) { $gearVarToTalent[$gVar] = $tStr }
            [void]$officialBuilds.Add(@{ name = $bName; group = ''; gearVar = $gVar; epName = ''; talents = $tStr; talentName = $(if ($talentNameByString.ContainsKey($tStr)) { $talentNameByString[$tStr] } else { $bName }) })
        }
    }
    foreach ($bm in [regex]::Matches($presetsTs, "makePresetBuildFromJSON\(\s*['""]([^'""]+)['""]\s*,\s*[^,]+,\s*(\w+)(?:\s*,\s*\{[^}]*\bgear\s*:\s*(\w+)[^}]*\})?")) {
        $bName = $bm.Groups[1].Value
        $jVar = $bm.Groups[2].Value
        $gVar = if ($bm.Groups[3].Success) { $bm.Groups[3].Value } else { '' }
        if ($buildVarToData.ContainsKey($jVar)) {
            $tStr = $buildVarToData[$jVar].talents
            if ($tStr -and -not $seenTalentStrings.Contains($tStr)) {
                & $addTalentEntry ($bName -replace '\s+Testing$', '') $tStr
            }
        }
    }

    # Parse remaining builds/*.siml and builds/*.build.json for talents BEFORE defaults fallback
    foreach ($f in ($files | Sort-Object)) {
        if ($f -match '/builds/([^/]+)\.siml$') {
            $bParsed = Parse-SimlDocument (Fetch-Text ($RawBase + $f))
            if ($bParsed.talents) { & $addTalentEntry (To-TitleLabel $Matches[1]) $bParsed.talents }
        } elseif ($f -match '/builds/([^/]+)\.build\.json$') {
            $bJson = Parse-FastJson (Fetch-Text ($RawBase + $f))
            $bName = (To-TitleLabel $Matches[1]) -replace '\s+Testing$', ''
            if ($bJson.ContainsKey('player') -and $bJson['player'].ContainsKey('talentsString')) {
                & $addTalentEntry $bName ([string]$bJson['player']['talentsString'])
            }
        }
    }

    if ($defaultsParsed -and $defaultsParsed.talents) {
        & $addTalentEntry 'Default' $defaultsParsed.talents
    }

    # Collect gear files (prefer presets.ts-referenced files, skip *_item_swap and < 4 slot swap sets)
    $presetsList = New-Object System.Collections.ArrayList
    $gearFiles = @($files | Where-Object { $_ -match '/gear_sets/.*\.(gear\.siml|gear\.json)$' -and $_ -notmatch '_item_swap\.' } | Sort-Object)
    if ($gearVarMap.Count -gt 0) {
        $referencedGear = @($gearFiles | Where-Object { $gearVarMap.ContainsKey($_) })
        if ($referencedGear.Count -gt 0) { $gearFiles = $referencedGear }
    }
    $labelCounts = @{}
    foreach ($gf in $gearFiles) {
        $l = if ($gearLabelMap.ContainsKey($gf)) { $gearLabelMap[$gf] } else { To-TitleLabel (Split-Path -Leaf $gf) }
        $labelCounts[$l] = $(if ($labelCounts.ContainsKey($l)) { $labelCounts[$l] + 1 } else { 1 })
    }
    $resolvedGearSets = New-Object System.Collections.ArrayList
    $gearSlotsByVar = @{}
    foreach ($gf in $gearFiles) {
        $raw = Fetch-Text ($RawBase + $gf)
        $slots = $null
        if ($gf.EndsWith('.gear.siml')) {
            $parsed = Parse-SimlDocument $raw
            $slots = Parse-SimlGearLines $parsed.gearLines
        } else {
            $gJson = Parse-FastJson $raw
            $slots = Parse-JsonGear $gJson
        }
        if ($slots -and $slots.Count -ge 4) {
            $fileName = Split-Path -Leaf $gf
            $mapped = if ($gearLabelMap.ContainsKey($gf)) { $gearLabelMap[$gf] } else { '' }
            $fallbackLabel = if ($fileName -match '^bis_(.+)\.gear\.(json|siml)$') {
                'Phase 1 ' + (To-TitleLabel $Matches[1])
            } elseif ($fileName -match '^prebis_(.+)\.gear\.(json|siml)$') {
                'Pre-BiS ' + (To-TitleLabel $Matches[1])
            } else {
                To-TitleLabel $fileName
            }
            $label = if ($mapped -and $labelCounts[$mapped] -eq 1) { $mapped } else { $fallbackLabel }
            $gVar = if ($gearVarMap.ContainsKey($gf)) { $gearVarMap[$gf] } else { '' }
            if ($gVar) { $gearSlotsByVar[$gVar] = $slots }
            [void]$resolvedGearSets.Add(@{ path = $gf; label = $label; gVar = $gVar; slots = $slots })
        }
    }

    # Build presets from distinct official playstyle builds + uncovered gear sets
    $distinctPlaystyleBuilds = @($officialBuilds | Where-Object {
        $_.gearVar -and $gearSlotsByVar.ContainsKey($_.gearVar) -and ($_.name -notmatch '^(Pre-?BiS|Pre-?Raid|BiS|Default)$')
    })
    $coveredGearVars = New-Object System.Collections.Generic.HashSet[string]
    $seenPresetNames = New-Object System.Collections.Generic.HashSet[string]

    if ($distinctPlaystyleBuilds.Count -ge 2) {
        foreach ($ob in $distinctPlaystyleBuilds) {
            if ($seenPresetNames.Contains($ob.name)) { continue }
            [void]$seenPresetNames.Add($ob.name)
            [void]$coveredGearVars.Add($ob.gearVar)
            $srcSlots = $gearSlotsByVar[$ob.gearVar]
            $clonedSlots = [ordered]@{}
            foreach ($sk in $srcSlots.Keys) { $clonedSlots[$sk] = $srcSlots[$sk] }
            $pTal = if ($ob.talents) { $ob.talents } elseif ($talentsList.Count -gt 0) { $talentsList[0].talents } else { '' }
            $pTalName = if ($pTal -and $talentNameByString.ContainsKey($pTal)) { $talentNameByString[$pTal] } else { $ob.talentName }
            $phase = Classify-Phase $ob.name $clonedSlots
            $totalPresets++
            $totalGearItems += $clonedSlots.Count
            $matchedEp = if ($ob.epName) { $ob.epName } elseif ($buildNameToEp.ContainsKey($ob.name)) { $buildNameToEp[$ob.name] } elseif ($gearVarToEp.ContainsKey($ob.gearVar)) { $gearVarToEp[$ob.gearVar] } else { Match-EpPresetName $ob.name $epParsed.list }
            [void]$presetsList.Add([ordered]@{
                id           = (To-Slug ($sid + '_' + $ob.name))
                name         = $ob.name
                phase        = $phase
                talents      = $pTal
                talentName   = $pTalName
                talentSplit  = (Compute-TalentSplit $pTal)
                epPresetName = $matchedEp
                note         = ''
                origin       = 'wowsims'
                slots        = $clonedSlots
                consumables  = $defaultConsumes
            })
        }
    }

    foreach ($gs in $resolvedGearSets) {
        if ($gs.gVar -and $coveredGearVars.Contains($gs.gVar)) {
            # If this gear set is only a cheap/secondary set not listed in distinctPlaystyleBuilds, still keep if uncovered
            continue
        }
        if ($seenPresetNames.Contains($gs.label)) { continue }
        [void]$seenPresetNames.Add($gs.label)
        $phase = Classify-Phase $gs.label $gs.slots
        $pickedTalent = Select-TalentForPreset $gs.label $gs.gVar $gearVarToTalent $talentsList
        $tName = if ($pickedTalent -and $talentNameByString.ContainsKey($pickedTalent)) { $talentNameByString[$pickedTalent] } elseif ($talentsList.Count -gt 0) { $talentsList[0].name } else { '' }
        $totalPresets++
        $totalGearItems += $gs.slots.Count
        $matchedEp = if ($gs.gVar -and $gearVarToEp.ContainsKey($gs.gVar)) { $gearVarToEp[$gs.gVar] } elseif ($buildNameToEp.ContainsKey($gs.label)) { $buildNameToEp[$gs.label] } else { Match-EpPresetName $gs.label $epParsed.list }
        [void]$presetsList.Add([ordered]@{
            id           = (To-Slug ($sid + '_' + $gs.label))
            name         = $gs.label
            phase        = $phase
            talents      = $pickedTalent
            talentName   = $tName
            talentSplit  = (Compute-TalentSplit $pickedTalent)
            epPresetName = $matchedEp
            note         = ''
            origin       = 'wowsims'
            slots        = $gs.slots
            consumables  = $defaultConsumes
        })
    }

    # Special case: priest/healer has 1 preraid gear set + 2 distinct talent builds (Disc / Holy)
    if ($sid -eq 'priest/healer' -and $presetsList.Count -eq 1 -and $talentsList.Count -ge 2) {
        $baseSlots = $presetsList[0].slots
        $presetsList.Clear()
        $totalPresets--
        $totalGearItems -= $baseSlots.Count
        foreach ($pt in $talentsList) {
            $pName = "$($pt.name) (Pre-Raid)"
            $clonedSlots = [ordered]@{}
            foreach ($sk in $baseSlots.Keys) { $clonedSlots[$sk] = $baseSlots[$sk] }
            $totalPresets++
            $totalGearItems += $clonedSlots.Count
            [void]$presetsList.Add([ordered]@{
                id           = (To-Slug ($sid + '_' + $pName))
                name         = $pName
                phase        = 'Pre-Raid'
                talents      = $pt.talents
                talentName   = $pt.name
                talentSplit  = $pt.split
                epPresetName = (Match-EpPresetName $pName $epParsed.list)
                note         = ''
                origin       = 'wowsims'
                slots        = $clonedSlots
                consumables  = $defaultConsumes
            })
        }
    }

    $hasDefaultNamed = @($presetsList | Where-Object { $_.name -match '^(Default|Phase 1 BiS)' }).Count -gt 0
    $usesDefaultsEquip = ($presetsTs -match 'DefaultsJson\.player\.equipment')
    if ((-not $hasDefaultNamed -and ($usesDefaultsEquip -or $presetsList.Count -le 1)) -and $defaultsParsed -and $defaultsParsed.gearLines.Count -gt 0) {
        $slots = Parse-SimlGearLines $defaultsParsed.gearLines
        if ($slots.Count -gt 0) {
            $defPresetName = 'Default BiS'
            if ($presetsTs -match "makePresetGear\(\s*['""]([^'""]+)['""]\s*,\s*DefaultsJson\.player\.equipment") {
                $defPresetName = $Matches[1]
            }
            $phase = Classify-Phase $defPresetName $slots
            $defTal = if ($defaultsParsed.talents) { $defaultsParsed.talents } elseif ($talentsList.Count -gt 0) { $talentsList[0].talents } else { '' }
            $tName = if ($defTal -and $talentNameByString.ContainsKey($defTal)) { $talentNameByString[$defTal] } else { '' }
            $totalPresets++
            $totalGearItems += $slots.Count
            $defObj = [ordered]@{
                id           = (To-Slug ($sid + '_' + $defPresetName))
                name         = $defPresetName
                phase        = $phase
                talents      = $defTal
                talentName   = $tName
                talentSplit  = (Compute-TalentSplit $defTal)
                epPresetName = (Match-EpPresetName $defPresetName $epParsed.list)
                note         = 'From defaults.siml'
                origin       = 'wowsims'
                slots        = $slots
                consumables  = $defaultConsumes
            }
            $presetsList.Insert(0, $defObj)
        }
    }

    $sixtyEp = Build-SixtySimEpProfiles $sid
    if ($sixtyEp -and $sixtyEp.Count -gt 0) {
        $mergedEp = New-Object System.Collections.ArrayList
        $onlyCalibrated = ($epParsed.list.Count -gt 0 -and @($epParsed.list | Where-Object { $_.source -ne 'calibrated' }).Count -eq 0)
        if (-not $onlyCalibrated) {
            foreach ($ew in $epParsed.list) { [void]$mergedEp.Add($ew) }
        }
        foreach ($sw in $sixtyEp) { [void]$mergedEp.Add($sw) }
        $epParsed.list = @($mergedEp)
    }

    [void]$specsOut.Add([ordered]@{
        id                 = $sid
        classKey           = $meta.classKey
        className          = $meta.className
        specName           = $meta.specName
        role               = $meta.role
        wowsimsUrl         = "https://www.wowsims.com/forever/$sid/"
        note               = ''
        talents            = @($talentsList)
        epWeights          = $epParsed.list
        defaultConsumables = $defaultConsumes
        presets            = $presetsList
    })
}

Write-Host '[3.5/5] Merging Wowhead Forever Healer BiS guides (data/wowhead-healers.json)...'
$whPath = Join-Path $ProjectRoot 'data\wowhead-healers.json'
if (Test-Path $whPath) {
    $whDoc = Parse-FastJson ([System.IO.File]::ReadAllText($whPath, $Script:Utf8NoBom))
    if ($whDoc -and $whDoc.ContainsKey('specs')) {
        foreach ($specId in $whDoc['specs'].Keys) {
            $whSpec = $whDoc['specs'][$specId]
            $targetSpec = $specsOut | Where-Object { $_.id -eq $specId } | Select-Object -First 1
            if (-not $targetSpec) { continue }
            if ($whSpec.ContainsKey('guideUrl') -and $whSpec['guideUrl']) { $targetSpec['wowheadGuideUrl'] = [string]$whSpec['guideUrl'] }
            if ($whSpec.ContainsKey('enchantsGuideUrl') -and $whSpec['enchantsGuideUrl']) { $targetSpec['wowheadEnchantsUrl'] = [string]$whSpec['enchantsGuideUrl'] }
            if ($whSpec.ContainsKey('note') -and $whSpec['note']) { $targetSpec['note'] = [string]$whSpec['note'] }

            if ($whSpec.ContainsKey('consumables') -and $whSpec['consumables']) {
                $whCons = $whSpec['consumables']
                $cMap = @{ flask='flask'; food='food'; resourcePot='resource_pot'; offensivePot='offensive_pot'; conjured='conjured'; mhImbue='mh_imbue'; ohImbue='oh_imbue'; explosive='explosive' }
                foreach ($k in $cMap.Keys) {
                    $tKey = $cMap[$k]
                    if ($whCons.ContainsKey($k) -and $whCons[$k] -and -not $targetSpec.defaultConsumables.Contains($tKey)) {
                        $cn = ([string]$whCons[$k]).ToLowerInvariant()
                        if ($consumablesByName.ContainsKey($cn)) {
                            $targetSpec.defaultConsumables[$tKey] = Format-ResolvedConsumable $consumablesByName[$cn] 'wowhead'
                        } elseif ($itemsByName.ContainsKey($cn)) {
                            $targetSpec.defaultConsumables[$tKey] = Format-ResolvedConsumable $itemsByName[$cn] 'wowhead'
                        }
                    }
                }
                if ($whCons.ContainsKey('elixirs') -and -not $targetSpec.defaultConsumables.Contains('elixir')) {
                    $elArr = @()
                    foreach ($en in $whCons['elixirs']) {
                        $enl = ([string]$en).ToLowerInvariant()
                        if ($consumablesByName.ContainsKey($enl)) { $elArr += Format-ResolvedConsumable $consumablesByName[$enl] 'wowhead' }
                    }
                    if ($elArr.Count -gt 0) { $targetSpec.defaultConsumables['elixir'] = $elArr }
                }
            }

            if ($whSpec.ContainsKey('replaceExistingPresets') -and $whSpec['replaceExistingPresets']) {
                foreach ($oldPr in $targetSpec.presets) {
                    $totalPresets--
                    $totalGearItems -= $oldPr.slots.Count
                }
                $targetSpec.presets.Clear()
            }

            if ($whSpec.ContainsKey('presets')) {
                foreach ($wp in $whSpec['presets']) {
                    $pName = [string]$wp['name']
                    $pSlots = [ordered]@{}
                    if ($wp.ContainsKey('slots')) {
                        foreach ($sk in $wp['slots'].Keys) {
                            $ws = $wp['slots'][$sk]
                            $iid = [int]$ws['itemId']
                            if (-not $itemsById.ContainsKey($iid)) { continue }
                            $rawWhItem = $itemsById[$iid]
                            if (Is-AllianceOnlyItem $rawWhItem) {
                                if ($allianceToHordeMirror.ContainsKey($iid)) { $rawWhItem = $allianceToHordeMirror[$iid] }
                            }
                            $resolvedItem = Format-ResolvedItem $rawWhItem $null 'wowhead'
                            $resolvedEnc = $null
                            if ($ws.ContainsKey('enchantEffectId') -and $ws['enchantEffectId']) {
                                $eid = [int]$ws['enchantEffectId']
                                if ($enchantsByEffectId.ContainsKey($eid)) {
                                    $resolvedEnc = Format-ResolvedEnchant $enchantsByEffectId[$eid] 'wowhead'
                                }
                            }
                            $altsArr = @()
                            if ($ws.ContainsKey('altIds') -and $ws['altIds']) {
                                foreach ($aid in $ws['altIds']) {
                                    $aidInt = [int]$aid
                                    if ($itemsById.ContainsKey($aidInt)) {
                                        $rawAlt = $itemsById[$aidInt]
                                        if (Is-AllianceOnlyItem $rawAlt) {
                                            if ($allianceToHordeMirror.ContainsKey($aidInt)) { $rawAlt = $allianceToHordeMirror[$aidInt] }
                                            else { continue }
                                        }
                                        $afmt = Format-ResolvedItem $rawAlt $null 'wowhead'
                                        $afmt['badge'] = 'Wowhead Alt'
                                        $altsArr += $afmt
                                    }
                                }
                            }
                            $pSlots[$sk] = [ordered]@{
                                item     = $resolvedItem
                                enchant  = $resolvedEnc
                                alts     = @($altsArr)
                                note     = $(if ($ws.ContainsKey('note')) { [string]$ws['note'] } else { '' })
                                lootPrio = ''
                            }
                        }
                    }
                    $pTal = if ($wp.ContainsKey('talents')) { [string]$wp['talents'] } else { '' }
                    $pTalName = if ($wp.ContainsKey('talentName')) { [string]$wp['talentName'] } else { $pName }
                    $whConsClone = [ordered]@{}
                    foreach ($ck in $targetSpec.defaultConsumables.Keys) { $whConsClone[$ck] = $targetSpec.defaultConsumables[$ck] }
                    $newPr = [ordered]@{
                        id               = (To-Slug ($specId + '_' + $pName))
                        name             = $pName
                        phase            = $(if ($wp.ContainsKey('phase')) { [string]$wp['phase'] } else { 'Pre-Raid' })
                        talents          = $pTal
                        talentName       = $pTalName
                        talentSplit      = (Compute-TalentSplit $pTal)
                        note             = $(if ($wp.ContainsKey('note')) { [string]$wp['note'] } else { '' })
                        origin           = 'wowhead'
                        guideUrl         = $(if ($wp.ContainsKey('guideUrl') -and $wp['guideUrl']) { [string]$wp['guideUrl'] } elseif ($whSpec.ContainsKey('guideUrl')) { [string]$whSpec['guideUrl'] } else { '' })
                        enchantsGuideUrl = $(if ($wp.ContainsKey('enchantsGuideUrl') -and $wp['enchantsGuideUrl']) { [string]$wp['enchantsGuideUrl'] } elseif ($whSpec.ContainsKey('enchantsGuideUrl')) { [string]$whSpec['enchantsGuideUrl'] } else { '' })
                        slots            = $pSlots
                        consumables      = $whConsClone
                    }
                    [void]$targetSpec.presets.Add($newPr)
                    $totalPresets++
                    $totalGearItems += $pSlots.Count
                }
            }
        }
    }
}

Write-Host '[3.55/5] Syncing XnWLK Warlock BiS (github.com/XNWLK/BIS)...'
try {
    $xnHtml = Fetch-Text 'https://raw.githubusercontent.com/XNWLK/BIS/main/index.html'
    $xnMatch = [regex]::Match($xnHtml, '<script[^>]*id="data"[^>]*>([\s\S]*?)</script>')
    if ($xnMatch.Success) {
        $xnDoc = Parse-FastJson $xnMatch.Groups[1].Value
        $warlockSpec = $specsOut | Where-Object { $_.id -eq 'warlock/dps' } | Select-Object -First 1
        if ($warlockSpec -and $xnDoc) {
            $xnEnchants = if ($xnDoc.ContainsKey('enchants')) { $xnDoc['enchants'] } else { @{} }
            $xnSlotMap = @{ 'mainHand' = 'main_hand'; 'offHand' = 'off_hand' }
            $addedXn = New-Object System.Collections.ArrayList

            $matchXnTalent = {
                param([string]$bKey)
                $pat = if ($bKey -match 'wrack') { 'wrack|aff' }
                       elseif ($bKey -match 'fire') { 'fire' }
                       elseif ($bKey -match 'demo') { 'shadow|demo' }
                       else { 'destro' }
                foreach ($te in $warlockSpec.talents) {
                    if ([string]$te.name -match $pat) { return [string]$te.talents }
                }
                if ($warlockSpec.talents.Count -gt 0) { return [string]$warlockSpec.talents[0].talents }
                return ''
            }

            $convertXnGroup = {
                param($buildsArr, [string]$phaseLabel, [string]$hashPrefix)
                if (-not $buildsArr) { return }
                $sortedB = @($buildsArr | Sort-Object { [double]$_['dps'] } -Descending)
                foreach ($b in $sortedB) {
                    $bKey = [string]$b['key']
                    $bShort = [string]$b['short']
                    $bName = "$bShort ($phaseLabel)"
                    $bSlug = $bKey -replace '_', '-'
                    $gUrl = "https://xnwlk.github.io/BIS/#$hashPrefix$bSlug"
                    $isPre = ($phaseLabel -ne 'Phase 1')

                    $pSlots = [ordered]@{}
                    if ($b.ContainsKey('slots') -and $b['slots']) {
                        foreach ($rawSk in $b['slots'].Keys) {
                            $sk = if ($xnSlotMap.ContainsKey($rawSk)) { $xnSlotMap[$rawSk] } else { $rawSk }
                            $iid = [int]$b['slots'][$rawSk]
                            if (-not $itemsById.ContainsKey($iid)) { continue }
                            $rawIt = $itemsById[$iid]
                            $needsSwap = $false
                            if (Is-AllianceOnlyItem $rawIt) {
                                if ($allianceToHordeMirror.ContainsKey($iid)) { $rawIt = $allianceToHordeMirror[$iid] }
                                else { $needsSwap = $true }
                            }
                            $resolvedItem = Format-ResolvedItem $rawIt $null 'xnwlk'

                            $resolvedEnc = $null
                            if ($b.ContainsKey('ench') -and $b['ench'] -and $b['ench'].ContainsKey($rawSk)) {
                                $eLabel = [string]$b['ench'][$rawSk]
                                $eid = 0
                                if ($xnEnchants.ContainsKey($eLabel) -and $xnEnchants[$eLabel].ContainsKey('id') -and $xnEnchants[$eLabel]['id']) {
                                    $eid = [int]$xnEnchants[$eLabel]['id']
                                } elseif ($eLabel -eq 'Minor Speed') {
                                    $eid = 911
                                }
                                if ($eid -gt 0 -and $enchantsByEffectId.ContainsKey($eid)) {
                                    $resolvedEnc = Format-ResolvedEnchant $enchantsByEffectId[$eid] 'xnwlk'
                                }
                            }

                            $altsArr = @()
                            if ($b.ContainsKey('alts') -and $b['alts'] -and $b['alts'].ContainsKey($rawSk)) {
                                $ao = $b['alts'][$rawSk]
                                $candIds = New-Object System.Collections.ArrayList
                                if (-not $isPre -and $ao.ContainsKey('up') -and $ao['up'] -and $ao['up'].ContainsKey('id')) {
                                    [void]$candIds.Add([int]$ao['up']['id'])
                                }
                                if ($ao.ContainsKey('alts') -and $ao['alts']) {
                                    foreach ($ae in $ao['alts']) {
                                        if ($ae.ContainsKey('id')) { [void]$candIds.Add([int]$ae['id']) }
                                    }
                                }
                                $seenAltIds = New-Object System.Collections.Generic.HashSet[int]
                                [void]$seenAltIds.Add([int]$resolvedItem.id)
                                foreach ($aidInt in $candIds) {
                                    if ($altsArr.Count -ge 2) { break }
                                    if (-not $itemsById.ContainsKey($aidInt)) { continue }
                                    $rawAlt = $itemsById[$aidInt]
                                    if (Is-AllianceOnlyItem $rawAlt) {
                                        if ($allianceToHordeMirror.ContainsKey($aidInt)) { $rawAlt = $allianceToHordeMirror[$aidInt] }
                                        else { continue }
                                    }
                                    $afmt = Format-ResolvedItem $rawAlt $null 'xnwlk'
                                    if ($isPre -and $afmt.sourceType -eq 'Raid') { continue }
                                    if (-not $seenAltIds.Add([int]$afmt.id)) { continue }
                                    $afmt['badge'] = 'XnWLK Alt'
                                    $altsArr += $afmt
                                }
                            }

                            $slotEntry = [ordered]@{
                                item     = $resolvedItem
                                enchant  = $resolvedEnc
                                alts     = @($altsArr)
                                note     = ''
                                lootPrio = ''
                            }
                            if ($needsSwap) { $slotEntry['needsHordeSwap'] = $true }
                            $pSlots[$sk] = $slotEntry
                        }
                    }

                    $epName = if ($bKey -match 'wrack') { 'SixtySim P1 - Affliction' }
                              elseif ($bKey -match 'demo') { 'SixtySim P1 - Demonology' }
                              else { 'SixtySim P1 - Destruction' }
                    $pTal = & $matchXnTalent $bKey
                    $consClone = [ordered]@{}
                    foreach ($ck in $warlockSpec.defaultConsumables.Keys) { $consClone[$ck] = $warlockSpec.defaultConsumables[$ck] }

                    [void]$addedXn.Add([ordered]@{
                        id               = (To-Slug ('warlock/dps_' + $bName))
                        name             = $bName
                        phase            = $phaseLabel
                        talents          = $pTal
                        talentName       = $bShort
                        talentSplit      = $(if ($b.ContainsKey('spec')) { [string]$b['spec'] } else { '' })
                        epPresetName     = $epName
                        note             = "XnWLK Warlock Sim ($($b['dps']) DPS - $($b['name']))"
                        origin           = 'xnwlk'
                        guideUrl         = $gUrl
                        enchantsGuideUrl = ''
                        slots            = $pSlots
                        consumables      = $consClone
                    })
                }
            }

            if ($xnDoc.ContainsKey('p1') -and $xnDoc['p1'].ContainsKey('builds')) {
                & $convertXnGroup $xnDoc['p1']['builds'] 'Phase 1' 'p1-'
            }
            if ($xnDoc.ContainsKey('builds')) {
                & $convertXnGroup $xnDoc['builds'] 'Pre-Raid' ''
            }

            if ($addedXn.Count -gt 0) {
                foreach ($oldPr in $warlockSpec.presets) {
                    $totalPresets--
                    $totalGearItems -= $oldPr.slots.Count
                }
                $warlockSpec.presets.Clear()
                foreach ($xp in $addedXn) {
                    [void]$warlockSpec.presets.Add($xp)
                    $totalPresets++
                    $totalGearItems += $xp.slots.Count
                }
                Write-Host ("      Synced {0} XnWLK Warlock presets (Phase 1 + Pre-Raid)." -f $addedXn.Count)
            }
        }
    }
} catch {
    Write-Warning "Could not sync XnWLK Warlock BiS: $_"
}

Write-Host '[3.6/5] Merging Phase 1 Raid BiS presets (data/phase1-bis.json)...'
$p1Path = Join-Path $ProjectRoot 'data\phase1-bis.json'
$sixtySimCredit = ''
if (Test-Path $p1Path) {
    $p1Doc = Parse-FastJson ([System.IO.File]::ReadAllText($p1Path, $Script:Utf8NoBom))
    if ($p1Doc -and $p1Doc.ContainsKey('credit')) { $sixtySimCredit = [string]$p1Doc['credit'] }
    if ($p1Doc -and $p1Doc.ContainsKey('specs')) {
        foreach ($specId in $p1Doc['specs'].Keys) {
            $p1Spec = $p1Doc['specs'][$specId]
            $targetSpec = $specsOut | Where-Object { $_.id -eq $specId } | Select-Object -First 1
            if (-not $targetSpec) { continue }
            $hasOfficialWowsimsP1 = @($targetSpec.presets | Where-Object { ($_.origin -eq 'wowsims' -or $_.origin -eq 'xnwlk') -and $_.phase -eq 'Phase 1' }).Count -gt 0
            if ($hasOfficialWowsimsP1) { continue }

            if ($p1Spec.ContainsKey('presets')) {
                $addedP1 = New-Object System.Collections.ArrayList
                foreach ($wp in $p1Spec['presets']) {
                    $pName = [string]$wp['name']
                    $pOrigin = if ($wp.ContainsKey('origin') -and $wp['origin']) { [string]$wp['origin'] } else { 'sixtysim' }
                    $altBadge = if ($pOrigin -eq 'wowhead') { 'Wowhead Alt' } else { 'SixtySim Alt' }
                    $pSlots = [ordered]@{}
                    if ($wp.ContainsKey('slots')) {
                        foreach ($sk in $wp['slots'].Keys) {
                            $ws = $wp['slots'][$sk]
                            $iid = [int]$ws['itemId']
                            if (-not $itemsById.ContainsKey($iid)) { continue }
                            $rawP1Item = $itemsById[$iid]
                            $slotNote = if ($ws.ContainsKey('note')) { [string]$ws['note'] } else { '' }
                            $needsSwap = $false
                            if (Is-AllianceOnlyItem $rawP1Item) {
                                if ($allianceToHordeMirror.ContainsKey($iid)) { $rawP1Item = $allianceToHordeMirror[$iid] }
                                else { $needsSwap = $true }
                            }
                            $resolvedItem = Format-ResolvedItem $rawP1Item $null $pOrigin
                            $resolvedEnc = $null
                            if ($ws.ContainsKey('enchantEffectId') -and $ws['enchantEffectId']) {
                                $eid = [int]$ws['enchantEffectId']
                                if ($enchantsByEffectId.ContainsKey($eid)) {
                                    $resolvedEnc = Format-ResolvedEnchant $enchantsByEffectId[$eid] $pOrigin
                                }
                            }
                            $altsArr = @()
                            if ($ws.ContainsKey('altIds') -and $ws['altIds']) {
                                foreach ($aid in $ws['altIds']) {
                                    $aidInt = [int]$aid
                                    if ($itemsById.ContainsKey($aidInt)) {
                                        $rawAlt = $itemsById[$aidInt]
                                        if (Is-AllianceOnlyItem $rawAlt) {
                                            if ($allianceToHordeMirror.ContainsKey($aidInt)) { $rawAlt = $allianceToHordeMirror[$aidInt] }
                                            else { continue }
                                        }
                                        $afmt = Format-ResolvedItem $rawAlt $null $pOrigin
                                        $afmt['badge'] = $altBadge
                                        $altsArr += $afmt
                                    }
                                }
                            }
                            $slotEntry = [ordered]@{
                                item     = $resolvedItem
                                enchant  = $resolvedEnc
                                alts     = @($altsArr)
                                note     = $slotNote
                                lootPrio = ''
                            }
                            if ($needsSwap) { $slotEntry['needsHordeSwap'] = $true }
                            $pSlots[$sk] = $slotEntry
                        }
                    }
                    $pTal = if ($wp.ContainsKey('talents')) { [string]$wp['talents'] } else { '' }
                    $pSplit = if ($wp.ContainsKey('talentSplit') -and $wp['talentSplit']) { [string]$wp['talentSplit'] } else { (Compute-TalentSplit $pTal) }
                    $pTalName = if ($wp.ContainsKey('talentName') -and $wp['talentName']) { [string]$wp['talentName'] } else { $pName }
                    $p1ConsClone = [ordered]@{}
                    foreach ($ck in $targetSpec.defaultConsumables.Keys) { $p1ConsClone[$ck] = $targetSpec.defaultConsumables[$ck] }
                    $newPr = [ordered]@{
                        id               = (To-Slug ($specId + '_' + $pName))
                        name             = $pName
                        phase            = $(if ($wp.ContainsKey('phase')) { [string]$wp['phase'] } else { 'Phase 1' })
                        talents          = $pTal
                        talentName       = $pTalName
                        talentSplit      = $pSplit
                        epPresetName     = $(if ($wp.ContainsKey('epPresetName')) { [string]$wp['epPresetName'] } else { '' })
                        note             = $(if ($wp.ContainsKey('note')) { [string]$wp['note'] } else { '' })
                        origin           = $pOrigin
                        guideUrl         = $(if ($wp.ContainsKey('guideUrl') -and $wp['guideUrl']) { [string]$wp['guideUrl'] } else { '' })
                        enchantsGuideUrl = $(if ($wp.ContainsKey('enchantsGuideUrl') -and $wp['enchantsGuideUrl']) { [string]$wp['enchantsGuideUrl'] } else { '' })
                        slots            = $pSlots
                        consumables      = $p1ConsClone
                    }
                    [void]$addedP1.Add($newPr)
                    $totalPresets++
                    $totalGearItems += $pSlots.Count
                }
                for ($idx = $addedP1.Count - 1; $idx -ge 0; $idx--) {
                    $targetSpec.presets.Insert(0, $addedP1[$idx])
                }
            }
        }
    }
}

# Stable-partition each spec's presets so Phase 1 appears before Pre-Raid and Pre-Raid (Budget)
foreach ($sp in $specsOut) {
    if ($sp.presets.Count -le 1) { continue }
    $p1Bucket = @($sp.presets | Where-Object { [string]$_.phase -eq 'Phase 1' })
    $preBucket = @($sp.presets | Where-Object { [string]$_.phase -eq 'Pre-Raid' })
    $otherBucket = @($sp.presets | Where-Object { [string]$_.phase -ne 'Phase 1' -and [string]$_.phase -ne 'Pre-Raid' })
    $sp.presets.Clear()
    foreach ($op in $p1Bucket) { [void]$sp.presets.Add($op) }
    foreach ($op in $preBucket) { [void]$sp.presets.Add($op) }
    foreach ($op in $otherBucket) { [void]$sp.presets.Add($op) }
}

Write-Host '[4/5] Merging custom guild overrides (data/overrides.json)...'
$overridesPath = Join-Path $ProjectRoot 'data\overrides.json'
$overridesMeta = @{ guildName = "OrgrimmarBanden's War Room"; raidLaunchDate = '2026-12-09'; announcement = '' }
if (Test-Path $overridesPath) {
    $ov = Parse-FastJson ([System.IO.File]::ReadAllText($overridesPath, $Script:Utf8NoBom))
    if ($ov.ContainsKey('meta')) { $overridesMeta = $ov['meta'] }
    if ($ov.ContainsKey('specOverrides')) {
        foreach ($specId in $ov['specOverrides'].Keys) {
            $specOv = $ov['specOverrides'][$specId]
            $targetSpec = $specsOut | Where-Object { $_.id -eq $specId } | Select-Object -First 1
            if (-not $targetSpec) { continue }
            if ($specOv.ContainsKey('note') -and $specOv['note']) { $targetSpec.note = [string]$specOv['note'] }
            if ($specOv.ContainsKey('presets')) {
                foreach ($pName in $specOv['presets'].Keys) {
                    $pOv = $specOv['presets'][$pName]
                    $existingPreset = $targetSpec.presets | Where-Object { $_.name -eq $pName } | Select-Object -First 1
                    if (-not $existingPreset) {
                        $newSlots = [ordered]@{}
                        $ovCons = [ordered]@{}
                        foreach ($ck in $targetSpec.defaultConsumables.Keys) { $ovCons[$ck] = $targetSpec.defaultConsumables[$ck] }
                        $existingPreset = [ordered]@{
                            id          = (To-Slug ($specId + '_' + $pName))
                            name        = $pName
                            phase       = $(if ($pOv.ContainsKey('phase')) { [string]$pOv['phase'] } else { 'Pre-Raid' })
                            talents     = $(if ($pOv.ContainsKey('talents')) { [string]$pOv['talents'] } else { '' })
                            talentName  = $(if ($pOv.ContainsKey('talentName')) { [string]$pOv['talentName'] } else { $pName })
                            talentSplit = $(if ($pOv.ContainsKey('talents')) { Compute-TalentSplit ([string]$pOv['talents']) } else { '' })
                            note        = $(if ($pOv.ContainsKey('note')) { [string]$pOv['note'] } else { '' })
                            origin      = 'custom'
                            slots       = $newSlots
                            consumables = $ovCons
                        }
                        [void]$targetSpec.presets.Add($existingPreset)
                        $totalPresets++
                    }
                    if ($pOv.ContainsKey('talents') -and $pOv['talents']) {
                        $existingPreset.talents = [string]$pOv['talents']
                        $existingPreset.talentSplit = Compute-TalentSplit ([string]$pOv['talents'])
                    }
                    if ($pOv.ContainsKey('talentName') -and $pOv['talentName']) { $existingPreset.talentName = [string]$pOv['talentName'] }
                    if ($pOv.ContainsKey('note') -and $pOv['note']) { $existingPreset.note = [string]$pOv['note'] }

                    if ($pOv.ContainsKey('slots')) {
                        foreach ($slotKey in $pOv['slots'].Keys) {
                            $sOv = $pOv['slots'][$slotKey]
                            $resolvedItem = $null
                            if ($sOv.ContainsKey('itemId') -and $itemsById.ContainsKey([int]$sOv['itemId'])) {
                                $resolvedItem = Format-ResolvedItem $itemsById[[int]$sOv['itemId']] $null 'custom'
                            } elseif ($sOv.ContainsKey('itemName')) {
                                $lname = ([string]$sOv['itemName']).ToLowerInvariant()
                                if ($itemsByName.ContainsKey($lname)) {
                                    $resolvedItem = Format-ResolvedItem $itemsByName[$lname] $null 'custom'
                                } else {
                                    $resolvedItem = [ordered]@{
                                        id = 0; name = [string]$sOv['itemName']; icon = 'inv_misc_questionmark'; quality = 3; ilvl = 0
                                        phase = 1; sourceType = 'Custom'; zoneName = 'Guild Override'; bossName = ''; sourceText = 'Guild Override'
                                        statsSummary = ''; origin = 'custom'
                                    }
                                }
                            }
                            $resolvedEnc = $null
                            if ($sOv.ContainsKey('enchantName') -and $sOv['enchantName']) {
                                $ename = ([string]$sOv['enchantName']).ToLowerInvariant()
                                if ($enchantsByName.ContainsKey($ename)) {
                                    $resolvedEnc = Format-ResolvedEnchant $enchantsByName[$ename] 'custom'
                                } else {
                                    $resolvedEnc = [ordered]@{ effectId = 0; name = [string]$sOv['enchantName']; icon = 'spell_holy_greaterheal'; spellId = 0; origin = 'custom' }
                                }
                            }
                            if ($resolvedItem -or $existingPreset.slots.Contains($slotKey)) {
                                $cur = if ($existingPreset.slots.Contains($slotKey)) { $existingPreset.slots[$slotKey] } else {
                                    [ordered]@{ item = $null; enchant = $null; alts = @(); note = ''; lootPrio = '' }
                                }
                                if ($resolvedItem) { $cur.item = $resolvedItem }
                                if ($resolvedEnc) { $cur.enchant = $resolvedEnc }
                                if ($sOv.ContainsKey('note')) { $cur.note = [string]$sOv['note'] }
                                if ($sOv.ContainsKey('lootPrio')) { $cur.lootPrio = [string]$sOv['lootPrio'] }
                                if ($sOv.ContainsKey('alts') -and $sOv['alts']) {
                                    $customAlts = @()
                                    foreach ($altEntry in $sOv['alts']) {
                                        $altName = if ($altEntry -is [string]) { $altEntry } elseif ($altEntry.ContainsKey('itemName')) { [string]$altEntry['itemName'] } else { '' }
                                        if (-not $altName) { continue }
                                        $al = $altName.ToLowerInvariant()
                                        if ($itemsByName.ContainsKey($al)) {
                                            $fmt = Format-ResolvedItem $itemsByName[$al] $null 'custom'
                                            $fmt['badge'] = 'Guild Alt'
                                            $customAlts += $fmt
                                        } else {
                                            $customAlts += [ordered]@{
                                                id = 0; name = $altName; icon = 'inv_misc_questionmark'; quality = 3; ilvl = 0
                                                phase = 1; sourceType = 'Custom'; zoneName = 'Guild Override'; bossName = ''; sourceText = 'Guild Override'
                                                statsSummary = ''; origin = 'custom'; badge = 'Guild Alt'
                                            }
                                        }
                                    }
                                    if ($customAlts.Count -gt 0) { $cur.alts = $customAlts }
                                }
                                $existingPreset.slots[$slotKey] = $cur
                            }
                        }
                    }

                    if ($pOv.ContainsKey('consumables')) {
                        $cOv = $pOv['consumables']
                        $cMap = @{ flask='flask'; food='food'; resourcePot='resource_pot'; offensivePot='offensive_pot'; conjured='conjured'; mhImbue='mh_imbue'; ohImbue='oh_imbue'; explosive='explosive' }
                        foreach ($k in $cMap.Keys) {
                            if ($cOv.ContainsKey($k) -and $cOv[$k]) {
                                $cn = ([string]$cOv[$k]).ToLowerInvariant()
                                $cObj = if ($consumablesByName.ContainsKey($cn)) { Format-ResolvedConsumable $consumablesByName[$cn] 'custom' } else {
                                    [ordered]@{ id = 0; name = [string]$cOv[$k]; icon = 'inv_potion_51'; origin = 'custom' }
                                }
                                $existingPreset.consumables[$cMap[$k]] = $cObj
                            }
                        }
                        if ($cOv.ContainsKey('elixirs')) {
                            $elArr = @()
                            foreach ($en in $cOv['elixirs']) {
                                $enl = ([string]$en).ToLowerInvariant()
                                if ($consumablesByName.ContainsKey($enl)) { $elArr += Format-ResolvedConsumable $consumablesByName[$enl] 'custom' }
                                else { $elArr += [ordered]@{ id = 0; name = [string]$en; icon = 'inv_potion_51'; origin = 'custom' } }
                            }
                            $existingPreset.consumables['elixir'] = $elArr
                        }
                    }
                }
            }
        }
    }
}

foreach ($sp in $specsOut) {
    $seenSpTalents = New-Object System.Collections.Generic.HashSet[string]
    $mergedTalents = New-Object System.Collections.ArrayList
    foreach ($tEntry in $sp.talents) {
        if ($tEntry.talents -and -not $seenSpTalents.Contains($tEntry.talents)) {
            [void]$seenSpTalents.Add($tEntry.talents)
            [void]$mergedTalents.Add($tEntry)
        }
    }
    foreach ($pr in $sp.presets) {
        if ($pr.talents -and -not $seenSpTalents.Contains($pr.talents)) {
            [void]$seenSpTalents.Add($pr.talents)
            $tLbl = if ($pr.Contains('talentName') -and $pr.talentName) { $pr.talentName } else { $pr.name }
            [void]$mergedTalents.Add([ordered]@{ name = $tLbl; talents = $pr.talents; split = (Compute-TalentSplit $pr.talents) })
        }
    }
    $sp.talents = @($mergedTalents)
}

Write-Host '[4.2/5] Fetching 9-class talent trees from wowsims/forever -> data/talents-data.json...'
$talentClasses = @('warrior', 'paladin', 'hunter', 'rogue', 'priest', 'shaman', 'mage', 'warlock', 'druid')
$talentsByClass = [ordered]@{}
$totalTreeTalents = 0
foreach ($ck in $talentClasses) {
    $rawTrees = Parse-FastJson (Fetch-Text ($RawBase + "ui/sim/talents/trees/$ck.json"))
    $treesOut = New-Object System.Collections.ArrayList
    $maxRow = 0
    $maxCol = 0
    foreach ($tr in $rawTrees) {
        $nodesOut = New-Object System.Collections.ArrayList
        foreach ($t in $tr['talents']) {
            $loc = $t['location']
            $r = [int]$loc['rowIdx']
            $c = [int]$loc['colIdx']
            if ($r -gt $maxRow) { $maxRow = $r }
            if ($c -gt $maxCol) { $maxCol = $c }
            $sid = [int]$t['spellId']
            $defId = if ($t.ContainsKey('definitionId')) { [int]$t['definitionId'] } else { 0 }
            $icon = if ($spellIconsById.ContainsKey($sid)) { $spellIconsById[$sid] } else { 'inv_misc_questionmark' }
            $prereq = $null
            if ($t.ContainsKey('prereqLocation') -and $t['prereqLocation']) {
                $pl = $t['prereqLocation']
                $prereq = [ordered]@{ row = [int]$pl['rowIdx']; col = [int]$pl['colIdx'] }
            }
            $totalTreeTalents++
            [void]$nodesOut.Add([ordered]@{
                fieldName    = [string]$t['fieldName']
                name         = [string]$t['fancyName']
                row          = $r
                col          = $c
                maxPoints    = [int]$t['maxPoints']
                spellId      = $sid
                definitionId = $defId
                icon         = $icon
                prereq       = $prereq
            })
        }
        [void]$treesOut.Add([ordered]@{
            name          = [string]$tr['name']
            backgroundUrl = [string]$tr['backgroundUrl']
            talents       = @($nodesOut)
        })
    }
    $talentsByClass[$ck] = [ordered]@{
        rows  = ($maxRow + 1)
        cols  = ($maxCol + 1)
        trees = @($treesOut)
    }
}
Write-Host ("      Loaded {0} classes / {1} talent nodes." -f $talentsByClass.Count, $totalTreeTalents)

Write-Host '[4.5/5] Computing Phase-aware Ranked Alt #1-#4 recommendations...'

$CasterSpecs = @('druid/balance', 'mage/dps', 'priest/dps', 'shaman/elemental', 'warlock/dps')
$HealerSpecs = @('druid/restoration', 'paladin/holy', 'priest/healer', 'shaman/restoration')
$TankSpecs = @('druid/feralbear', 'paladin/protection', 'warrior/protection')
$PhysPureSpecs = @('rogue/dps', 'warrior/dps', 'hunter/dps', 'druid/feralcat')
$PhysHybridSpecs = @('paladin/retribution', 'shaman/enhancement')
$PremierHwlRegex = "^Premier High Warlord's\b"

function Get-SpecRoleBucket([string]$specId) {
    if ($CasterSpecs -contains $specId) { return 'Caster' }
    if ($HealerSpecs -contains $specId) { return 'Healer' }
    if ($TankSpecs -contains $specId) { return 'Tank' }
    if ($specId -eq 'hunter/dps') { return 'Hunter' }
    return 'Melee'
}

function Is-RaidSourceItem($item) {
    if (-not $item.ContainsKey('sources') -or -not $item['sources']) { return $false }
    $hasNonRaid = $false
    $hasRaid = $false
    foreach ($src in $item['sources']) {
        if ($src.ContainsKey('drop') -and $src['drop'].ContainsKey('zoneId')) {
            $zId = [int]$src['drop']['zoneId']
            if ($zonesById.ContainsKey($zId) -and ($RaidZoneNames -contains $zonesById[$zId])) {
                $hasRaid = $true
                continue
            }
        }
        $hasNonRaid = $true
    }
    return ($hasRaid -and -not $hasNonRaid)
}

function Test-RaidOrHighPhase1Item($item) {
    if (Is-RaidSourceItem $item) { return $true }
    $ph = if ($item.ContainsKey('phase')) { [int]$item['phase'] } else { 1 }
    $ilvl = Get-ItemIlvl $item
    $q = if ($item.ContainsKey('quality')) { [int]$item['quality'] } else { 0 }
    $hasSrc = ($item.ContainsKey('sources') -and $item['sources'] -and $item['sources'].Count -gt 0)
    $noSrc = (-not $hasSrc)
    $hasPvpOnly = $false
    if ($hasSrc) {
        $hasPvpOnly = $true
        foreach ($src in $item['sources']) {
            if (-not $src.ContainsKey('pvp')) { $hasPvpOnly = $false; break }
        }
    }
    return ($ph -eq 1 -and $ilvl -ge 65 -and $q -ge 4 -and ($noSrc -or $hasPvpOnly))
}

function Get-StatVal($statsDict, [string]$k) {
    if (-not $statsDict) { return 0.0 }
    if ($statsDict.ContainsKey($k)) { return [double]$statsDict[$k] }
    return 0.0
}

function Test-RoleFilter($cand, [string]$specId, [string]$slotKey) {
    $s = $null
    if ($cand.ContainsKey('scalingOptions') -and $cand['scalingOptions'].ContainsKey('0') -and $cand['scalingOptions']['0'].ContainsKey('stats')) {
        $s = $cand['scalingOptions']['0']['stats']
    }
    $sp = (Get-StatVal $s '5') + (Get-StatVal $s '6') + (Get-StatVal $s '7') + (Get-StatVal $s '8') + (Get-StatVal $s '9') + (Get-StatVal $s '10') + (Get-StatVal $s '11')
    $heal = Get-StatVal $s '4'
    $s5 = Get-StatVal $s '5'
    $s3 = Get-StatVal $s '3'
    $s13 = Get-StatVal $s '13'
    $s31 = Get-StatVal $s '31'
    $hasHealOnly = ($heal -gt 0 -and $s5 -lt ($heal * 0.6))
    $hasPhys = ((Get-StatVal $s '0') -gt 0 -or (Get-StatVal $s '1') -gt 0 -or (Get-StatVal $s '14') -gt 0 -or (Get-StatVal $s '15') -gt 0 -or (Get-StatVal $s '16') -gt 0 -or (Get-StatVal $s '20') -gt 0 -or (Get-StatVal $s '21') -gt 0 -or (Get-StatVal $s '37') -gt 0)
    $hasTank = ((Get-StatVal $s '22') -gt 0 -or (Get-StatVal $s '23') -gt 0 -or (Get-StatVal $s '24') -gt 0 -or (Get-StatVal $s '25') -gt 0 -or (Get-StatVal $s '26') -gt 0)

    if ($CasterSpecs -contains $specId) {
        if (($hasPhys -and $sp -le 0) -or ($hasTank -and $sp -le 0) -or $hasHealOnly) { return $false }
        if (($slotKey -eq 'main_hand' -or $slotKey -eq 'off_hand') -and $sp -le 0 -and $s3 -le 0) { return $false }
    } elseif ($HealerSpecs -contains $specId) {
        if (($hasPhys -or $hasTank) -and $heal -le 0) { return $false }
        if ($heal -le 0 -and $s31 -le 0 -and $s13 -le 0 -and $s3 -le 0) { return $false }
    } elseif ($PhysPureSpecs -contains $specId) {
        if (($sp -gt 0 -or $heal -gt 0 -or $s31 -gt 0) -and -not $hasPhys) { return $false }
        if ($hasTank -and -not $hasPhys) { return $false }
    } elseif ($PhysHybridSpecs -contains $specId) {
        if ($hasHealOnly) { return $false }
        if ($hasTank -and -not $hasPhys) { return $false }
        if (($heal -gt 0 -or $s31 -gt 0) -and -not $hasPhys -and $sp -le 0) { return $false }
    } elseif ($TankSpecs -contains $specId) {
        if ($hasHealOnly) { return $false }
        if ($specId -ne 'paladin/protection' -and ($sp -gt 0 -or $heal -gt 0 -or $s31 -gt 0) -and -not $hasPhys -and -not $hasTank) { return $false }
    }
    return $true
}

function Score-ItemWithEp($cand, $epObj, [string]$slotKey, [bool]$isCasterOrHealer) {
    $baseScore = 0.0
    if ($cand.ContainsKey('scalingOptions') -and $cand['scalingOptions'].ContainsKey('0')) {
        $s0 = $cand['scalingOptions']['0']
        if ($s0.ContainsKey('stats') -and $s0['stats'] -and $epObj.stats) {
            foreach ($k in $s0['stats'].Keys) {
                $ks = [string]$k
                if ($epObj.stats.Contains($ks)) {
                    $w = [double]$epObj.stats[$ks]
                    if ($w -ne 0) { $baseScore += [double]$s0['stats'][$k] * $w }
                }
            }
        }
        if (-not $isCasterOrHealer -and $s0.ContainsKey('unroundedDps') -and [double]$s0['unroundedDps'] -gt 0 -and $epObj.pseudo) {
            $pw = 0.0
            if ($slotKey -eq 'main_hand' -and $epObj.pseudo.Contains('mhDps')) { $pw = [double]$epObj.pseudo['mhDps'] }
            elseif ($slotKey -eq 'off_hand' -and $epObj.pseudo.Contains('ohDps')) { $pw = [double]$epObj.pseudo['ohDps'] }
            elseif ($slotKey -eq 'ranged' -and $epObj.pseudo.Contains('rangedDps')) { $pw = [double]$epObj.pseudo['rangedDps'] }
            if ($pw -ne 0) { $baseScore += [double]$s0['unroundedDps'] * $pw }
        }
    }
    $ilvl = Get-ItemIlvl $cand
    return @{ baseScore = $baseScore; score = ($baseScore + ($ilvl * 0.01)) }
}

function Test-WeaponCompat($candRaw, [string]$specId, [string]$slotKey, [int]$bisHand, [int]$bisWepType, [int]$bisRangedType, $elig) {
    if (-not $candRaw) { return $true }
    if ($slotKey -eq 'main_hand') {
        $ht = if ($candRaw.ContainsKey('handType')) { [int]$candRaw['handType'] } else { 0 }
        $wt = if ($candRaw.ContainsKey('weaponType')) { [int]$candRaw['weaponType'] } else { 0 }
        if ($bisHand -eq 4 -and $ht -ne 4) { return $false }
        if (($bisHand -eq 1 -or $bisHand -eq 2) -and $ht -notin @(1, 2)) { return $false }
        if ($wt -gt 0 -and ($elig.weapons -notcontains $wt)) { return $false }
        if ($specId -eq 'rogue/dps') {
            if ($bisWepType -eq 2 -and $wt -ne 2) { return $false }
            if ($bisWepType -gt 0 -and $bisWepType -ne 2 -and $wt -eq 2) { return $false }
        }
    } elseif ($slotKey -eq 'off_hand') {
        $ht = if ($candRaw.ContainsKey('handType')) { [int]$candRaw['handType'] } else { 0 }
        $wt = if ($candRaw.ContainsKey('weaponType')) { [int]$candRaw['weaponType'] } else { 0 }
        if ($bisWepType -eq 7) {
            if ($wt -ne 7) { return $false }
        } elseif ($bisWepType -eq 5) {
            if ($wt -ne 5) { return $false }
        } else {
            if ($ht -notin @(2, 3)) { return $false }
            if ($wt -gt 0 -and ($elig.weapons -notcontains $wt)) { return $false }
        }
    } elseif ($slotKey -eq 'ranged') {
        $rwt = if ($candRaw.ContainsKey('rangedWeaponType')) { [int]$candRaw['rangedWeaponType'] } else { 0 }
        if ($bisRangedType -in @(6, 7, 8)) {
            if ($rwt -ne $bisRangedType) { return $false }
        } elseif ($rwt -gt 0 -and ($elig.ranged -notcontains $rwt)) {
            return $false
        }
    }
    return $true
}

$PairedSlot = @{
    'finger1' = 'finger2'; 'finger2' = 'finger1'
    'trinket1' = 'trinket2'; 'trinket2' = 'trinket1'
    'main_hand' = 'off_hand'; 'off_hand' = 'main_hand'
}

# Pre-build sim-proven trinket pool by role bucket and phase bucket
$trinketPool = @{}
foreach ($sp in $specsOut) {
    $rb = Get-SpecRoleBucket $sp.id
    if (-not $trinketPool.ContainsKey($rb)) {
        $trinketPool[$rb] = @{ 'Phase 1' = @{}; 'Pre-Raid' = @{} }
    }
    foreach ($pr in $sp.presets) {
        $pb = if ($pr.phase -eq 'Phase 1') { 'Phase 1' } else { 'Pre-Raid' }
        foreach ($tk in @('trinket1', 'trinket2')) {
            if (-not $pr.slots.Contains($tk) -or -not $pr.slots[$tk] -or -not $pr.slots[$tk].item) { continue }
            $it = $pr.slots[$tk].item
            if (-not $it.id) { continue }
            $tid = [int]$it.id
            if (-not $itemsById.ContainsKey($tid)) { continue }
            $raw = $itemsById[$tid]
            if (Is-AllianceOnlyItem $raw) { continue }
            $key = ([string]$it.name).ToLowerInvariant()
            if ($trinketPool[$rb][$pb].ContainsKey($key)) {
                $trinketPool[$rb][$pb][$key]['count'] = [int]$trinketPool[$rb][$pb][$key]['count'] + 1
            } else {
                $trinketPool[$rb][$pb][$key] = @{
                    id    = $tid
                    item  = $it
                    raw   = $raw
                    count = 1
                    ilvl  = (Get-ItemIlvl $raw)
                }
            }
        }
    }
}
$sortedTrinketPool = @{}
foreach ($rb in $trinketPool.Keys) {
    $sortedTrinketPool[$rb] = @{}
    foreach ($pb in @('Phase 1', 'Pre-Raid')) {
        $arr = @($trinketPool[$rb][$pb].Values | Sort-Object @{ Expression = { [int]$_['count'] }; Descending = $true }, @{ Expression = { [int]$_['ilvl'] }; Descending = $true })
        $sortedTrinketPool[$rb][$pb] = $arr
    }
}

foreach ($sp in $specsOut) {
    $elig = if ($SpecEligibility.ContainsKey($sp.id)) { $SpecEligibility[$sp.id] } else { $null }
    if (-not $elig) { continue }
    $roleBucket = Get-SpecRoleBucket $sp.id
    $isCasterOrHealer = ($CasterSpecs -contains $sp.id) -or ($HealerSpecs -contains $sp.id)
    $epList = if ($sp.epWeights) { @($sp.epWeights) } else { @() }

    foreach ($pr in $sp.presets) {
        $isPreRaid = ($pr.phase -ne 'Phase 1')
        $phaseBucket = if ($isPreRaid) { 'Pre-Raid' } else { 'Phase 1' }
        $epObj = $null
        if ($pr.Contains('epPresetName') -and $pr.epPresetName -and $epList.Count -gt 0) {
            foreach ($candEp in $epList) {
                if ($candEp.name -eq $pr.epPresetName) { $epObj = $candEp; break }
            }
        }
        if (-not $epObj -and $epList.Count -gt 0) { $epObj = $epList[0] }
        if (-not $epObj) {
            $fallbackStats = [ordered]@{}
            foreach ($fk in $elig.weights.Keys) { $fallbackStats[[string]$fk] = [double]$elig.weights[$fk] }
            $epObj = [ordered]@{ stats = $fallbackStats; pseudo = [ordered]@{} }
        }

        $samePhaseSibs = @($sp.presets | Where-Object { $_.id -ne $pr.id -and $_.phase -eq $pr.phase })
        $preRaidSibs = @($sp.presets | Where-Object { $_.id -ne $pr.id -and $_.phase -ne 'Phase 1' })

        foreach ($slotKey in @($pr.slots.Keys)) {
            $sl = $pr.slots[$slotKey]
            if (-not $sl -or -not $sl.item) { continue }
            $bisItem = $sl.item
            $bisRaw = if ($bisItem.Contains('id') -and $bisItem.id -and $itemsById.ContainsKey([int]$bisItem.id)) { $itemsById[[int]$bisItem.id] } else { $null }
            $bisHand = if ($bisRaw -and $bisRaw.ContainsKey('handType')) { [int]$bisRaw['handType'] } else { 0 }
            $bisWepType = if ($bisRaw -and $bisRaw.ContainsKey('weaponType')) { [int]$bisRaw['weaponType'] } else { 0 }
            $bisRangedType = if ($bisRaw -and $bisRaw.ContainsKey('rangedWeaponType')) { [int]$bisRaw['rangedWeaponType'] } else { 0 }

            $altsList = New-Object System.Collections.ArrayList
            $seenIds = New-Object System.Collections.Generic.HashSet[string]
            [void]$seenIds.Add(([string]$bisItem.name).ToLowerInvariant())
            if ($PairedSlot.ContainsKey($slotKey) -and $pr.slots.Contains($PairedSlot[$slotKey]) -and $pr.slots[$PairedSlot[$slotKey]].item) {
                [void]$seenIds.Add(([string]$pr.slots[$PairedSlot[$slotKey]].item.name).ToLowerInvariant())
            }
            $hwlState = @{ count = 0 }
            if ($sl.Contains('alts') -and $sl.alts) {
                foreach ($ca in $sl.alts) {
                    [void]$altsList.Add($ca)
                    [void]$seenIds.Add(([string]$ca.name).ToLowerInvariant())
                    if ([string]$ca.name -match $PremierHwlRegex) { $hwlState.count += 1 }
                }
            }

            $wantAlts = if ($sl.Contains('needsHordeSwap') -and $sl['needsHordeSwap']) { 5 } else { 4 }
            $bisIsPremierHwl = ([string]$bisItem.name -match $PremierHwlRegex)

            # Helper via dot-compatible inline closure logic using hashtable state
            $tryPush = {
                param($candFmt, [string]$badge)
                if ($altsList.Count -ge $wantAlts) { return $false }
                if (-not $candFmt -or -not $candFmt.name) { return $false }
                $cn = ([string]$candFmt.name).ToLowerInvariant()
                if ($seenIds.Contains($cn)) { return $false }
                if ($candFmt.Contains('id') -and $candFmt.id -and $itemsById.ContainsKey([int]$candFmt.id) -and (Is-AllianceOnlyItem $itemsById[[int]$candFmt.id])) { return $false }
                if ($isPreRaid -and $candFmt.Contains('sourceType') -and $candFmt.sourceType -eq 'Raid') { return $false }
                if ([string]$candFmt.name -match $PremierHwlRegex) {
                    if ($bisIsPremierHwl -or $hwlState.count -ge 1) { return $false }
                    $hwlState.count += 1
                }
                $copy = [ordered]@{}
                foreach ($ck in $candFmt.Keys) { $copy[$ck] = $candFmt[$ck] }
                $copy['badge'] = $badge
                [void]$altsList.Add($copy)
                [void]$seenIds.Add($cn)
                return $true
            }

            if ($slotKey -eq 'trinket1' -or $slotKey -eq 'trinket2') {
                $tKeys = if ($slotKey -eq 'trinket1') { @('trinket1', 'trinket2') } else { @('trinket2', 'trinket1') }
                # 1) Same-spec, same-phase sibling presets (both trinket slots)
                foreach ($sib in $samePhaseSibs) {
                    foreach ($tk in $tKeys) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        if ($sib.slots.Contains($tk) -and $sib.slots[$tk].item) {
                            if ($sib.slots[$tk].Contains('needsHordeSwap') -and $sib.slots[$tk]['needsHordeSwap']) { continue }
                            [void](& $tryPush $sib.slots[$tk].item 'Sim Alt')
                        }
                    }
                }
                # 2) Same-role, same-phase sim-proven trinket pool
                if ($altsList.Count -lt $wantAlts -and $sortedTrinketPool.ContainsKey($roleBucket)) {
                    foreach ($entry in $sortedTrinketPool[$roleBucket][$phaseBucket]) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        $eraw = $entry['raw']
                        if ($eraw.ContainsKey('classAllowlist') -and $eraw['classAllowlist'] -and $eraw['classAllowlist'].Count -gt 0) {
                            if ($eraw['classAllowlist'] -notcontains $elig.classId) { continue }
                        }
                        if ($isPreRaid -and (Test-RaidOrHighPhase1Item $eraw)) { continue }
                        $tBadge = if ($isPreRaid) { 'Sim Alt' } else { 'Phase 1 Alt' }
                        [void](& $tryPush $entry['item'] $tBadge)
                    }
                }
                # 3) Same-spec Pre-Raid sibling presets (both trinket slots)
                if ($altsList.Count -lt $wantAlts) {
                    foreach ($sib in $preRaidSibs) {
                        foreach ($tk in $tKeys) {
                            if ($altsList.Count -ge $wantAlts) { break }
                            if ($sib.slots.Contains($tk) -and $sib.slots[$tk].item) {
                                if ($sib.slots[$tk].Contains('needsHordeSwap') -and $sib.slots[$tk]['needsHordeSwap']) { continue }
                                [void](& $tryPush $sib.slots[$tk].item 'Pre-Raid Alt')
                            }
                        }
                    }
                }
                # 4) Same-role Pre-Raid sim-proven trinket pool
                if (-not $isPreRaid -and $altsList.Count -lt $wantAlts -and $sortedTrinketPool.ContainsKey($roleBucket)) {
                    foreach ($entry in $sortedTrinketPool[$roleBucket]['Pre-Raid']) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        $eraw = $entry['raw']
                        if ($eraw.ContainsKey('classAllowlist') -and $eraw['classAllowlist'] -and $eraw['classAllowlist'].Count -gt 0) {
                            if ($eraw['classAllowlist'] -notcontains $elig.classId) { continue }
                        }
                        [void](& $tryPush $entry['item'] 'Pre-Raid Alt')
                    }
                }
                # 5) Fallback: EP-scored trinkets
                if ($altsList.Count -lt $wantAlts -and $SlotItemTypeMap.ContainsKey($slotKey)) {
                    $pool = if ($itemsByType.ContainsKey(12)) { $itemsByType[12] } else { @() }
                    $scored = New-Object System.Collections.ArrayList
                    foreach ($cand in $pool) {
                        $cNameLow = ([string]$cand['name']).ToLowerInvariant()
                        if ($seenIds.Contains($cNameLow)) { continue }
                        if (Is-AllianceOnlyItem $cand) { continue }
                        $cPhase = if ($cand.ContainsKey('phase')) { [int]$cand['phase'] } else { 1 }
                        if ($cPhase -gt 1) { continue }
                        $cQual = if ($cand.ContainsKey('quality')) { [int]$cand['quality'] } else { 1 }
                        if ($cQual -lt 3) { continue }
                        $cIlvl = Get-ItemIlvl $cand
                        $cReqLvl = if ($cand.ContainsKey('reqLvl')) { [int]$cand['reqLvl'] } else { 0 }
                        if ($cIlvl -lt 48 -and $cReqLvl -lt 45) { continue }
                        if ($cand.ContainsKey('classAllowlist') -and $cand['classAllowlist'] -and $cand['classAllowlist'].Count -gt 0) {
                            if ($cand['classAllowlist'] -notcontains $elig.classId) { continue }
                        }
                        if ($isPreRaid -and (Test-RaidOrHighPhase1Item $cand)) { continue }
                        if (-not (Test-RoleFilter $cand $sp.id $slotKey)) { continue }
                        $scObj = Score-ItemWithEp $cand $epObj $slotKey $isCasterOrHealer
                        if ($scObj.baseScore -le 0) { continue }
                        [void]$scored.Add(@{ item = $cand; score = $scObj.score })
                    }
                    $top = @($scored | Sort-Object { [double]$_.score } -Descending | Select-Object -First 20)
                    foreach ($pick in $top) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        $fmt = Format-ResolvedItem $pick.item $null 'wowsims'
                        $bLbl = if ($fmt.sourceType -eq 'Raid') { 'Raid Alt' } else { 'EP Alt' }
                        [void](& $tryPush $fmt $bLbl)
                    }
                }
            } elseif ($slotKey -eq 'ranged' -and $bisRangedType -in @(6, 7, 8)) {
                # Class relics (Idol / Libram / Totem)
                foreach ($sib in $samePhaseSibs) {
                    if ($altsList.Count -ge $wantAlts) { break }
                    if ($sib.slots.Contains($slotKey) -and $sib.slots[$slotKey].item) {
                        if ($sib.slots[$slotKey].Contains('needsHordeSwap') -and $sib.slots[$slotKey]['needsHordeSwap']) { continue }
                        [void](& $tryPush $sib.slots[$slotKey].item 'Sim Alt')
                    }
                }
                if ($altsList.Count -lt $wantAlts) {
                    foreach ($sib in $preRaidSibs) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        if ($sib.slots.Contains($slotKey) -and $sib.slots[$slotKey].item) {
                            if ($sib.slots[$slotKey].Contains('needsHordeSwap') -and $sib.slots[$slotKey]['needsHordeSwap']) { continue }
                            [void](& $tryPush $sib.slots[$slotKey].item 'Pre-Raid Alt')
                        }
                    }
                }
                if ($altsList.Count -lt $wantAlts) {
                    $pool = if ($itemsByType.ContainsKey(14)) { $itemsByType[14] } else { @() }
                    $relics = @($pool | Where-Object {
                        $cNameLow = ([string]$_['name']).ToLowerInvariant()
                        if ($seenIds.Contains($cNameLow)) { return $false }
                        if (Is-AllianceOnlyItem $_) { return $false }
                        $cPhase = if ($_.ContainsKey('phase')) { [int]$_['phase'] } else { 1 }
                        if ($cPhase -gt 1) { return $false }
                        $cQual = if ($_.ContainsKey('quality')) { [int]$_['quality'] } else { 1 }
                        if ($cQual -lt 3) { return $false }
                        if ($_.ContainsKey('classAllowlist') -and $_['classAllowlist'] -and $_['classAllowlist'].Count -gt 0) {
                            if ($_['classAllowlist'] -notcontains $elig.classId) { return $false }
                        }
                        $rwt = if ($_.ContainsKey('rangedWeaponType')) { [int]$_['rangedWeaponType'] } else { 0 }
                        if ($rwt -ne $bisRangedType) { return $false }
                        if ($isPreRaid -and (Test-RaidOrHighPhase1Item $_)) { return $false }
                        return $true
                    } | Sort-Object { Get-ItemIlvl $_ } -Descending)
                    foreach ($cand in $relics) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        $fmt = Format-ResolvedItem $cand $null 'wowsims'
                        $rBadge = if ($isPreRaid) { 'Pre-Raid Alt' } else { 'Phase 1 Alt' }
                        [void](& $tryPush $fmt $rBadge)
                    }
                }
            } elseif ($altsList.Count -lt $wantAlts -and $SlotItemTypeMap.ContainsKey($slotKey)) {
                # Regular gear, weapons, shields, off-hands, non-relic ranged
                $samePhaseSibNames = New-Object System.Collections.Generic.HashSet[string]
                foreach ($sib in $samePhaseSibs) {
                    if (-not $sib.slots.Contains($slotKey) -or -not $sib.slots[$slotKey].item) { continue }
                    if ($sib.slots[$slotKey].Contains('needsHordeSwap') -and $sib.slots[$slotKey]['needsHordeSwap']) { continue }
                    $sibIt = $sib.slots[$slotKey].item
                    $sibRaw = if ($sibIt.Contains('id') -and $sibIt.id -and $itemsById.ContainsKey([int]$sibIt.id)) { $itemsById[[int]$sibIt.id] } else { $null }
                    if (Is-AllianceOnlyItem $sibRaw) { continue }
                    if (-not (Test-WeaponCompat $sibRaw $sp.id $slotKey $bisHand $bisWepType $bisRangedType $elig)) { continue }
                    [void]$samePhaseSibNames.Add(([string]$sibIt.name).ToLowerInvariant())
                }

                $targetType = $SlotItemTypeMap[$slotKey]
                $pool = if ($itemsByType.ContainsKey($targetType)) { $itemsByType[$targetType] } else { @() }
                $scored = New-Object System.Collections.ArrayList
                $isShield = ($slotKey -eq 'off_hand' -and $bisWepType -eq 7)

                foreach ($cand in $pool) {
                    $cNameLow = ([string]$cand['name']).ToLowerInvariant()
                    if ($seenIds.Contains($cNameLow)) { continue }
                    if (Is-AllianceOnlyItem $cand) { continue }
                    $cPhase = if ($cand.ContainsKey('phase')) { [int]$cand['phase'] } else { 1 }
                    if ($cPhase -gt 1) { continue }
                    $cQual = if ($cand.ContainsKey('quality')) { [int]$cand['quality'] } else { 1 }
                    if ($cQual -lt 3) { continue }
                    $cIlvl = Get-ItemIlvl $cand
                    $cReqLvl = if ($cand.ContainsKey('reqLvl')) { [int]$cand['reqLvl'] } else { 0 }
                    if ($cIlvl -lt 48 -and $cReqLvl -lt 45) { continue }
                    if ($cand.ContainsKey('classAllowlist') -and $cand['classAllowlist'] -and $cand['classAllowlist'].Count -gt 0) {
                        if ($cand['classAllowlist'] -notcontains $elig.classId) { continue }
                    }
                    if ($ArmorSlotItemTypes -contains $targetType) {
                        $at = if ($cand.ContainsKey('armorType')) { [int]$cand['armorType'] } else { 0 }
                        if ($at -gt 0 -and ($elig.armor -notcontains $at)) { continue }
                    }
                    if (-not (Test-WeaponCompat $cand $sp.id $slotKey $bisHand $bisWepType $bisRangedType $elig)) { continue }
                    if ($isPreRaid -and (Test-RaidOrHighPhase1Item $cand)) { continue }
                    if (-not (Test-RoleFilter $cand $sp.id $slotKey)) { continue }
                    $scObj = Score-ItemWithEp $cand $epObj $slotKey $isCasterOrHealer
                    if ($scObj.baseScore -le 0 -and -not $isShield) { continue }
                    $isSib = $samePhaseSibNames.Contains($cNameLow)
                    $finalScore = [double]$scObj.score + $(if ($isSib) { 0.001 } else { 0.0 })
                    [void]$scored.Add(@{ item = $cand; score = $finalScore; isSib = $isSib })
                }

                $top = @($scored | Sort-Object { [double]$_.score } -Descending | Select-Object -First 30)
                foreach ($pick in $top) {
                    if ($altsList.Count -ge $wantAlts) { break }
                    $fmt = Format-ResolvedItem $pick.item $null 'wowsims'
                    $bLbl = if ($pick.isSib) { 'Sim Alt' } elseif ($fmt.sourceType -eq 'Raid') { 'Raid Alt' } else { 'EP Alt' }
                    [void](& $tryPush $fmt $bLbl)
                }

                # Edge-case fallback: sibling presets if EP pool didn't fill wantAlts
                if ($altsList.Count -lt $wantAlts) {
                    foreach ($sib in @($samePhaseSibs + $preRaidSibs)) {
                        if ($altsList.Count -ge $wantAlts) { break }
                        if (-not $sib.slots.Contains($slotKey) -or -not $sib.slots[$slotKey].item) { continue }
                        if ($sib.slots[$slotKey].Contains('needsHordeSwap') -and $sib.slots[$slotKey]['needsHordeSwap']) { continue }
                        $sibIt = $sib.slots[$slotKey].item
                        $sibRaw = if ($sibIt.Contains('id') -and $sibIt.id -and $itemsById.ContainsKey([int]$sibIt.id)) { $itemsById[[int]$sibIt.id] } else { $null }
                        if (-not (Test-WeaponCompat $sibRaw $sp.id $slotKey $bisHand $bisWepType $bisRangedType $elig)) { continue }
                        $fbBadge = if ($sib.phase -eq $pr.phase) { 'Sim Alt' } else { 'Pre-Raid Alt' }
                        [void](& $tryPush $sibIt $fbBadge)
                    }
                }
            }

            if ($sl.Contains('needsHordeSwap') -and $sl['needsHordeSwap']) {
                $sl.Remove('needsHordeSwap')
                if ($altsList.Count -gt 0) {
                    $prom = [ordered]@{}
                    foreach ($pk in $altsList[0].Keys) { if ($pk -ne 'badge') { $prom[$pk] = $altsList[0][$pk] } }
                    $sl.item = $prom
                    if ($altsList.Count -gt 1) { $altsList.RemoveAt(0) } else { $altsList.Clear() }
                }
            }
            $sl.alts = @($altsList | Select-Object -First 4)
        }
    }
}

Write-Host '[5/5] Computing diffs & writing bis-data.json and changelog.json...'
$nowIso = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')

$bisData = [ordered]@{
    generatedAt    = $nowIso
    sourceRepo     = 'https://github.com/wowsims/forever'
    sixtysimCredit = $(if ($sixtySimCredit) { $sixtySimCredit } else { 'Phase 1 sim data & stat weights credited to SixtySim (sixtysim.com).' })
    commit         = [ordered]@{
        sha     = $commitSha
        short   = $commitSha.Substring(0, 7)
        date    = $commitDate
        message = $commitMsg
        url     = $commitUrl
    }
    meta        = $overridesMeta
    stats       = [ordered]@{
        specCount        = $specsOut.Count
        presetCount      = $totalPresets
        gearSlotItems    = $totalGearItems
        unresolvedItems  = $Script:UnresolvedItems.Count
        unresolvedEnch   = $Script:UnresolvedEnchants.Count
    }
    specs       = $specsOut
}

$snapPath = Join-Path $ProjectRoot 'data\previous-snapshot.json'
$changelogPath = Join-Path $ProjectRoot 'data\changelog.json'
$bisDataPath = Join-Path $ProjectRoot 'data\bis-data.json'
$talentsDataPath = Join-Path $ProjectRoot 'data\talents-data.json'

$talentsDataDoc = [ordered]@{
    generatedAt = $nowIso
    commit      = $commitSha.Substring(0, 7)
    maxPoints   = 51
    classes     = $talentsByClass
}

# Build compact snapshot map: specId|presetName|slot -> "itemName|enchantName"
$newSnap = [ordered]@{}
foreach ($sp in $specsOut) {
    foreach ($pr in $sp.presets) {
        foreach ($sk in $pr.slots.Keys) {
            $sl = $pr.slots[$sk]
            $iName = if ($sl.item) { $sl.item.name } else { '' }
            $eName = if ($sl.enchant) { $sl.enchant.name } else { '' }
            $newSnap["$($sp.id)|$($pr.name)|$sk"] = "$iName|$eName"
        }
    }
}

$changelog = New-Object System.Collections.ArrayList
if (Test-Path $changelogPath) {
    $oldLog = Parse-FastJson ([System.IO.File]::ReadAllText($changelogPath, $Script:Utf8NoBom))
    if ($oldLog -and $oldLog.ContainsKey('entries')) {
        foreach ($e in $oldLog['entries']) { [void]$changelog.Add($e) }
    }
}

$diffs = New-Object System.Collections.ArrayList
if (Test-Path $snapPath) {
    $oldSnap = Parse-FastJson ([System.IO.File]::ReadAllText($snapPath, $Script:Utf8NoBom))
    foreach ($k in $newSnap.Keys) {
        $oldVal = if ($oldSnap.ContainsKey($k)) { [string]$oldSnap[$k] } else { '' }
        $newVal = [string]$newSnap[$k]
        if ($oldVal -ne $newVal) {
            $parts = $k -split '\|', 3
            $oParts = $oldVal -split '\|', 2
            $nParts = $newVal -split '\|', 2
            [void]$diffs.Add([ordered]@{
                specId  = $parts[0]
                preset  = $parts[1]
                slot    = $parts[2]
                before  = $(if ($oldVal) { "$($oParts[0]) $(if($oParts[1]){'+ '+$oParts[1]})".Trim() } else { '(Added)' })
                after   = "$($nParts[0]) $(if($nParts[1]){'+ '+$nParts[1]})".Trim()
            })
        }
    }
}

if ($diffs.Count -gt 0 -or $changelog.Count -eq 0) {
    $entry = [ordered]@{
        id        = "$nowIso-$($commitSha.Substring(0,7))"
        timestamp = $nowIso
        commitSha = $commitSha.Substring(0, 7)
        commitUrl = $commitUrl
        commitMsg = $commitMsg
        summary   = $(if ($diffs.Count -gt 0) { "$($diffs.Count) slot/enchant update(s) synced from wowsims/forever." } else { "Initial baseline sync: $($specsOut.Count) specs, $totalPresets presets, $totalGearItems equipped slots." })
        changes   = @($diffs | Select-Object -First 250)
    }
    $changelog.Insert(0, $entry)
}

# Fetch recent 15 commits for reference timeline
$recentCommitsRaw = Parse-FastJson (Fetch-Text 'https://api.github.com/repos/wowsims/forever/commits?per_page=15')
$recentCommits = @(foreach ($c in $recentCommitsRaw) {
    [ordered]@{
        sha     = ([string]$c['sha']).Substring(0, 7)
        date    = [string]$c['commit']['committer']['date']
        author  = [string]$c['commit']['author']['name']
        message = ([string]$c['commit']['message']).Split("`n")[0]
        url     = [string]$c['html_url']
    }
})

$changelogDoc = [ordered]@{
    updatedAt     = $nowIso
    entries       = @($changelog | Select-Object -First 50)
    recentCommits = $recentCommits
}

# Ensure every preset has a valid epPresetName matching sp.epWeights
foreach ($sp in $specsOut) {
    $validEpNames = New-Object System.Collections.Generic.HashSet[string]
    foreach ($ew in $sp['epWeights']) { [void]$validEpNames.Add([string]$ew['name']) }
    foreach ($pr in $sp.presets) {
        if (-not $pr.Contains('epPresetName') -or -not $pr['epPresetName'] -or -not $validEpNames.Contains([string]$pr['epPresetName'])) {
            $pr['epPresetName'] = Match-EpPresetName ([string]$pr['name']) $sp['epWeights']
        }
    }
}
Write-Utf8NoBom $bisDataPath ($bisData | ConvertTo-Json -Depth 16 -Compress)
Write-Utf8NoBom $talentsDataPath ($talentsDataDoc | ConvertTo-Json -Depth 12 -Compress)
Write-Utf8NoBom $changelogPath ($changelogDoc | ConvertTo-Json -Depth 12 -Compress)
Write-Utf8NoBom $snapPath ($newSnap | ConvertTo-Json -Depth 6 -Compress)

# Export compact numeric item/enchant stat vectors for live +DPS calculations -> data/item-stats.json
$itemStatsPath = Join-Path $ProjectRoot 'data\item-stats.json'
$slimItems = [ordered]@{}
foreach ($it in $db['items']) {
    $idStr = [string]$it['id']
    $sc0 = if ($it.ContainsKey('scalingOptions') -and $it['scalingOptions'] -and $it['scalingOptions'].ContainsKey('0')) { $it['scalingOptions']['0'] } else { $null }
    $st = if ($sc0 -and $sc0.ContainsKey('stats') -and $sc0['stats'] -and $sc0['stats'].Count -gt 0) { $sc0['stats'] } else { $null }
    $dpsVal = 0.0
    if ($sc0 -and $sc0.ContainsKey('unroundedDps') -and [double]$sc0['unroundedDps'] -gt 0) {
        $dpsVal = [Math]::Round([double]$sc0['unroundedDps'], 2)
    } elseif ($sc0 -and $sc0.ContainsKey('weaponDamageMax') -and [double]$sc0['weaponDamageMax'] -gt 0 -and $it.ContainsKey('weaponSpeed') -and [double]$it['weaponSpeed'] -gt 0) {
        $wMin = if ($sc0.ContainsKey('weaponDamageMin')) { [double]$sc0['weaponDamageMin'] } else { 0.0 }
        $dpsVal = [Math]::Round((($wMin + [double]$sc0['weaponDamageMax']) / 2.0) / [double]$it['weaponSpeed'], 2)
    }
    $hasEff = ($it.ContainsKey('itemEffects') -and $it['itemEffects'] -and $it['itemEffects'].Count -gt 0)
    if ($st -or $dpsVal -gt 0 -or $hasEff) {
        $obj = [ordered]@{}
        if ($st) { $obj['s'] = $st }
        if ($dpsVal -gt 0) { $obj['d'] = $dpsVal }
        if ($hasEff) { $obj['e'] = 1 }
        if ($it.ContainsKey('handType') -and [int]$it['handType'] -gt 0) { $obj['h'] = [int]$it['handType'] }
        if ($it.ContainsKey('rangedWeaponType') -and [int]$it['rangedWeaponType'] -gt 0) { $obj['r'] = [int]$it['rangedWeaponType'] }
        $slimItems[$idStr] = $obj
    }
}
$slimEnchants = [ordered]@{}
foreach ($enc in $db['enchants']) {
    if ($enc.ContainsKey('stats') -and $enc['stats'] -and $enc['stats'].Count -gt 0) {
        $slimEnchants[[string]$enc['effectId']] = $enc['stats']
    }
}
$itemStatsDoc = [ordered]@{
    generatedAt = $nowIso
    items       = $slimItems
    enchants    = $slimEnchants
}
Write-Utf8NoBom $itemStatsPath ($itemStatsDoc | ConvertTo-Json -Depth 6 -Compress)
Write-Host ("  Exported data/item-stats.json: {0} items, {1} enchants" -f $slimItems.Count, $slimEnchants.Count)

Write-Host "Sync complete!"
Write-Host ("  Specs: {0} | Presets: {1} | Gear Items: {2}" -f $specsOut.Count, $totalPresets, $totalGearItems)
Write-Host ("  Unresolved item slugs: {0} | Unresolved enchant slugs: {1}" -f $Script:UnresolvedItems.Count, $Script:UnresolvedEnchants.Count)
if ($Script:UnresolvedItems.Count -gt 0) {
    Write-Host ("  Sample unresolved items: " + (($Script:UnresolvedItems | Select-Object -First 15) -join ', '))
}
if ($Script:UnresolvedEnchants.Count -gt 0) {
    Write-Host ("  Sample unresolved enchants: " + (($Script:UnresolvedEnchants | Select-Object -First 15) -join ', '))
}
