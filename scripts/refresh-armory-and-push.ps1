<#
.SYNOPSIS
    Runs scripts/sync-armory.ps1 locally, rebuilds dumps, and pushes updated data/guild-roster.json
    to GitHub so OrgrimmarBanden's War Room updates for the whole guild automatically.
#>
[CmdletBinding()]
param(
    [string]$Repo = 'magickrank-create/orgrimmarbanden-war-room',
    [string]$Branch = 'main',
    [switch]$NonInteractive
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

Add-Type -AssemblyName System.Web.Extensions
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root 'logs'
$logPath = Join-Path $logDir 'armory-sync.log'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir -Force | Out-Null }

function Write-SyncLog([string]$Msg, [string]$Level = 'INFO') {
    $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
    $line = "[$ts] [$Level] $Msg"
    Add-Content -Path $logPath -Value $line -Encoding UTF8
    if (-not $NonInteractive) { Write-Host $line }
}

function Trim-SyncLog {
    if (Test-Path $logPath) {
        $lines = @(Get-Content -Path $logPath)
        if ($lines.Count -gt 200) {
            Set-Content -Path $logPath -Value ($lines | Select-Object -Last 200) -Encoding UTF8
        }
    }
}

try {
    Write-SyncLog "Starting Armory sync ($($env:USERNAME) | NonInteractive=$NonInteractive)..."

    $token = $env:GITHUB_TOKEN
    if (-not $token) {
        $token = [System.Environment]::GetEnvironmentVariable('GITHUB_TOKEN', 'User')
    }
    if (-not $token -and -not $NonInteractive) {
        $sec = Read-Host -Prompt 'Enter GitHub Fine-Grained Token (Contents: Read & Write)' -AsSecureString
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        $token = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
    if (-not $token) {
        throw 'No GITHUB_TOKEN found in environment or User env vars. Set User GITHUB_TOKEN and retry.'
    }

    & (Join-Path $PSScriptRoot 'sync-armory.ps1') -ProjectRoot $root

    $rosterPath = Join-Path $root 'data\guild-roster.json'
    if (-not (Test-Path $rosterPath)) {
        throw "Missing $rosterPath after sync-armory.ps1"
    }
    $ser = New-Object System.Web.Script.Serialization.JavaScriptSerializer
    $ser.MaxJsonLength = [int]::MaxValue
    $rosterObj = $ser.DeserializeObject([System.IO.File]::ReadAllText($rosterPath, (New-Object System.Text.UTF8Encoding($false))))
    $raiderCount = if ($rosterObj -and $rosterObj.ContainsKey('raiders')) { $rosterObj['raiders'].Count } else { 0 }
    if ($raiderCount -lt 10) {
        throw "Aborted GitHub push: expected >= 10 scanned raiders, got $raiderCount."
    }

    & (Join-Path $PSScriptRoot 'build-dump.ps1') -ProjectRoot $root

    $bytes = [System.IO.File]::ReadAllBytes($rosterPath)
    $apiUrl = "https://api.github.com/repos/$Repo/contents/data/guild-roster.json"
    $headers = @{
        Authorization = "Bearer $token"
        'User-Agent'  = 'OrgrimmarBanden-WarRoom/1.0'
        Accept        = 'application/vnd.github+json'
    }

    $sha = $null
    try {
        $cur = Invoke-RestMethod "$apiUrl`?ref=$Branch" -Headers $headers
        $sha = $cur.sha
    } catch {}

    $body = @{
        message = "chore(roster): refresh $raiderCount raiders from armorywowforever.com"
        content = [Convert]::ToBase64String($bytes)
        branch  = $Branch
    }
    if ($sha) { $body.sha = $sha }

    $res = Invoke-RestMethod -Method Put $apiUrl -Headers $headers -Body ($body | ConvertTo-Json) -ContentType 'application/json'
    $commitUrl = $res.commit.html_url
    Write-SyncLog "Synced $raiderCount raiders and published to GitHub: $commitUrl"
    Trim-SyncLog
} catch {
    Write-SyncLog ("FAILED: " + $_.Exception.Message) 'ERROR'
    Trim-SyncLog
    throw
}
