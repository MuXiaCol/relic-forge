# relic-forge 构建脚本：把 ui/ 压成 zip 嵌入 exe，再单文件发布
# 用法:
#   pwsh build.ps1                 # 发布 publish/relic-forge.exe（依赖本机 .NET 8 Desktop Runtime）
#   pwsh build.ps1 -SelfContained  # 自包含发布（体积大，无需运行库）
#   pwsh build.ps1 -NoZip          # 跳过重新打包 UI（沿用已有 zip）
#   pwsh build.ps1 -Smoke          # 构建后跑一次截图冒烟测试
param(
    [switch]$NoZip,
    [switch]$SelfContained,
    [switch]$Smoke
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$uiIndex = Join-Path $root 'ui\index.html'
if (-not (Test-Path $uiIndex)) { throw "缺少 ui/index.html，UI 还没完成？" }

$resDir = Join-Path $root 'src\Resources'
New-Item -ItemType Directory -Force -Path $resDir | Out-Null
$zip = Join-Path $resDir 'ui.zip'

if (-not $NoZip) {
    Write-Host "[build] 打包 UI -> $zip"
    if (Test-Path $zip) { Set-ItemProperty -Path $zip -Name IsReadOnly -Value $false -ErrorAction SilentlyContinue }
    # Compress-Archive -Force 会覆盖已有文件；用临时名再替换可避免 zip 内残留旧文件
    $tmpZip = Join-Path $resDir 'ui.zip.new'
    if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force }
    Compress-Archive -Path (Join-Path $root 'ui\*') -DestinationPath $tmpZip -CompressionLevel Optimal -Force
    Move-Item -Path $tmpZip -Destination $zip -Force
    Write-Host ("[build] UI 压缩包 {0:N0} 字节" -f (Get-Item $zip).Length)
}

if (-not (Test-Path (Join-Path $root 'src\app.ico'))) {
    throw "缺少 src/app.ico（可先跑 dotnet run tools/make-icon.cs）"
}

$selfContainedArg = if ($SelfContained) { 'true' } else { 'false' }
$outDir = Join-Path $root 'publish'
Write-Host "[build] dotnet publish (self-contained=$selfContainedArg)"
dotnet publish (Join-Path $root 'src\RelicForge.csproj') `
    -c Release -r win-x64 --self-contained:$selfContainedArg `
    -p:PublishSingleFile=true -p:DebugType=None -p:DebugSymbols=false `
    -o $outDir
if ($LASTEXITCODE -ne 0) { throw "dotnet publish 失败（exit $LASTEXITCODE）" }

$exe = Join-Path $outDir 'relic-forge.exe'
if (-not (Test-Path $exe)) { throw "发布产物不存在：$exe" }
Write-Host ("[build] 完成 {0} ({1:N1} MB)" -f $exe, ((Get-Item $exe).Length / 1MB))

if ($Smoke) {
    Write-Host "[build] 冒烟测试：启动 exe 截图 ..."
    $shot = Join-Path $root '.screenshots\build-smoke.png'
    New-Item -ItemType Directory -Force -Path (Split-Path $shot) | Out-Null
    if (Test-Path $shot) { Remove-Item $shot -Force }
    $p = Start-Process -FilePath $exe -ArgumentList @('--demo', '--screenshot', $shot, '--width', '1180', '--height', '840') -PassThru
    if (-not $p.WaitForExit(45000)) { $p.Kill(); throw "冒烟测试超时（45s）" }
    if (-not (Test-Path $shot)) { throw "冒烟测试未生成截图：$shot" }
    Write-Host ("[build] 冒烟通过，截图 {0} ({1:N0} 字节)" -f $shot, (Get-Item $shot).Length)
}
