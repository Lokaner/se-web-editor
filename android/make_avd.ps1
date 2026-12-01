# Creates a Pixel 7 AVD on D:\Android without avdmanager (avdmanager needs package.xml metadata).
# ASCII-only (PS 5.1 reads BOM-less files as ANSI).
$ErrorActionPreference = 'Stop'
$avdStore = 'D:\Android\avd'
$name = 'Pixel_7_API35'
$avdDir = Join-Path $avdStore ($name + '.avd')
New-Item -ItemType Directory -Force -Path $avdDir | Out-Null

$avdIni = Join-Path $avdStore ($name + '.ini')
@(
    'avd.ini.encoding=UTF-8'
    ('path=' + $avdDir)
    ('path.rel=avd\' + $name + '.avd')
    'target=android-35'
) | Set-Content -LiteralPath $avdIni -Encoding ASCII

$config = @"
AvdId=$name
PlayStore.enabled=false
abi.type=x86_64
avd.ini.displayname=Pixel 7 API 35
avd.ini.encoding=UTF-8
disk.dataPartition.size=6442450944
fastboot.forceColdBoot=yes
hw.accelerometer=yes
hw.audioInput=yes
hw.audioOutput=yes
hw.battery=yes
hw.camera.back=virtualscene
hw.camera.front=emulated
hw.cpu.arch=x86_64
hw.cpu.ncore=4
hw.dPad=no
hw.device.manufacturer=Google
hw.device.name=pixel_7
hw.gps=yes
hw.gpu.enabled=yes
hw.gpu.mode=host
hw.initialOrientation=Portrait
hw.keyboard=yes
hw.lcd.density=420
hw.lcd.height=2400
hw.lcd.width=1080
hw.mainKeys=no
hw.ramSize=3072
hw.sdCard=yes
hw.sensors.orientation=yes
hw.sensors.proximity=yes
hw.trackBall=no
image.sysdir.1=system-images\android-35\google_apis\x86_64\
runtime.network.latency=none
runtime.network.speed=full
showDeviceFrame=no
skin.dynamic=yes
tag.display=Google APIs
tag.id=google_apis
vm.heapSize=512
"@
Set-Content -LiteralPath (Join-Path $avdDir 'config.ini') -Value $config -Encoding ASCII

# %USERPROFILE%\.android\avd -> D:\Android\avd
$androidHome = Join-Path $env:USERPROFILE '.android'
New-Item -ItemType Directory -Force -Path $androidHome | Out-Null
$link = Join-Path $androidHome 'avd'
if (Test-Path -LiteralPath $link) {
    $it = Get-Item -LiteralPath $link -Force
    if ($it.Attributes -band [IO.FileAttributes]::ReparsePoint) { "avd junction already present -> " + $it.Target }
    else { "real directory already at $link (left untouched)" }
} else {
    New-Item -ItemType Junction -Path $link -Target $avdStore | Out-Null
    "junction created: $link -> $avdStore"
}
"--- files ---"
Get-ChildItem $avdStore | Select-Object Name, Length | Format-Table -AutoSize | Out-String
Get-Content -LiteralPath $avdIni | Out-String
