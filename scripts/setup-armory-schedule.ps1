<#
.SYNOPSIS
    Registers (or removes) a Windows Task Scheduler job that refreshes Armory gear every 4 hours
    silently in the background using scripts/refresh-armory-and-push.ps1.
#>
[CmdletBinding()]
param(
    [int]$IntervalHours = 4,
    [string]$TaskName = 'OrgrimmarBanden-ArmorySync',
    [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$scriptPath = Join-Path $PSScriptRoot 'refresh-armory-and-push.ps1'

if ($Uninstall) {
    $existing = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    if ($existing) {
        Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
        Write-Host "Removed scheduled task '$TaskName'."
    } else {
        Write-Host "Scheduled task '$TaskName' was not found."
    }
    exit 0
}

if ($IntervalHours -lt 1 -or $IntervalHours -gt 24) {
    throw "IntervalHours must be between 1 and 24 (got $IntervalHours)."
}

$uTok = [System.Environment]::GetEnvironmentVariable('GITHUB_TOKEN', 'User')
if (-not $uTok) {
    $pTok = $env:GITHUB_TOKEN
    if ($pTok) {
        [System.Environment]::SetEnvironmentVariable('GITHUB_TOKEN', $pTok, 'User')
        Write-Host 'Saved GITHUB_TOKEN to current Windows User environment variable.'
    } else {
        Write-Warning 'User GITHUB_TOKEN is not set yet. Set it via [Environment]::SetEnvironmentVariable("GITHUB_TOKEN","<pat>","User") before scheduled runs.'
    }
}

$argLine = "-WindowStyle Hidden -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$scriptPath`" -NonInteractive"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $argLine -WorkingDirectory $root
$startAt = (Get-Date).AddMinutes(1)
$trigger = New-ScheduledTaskTrigger -Once -At $startAt -RepetitionInterval (New-TimeSpan -Hours $IntervalHours)
$settings = New-ScheduledTaskSettingsSet `
    -StartWhenAvailable `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15) `
    -MultipleInstances IgnoreNew

Register-ScheduledTask `
    -TaskName $TaskName `
    -Action $action `
    -Trigger $trigger `
    -Settings $settings `
    -Description "Refreshes Orgrimmarbanden Armory gear & rebuilds War Room BiS dumps every $IntervalHours hours." `
    -Force | Out-Null

$info = Get-ScheduledTaskInfo -TaskName $TaskName
Write-Host ("Registered scheduled task '{0}' (every {1}h). NextRunTime: {2}" -f $TaskName, $IntervalHours, $info.NextRunTime)
