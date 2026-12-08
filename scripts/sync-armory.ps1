<#
.SYNOPSIS
    Politely syncs Orgrimmarbanden guild roster and Level 55+ equipped gear from armorywowforever.com,
    calculates BiS/Alt readiness against data/bis-data.json, and writes data/guild-roster.json.
#>
[CmdletBinding()]
param(
    [string]$ProjectRoot = '',
    [int]$MinLevel = 55,
    [int]$DelayMs = 1100
)

if (-not $ProjectRoot) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Add-Type -AssemblyName System.Web.Extensions
Add-Type -AssemblyName System.Web
$Script:JsonSer = New-Object System.Web.Script.Serialization.JavaScriptSerializer
$Script:JsonSer.MaxJsonLength = [int]::MaxValue
$Script:Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

$ArmoryBase = 'https://armorywowforever.com'
$GuildUrl   = "$ArmoryBase/g/forever/eu/pvp/orgrimmarbanden"

$LeftSlotIndices  = @{ 0='head'; 1='neck'; 2='shoulder'; 3='back'; 4='chest'; 7='wrist' }
$RightSlotIndices = @{ 0='hands'; 1='waist'; 2='legs'; 3='feet'; 4='finger1'; 5='finger2'; 6='trinket1'; 7='trinket2' }
$BottomSlotIndices = @{ 0='main_hand'; 1='off_hand'; 2='ranged' }

$QualityMap = @{ 'POOR'=0; 'COMMON'=1; 'UNCOMMON'=2; 'RARE'=3; 'EPIC'=4; 'LEGENDARY'=5 }

function Decode-Html([string]$S) {
    if (-not $S) { return '' }
    return [System.Web.HttpUtility]::HtmlDecode($S).Trim()
}

function Fetch-Html([string]$Url) {
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        try {
            $wc = New-Object System.Net.WebClient
            $wc.Encoding = [System.Text.Encoding]::UTF8
            $wc.Headers.Add('User-Agent', 'OrgrimmarBanden-WarRoom/1.0 (+https://magickrank-create.github.io/orgrimmarbanden-war-room/)')
            $wc.Headers.Add('Accept', 'text/html,application/xhtml+xml')
            return $wc.DownloadString($Url)
        } catch {
            if ($attempt -eq 3) { throw }
            Start-Sleep -Milliseconds (1500 * $attempt)
        }
    }
}

function Map-ClassKey([string]$ClsName) {
    return $ClsName.Trim().ToLowerInvariant()
}

function Map-SpecId([string]$ClassKey, [string]$ArmorySpec, $Stats) {
    $sp = ($ArmorySpec -replace '\s+', ' ').Trim().ToLowerInvariant()
    switch ($ClassKey) {
        'warrior' {
            if ($sp -match 'protection') { return 'warrior/protection' }
            return 'warrior/dps'
        }
        'paladin' {
            if ($sp -match 'holy') { return 'paladin/holy' }
            if ($sp -match 'protection') { return 'paladin/protection' }
            return 'paladin/retribution'
        }
        'hunter'  { return 'hunter/dps' }
        'rogue'   { return 'rogue/dps' }
        'priest'  {
            if ($sp -match 'shadow') { return 'priest/dps' }
            return 'priest/healer'
        }
        'shaman'  {
            if ($sp -match 'elemental') { return 'shaman/elemental' }
            if ($sp -match 'enhancement') { return 'shaman/enhancement' }
            return 'shaman/restoration'
        }
        'mage'    { return 'mage/dps' }
        'warlock' { return 'warlock/dps' }
        'druid'   {
            if ($sp -match 'balance') { return 'druid/balance' }
            if ($sp -match 'restoration') { return 'druid/restoration' }
            $armor = if ($Stats -and $Stats.Contains('armor')) { [int]$Stats['armor'] } else { 0 }
            $def   = if ($Stats -and $Stats.Contains('defense')) { [int]$Stats['defense'] } else { 0 }
            if ($armor -ge 4000 -or $def -ge 305) { return 'druid/feralbear' }
            return 'druid/feralcat'
        }
        default { return '' }
    }
}

function Parse-GearColumn([string]$BlockHtml, $IndexMap, $GearOut) {
    $gearChunks = $BlockHtml -split '(?=<div class="gear(?:\s|"))'
    $idx = -1
    foreach ($chunk in $gearChunks) {
        if ($chunk -notmatch '^<div class="gear(?:\s|")') { continue }
        $idx++
        if (-not $IndexMap.ContainsKey($idx)) { continue }
        $slotKey = $IndexMap[$idx]
        if ($chunk -match '^<div class="gear empty"') {
            $GearOut[$slotKey] = $null
            continue
        }
        $itemId = 0
        if ($chunk -match 'wowhead\.com/forever/item=(\d+)') { $itemId = [int]$Matches[1] }
        $qual = 1
        if ($chunk -match 'q-border-([A-Z]+)') {
            $qStr = $Matches[1]
            if ($QualityMap.ContainsKey($qStr)) { $qual = $QualityMap[$qStr] }
        }
        $icon = 'inv_misc_questionmark'
        if ($chunk -match '/icons/(?:large|medium|small)/([a-zA-Z0-9_\-]+)\.(?:jpg|png)') { $icon = $Matches[1].ToLowerInvariant() }
        $name = ''
        if ($chunk -match 'class="gear-name[^"]*"[^>]*>([^<]+)</a>') { $name = Decode-Html $Matches[1] }
        elseif ($chunk -match 'alt="([^"]+)"') { $name = Decode-Html $Matches[1] }
        $ilvl = 0
        if ($chunk -match '<span class="ilvl">(\d+)</span>') { $ilvl = [int]$Matches[1] }
        $enchantId = 0
        if ($chunk -match 'data-wowhead="[^"]*ench=(\d+)') { $enchantId = [int]$Matches[1] }
        $enchantName = ''
        if ($chunk -match '<span class="gear-ench">([^<]+)</span>') { $enchantName = Decode-Html $Matches[1] }

        if ($name -or $itemId -gt 0) {
            $GearOut[$slotKey] = [ordered]@{
                id          = $itemId
                name        = $name
                icon        = $icon
                quality     = $qual
                ilvl        = $ilvl
                enchantId   = $enchantId
                enchantName = $enchantName
            }
        } else {
            $GearOut[$slotKey] = $null
        }
    }
}

function Parse-CharacterPage([string]$Html) {
    $avatar = ''
    if ($Html -match '<div class="portrait">\s*<img src="([^"]+)"') { $avatar = $Matches[1] }

    $gs = 0; $avgIlvl = 0
    if ($Html -match '<dt>Gearscore</dt>\s*<dd>(\d+)</dd>') { $gs = [int]$Matches[1] }
    if ($Html -match '<dt>Item level</dt>\s*<dd>(\d+)</dd>') { $avgIlvl = [int]$Matches[1] }

    $armorySpec = ''; $talentSplit = ''
    if ($Html -match '<button class="spec"[^>]*>\s*<b>([^<]+)</b>\s*<span>([^<]+)</span>') {
        $armorySpec = Decode-Html $Matches[1]
        $talentSplit = Decode-Html $Matches[2]
    }

    $stats = [ordered]@{}
    foreach ($bm in [regex]::Matches($Html, '<div class="big[^"]*">\s*<b>([^<]+)</b>\s*<span>([^<]+)</span>')) {
        $valStr = ($bm.Groups[1].Value -replace '[,%\s]', '')
        $k = ($bm.Groups[2].Value.Trim().ToLowerInvariant() -replace '\s+', '_')
        if ($k -and $valStr -match '^\d+$') { $stats[$k] = [int]$valStr }
    }
    foreach ($sm in [regex]::Matches($Html, '<div class="stat-row">\s*<span>([^<]+)</span>\s*<b>([^<]+)</b>')) {
        $k = ($sm.Groups[1].Value.Trim().ToLowerInvariant() -replace '\s+', '_')
        $v = Decode-Html $sm.Groups[2].Value
        if ($k -and -not $stats.Contains($k)) {
            $cleanNum = $v -replace ',', ''
            if ($cleanNum -match '^\d+$') { $stats[$k] = [int]$cleanNum }
            else { $stats[$k] = $v }
        }
    }

    $updatedText = ''
    if ($Html -match '<div class="foot">\s*<span>([^<]+)</span>') { $updatedText = Decode-Html $Matches[1] }

    $gear = [ordered]@{}
    $leftIdx   = $Html.IndexOf('<div class="col left">')
    $centerIdx = $Html.IndexOf('<div class="center">')
    $rightIdx  = $Html.IndexOf('<div class="col right">')
    $bottomIdx = $Html.IndexOf('<div class="bottom">')
    $endPaper  = $Html.IndexOf('<section class="band-starry summary-band">')
    if ($endPaper -lt 0) { $endPaper = $Html.Length }

    if ($leftIdx -ge 0 -and $centerIdx -gt $leftIdx) {
        Parse-GearColumn ($Html.Substring($leftIdx, $centerIdx - $leftIdx)) $LeftSlotIndices $gear
    }
    if ($rightIdx -ge 0 -and $bottomIdx -gt $rightIdx) {
        Parse-GearColumn ($Html.Substring($rightIdx, $bottomIdx - $rightIdx)) $RightSlotIndices $gear
    }
    if ($bottomIdx -ge 0 -and $endPaper -gt $bottomIdx) {
        Parse-GearColumn ($Html.Substring($bottomIdx, $endPaper - $bottomIdx)) $BottomSlotIndices $gear
    }

    return [ordered]@{
        avatarUrl   = $avatar
        gearscore   = $gs
        avgIlvl     = $avgIlvl
        armorySpec  = $armorySpec
        talentSplit = $talentSplit
        stats       = $stats
        updatedText = $updatedText
        gear        = $gear
    }
}

Write-Host '[1/4] Loading bis-data.json and overrides.json...'
$bisPath = Join-Path $ProjectRoot 'data\bis-data.json'
$ovPath  = Join-Path $ProjectRoot 'data\overrides.json'
$bisData = $Script:JsonSer.DeserializeObject([System.IO.File]::ReadAllText($bisPath, $Script:Utf8NoBom))

$ignoredAlts = New-Object System.Collections.Generic.HashSet[string]
$specPins = @{}
if (Test-Path $ovPath) {
    $ov = $Script:JsonSer.DeserializeObject([System.IO.File]::ReadAllText($ovPath, $Script:Utf8NoBom))
    if ($ov.ContainsKey('rosterOverrides') -and $ov['rosterOverrides']) {
        $ro = $ov['rosterOverrides']
        if ($ro.ContainsKey('ignoredAlts') -and $ro['ignoredAlts']) {
            foreach ($n in $ro['ignoredAlts']) {
                if ($n) { [void]$ignoredAlts.Add(([string]$n).Trim().ToLowerInvariant()) }
            }
        }
        if ($ro.ContainsKey('specPins') -and $ro['specPins']) {
            foreach ($k in $ro['specPins'].Keys) {
                $specPins[$k.ToLowerInvariant()] = $ro['specPins'][$k]
            }
        }
    }
}

$specsById = @{}
foreach ($sp in $bisData['specs']) { $specsById[$sp['id']] = $sp }

Write-Host "[2/4] Fetching guild roster from $GuildUrl..."
$guildHtml = Fetch-Html $GuildUrl
$memberMatches = [regex]::Matches(
    $guildHtml,
    '<a class="member" role="row" href="([^"]+)">[\s\S]*?<img[^>]+>([^<]+)</span>[\s\S]*?<span class="c-level" role="cell">(\d+)</span>\s*<span class="c-race" role="cell">([^<]+)</span>\s*<span class="c-class" role="cell">([^<]+)</span>\s*<span class="c-rank" role="cell">([^<]+)</span>\s*<span class="c-gs" role="cell">([^<]+)</span>'
)

$allMembers = New-Object System.Collections.ArrayList
foreach ($m in $memberMatches) {
    $href    = $m.Groups[1].Value
    $name    = Decode-Html $m.Groups[2].Value
    $lvl     = [int]$m.Groups[3].Value
    $race    = Decode-Html $m.Groups[4].Value
    $clsName = Decode-Html $m.Groups[5].Value
    $rank    = Decode-Html $m.Groups[6].Value
    $gsRaw   = ($m.Groups[7].Value -replace '[^\d]', '')
    $gs      = if ($gsRaw) { [int]$gsRaw } else { 0 }
    [void]$allMembers.Add([ordered]@{
        name      = $name
        slug      = $href
        armoryUrl = "$ArmoryBase$href"
        level     = $lvl
        race      = $race
        className = $clsName
        classKey  = (Map-ClassKey $clsName)
        rank      = $rank
        gearscore = $gs
        ignored   = $ignoredAlts.Contains($name.ToLowerInvariant())
    })
}

$targets = @($allMembers | Where-Object { $_.level -ge $MinLevel -and -not $_.ignored })
Write-Host ("      Found {0} total members ({1} Level 60, {2} Level {3}+ active to scan)." -f $allMembers.Count, (@($allMembers | Where-Object { $_.level -eq 60 }).Count), $targets.Count, $MinLevel)

Write-Host "[3/4] Scanning $($targets.Count) Level $MinLevel+ characters politely (${DelayMs}ms delay)..."
$raiders = New-Object System.Collections.ArrayList
$failedCount = 0

function Match-SlotItem($equipped, $targetItem) {
    if (-not $equipped -or -not $targetItem) { return $false }
    if ($equipped['id'] -gt 0 -and $targetItem.ContainsKey('id') -and [int]$targetItem['id'] -gt 0) {
        if ([int]$equipped['id'] -eq [int]$targetItem['id']) { return $true }
    }
    if ($equipped['name'] -and $targetItem.ContainsKey('name') -and $targetItem['name']) {
        if ($equipped['name'].ToLowerInvariant() -eq ([string]$targetItem['name']).ToLowerInvariant()) { return $true }
    }
    return $false
}

for ($i = 0; $i -lt $targets.Count; $i++) {
    $mem = $targets[$i]
    if ($i -gt 0) { Start-Sleep -Milliseconds $DelayMs }
    try {
        $charHtml = Fetch-Html $mem['armoryUrl']
        $parsed = Parse-CharacterPage $charHtml
        $nameLow = $mem['name'].ToLowerInvariant()
        $pinned = if ($specPins.ContainsKey($nameLow)) { $specPins[$nameLow] } else { $null }
        $specId = if ($pinned -and $pinned.ContainsKey('specId') -and $pinned['specId']) {
            [string]$pinned['specId']
        } else {
            Map-SpecId $mem['classKey'] $parsed['armorySpec'] $parsed['stats']
        }

        $targetSpec = if ($specsById.ContainsKey($specId)) { $specsById[$specId] } else { $null }
        $targetPreset = $null
        if ($targetSpec -and $targetSpec['presets'] -and $targetSpec['presets'].Count -gt 0) {
            if ($pinned -and $pinned.ContainsKey('presetId') -and $pinned['presetId']) {
                $targetPreset = @($targetSpec['presets'] | Where-Object { $_['id'] -eq $pinned['presetId'] })[0]
            }
            if (-not $targetPreset) {
                $targetPreset = @($targetSpec['presets'] | Where-Object { $_['phase'] -eq 'Pre-Raid' })[0]
            }
            if (-not $targetPreset) { $targetPreset = $targetSpec['presets'][0] }
        }

        $bisCount = 0; $altCount = 0; $trackedSlots = 0; $enchHave = 0; $enchNeed = 0
        if ($targetPreset -and $targetPreset.ContainsKey('slots')) {
            $eqGear = $parsed['gear']
            foreach ($sk in $targetPreset['slots'].Keys) {
                $tSlot = $targetPreset['slots'][$sk]
                if (-not $tSlot -or -not $tSlot['item']) { continue }
                $trackedSlots++
                $eq = if ($eqGear.Contains($sk)) { $eqGear[$sk] } else { $null }

                # Paired slots (rings / trinkets) can match either slot
                $pairKey = switch ($sk) { 'finger1'{'finger2'} 'finger2'{'finger1'} 'trinket1'{'trinket2'} 'trinket2'{'trinket1'} default{''} }
                $eqPair = if ($pairKey -and $eqGear.Contains($pairKey)) { $eqGear[$pairKey] } else { $null }

                if ((Match-SlotItem $eq $tSlot['item']) -or (Match-SlotItem $eqPair $tSlot['item'])) {
                    $bisCount++
                } elseif ($tSlot.ContainsKey('alts') -and $tSlot['alts']) {
                    foreach ($alt in $tSlot['alts']) {
                        if ((Match-SlotItem $eq $alt) -or (Match-SlotItem $eqPair $alt)) { $altCount++; break }
                    }
                }
                if ($tSlot.ContainsKey('enchant') -and $tSlot['enchant']) {
                    $enchNeed++
                    if ($eq -and ($eq['enchantId'] -gt 0 -or $eq['enchantName'])) { $enchHave++ }
                }
            }
        }

        [void]$raiders.Add([ordered]@{
            name         = $mem['name']
            slug         = $mem['slug']
            armoryUrl    = $mem['armoryUrl']
            level        = $mem['level']
            race         = $mem['race']
            className    = $mem['className']
            classKey     = $mem['classKey']
            rank         = $mem['rank']
            avatarUrl    = $parsed['avatarUrl']
            gearscore    = $(if ($parsed['gearscore'] -gt 0) { $parsed['gearscore'] } else { $mem['gearscore'] })
            avgIlvl      = $parsed['avgIlvl']
            armorySpec   = $parsed['armorySpec']
            talentSplit  = $parsed['talentSplit']
            specId       = $specId
            presetId     = $(if ($targetPreset) { $targetPreset['id'] } else { '' })
            specPinned   = [bool]$pinned
            stats        = $parsed['stats']
            updatedText  = $parsed['updatedText']
            readiness    = [ordered]@{
                bisCount       = $bisCount
                altCount       = $altCount
                trackedSlots   = $trackedSlots
                enchantsHave   = $enchHave
                enchantsNeeded = $enchNeed
            }
            gear         = $parsed['gear']
        })
        if ((($i + 1) % 15) -eq 0 -or ($i + 1) -eq $targets.Count) {
            Write-Host ("      Scanned {0}/{1}..." -f ($i + 1), $targets.Count)
        }
    } catch {
        $failedCount++
        Write-Warning ("Failed to scan {0}: {1}" -f $mem['name'], $_.Exception.Message)
    }
}

Write-Host '[4/4] Writing data/guild-roster.json...'
$lvl60Count = @($allMembers | Where-Object { $_.level -eq 60 -and -not $_.ignored }).Count
$gsList = @($raiders | Where-Object { $_['gearscore'] -gt 0 } | ForEach-Object { [int]$_['gearscore'] })
$ilvlList = @($raiders | Where-Object { $_['avgIlvl'] -gt 0 } | ForEach-Object { [int]$_['avgIlvl'] })
$avgGs = if ($gsList.Count -gt 0) { [Math]::Round(($gsList | Measure-Object -Average).Average) } else { 0 }
$avgIlvl = if ($ilvlList.Count -gt 0) { [Math]::Round(($ilvlList | Measure-Object -Average).Average, 1) } else { 0 }
$totEnchHave = ($raiders | ForEach-Object { $_['readiness']['enchantsHave'] } | Measure-Object -Sum).Sum
$totEnchNeed = ($raiders | ForEach-Object { $_['readiness']['enchantsNeeded'] } | Measure-Object -Sum).Sum
$avgEnchPct = if ($totEnchNeed -gt 0) { [Math]::Round(($totEnchHave / $totEnchNeed) * 100) } else { 0 }

$outDoc = [ordered]@{
    generatedAt     = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
    guildName       = 'Orgrimmarbanden'
    realm           = 'EU PvP (WoW Forever)'
    armoryGuildUrl  = $GuildUrl
    minLevelScanned = $MinLevel
    summary         = [ordered]@{
        totalMembers    = $allMembers.Count
        level60Count    = $lvl60Count
        scannedCount    = $raiders.Count
        failedCount     = $failedCount
        avgGearscore    = $avgGs
        avgIlvl         = $avgIlvl
        avgEnchantPct   = $avgEnchPct
    }
    raiders         = $raiders
    allMembers      = $allMembers
}

$outPath = Join-Path $ProjectRoot 'data\guild-roster.json'
Write-Host ("      Scanned: {0} | Failed: {1} | Avg GS: {2} | Avg iLvl: {3} | Enchants: {4}%" -f $raiders.Count, $failedCount, $avgGs, $avgIlvl, $avgEnchPct)
[System.IO.File]::WriteAllText($outPath, ($outDoc | ConvertTo-Json -Depth 14 -Compress), $Script:Utf8NoBom)
Write-Host "Armory sync complete -> $outPath"
