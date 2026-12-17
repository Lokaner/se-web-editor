# Installs Android SDK command-line tools + packages into D:\Android using the Tencent mirror.
# ASCII-only on purpose (PowerShell 5.1 reads BOM-less files as ANSI).
$ErrorActionPreference = 'Continue'
$base = 'D:\Android'
$sdk = Join-Path $base 'Sdk'
$jdkRoot = Join-Path $base 'jdk17'
$dl = Join-Path $env:USERPROFILE 'Documents\deepseek-harness\default-workspace\android\downloads'
$logDir = Join-Path $env:USERPROFILE 'Documents\deepseek-harness\default-workspace\android\logs'
New-Item -ItemType Directory -Force -Path $base, $sdk, $jdkRoot, $logDir | Out-Null
$log = Join-Path $logDir 'sdk-install.log'
Set-Content -LiteralPath $log -Value "" -Encoding UTF8

function Log([string]$m) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $m
    Write-Host $line
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

Log "=== extraction phase ==="
Add-Type -AssemblyName System.IO.Compression.FileSystem

$jdkZip = Join-Path $dl 'openjdk-17.0.2_windows-x64_bin.zip'
if (-not (Test-Path (Join-Path $jdkRoot 'jdk-17.0.2\bin\java.exe'))) {
    Log "extracting JDK -> $jdkRoot"
    [System.IO.Compression.ZipFile]::ExtractToDirectory($jdkZip, $jdkRoot)
    Log "JDK extracted"
} else { Log "JDK already extracted" }

$ctZip = Join-Path $dl 'commandlinetools-win.zip'
$ctDst = Join-Path $sdk 'cmdline-tools\latest'
if (-not (Test-Path (Join-Path $ctDst 'bin\sdkmanager.bat'))) {
    Log "extracting cmdline-tools -> $ctDst"
    New-Item -ItemType Directory -Force -Path (Join-Path $sdk 'cmdline-tools') | Out-Null
    $tmp = Join-Path $sdk 'cmdline-tools\_tmp'
    if (Test-Path $tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force }
    [System.IO.Compression.ZipFile]::ExtractToDirectory($ctZip, $tmp)
    Move-Item -LiteralPath (Join-Path $tmp 'cmdline-tools') -Destination $ctDst -Force
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Log "cmdline-tools extracted"
} else { Log "cmdline-tools already extracted" }

$env:JAVA_HOME = Join-Path $jdkRoot 'jdk-17.0.2'
$env:PATH = "$env:JAVA_HOME\bin;$env:PATH"
$env:ANDROID_SDK_ROOT = $sdk
$env:ANDROID_HOME = $sdk
$env:SDK_TEST_BASE_URL = 'https://mirrors.cloud.tencent.com/AndroidSDK/'
$env:JAVA_TOOL_OPTIONS = '-Dfile.encoding=UTF-8'

Log ("java: " + (& "$env:JAVA_HOME\bin\java.exe" -version 2>&1 | Select-Object -First 1))

$sdkmanager = Join-Path $ctDst 'bin\sdkmanager.bat'
Log "=== accepting licenses ==="
$yesFile = Join-Path $env:TEMP 'dsh_yes.txt'
Set-Content -LiteralPath $yesFile -Value ((1..80 | ForEach-Object { 'y' }) -join "`r`n") -Encoding ASCII
& cmd.exe /c "type `"$yesFile`" | `"$sdkmanager`" --sdk_root=$sdk --licenses" 2>&1 | ForEach-Object { Add-Content -LiteralPath $log -Value ("  lic: " + $_) -Encoding UTF8 }

Log "=== installing packages ==="
$pkgs = @('platform-tools', 'emulator', 'platforms;android-35', 'system-images;android-35;google_apis;x86_64')
$args = @('--sdk_root=' + $sdk) + $pkgs
& cmd.exe /c "`"$sdkmanager`" $($args -join ' ')" 2>&1 | ForEach-Object {
    $line = $_
    if ($line -match '\d+%') { } else { Log ("  " + $line) }
    Add-Content -LiteralPath $log -Value ("  pkg: " + $line) -Encoding UTF8
}
Log ("sdkmanager exit=" + $LASTEXITCODE)

Log "=== installed package dirs ==="
foreach ($p in 'platform-tools', 'emulator', 'platforms', 'system-images') {
    $fp = Join-Path $sdk $p
    if (Test-Path $fp) { Log ("  $p : " + ((Get-ChildItem $fp -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ', ')) }
    else { Log "  $p : MISSING" }
}
Log "done"
