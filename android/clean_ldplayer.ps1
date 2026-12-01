# Removes leftover LDPlayer emulator junk. Must run ELEVATED. ASCII-only (PS 5.1 reads BOM-less files as ANSI).
$ErrorActionPreference = 'Continue'
$base = Join-Path $env:USERPROFILE 'Documents\deepseek-harness\default-workspace\android'
$logDir = Join-Path $base 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'cleanup.log'
Set-Content -LiteralPath $log -Value "" -Encoding UTF8

function Log([string]$m) {
    $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m
    Add-Content -LiteralPath $log -Value $line -Encoding UTF8
}

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
Log "start elevated=$isAdmin user=$env:USERNAME"

# 1) stop and delete services / drivers
foreach ($svc in @('LDPlayerSvr', 'Ld9BoxSup', 'Ld9BoxNetLwf', 'Ld9BoxNetFlt', 'ldplayerservice')) {
    $q = & sc.exe query $svc 2>&1
    if ($LASTEXITCODE -eq 0) {
        Log "service $svc present; stopping"
        (& sc.exe stop $svc 2>&1) | ForEach-Object { Log ("  stop: " + $_) }
        Start-Sleep -Seconds 2
        (& sc.exe delete $svc 2>&1) | ForEach-Object { Log ("  delete: " + $_) }
    } else {
        Log "service $svc absent"
    }
}

# 2) registry keys
$regTargets = @(
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\leidian14',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\leidian14',
    'HKCU:\SOFTWARE\leidian'
)
foreach ($k in $regTargets) {
    if (Test-Path $k) {
        try { Remove-Item -LiteralPath $k -Recurse -Force -ErrorAction Stop; Log "reg removed: $k" }
        catch { Log ("reg FAILED {0} : {1}" -f $k, $_.Exception.Message) }
    } else { Log "reg absent: $k" }
}

# 3) directories
$dirs = @(
    'C:\Program Files\ldplayer9box',
    'C:\Program Files (x86)\ldplayer9box',
    'D:\leidian',
    'C:\Program Files\LDPlayer',
    'C:\Program Files (x86)\LDPlayer'
)
foreach ($d in $dirs) {
    if (Test-Path -LiteralPath $d) {
        try {
            $sz = (Get-ChildItem -LiteralPath $d -Recurse -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum
            Remove-Item -LiteralPath $d -Recurse -Force -ErrorAction Stop
            Log ("dir removed: {0} ({1:N1} MB)" -f $d, ($sz / 1MB))
        } catch { Log ("dir FAILED {0} : {1}" -f $d, $_.Exception.Message) }
    } else { Log "dir absent: $d" }
}

# 4) driver binaries
$drv = Get-ChildItem 'C:\Windows\System32\drivers' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^(Ld9|leidian|dnplayer|VBox)' }
foreach ($f in $drv) {
    try { Remove-Item -LiteralPath $f.FullName -Force -ErrorAction Stop; Log ("driver file removed: " + $f.Name) }
    catch { Log ("driver file FAILED {0} : {1}" -f $f.Name, $_.Exception.Message) }
}
if (-not $drv) { Log "no ldplayer driver files found" }

# 5) shortcuts pointing into leidian/ldplayer dirs
$shell = New-Object -ComObject WScript.Shell
$lnkDirs = @('C:\ProgramData\Microsoft\Windows\Start Menu\Programs', (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs'), (Join-Path $env:USERPROFILE 'Desktop'), 'C:\Users\Public\Desktop')
foreach ($p in $lnkDirs) {
    Get-ChildItem -LiteralPath $p -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
        $t = ''
        try { $t = $shell.CreateShortcut($_.FullName).TargetPath } catch {}
        $t2 = ''
        try { $t2 = $shell.CreateShortcut($_.FullName).WorkingDirectory } catch {}
        if ($t -match 'leidian|ldplayer|Ld9' -or $t2 -match 'leidian|ldplayer|Ld9') {
            try { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction Stop; Log ("shortcut removed: " + $_.FullName) }
            catch { Log ("shortcut FAILED: " + $_.FullName) }
        }
    }
}

# 6) appdata leftovers
foreach ($p in @((Join-Path $env:APPDATA 'leidian'), (Join-Path $env:LOCALAPPDATA 'leidian'), 'C:\ProgramData\leidian')) {
    if (Test-Path -LiteralPath $p) {
        try { Remove-Item -LiteralPath $p -Recurse -Force -ErrorAction Stop; Log ("appdata removed: " + $p) }
        catch { Log ("appdata FAILED {0} : {1}" -f $p, $_.Exception.Message) }
    }
}

# 7) verification
Log "verification:"
foreach ($svc in @('LDPlayerSvr', 'Ld9BoxSup')) {
    & sc.exe query $svc 2>&1 | Select-Object -First 3 | ForEach-Object { Log ("  svc: " + $_) }
}
foreach ($k in $regTargets) { Log ("  reg {0} exists={1}" -f $k, (Test-Path $k)) }
foreach ($d in $dirs) { Log ("  dir {0} exists={1}" -f $d, (Test-Path -LiteralPath $d)) }
Log "done"
