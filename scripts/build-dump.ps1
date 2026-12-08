<#
.SYNOPSIS
    Generates combined addon dumps: data/dump.json and data/dump.lua
    from data/bis-data.json and data/guild-roster.json.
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

$SlotOrder = @(
    'head', 'neck', 'shoulder', 'back', 'chest', 'wrist', 'hands', 'waist',
    'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2',
    'main_hand', 'off_hand', 'ranged'
)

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
    if ($val -is [int] -or $val -is [long] -or $val -is [double] -or $val -is [decimal]) { return [string]$val }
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

$specsById = @{}
foreach ($s in $data['specs']) { $specsById[[string]$s['id']] = $s }

$raidersBySlug = @{}
foreach ($r in (Get-Val $roster 'raiders' @())) {
    $raidersBySlug[([string]$r['name']).ToLowerInvariant()] = $r
}

$bisLists = [ordered]@{}
$itemIndex = [ordered]@{}

function Ensure-ItemEntry($it, [string]$slot) {
    $id = [int](Get-Val $it 'id' 0)
    if ($id -le 0) { return $null }
    $key = [string]$id
    if (-not $itemIndex.Contains($key)) {
        $itemIndex[$key] = [ordered]@{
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
    }
    return $itemIndex[$key]
}

foreach ($spec in $data['specs']) {
    $sid = [string]$spec['id']
    $presetsOut = New-Object System.Collections.ArrayList
    foreach ($pr in $spec['presets']) {
        $slotsOut = [ordered]@{}
        $prSlots = Get-Val $pr 'slots' $null
        foreach ($sk in $SlotOrder) {
            $sl = Get-Val $prSlots $sk $null
            if (-not $sl) { continue }
            $it = Get-Val $sl 'item' $null
            if (-not $it) { continue }
            $lp = [string](Get-Val $sl 'lootPrio' '')
            $nt = [string](Get-Val $sl 'note' '')
            $bisEntry = Ensure-ItemEntry $it $sk
            if ($bisEntry) {
                [void]$bisEntry['bisFor'].Add([ordered]@{ specId = $sid; presetId = [string]$pr['id']; presetName = [string]$pr['name']; lootPrio = $lp })
            }
            $altIds = New-Object System.Collections.ArrayList
            foreach ($alt in (Get-Val $sl 'alts' @())) {
                $altEntry = Ensure-ItemEntry $alt $sk
                if ($altEntry) {
                    [void]$altEntry['altFor'].Add([ordered]@{ specId = $sid; presetId = [string]$pr['id']; presetName = [string]$pr['name'] })
                }
                $aid = [int](Get-Val $alt 'id' 0)
                if ($aid -gt 0) { [void]$altIds.Add($aid) }
            }
            $enc = Get-Val $sl 'enchant' $null
            $slotsOut[$sk] = [ordered]@{
                itemId          = [int](Get-Val $it 'id' 0)
                name            = [string](Get-Val $it 'name' '')
                ilvl            = [int](Get-Val $it 'ilvl' 0)
                enchantEffectId = [int](Get-Val $enc 'effectId' 0)
                enchantSpellId  = [int](Get-Val $enc 'spellId' 0)
                enchantName     = [string](Get-Val $enc 'name' '')
                altIds          = @($altIds)
                lootPrio        = $lp
                note            = $nt
            }
        }
        [void]$presetsOut.Add([ordered]@{
            id          = [string]$pr['id']
            name        = [string]$pr['name']
            phase       = [string](Get-Val $pr 'phase' '')
            origin      = [string](Get-Val $pr 'origin' 'wowsims')
            talentName  = [string](Get-Val $pr 'talentName' '')
            talentSplit = [string](Get-Val $pr 'talentSplit' '')
            talents     = [string](Get-Val $pr 'talents' '')
            slots       = $slotsOut
        })
    }
    $bisLists[$sid] = [ordered]@{
        id        = $sid
        classKey  = [string]$spec['classKey']
        className = [string]$spec['className']
        specName  = [string]$spec['specName']
        role      = [string]$spec['role']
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
    if ($full) {
        $gear = Get-Val $full 'gear' $null
        foreach ($sk in $SlotOrder) {
            $eq = Get-Val $gear $sk $null
            $eqId = [int](Get-Val $eq 'id' 0)
            if ($eqId -gt 0) { $eqIds[$sk] = $eqId }
        }
        $fSpecId = [string](Get-Val $full 'specId' '')
        $fPresetId = [string](Get-Val $full 'presetId' '')
        if ($fSpecId -and $specsById.ContainsKey($fSpecId)) {
            $sp = $specsById[$fSpecId]
            $pr = $sp['presets'] | Where-Object { $_['id'] -eq $fPresetId } | Select-Object -First 1
            if (-not $pr -and $sp['presets'].Count -gt 0) { $pr = $sp['presets'][0] }
            if ($pr) {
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
                        $idx = Ensure-ItemEntry $tItem $sk
                        if ($idx) {
                            [void]$idx['raidersMissing'].Add([ordered]@{
                                name     = $name
                                classKey = [string](Get-Val $full 'classKey' '')
                                specId   = $fSpecId
                                status   = $st
                            })
                        }
                    }
                }
            }
        }
    }

    $gsVal = if ($full -and (Has-Key $full 'gearscore')) { [int]$full['gearscore'] } else { [int](Get-Val $mem 'gearscore' 0) }
    [void]$guildMembers.Add([ordered]@{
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
    })
}

foreach ($m in (Get-Val $roster 'allMembers' @())) {
    $lk = ([string]$m['name']).ToLowerInvariant()
    $full = if ($raidersBySlug.ContainsKey($lk)) { $raidersBySlug[$lk] } else { $null }
    Add-DumpMember $m $full
}
foreach ($r in (Get-Val $roster 'raiders' @())) {
    Add-DumpMember $r $r
}

$nowIso = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
$metaDoc = Get-Val $data 'meta' $null
$commitDoc = Get-Val $data 'commit' $null
$statsDoc = Get-Val $data 'stats' $null
$raidersArr = Get-Val $roster 'raiders' @()

$dump = [ordered]@{
    schemaVersion  = 1
    generatedAt    = $nowIso
    guild          = [string](Get-Val $metaDoc 'guildName' "OrgrimmarBanden's War Room")
    realm          = [string](Get-Val $roster 'realm' 'forever/eu/pvp')
    wowsimsCommit  = [string](Get-Val $commitDoc 'short' '')
    armorySyncedAt = [string](Get-Val $roster 'generatedAt' '')
    stats          = [ordered]@{
        specCount    = $data['specs'].Count
        presetCount  = [int](Get-Val $statsDoc 'presetCount' 0)
        raiderCount  = $raidersArr.Count
        memberCount  = $guildMembers.Count
        indexedItems = $itemIndex.Count
    }
    guildMembers   = @($guildMembers)
    bisLists       = $bisLists
    itemIndex      = $itemIndex
}

$jsonOut = $dump | ConvertTo-Json -Depth 16 -Compress
[System.IO.File]::WriteAllText((Join-Path $dataDir 'dump.json'), $jsonOut, $Script:Utf8NoBom)

$luaHeader = "-- Auto-generated by OrgrimmarBanden's War Room`n-- Generated: $nowIso`nOrgrimmarBandenDump = "
$luaOut = $luaHeader + (ConvertTo-LuaValue $dump 0) + "`n"
[System.IO.File]::WriteAllText((Join-Path $dataDir 'dump.lua'), $luaOut, $Script:Utf8NoBom)

Write-Host ("Built data/dump.json & data/dump.lua: {0} members, {1} BiS lists, {2} indexed items." -f $dump.stats.memberCount, $dump.stats.presetCount, $dump.stats.indexedItems)
