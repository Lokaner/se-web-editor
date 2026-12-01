# Creates an AVD on D:\Android (via junction from %USERPROFILE%\.android\avd) and validates acceleration.
# ASCII-only (PS 5.1 reads BOM-less files as ANSI).
$ErrorActionPreference = 'Continue'
$sdk = 'D:\Android\Sdk'
$jdk = 'D:\Android\jdk17\jdk-17.0.2'
$avdStore = 'D:\Android\avd'
$logDir = Join-Path $env:USERPROFILE 'Documents\deepseek-harness\default-workspace\android\logs'
$log = Join-Path $logDir 'avd.log'
Set-Content -LiteralPath $log -Value "" -Encoding UTF8
function Log([string]$m) { $l = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m; Write-Host $l; Add-Content -LiteralPath $log -Value $l -Encoding UTF8 }

$env:JAVA_HOME = $jdk
$env:PATH = "$jdk\bin;$sdk\platform-tools;$sdk\emulator;$env:PATH"
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_HOME = $sdk

Log "=== acceleration check ==="
(& "$sdk\emulator\emulator.exe" -accel-check 2>&1) | ForEach-Object { Log ("  " + $_) }

Log "=== junction %USERPROFILE%\.android\avd -> $avdStore ==="
$androidHome = Join-Path $env:USERPROFILE '.android'
New-Item -ItemType Directory -Force -Path $avdStore | Out-Null
$avdLink = Join-Path $androidHome 'avd'
if (Test-Path -LiteralPath $avdLink) {
    $item = Get-Item -LiteralPath $avdLink -Force
    Log ("existing avd path: {0}  attributes={1}  target={2}" -f $item.FullName, $item.Attributes, $item.Target)
    if (-not ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Log "real avd directory exists; leaving it in place (not converting)"
    }
} else {
    try { New-Item -ItemType Junction -Path $avdLink -Target $avdStore -ErrorAction Stop | Out-Null; Log "junction created" }
    catch { Log ("junction FAILED: " + $_.Exception.Message) }
}
$env:ANDROID_AVD_HOME = $avdStore

Log "=== available device definitions (filtered) ==="
(& "$sdk\cmdline-tools\latest\bin\avdmanager.bat" list device 2>&1) | Select-String -Pattern 'id:|Name:' | Select-Object -First 20 | ForEach-Object { Log ("  " + $_) }

$avdName = 'Pixel_7_API35'
$exists = Test-Path (Join-Path $avdStore ($avdName + '.avd'))
if ($exists) {
    Log "AVD $avdName already exists"
} else {
    Log "=== creating AVD $avdName ==="
    $yesFile = Join-Path $env:TEMP 'dsh_avd_yes.txt'
    Set-Content -LiteralPath $yesFile -Value 'no' -Encoding ASCII
    & cmd.exe /c "type `"$yesFile`" | `"$sdk\cmdline-tools\latest\bin\avdmanager.bat`" create avd -n $avdName -k `"system-images;android-35;google_apis;x86_64`" -d pixel_7 --force" 2>&1 | ForEach-Object { Log ("  " + $_) }
}

$cfg = Join-Path $avdStore ($avdName + '.avd\config.ini')
if (Test-Path -LiteralPath $cfg) {
    Log "=== tuning config.ini ==="
    $lines = Get-Content -LiteralPath $cfg
    $set = [ordered]@{
        'hw.ramSize'          = '3072'
        'hw.cpu.ncore'        = '4'
        'hw.gpu.enabled'      = 'yes'
        'hw.gpu.mode'         = 'host'
        'hw.keyboard'         = 'yes'
        'disk.dataPartition.size' = '6G'
        'vm.heapSize'         = '512'
    }
    foreach ($k in $set.Keys) {
        if ($lines -match ('^' + [regex]::Escape($k) + '=')) {
            $lines = $lines -replace ('^' + [regex]::Escape($k) + '=.*$'), ($k + '=' + $set[$k])
        } else {
            $lines += ($k + '=' + $set[$k])
        }
    }
    Set-Content -LiteralPath $cfg -Value $lines -Encoding ASCII
    Log "config.ini updated"
    Get-Content -LiteralPath $cfg | Where-Object { $_ -match '^(hw.ramSize|hw.cpu.ncore|hw.gpu|image.sysdir|disk.dataPartition|hw.lcd)' } | ForEach-Object { Log ("  " + $_) }
} else { Log "config.ini MISSING for $avdName" }

Log "=== avd list ==="
(& "$sdk\cmdline-tools\latest\bin\avdmanager.bat" list avd 2>&1) | ForEach-Object { Log ("  " + $_) }
Log "done"
