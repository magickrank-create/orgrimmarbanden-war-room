<#
.SYNOPSIS
    Generates combined addon dumps (Schema v2): data/dump.json and data/dump.lua
    from data/bis-data.json, data/guild-roster.json, and data/item-stats.json,
    including WoWSims EP stat weights, item/enchant stat vectors, and +DPS/+HPS/+EP gains.
#>
[CmdletBinding()]
param(
    [string]$ProjectRoot = ''
)

if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Web.Extensions
$Script:JsonSer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Script:JsonSer.MaxJsonLength = [int]::MaxValue
$Script:JsonSer.RecursionLimit = 256
$Script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Script:InvCulture = [System.Globalization.CultureInfo]::InvariantCulture

$SlotOrder = @(
    'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
    'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2',
    'main_hand', 'off_hand', 'ranged'
)

$StatLabels = [ordered]@{
    '0'  = 'Strength';      '1'  = 'Agility';       '2'  = 'Stamina';       '3'  = 'Intellect'
    '4'  = 'Healing Power'; '5'  = 'Spell Power';   '6'  = 'Arcane SP';     '7'  = 'Fire SP'
    '8'  = 'Frost SP';      '9'  = 'Holy SP';       '10' = 'Nature SP';     '11' = 'Shadow SP'
    '12' = 'Spell Pen';     '13' = 'Spirit';        '14' = 'Attack Power';  '15' = 'Ranged AP'
    '16' = 'Feral AP';      '17' = 'Hit Rating';    '18' = 'Crit Rating';   '19' = 'Haste Rating'
    '20' = 'Armor Pen';     '21' = 'Expertise';     '22' = 'Defense';       '23' = 'Block Rating'
    '24' = 'Block Value';   '25' = 'Dodge';         '26' = 'Parry';         '27' = 'Armor'
    '28' = 'Bonus Armor';   '29' = 'Health';        '30' = 'Mana';          '31' = 'MP5'
    '37' = 'Physical Dmg';  '38' = 'Armor (No Mods)'; '39' = 'HP5'
    'mhDps' = 'MH Weapon DPS'; 'ohDps' = 'OH Weapon DPS'; 'rangedDps' = 'Ranged DPS'
}

$LuaKeywords = @(
    'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
    'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return', 'then', 'true', 'until', 'while'
)

function Has-Key($dict, [string]$k) {
    if (-not $dict) { return $false }
    if ($dict -is [System.Collections.Specialized.OrderedDictionary]) { return $dict.Contains($k) }
    if ($dict -is [System.Collections.IDictionary]) { return $dict.ContainsKey($k) }
    return $false
}

function Get-Val($dict, [string]$k, $default = $null) {
    if (Has-Key $dict $k) { return $dict[$k] }
    return $default
}

function Round1([double]$v) { return [Math]::Round($v, 1) }

function Match-ArmoryItem($eq, $target) {
    if (-not $eq -or -not $target) { return $false }
    $eid = [int](Get-Val $eq 'id' 0)
    $tid = [int](Get-Val $target 'id' 0)
    if ($eid -gt 0 -and $tid -gt 0 -and $eid -eq $tid) { return $true }
    $en = [string](Get-Val $eq 'name' '')
    $tn = [string](Get-Val $target 'name' '')
    if ($en -and $tn -and $en.ToLowerInvariant() -eq $tn.ToLowerInvariant()) { return $true }
    return $false
}

function Get-ActiveEpWeights($spec, $preset) {
    if (-not $spec) { return $null }
    $list = Get-Val $spec 'epWeights' $null
    if (-not $list -or $list.Count -eq 0) { return $null }
    $wantName = [string](Get-Val $preset 'epPresetName' '')
    if ($wantName) {
        foreach ($ep in $list) {
            if ([string](Get-Val $ep 'name' '') -eq $wantName) { return $ep }
        }
    }
    return $list[0]
}

function Score-Item([int]$itemId, [string]$slot, $weights, $itemStatsMap) {
    if (-not $weights) { return @{ known = $false; ep = 0.0; output = 0.0; unit = 'DPS'; hasEffect = $false } }
    $unit = [string](Get-Val $weights 'unit' 'DPS')
    $mult = [double](Get-Val $weights 'dpsPerEp' 1.0)
    if ($itemId -le 0) { return @{ known = $true; ep = 0.0; output = 0.0; unit = $unit; hasEffect = $false } }
    $vec = Get-Val $itemStatsMap ([string]$itemId) $null
    if (-not $vec) { return @{ known = $false; ep = 0.0; output = 0.0; unit = $unit; hasEffect = $false } }

    $ep = 0.0
    $wStats = Get-Val $weights 'stats' $null
    $vStats = Get-Val $vec 's' $null
    if ($vStats -and $wStats) {
        foreach ($sk in $vStats.Keys) {
            if (Has-Key $wStats ([string]$sk)) {
                $ep += ([double]$vStats[$sk]) * ([double]$wStats[[string]$sk])
            }
        }
    }
    $dpsVal = [double](Get-Val $vec 'd' 0.0)
    $wPseudo = Get-Val $weights 'pseudo' $null
    if ($dpsVal -gt 0 -and $wPseudo) {
        $pKey = switch ($slot) { 'main_hand' { 'mhDps' } 'off_hand' { 'ohDps' } 'ranged' { 'rangedDps' } default { '' } }
        if ($pKey -and (Has-Key $wPseudo $pKey)) {
            $ep += $dpsVal * ([double]$wPseudo[$pKey])
        }
    }
    $hasEff = ([int](Get-Val $vec 'e' 0) -gt 0)
    return @{ known = $true; ep = (Round1 $ep); output = (Round1 ($ep * $mult)); unit = $unit; hasEffect = $hasEff }
}

function Score-Enchant([int]$effectId, $weights, $enchantStatsMap) {
    if (-not $weights -or $effectId -le 0) { return @{ known = $false; ep = 0.0; output = 0.0 } }
    $st = Get-Val $enchantStatsMap ([string]$effectId) $null
    if (-not $st) { return @{ known = $false; ep = 0.0; output = 0.0 } }
    $ep = 0.0
    $wStats = Get-Val $weights 'stats' $null
    if ($wStats) {
        if ($st -is [System.Collections.IDictionary]) {
            foreach ($sk in $st.Keys) {
                if (Has-Key $wStats ([string]$sk)) {
                    $ep += ([double]$st[$sk]) * ([double]$wStats[[string]$sk])
                }
            }
        } else {
            for ($i = 0; $i -lt $st.Count; $i++) {
                $val = [double]$st[$i]
                if ($val -ne 0 -and (Has-Key $wStats ([string]$i))) {
                    $ep += $val * ([double]$wStats[[string]$i])
                }
            }
        }
    }
    $mult = [double](Get-Val $weights 'dpsPerEp' 1.0)
    return @{ known = $true; ep = (Round1 $ep); output = (Round1 ($ep * $mult)) }
}

function Compare-Items([int]$targetId, [int]$baseId, [string]$slot, $weights, $itemStatsMap) {
    $unit = if ($weights) { [string](Get-Val $weights 'unit' 'DPS') } else { 'DPS' }
    if (-not $weights) { return @{ comparable = $false; deltaEp = 0.0; deltaOutput = 0.0; unit = $unit; hasEffect = $false } }
    if ($targetId -gt 0 -and $targetId -eq $baseId) {
        $sc = Score-Item $targetId $slot $weights $itemStatsMap
        return @{ comparable = $true; deltaEp = 0.0; deltaOutput = 0.0; unit = $unit; hasEffect = $sc.hasEffect }
    }
    $tSc = Score-Item $targetId $slot $weights $itemStatsMap
    $bSc = Score-Item $baseId $slot $weights $itemStatsMap
    if (-not $tSc.known -or ($baseId -gt 0 -and -not $bSc.known)) {
        return @{ comparable = $false; deltaEp = 0.0; deltaOutput = 0.0; unit = $unit; hasEffect = ($tSc.hasEffect -or $bSc.hasEffect) }
    }
    return @{
        comparable  = $true
        deltaEp     = (Round1 ($tSc.ep - $bSc.ep))
        deltaOutput = (Round1 ($tSc.output - $bSc.output))
        unit        = $unit
        hasEffect   = ($tSc.hasEffect -or $bSc.hasEffect)
    }
}

function Resolve-BaselineSlotItem([string]$sk, $preset, $gear, $weights, $itemStatsMap) {
    $pairMap = @{ 'finger1' = 'finger2'; 'finger2' = 'finger1'; 'trinket1' = 'trinket2'; 'trinket2' = 'trinket1' }
    $pSlots = Get-Val $preset 'slots' $null
    $tItem = Get-Val (Get-Val $pSlots $sk $null) 'item' $null
    $eqSame = Get-Val $gear $sk $null
    if (-not $pairMap.ContainsKey($sk) -or -not $tItem) { return $eqSame }
    $pairKey = $pairMap[$sk]
    $eqPair = Get-Val $gear $pairKey $null
    if ((Match-ArmoryItem $eqSame $tItem) -or (Match-ArmoryItem $eqPair $tItem)) { return $tItem }
    $pairTarget = Get-Val (Get-Val $pSlots $pairKey $null) 'item' $null
    if ($pairTarget -and (Match-ArmoryItem $eqSame $pairTarget) -and -not (Match-ArmoryItem $eqPair $pairTarget)) {
        return $eqPair
    }
    return $eqSame
}

function Evaluate-Raider($raider, $preset) {
    $status = @{}
    $gear = Get-Val $raider 'gear' $null
    $pSlots = Get-Val $preset 'slots' $null
    foreach ($sk in $SlotOrder) {
        $tSlot = Get-Val $pSlots $sk $null
        if (-not $tSlot) { continue }
        $tItem = Get-Val $tSlot 'item' $null
        if (-not $tItem) { continue }
        $eq = Get-Val $gear $sk $null
        $pairKey = switch ($sk) { 'finger1' { 'finger2' } 'finger2' { 'finger1' } 'trinket1' { 'trinket2' } 'trinket2' { 'trinket1' } default { '' } }
        $eqPair = if ($pairKey) { Get-Val $gear $pairKey $null } else { $null }
        if ((Match-ArmoryItem $eq $tItem) -or (Match-ArmoryItem $eqPair $tItem)) {
            $status[$sk] = 'bis'
        } else {
            $matchedAlt = $false
            $alts = Get-Val $tSlot 'alts' $null
            if ($alts) {
                foreach ($a in $alts) {
                    if ((Match-ArmoryItem $eq $a) -or (Match-ArmoryItem $eqPair $a)) { $matchedAlt = $true; break }
                }
            }
            $status[$sk] = if ($matchedAlt) { 'alt' } else { 'upgrade' }
        }
    }
    return $status
}

function Escape-LuaStr([string]$s) {
    if ($null -eq $s) { return '""' }
    $esc = $s.Replace('\', '\\').Replace('"', '\"').Replace("`r", '\r').Replace("`n", '\n')
    return '"' + $esc + '"'
}

function Format-LuaKey([string]$k) {
    if ($k -match '^\d+$') { return "[$k]" }
    if ($k -match '^[A-Za-z_][A-Za-z0-9_]*$' -and ($LuaKeywords -notcontains $k)) { return $k }
    return "[" + (Escape-LuaStr $k) + "]"
}

function ConvertTo-LuaValue($val, [int]$indent = 0) {
    if ($null -eq $val) { return 'nil' }
    if ($val -is [bool]) { return $(if ($val) { 'true' } else { 'false' }) }
    if ($val -is [int] -or $val -is [long] -or $val -is [double] -or $val -is [decimal] -or $val -is [float]) {
        return ([System.Convert]::ToString($val, $Script:InvCulture))
    }
    if ($val -is [string]) { return (Escape-LuaStr $val) }

    $pad = '  ' * $indent
    $nextPad = '  ' * ($indent + 1)

    if ($val -is [System.Collections.IDictionary]) {
        if ($val.Count -eq 0) { return '{}' }
        $rows = New-Object System.Collections.ArrayList
        foreach ($k in $val.Keys) {
            $v = $val[$k]
            if ($null -eq $v) { continue }
            [void]$rows.Add($nextPad + (Format-LuaKey ([string]$k)) + ' = ' + (ConvertTo-LuaValue $v ($indent + 1)))
        }
        if ($rows.Count -eq 0) { return '{}' }
        return "{`n" + ($rows -join ",`n") + "`n$pad}"
    }
    if ($val -is [System.Collections.IEnumerable]) {
        $items = New-Object System.Collections.ArrayList
        foreach ($item in $val) {
            [void]$items.Add($nextPad + (ConvertTo-LuaValue $item ($indent + 1)))
        }
        if ($items.Count -eq 0) { return '{}' }
        return "{`n" + ($items -join ",`n") + "`n$pad}"
    }
    return (Escape-LuaStr ([string]$val))
}

$dataDir = Join-Path $ProjectRoot 'data'
$bisRaw = [System.IO.File]::ReadAllText((Join-Path $dataDir 'bis-data.json'), $Script:Utf8NoBom)
$data = $Script:JsonSer.DeserializeObject($bisRaw)

$rosterPath = Join-Path $dataDir 'guild-roster.json'
$roster = $null
if (Test-Path $rosterPath) {
    $roster = $Script:JsonSer.DeserializeObject([System.IO.File]::ReadAllText($rosterPath, $Script:Utf8NoBom))
}

$itemStatsPath = Join-Path $dataDir 'item-stats.json'
$allItemStats = @{}
$allEnchantStats = @{}
if (Test-Path $itemStatsPath) {
    $istDoc = $Script:JsonSer.DeserializeObject([System.IO.File]::ReadAllText($itemStatsPath, $Script:Utf8NoBom))
    if (Has-Key $istDoc 'items') { $allItemStats = $istDoc['items'] }
    if (Has-Key $istDoc 'enchants') { $allEnchantStats = $istDoc['enchants'] }
}

$specsById = @{}
foreach ($s in $data['specs']) { $specsById[[string]$s['id']] = $s }

$raidersBySlug = @{}
foreach ($r in (Get-Val $roster 'raiders' @())) {
    $raidersBySlug[([string]$r['name']).ToLowerInvariant()] = $r
}

$bisLists = [ordered]@{}
$itemIndex = [ordered]@{}
$scopedItemStats = [ordered]@{}
$scopedEnchantStats = [ordered]@{}

function Record-ScopedStats([int]$itemId, [int]$encEffectId = 0) {
    if ($itemId -gt 0 -and -not $scopedItemStats.Contains([string]$itemId)) {
        $v = Get-Val $allItemStats ([string]$itemId) $null
        if ($v) { $scopedItemStats[[string]$itemId] = $v }
    }
    if ($encEffectId -gt 0 -and -not $scopedEnchantStats.Contains([string]$encEffectId)) {
        $ev = Get-Val $allEnchantStats ([string]$encEffectId) $null
        if ($ev) { $scopedEnchantStats[[string]$encEffectId] = $ev }
    }
}

function Ensure-ItemEntry($it, [string]$slot) {
    $id = [int](Get-Val $it 'id' 0)
    if ($id -le 0) { return $null }
    Record-ScopedStats $id 0
    $key = [string]$id
    if (-not $itemIndex.Contains($key)) {
        $vec = Get-Val $allItemStats $key $null
        $entry = [ordered]@{
            id             = $id
            name           = [string](Get-Val $it 'name' '')
            slot           = $slot
            ilvl           = [int](Get-Val $it 'ilvl' 0)
            quality        = [int](Get-Val $it 'quality' 1)
            sourceType     = [string](Get-Val $it 'sourceType' '')
            sourceText     = [string](Get-Val $it 'sourceText' '')
            bisFor         = New-Object System.Collections.ArrayList
            altFor         = New-Object System.Collections.ArrayList
            raidersMissing = New-Object System.Collections.ArrayList
        }
        if ($vec) {
            if (Has-Key $vec 's') { $entry['stats'] = $vec['s'] }
            if (Has-Key $vec 'd') { $entry['weaponDps'] = [double]$vec['d'] }
            if ((Get-Val $vec 'e' 0) -gt 0) { $entry['hasEffect'] = $true }
        }
        $itemIndex[$key] = $entry
    }
    return $itemIndex[$key]
}

foreach ($spec in $data['specs']) {
    $sid = [string]$spec['id']
    $epWeightsOut = New-Object System.Collections.ArrayList
    foreach ($ew in (Get-Val $spec 'epWeights' @())) {
        [void]$epWeightsOut.Add([ordered]@{
            name     = [string](Get-Val $ew 'name' '')
            unit     = [string](Get-Val $ew 'unit' 'DPS')
            dpsPerEp = [double](Get-Val $ew 'dpsPerEp' 1.0)
            source   = [string](Get-Val $ew 'source' 'wowsims')
            stats    = (Get-Val $ew 'stats' ([ordered]@{}))
            pseudo   = (Get-Val $ew 'pseudo' ([ordered]@{}))
        })
    }

    $presetsOut = New-Object System.Collections.ArrayList
    foreach ($pr in $spec['presets']) {
        $weights = Get-ActiveEpWeights $spec $pr
        $epName = if ($weights) { [string](Get-Val $weights 'name' '') } else { '' }
        $outUnit = if ($weights) { [string](Get-Val $weights 'unit' 'DPS') } else { 'DPS' }
        $slotsOut = [ordered]@{}
        $prSlots = Get-Val $pr 'slots' $null

        foreach ($sk in $SlotOrder) {
            $sl = Get-Val $prSlots $sk $null
            if (-not $sl) { continue }
            $it = Get-Val $sl 'item' $null
            if (-not $it) { continue }
            $itemId = [int](Get-Val $it 'id' 0)
            $lp = [string](Get-Val $sl 'lootPrio' '')
            $nt = [string](Get-Val $sl 'note' '')
            $itemSc = Score-Item $itemId $sk $weights $allItemStats

            $bisEntry = Ensure-ItemEntry $it $sk
            if ($bisEntry) {
                $bf = [ordered]@{
                    specId     = $sid
                    presetId   = [string]$pr['id']
                    presetName = [string]$pr['name']
                    lootPrio   = $lp
                }
                if ($itemSc.known) {
                    $bf['itemEp'] = $itemSc.ep
                    $bf['itemOutput'] = $itemSc.output
                    $bf['unit'] = $itemSc.unit
                }
                [void]$bisEntry['bisFor'].Add($bf)
            }

            $altIds = New-Object System.Collections.ArrayList
            $altDeltas = New-Object System.Collections.ArrayList
            foreach ($alt in (Get-Val $sl 'alts' @())) {
                $aid = [int](Get-Val $alt 'id' 0)
                $altSc = Score-Item $aid $sk $weights $allItemStats
                $altCmp = Compare-Items $aid $itemId $sk $weights $allItemStats
                $altEntry = Ensure-ItemEntry $alt $sk
                if ($altEntry) {
                    $af = [ordered]@{
                        specId     = $sid
                        presetId   = [string]$pr['id']
                        presetName = [string]$pr['name']
                    }
                    if ($altSc.known) {
                        $af['itemEp'] = $altSc.ep
                        $af['itemOutput'] = $altSc.output
                        $af['unit'] = $altSc.unit
                    }
                    if ($altCmp.comparable) {
                        $af['deltaVsBis'] = $altCmp.deltaOutput
                    }
                    [void]$altEntry['altFor'].Add($af)
                }
                if ($aid -gt 0) {
                    [void]$altIds.Add($aid)
                    if ($altCmp.comparable) {
                        [void]$altDeltas.Add([ordered]@{
                            itemId      = $aid
                            deltaOutput = $altCmp.deltaOutput
                            deltaEp     = $altCmp.deltaEp
                            hasEffect   = [bool]$altCmp.hasEffect
                        })
                    }
                }
            }

            $enc = Get-Val $sl 'enchant' $null
            $eid = [int](Get-Val $enc 'effectId' 0)
            Record-ScopedStats $itemId $eid
            $encSc = Score-Enchant $eid $weights $allEnchantStats

            $slotObj = [ordered]@{
                itemId          = $itemId
                name            = [string](Get-Val $it 'name' '')
                ilvl            = [int](Get-Val $it 'ilvl' 0)
                enchantEffectId = $eid
                enchantSpellId  = [int](Get-Val $enc 'spellId' 0)
                enchantName     = [string](Get-Val $enc 'name' '')
                altIds          = @($altIds)
                lootPrio        = $lp
                note            = $nt
            }
            if ($itemSc.known) {
                $slotObj['itemEp'] = $itemSc.ep
                $slotObj['itemOutput'] = $itemSc.output
                if ($itemSc.hasEffect) { $slotObj['hasEffect'] = $true }
            }
            if ($encSc.known) {
                $slotObj['enchantEp'] = $encSc.ep
                $slotObj['enchantOutput'] = $encSc.output
            }
            if ($altDeltas.Count -gt 0) { $slotObj['altDeltas'] = @($altDeltas) }
            $slotsOut[$sk] = $slotObj
        }

        [void]$presetsOut.Add([ordered]@{
            id           = [string]$pr['id']
            name         = [string]$pr['name']
            phase        = [string](Get-Val $pr 'phase' '')
            origin       = [string](Get-Val $pr 'origin' 'wowsims')
            epPresetName = $epName
            outputUnit   = $outUnit
            talentName   = [string](Get-Val $pr 'talentName' '')
            talentSplit  = [string](Get-Val $pr 'talentSplit' '')
            talents      = [string](Get-Val $pr 'talents' '')
            slots        = $slotsOut
        })
    }

    $bisLists[$sid] = [ordered]@{
        id        = $sid
        classKey  = [string]$spec['classKey']
        className = [string]$spec['className']
        specName  = [string]$spec['specName']
        role      = [string]$spec['role']
        epWeights = @($epWeightsOut)
        presets   = @($presetsOut)
    }
}

$guildMembers = New-Object System.Collections.ArrayList
$seen = New-Object System.Collections.Generic.HashSet[string]

function Add-DumpMember($mem, $full) {
    $name = [string](Get-Val $mem 'name' '')
    $key = $name.ToLowerInvariant()
    if (-not $key -or $seen.Contains($key)) { return }
    [void]$seen.Add($key)

    $eqIds = [ordered]@{}
    $missingIds = New-Object System.Collections.ArrayList
    $slotUpgrades = [ordered]@{}
    $topList = New-Object System.Collections.ArrayList
    $remOut = 0.0
    $remEp = 0.0
    $mEpName = ''
    $mUnit = 'DPS'

    if ($full) {
        $gear = Get-Val $full 'gear' $null
        foreach ($sk in $SlotOrder) {
            $eq = Get-Val $gear $sk $null
            $eqId = [int](Get-Val $eq 'id' 0)
            $eqEnc = [int](Get-Val $eq 'enchantId' 0)
            if ($eqId -gt 0) {
                $eqIds[$sk] = $eqId
                Record-ScopedStats $eqId $eqEnc
            }
        }
        $fSpecId = [string](Get-Val $full 'specId' '')
        $fPresetId = [string](Get-Val $full 'presetId' '')
        if ($fSpecId -and $specsById.ContainsKey($fSpecId)) {
            $sp = $specsById[$fSpecId]
            $pr = $sp['presets'] | Where-Object { $_['id'] -eq $fPresetId } | Select-Object -First 1
            if (-not $pr -and $sp['presets'].Count -gt 0) { $pr = $sp['presets'][0] }
            if ($pr) {
                $weights = Get-ActiveEpWeights $sp $pr
                if ($weights) {
                    $mEpName = [string](Get-Val $weights 'name' '')
                    $mUnit = [string](Get-Val $weights 'unit' 'DPS')
                }
                $stMap = Evaluate-Raider $full $pr
                $prSlots = Get-Val $pr 'slots' $null
                foreach ($sk in $SlotOrder) {
                    $sl = Get-Val $prSlots $sk $null
                    $tItem = Get-Val $sl 'item' $null
                    $tid = [int](Get-Val $tItem 'id' 0)
                    if ($tid -le 0) { continue }
                    $st = Get-Val $stMap $sk 'upgrade'
                    if ($st -ne 'bis') {
                        [void]$missingIds.Add($tid)

                        # Slot upgrade relative to paired baseline
                        $baseEq = Resolve-BaselineSlotItem $sk $pr $gear $weights $allItemStats
                        $baseId = [int](Get-Val $baseEq 'id' 0)
                        $cmp = Compare-Items $tid $baseId $sk $weights $allItemStats
                        if ($cmp.comparable) {
                            if ($cmp.deltaOutput -gt 0.05) {
                                $remOut += $cmp.deltaOutput
                                $remEp += $cmp.deltaEp
                                [void]$topList.Add([ordered]@{
                                    slot        = $sk
                                    itemId      = $tid
                                    name        = [string](Get-Val $tItem 'name' '')
                                    deltaOutput = $cmp.deltaOutput
                                    deltaEp     = $cmp.deltaEp
                                    unit        = $cmp.unit
                                    hasEffect   = [bool]$cmp.hasEffect
                                })
                            }
                            $slotUpgrades[$sk] = [ordered]@{
                                targetItemId   = $tid
                                equippedItemId = $baseId
                                status         = $st
                                deltaOutput    = $cmp.deltaOutput
                                deltaEp        = $cmp.deltaEp
                                unit           = $cmp.unit
                                hasEffect      = [bool]$cmp.hasEffect
                            }
                        }

                        # For itemIndex.raidersMissing, compare against the weaker item in paired ring/trinket slots
                        $pairMap = @{ 'finger1' = 'finger2'; 'finger2' = 'finger1'; 'trinket1' = 'trinket2'; 'trinket2' = 'trinket1' }
                        $dropBase = Get-Val $gear $sk $null
                        $dropSlot = $sk
                        if ($pairMap.ContainsKey($sk)) {
                            $eq1 = Get-Val $gear $sk $null
                            $eq2 = Get-Val $gear $pairMap[$sk] $null
                            if (-not $eq1) { $dropBase = $null; $dropSlot = $sk }
                            elseif (-not $eq2) { $dropBase = $null; $dropSlot = $pairMap[$sk] }
                            elseif ($weights) {
                                $s1 = Score-Item ([int](Get-Val $eq1 'id' 0)) $sk $weights $allItemStats
                                $s2 = Score-Item ([int](Get-Val $eq2 'id' 0)) $pairMap[$sk] $weights $allItemStats
                                if ($s1.known -and $s2.known -and $s2.ep -lt $s1.ep) {
                                    $dropBase = $eq2
                                    $dropSlot = $pairMap[$sk]
                                }
                            }
                        }
                        $dropBaseId = [int](Get-Val $dropBase 'id' 0)
                        $dropCmp = Compare-Items $tid $dropBaseId $dropSlot $weights $allItemStats

                        $idx = Ensure-ItemEntry $tItem $sk
                        if ($idx) {
                            $rm = [ordered]@{
                                name           = $name
                                classKey       = [string](Get-Val $full 'classKey' '')
                                specId         = $fSpecId
                                status         = $st
                                equippedItemId = $dropBaseId
                                equippedName   = $(if ($dropBase) { [string](Get-Val $dropBase 'name' '') } else { 'Empty' })
                            }
                            if ($dropCmp.comparable) {
                                $rm['deltaOutput'] = $dropCmp.deltaOutput
                                $rm['deltaEp'] = $dropCmp.deltaEp
                                $rm['unit'] = $dropCmp.unit
                                if ($dropCmp.hasEffect) { $rm['hasEffect'] = $true }
                            }
                            [void]$idx['raidersMissing'].Add($rm)
                        }
                    }
                }
            }
        }
    }

    $topSorted = @($topList | Sort-Object { [double]$_['deltaOutput'] } -Descending | Select-Object -First 3)
    $gsVal = if ($full -and (Has-Key $full 'gearscore')) { [int]$full['gearscore'] } else { [int](Get-Val $mem 'gearscore' 0) }
    $memObj = [ordered]@{
        name              = $name
        level             = [int](Get-Val $mem 'level' 0)
        race              = [string](Get-Val $mem 'race' '')
        className         = [string](Get-Val $mem 'className' '')
        classKey          = [string](Get-Val $mem 'classKey' '')
        rank              = [string](Get-Val $mem 'rank' '')
        gearscore         = $gsVal
        avgIlvl           = [double](Get-Val $full 'avgIlvl' 0)
        ignored           = [bool](Get-Val $mem 'ignored' $false)
        armorySpec        = [string](Get-Val $full 'armorySpec' '')
        talentSplit       = [string](Get-Val $full 'talentSplit' '')
        specId            = [string](Get-Val $full 'specId' '')
        presetId          = [string](Get-Val $full 'presetId' '')
        specPinned        = [bool](Get-Val $full 'specPinned' $false)
        readiness         = (Get-Val $full 'readiness' $null)
        equippedItemIds   = $eqIds
        missingBisItemIds = @($missingIds)
    }
    if ($full) {
        $memObj['epPresetName'] = $mEpName
        $memObj['outputUnit'] = $mUnit
        $memObj['remainingOutput'] = (Round1 $remOut)
        $memObj['remainingEp'] = (Round1 $remEp)
        $memObj['slotUpgrades'] = $slotUpgrades
        $memObj['topUpgrades'] = $topSorted
    }
    [void]$guildMembers.Add($memObj)
}

foreach ($m in (Get-Val $roster 'allMembers' @())) {
    $lk = ([string]$m['name']).ToLowerInvariant()
    $full = if ($raidersBySlug.ContainsKey($lk)) { $raidersBySlug[$lk] } else { $null }
    Add-DumpMember $m $full
}
foreach ($r in (Get-Val $roster 'raiders' @())) {
    Add-DumpMember $r $r
}

# Sort raidersMissing on every item descending by deltaOutput
foreach ($ik in $itemIndex.Keys) {
    $entry = $itemIndex[$ik]
    if ($entry['raidersMissing'].Count -gt 1) {
        $sorted = @($entry['raidersMissing'] | Sort-Object {
            if (Has-Key $_ 'deltaOutput') { [double]$_['deltaOutput'] } else { -999999.0 }
        } -Descending)
        $entry['raidersMissing'] = $sorted
    }
}

$nowIso = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$metaDoc = Get-Val $data 'meta' $null
$commitDoc = Get-Val $data 'commit' $null
$statsDoc = Get-Val $data 'stats' $null
$raidersArr = Get-Val $roster 'raiders' @()

$dump = [ordered]@{
    schemaVersion     = 2
    generatedAt       = $nowIso
    guild             = [string](Get-Val $metaDoc 'guildName' "OrgrimmarBanden's War Room")
    realm             = [string](Get-Val $roster 'realm' 'forever/eu/pvp')
    wowsimsCommit     = [string](Get-Val $commitDoc 'short' '')
    armorySyncedAt    = [string](Get-Val $roster 'generatedAt' '')
    itemStatsEndpoint = 'data/item-stats.json'
    stats             = [ordered]@{
        specCount       = $data['specs'].Count
        presetCount     = [int](Get-Val $statsDoc 'presetCount' 0)
        raiderCount     = $raidersArr.Count
        memberCount     = $guildMembers.Count
        indexedItems    = $itemIndex.Count
        scopedStatItems = $scopedItemStats.Count
    }
    statLabels        = $StatLabels
    itemStats         = $scopedItemStats
    enchantStats      = $scopedEnchantStats
    guildMembers      = @($guildMembers)
    bisLists          = $bisLists
    itemIndex         = $itemIndex
}

$jsonOut = $dump | ConvertTo-Json -Depth 16 -Compress
[System.IO.File]::WriteAllText((Join-Path $dataDir 'dump.json'), $jsonOut, $Script:Utf8NoBom)

$luaHeader = "-- Auto-generated by OrgrimmarBanden's War Room (Schema v2: includes Stat Weights & +DPS/+HPS/+EP upgrades)`n-- Generated: $nowIso`nOrgrimmarBandenDump = "
$luaOut = $luaHeader + (ConvertTo-LuaValue $dump 0) + "`n"
[System.IO.File]::WriteAllText((Join-Path $dataDir 'dump.lua'), $luaOut, $Script:Utf8NoBom)

Write-Host ("Built Schema v2 data/dump.json & data/dump.lua: {0} members, {1} BiS lists, {2} indexed items ({3} stat items)." -f $dump.stats.memberCount, $dump.stats.presetCount, $dump.stats.indexedItems, $dump.stats.scopedStatItems)
