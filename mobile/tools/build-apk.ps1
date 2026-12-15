# Construit l'APK de MedaCash mobile à installer chez un client (version « release »,
# signée avec la clé MedaCash, hors dépôt : G:\MedaCash\cles-android).
#   powershell -File mobile\tools\build-apk.ps1
# Résultat : G:\MedaCash\APK\MedaCash-<version>.apk (version = mobile/package.json).
$ErrorActionPreference = 'Stop'
$m = Split-Path -Parent $PSScriptRoot
$env:JAVA_HOME = 'F:\bugbounty_bugcrowd\tools\jdk\jdk-21.0.12.1+1'
$env:Path = "$env:JAVA_HOME\bin;$env:Path"
$env:GRADLE_USER_HOME = 'G:\Android\gradle-home'
$env:ANDROID_USER_HOME = 'G:\Android\android-user'
$props = if ($env:MEDACASH_KEYSTORE_PROPS) { $env:MEDACASH_KEYSTORE_PROPS } else { 'G:\MedaCash\cles-android\keystore.properties' }
if (-not (Test-Path $props)) { throw "Clé de signature introuvable ($props) : l'APK ne pourrait pas mettre à jour les appareils déjà installés." }

Push-Location $m
node tools/build-www.js | Select-Object -Last 1
npx cap sync android | Select-Object -Last 1
Push-Location android
& .\gradlew.bat assembleRelease --console=plain -q
if ($LASTEXITCODE -ne 0) { throw "Construction Android en échec." }
Pop-Location
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
Pop-Location

$out = 'G:\MedaCash\APK'
New-Item -ItemType Directory -Force $out | Out-Null
$apk = Join-Path $out "MedaCash-$version.apk"
Copy-Item "$m\android\app\build\outputs\apk\release\app-release.apk" $apk -Force
& 'G:\Android\sdk\build-tools\37.0.0\apksigner.bat' verify --print-certs $apk | Select-String 'SHA-256' | Select-Object -First 1
"APK prêt : $apk"
