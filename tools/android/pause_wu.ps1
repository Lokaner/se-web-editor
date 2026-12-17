# Pauses Windows Update feature/quality updates for 7 days (HKLM keys need admin).
$ErrorActionPreference = 'Stop'
$log = "D:\Android\android\logs\pause-wu.log"
$logDir = Split-Path $log -Parent
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Force -Path $logDir | Out-Null }

function Log([string]$m) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m
    Write-Host $line
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

$key = 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
if (-not (Test-Path $key)) { New-Item -Path $key -Force | Out-Null }

$now = Get-Date
$start = $now.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")
$end = $now.AddDays(7).ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss'Z'")

foreach ($pair in @(
    @('PauseFeatureUpdatesStartTime', $start),
    @('PauseFeatureUpdatesEndTime',   $end),
    @('PauseQualityUpdatesStartTime', $start),
    @('PauseQualityUpdatesEndTime',   $end),
    @('PauseUpdatesStartTime',        $start),
    @('PauseUpdatesExpiryTime',       $end),
    @('PauseFeatureUpdates',          1),
    @('PauseQualityUpdates',          1)
)) {
    $name = $pair[0]; $val = $pair[1]
    try {
        New-ItemProperty -Path $key -Name $name -Value $val -PropertyType String -Force | Out-Null
        Log ("set {0} = {1}" -f $name, $val)
    } catch {
        Log ("FAILED {0}: {1}" -f $name, $_.Exception.Message)
    }
}

# Also stop the 26H2 feature update from being auto-installed by pinning the target release off is
# out of scope; the pause keys above are what the Settings UI writes.
Log "verify:"
foreach ($n in 'PauseFeatureUpdatesStartTime','PauseFeatureUpdatesEndTime','PauseQualityUpdatesStartTime','PauseQualityUpdatesEndTime','PauseUpdatesExpiryTime') {
    $v = (Get-ItemProperty -Path $key -Name $n -ErrorAction SilentlyContinue).$n
    Log ("  {0} = {1}" -f $n, $v)
}
Log "done"
