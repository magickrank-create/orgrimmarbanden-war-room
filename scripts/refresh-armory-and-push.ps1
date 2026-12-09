<#
.SYNOPSIS
    Runs scripts/sync-armory.ps1 locally on your PC and pushes updated data/guild-roster.json
    to GitHub so OrgrimmarBanden's War Room updates for the whole guild in ~30 seconds.
#>
[CmdletBinding()]
param(
    [string]$Repo = 'magickrank-create/orgrimmarbanden-war-room',
    [string]$Branch = 'main'
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root = Split-Path -Parent $PSScriptRoot
& (Join-Path $PSScriptRoot 'sync-armory.ps1') -ProjectRoot $root
& (Join-Path $PSScriptRoot 'build-dump.ps1') -ProjectRoot $root

$token = $env:GITHUB_TOKEN
if (-not $token) {
    $sec = Read-Host -Prompt 'Enter GitHub Fine-Grained Token (Contents: Read & Write)' -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    $token = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
}
if (-not $token) { throw 'No GitHub token provided.' }

$rosterPath = Join-Path $root 'data\guild-roster.json'
$bytes = [System.IO.File]::ReadAllBytes($rosterPath)
$apiUrl = "https://api.github.com/repos/$Repo/contents/data/guild-roster.json"
$headers = @{ Authorization = "Bearer $token"; 'User-Agent' = 'OrgrimmarBanden-WarRoom/1.0'; Accept = 'application/vnd.github+json' }

$sha = $null
try {
    $cur = Invoke-RestMethod "$apiUrl`?ref=$Branch" -Headers $headers
    $sha = $cur.sha
} catch {}

$body = @{
    message = 'chore(roster): refresh Orgrimmarbanden Armory gear snapshot'
    content = [Convert]::ToBase64String($bytes)
    branch  = $Branch
}
if ($sha) { $body.sha = $sha }

$res = Invoke-RestMethod -Method Put $apiUrl -Headers $headers -Body ($body | ConvertTo-Json) -ContentType 'application/json'
Write-Host ("Published data/guild-roster.json! Commit: " + $res.commit.html_url)
