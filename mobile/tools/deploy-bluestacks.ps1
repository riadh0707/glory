# Construit MedaCash mobile, l'installe dans BlueStacks et la relance.
#   powershell -File mobile\tools\deploy-bluestacks.ps1 [-SkipBuild] [-Reset]
# -Reset : efface les données de l'appli (comme une nouvelle installation).
# Ensuite : débogage de la page sur http://127.0.0.1:9333 (mobile/test/cdp.js),
# événements du simulateur redirigés (port 55700 du PC -> appli).
param([switch]$SkipBuild, [switch]$Reset)
$ErrorActionPreference = 'Stop'
$m = Split-Path -Parent $PSScriptRoot
$adb = 'G:\Android\sdk\platform-tools\adb.exe'
$dev = '127.0.0.1:5555'
$env:JAVA_HOME = 'F:\bugbounty_bugcrowd\tools\jdk\jdk-21.0.12.1+1'
$env:GRADLE_USER_HOME = 'G:\Android\gradle-home'
$env:ANDROID_USER_HOME = 'G:\Android\android-user'

if (-not $SkipBuild) {
  Push-Location $m
  node tools/build-www.js | Select-Object -Last 1
  npx cap sync android | Select-Object -Last 1
  Push-Location android
  & .\gradlew.bat assembleDebug --console=plain -q
  if ($LASTEXITCODE -ne 0) { throw "Construction Android en échec." }
  Pop-Location; Pop-Location
}

& $adb connect $dev | Out-Null
& $adb -s $dev install -r "$m\android\app\build\outputs\apk\debug\app-debug.apk" | Select-Object -Last 1
& $adb -s $dev shell am force-stop com.medacash.mobile
if ($Reset) { & $adb -s $dev shell pm clear com.medacash.mobile | Out-Null; "Données de l'appli effacées." }
& $adb -s $dev forward tcp:55700 tcp:55700 | Out-Null
& $adb -s $dev shell am start -n com.medacash.mobile/.MainActivity | Out-Null
# Débogage de la page : attendre qu'il soit disponible (jusqu'à 30 s).
$sock = $null
for ($i = 0; $i -lt 30 -and -not $sock; $i++) {
  Start-Sleep -Seconds 1
  $sock = (& $adb -s $dev shell "cat /proc/net/unix" | Select-String 'webview_devtools_remote_\d+' -AllMatches).Matches.Value | Select-Object -Last 1
}
Start-Sleep -Seconds 2
# Ancienne redirection éventuelle (absente au premier lancement : sans importance).
cmd /c "`"$adb`" -s $dev forward --remove tcp:9333 2>nul" | Out-Null
& $adb -s $dev forward tcp:9333 "localabstract:$sock" | Out-Null
"Appli lancée, débogage : $sock -> 127.0.0.1:9333"
