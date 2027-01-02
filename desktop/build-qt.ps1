param([string]$EngineBuild,[string]$Python="build/qtfast/Scripts/python.exe")
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
if(!$EngineBuild){
 & ./desktop/build.ps1 -Web
 $EngineBuild=(Get-ChildItem build -Directory -Filter 'webui-20*'|Sort-Object Name|Select-Object -Last 1).FullName
}
$EngineBuild=(Resolve-Path $EngineBuild).Path
$base="build/qt-"+(Get-Date -Format yyyyMMddHHmmss)
New-Item -ItemType Directory $base|Out-Null
$prevEap=$ErrorActionPreference;$ErrorActionPreference='Continue'
& $Python -m PyInstaller --clean --windowed --onedir --name GTNH-Stargate --noupx --specpath "$base" --workpath "$base/work" --distpath "$base/dist" --icon "$EngineBuild/game.ico" desktop/window.py *> "$base/build.log"
$pyExit=$LASTEXITCODE;$ErrorActionPreference=$prevEap
if($pyExit){Get-Content "$base/build.log" -Tail 12;throw 'Packaging failed'}
$out="$base/dist/GTNH-Stargate"
Copy-Item "$EngineBuild/GTNH-WebUI" "$out/engine" -Recurse
Copy-Item "$EngineBuild/game.ico" "$out/engine"
New-Item -ItemType Directory "$out/saves"|Out-Null
Copy-Item desktop/Qt.txt "$out/README.txt"
$site=Join-Path (Split-Path (Split-Path $Python)) 'Lib/site-packages'
New-Item -ItemType Directory "$out/licenses" -Force|Out-Null
foreach($pkg in (Get-ChildItem $site -Directory -Filter '*.dist-info')){
 $lic=Join-Path $pkg.FullName 'licenses'
 if(Test-Path $lic){Copy-Item $lic "$out/licenses/$($pkg.Name)" -Recurse -Force}
}
Write-Output $out

