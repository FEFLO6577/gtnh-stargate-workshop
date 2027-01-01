param([switch]$Web)
$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$j='app/src/main/java/com/gtnh/stargate'
$name=if($Web){'GTNH-WebUI'}else{'GTNH-Stargate'}
$dest=$(if($Web){'build/webui-'}else{'build/pc-'})+(Get-Date -Format yyyyMMddHHmmss)
New-Item -ItemType Directory -Path "$dest/classes","$dest/input" |Out-Null
Copy-Item app/src/main/assets "$dest/classes/assets" -Recurse
Copy-Item desktop/desktop.js "$dest/classes/assets"
if($Web){Copy-Item desktop/web.js "$dest/classes/assets"}
$html="$dest/classes/assets/index.html"
[IO.File]::WriteAllText("$PWD/$html",([IO.File]::ReadAllText("$PWD/$html")).Replace('<script src="./app.js">','<script src="./desktop.js"></script><script src="./app.js">'))
if($Web){
 [IO.File]::WriteAllText("$PWD/$html",([IO.File]::ReadAllText("$PWD/$html")).Replace('<script src="./app.js">','<script src="./web.js"></script><script src="./app.js">'))
}
javac -encoding UTF-8 -d "$dest/classes" desktop/Desktop.java "$j/CraftingCPU.java" "$j/MiniJson.java" "$j/SimulationEngine.java"
if($LASTEXITCODE){throw 'javac failed'}
jar --create --file "$dest/input/game.jar" -C "$dest/classes" .
if($LASTEXITCODE){throw 'jar failed'}
$png=[IO.File]::ReadAllBytes("$PWD/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png")
$writer=[IO.BinaryWriter]::new([IO.File]::Create("$PWD/$dest/game.ico"))
$writer.Write([byte[]](0,0,1,0,1,0,$png[19],$png[23],0,0,1,0,32,0))
$writer.Write([int]$png.Length)
$writer.Write([int]22)
$writer.Write($png)
$writer.Dispose()
jpackage --type app-image --name $name --app-version 1.13.0 --icon "$dest/game.ico" --dest $dest --input "$dest/input" --main-jar game.jar --main-class com.gtnh.stargate.Desktop --add-modules java.desktop,jdk.httpserver,jdk.charsets --java-options "-Xmx512m" --java-options "-Dstargate.web=$Web"
if($LASTEXITCODE){throw 'jpackage failed'}
if($Web){
 New-Item -ItemType Directory "$dest/$name/saves" |Out-Null
 Copy-Item desktop/WebUI.txt "$dest/$name/README.txt"
}else{Copy-Item desktop/README.txt "$dest/$name"}
Write-Output "$dest/$name"
