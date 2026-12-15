# Change l'écran de BlueStacks (pour tester MedaCash mobile sur plusieurs formats) et le redémarre.
#   powershell -ExecutionPolicy Bypass -File mobile\tools\bluestacks-screen.ps1 -Width 1080 -Height 1920 -Dpi 480   (téléphone)
#   ... -Width 1600 -Height 900 -Dpi 240    (tablette à l'horizontale, réglage d'origine)
#   ... -Width 900 -Height 1600 -Dpi 240    (tablette en portrait)
# Une copie des réglages d'origine est gardée : bluestacks.conf.avant-medacash.
param([int]$Width = 1600, [int]$Height = 900, [int]$Dpi = 240)
$ErrorActionPreference = 'Stop'
$conf = 'F:\Bluestack\BlueStacks_nxt\bluestacks.conf'
if (-not (Test-Path "$conf.avant-medacash")) { Copy-Item $conf "$conf.avant-medacash" }
Get-Process HD-Player -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 4
$c = Get-Content $conf -Raw
$c = $c -replace 'bst\.instance\.Pie64\.fb_width="\d+"', "bst.instance.Pie64.fb_width=`"$Width`""
$c = $c -replace 'bst\.instance\.Pie64\.fb_height="\d+"', "bst.instance.Pie64.fb_height=`"$Height`""
$c = $c -replace 'bst\.instance\.Pie64\.dpi="\d+"', "bst.instance.Pie64.dpi=`"$Dpi`""
[IO.File]::WriteAllText($conf, $c)
Start-Process 'C:\Program Files\BlueStacks_nxt\HD-Player.exe' -ArgumentList '--instance', 'Pie64'
$adb = 'G:\Android\sdk\platform-tools\adb.exe'
for ($i = 0; $i -lt 50; $i++) {
  Start-Sleep -Seconds 3
  if ((& $adb connect 127.0.0.1:5555 2>&1 | Out-String) -match 'connected') {
    if ((& $adb -s 127.0.0.1:5555 shell getprop sys.boot_completed 2>$null | Out-String).Trim() -eq '1') { break }
  }
}
& $adb -s 127.0.0.1:5555 shell wm size
