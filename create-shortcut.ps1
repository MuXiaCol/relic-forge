<#
.SYNOPSIS
    创建 / 删除桌面快捷方式「祝圣工坊」。

.DESCRIPTION
    快捷方式指向构建产物 publish\relic-forge.exe（单文件，UI/数据已内嵌）。
    图标直接取 exe 内嵌图标（构建时来自 src/app.ico）。

.PARAMETER Remove
    删除桌面快捷方式（移入回收站，不物理删除）。

.EXAMPLE
    pwsh -File .\create-shortcut.ps1
.EXAMPLE
    pwsh -File .\create-shortcut.ps1 -Remove
#>
[CmdletBinding()]
param(
    [switch]$Remove
)

$ErrorActionPreference = 'Stop'

$Root     = if ($PSScriptRoot) { $PSScriptRoot } else { Split-Path -Parent $MyInvocation.MyCommand.Path }
$Publish  = Join-Path $Root 'publish'
$ExePath  = Join-Path $Publish 'relic-forge.exe'
$Desktop  = [Environment]::GetFolderPath('Desktop')
$LnkName  = '祝圣工坊.lnk'
$LnkPath  = Join-Path $Desktop $LnkName

function Remove-ToRecycleBin {
    param([string]$Path)
    Add-Type -AssemblyName Microsoft.VisualBasic
    $fs  = [Microsoft.VisualBasic.FileIO.FileSystem]
    $opt = [Microsoft.VisualBasic.FileIO.UIOption]::OnlyErrorDialogs
    $rb  = [Microsoft.VisualBasic.FileIO.RecycleOption]::SendToRecycleBin
    $fs::DeleteFile($Path, $opt, $rb)
}

if ($Remove) {
    if (Test-Path -LiteralPath $LnkPath) {
        Remove-ToRecycleBin -Path $LnkPath
        Write-Host "已移入回收站：$LnkPath"
    }
    else {
        Write-Host "桌面没有该快捷方式：$LnkPath"
    }
    exit 0
}

if (-not (Test-Path -LiteralPath $ExePath)) {
    throw "找不到 $ExePath，请先运行：pwsh build.ps1"
}

$ws = New-Object -ComObject WScript.Shell
$sc = $ws.CreateShortcut($LnkPath)
# 指向构建产物；右键「打开文件位置」会落在 publish 目录。
$sc.TargetPath       = $ExePath
$sc.Arguments        = ''
$sc.WorkingDirectory = $Publish
$sc.IconLocation     = "$ExePath,0"
$sc.Description      = '祝圣工坊 — 原神圣遗物：启圣之尘 / 祝圣之霜 最优解计算器'
$sc.WindowStyle      = 1
$sc.Save()

# 校验一次指向是否正确
$check = $ws.CreateShortcut($LnkPath)
if ($check.TargetPath -ne $ExePath) { throw "快捷方式创建后校验失败：$($check.TargetPath)" }

Write-Host "已创建桌面快捷方式：$LnkPath"
Write-Host "目标：$ExePath"
exit 0
