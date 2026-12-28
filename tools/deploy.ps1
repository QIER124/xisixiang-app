# ============================================================
# deploy.ps1 —— 一键把「思途」发布到 GitHub Pages
#
# 做的事：
#   1. 自动把 sw.js 的缓存版本 situ-vX.Y.Z 补丁号 +1
#   2. git add / commit（没有改动就跳过提交）
#   3. 推送 main 与 gh-pages（Pages 的来源可能是其中任意一个）
#   4. 打印线上地址
#
# 用法：
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\deploy.ps1
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\deploy.ps1 -Message "更新首页"
#   powershell -NoProfile -ExecutionPolicy Bypass -File tools\deploy.ps1 -DryRun
# ============================================================
param(
    [string]$Message = '',
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$AppDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $AppDir '.git'))) { throw "不是 git 仓库：$AppDir" }

Push-Location $AppDir
try {
    # 1. 缓存版本 +1
    $swPath = Join-Path $AppDir 'sw.js'
    $sw = [System.IO.File]::ReadAllText($swPath, [System.Text.Encoding]::UTF8)
    if ($sw -match 'situ-v(\d+)\.(\d+)\.(\d+)') {
        $newVer = 'situ-v{0}.{1}.{2}' -f $Matches[1], $Matches[2], ([int]$Matches[3] + 1)
        $sw = [regex]::Replace($sw, 'situ-v\d+\.\d+\.\d+', $newVer)
        if (-not $DryRun) {
            [System.IO.File]::WriteAllText($swPath, $sw, (New-Object System.Text.UTF8Encoding($false)))
        }
        Write-Host "缓存版本 -> $newVer"
    }

    # 2. 提交
    $changes = git status --porcelain
    if (-not $changes) {
        Write-Host '没有需要提交的改动。'
    } else {
        if (-not $Message) { $Message = '更新思途：' + (Get-Date -Format 'yyyy-MM-dd HH:mm') }
        Write-Host '待提交：'
        $changes -split "\`n" | Where-Object { $_ } | ForEach-Object { "  $_" }
        if ($DryRun) { Write-Host '(DryRun：跳过提交与推送)'; return }
        git add -A | Out-Null
        git -c user.name='AI-Agent' -c user.email='ai@localhost' commit -m $Message | Out-Null
        Write-Host "已提交：$Message"
    }

    # 3. 推送
    if ($DryRun) { return }
    $remote = (git remote get-url origin 2>$null)
    if (-not $remote) { throw '没有 origin 远程，请先配置 git remote add origin <仓库地址>' }
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    $pushOut = & git push origin HEAD:main HEAD:gh-pages 2>&1
    $pushCode = $LASTEXITCODE
    $ErrorActionPreference = $prevEap
    $pushOut | ForEach-Object { "  $_" }
    if ($pushCode -ne 0) { throw "推送失败（$pushCode），检查凭据或网络" }

    # 4. 线上地址
    $pages = ''
    if ($remote -match 'github\.com[:/]([^/]+)/([^/.]+)') {
        $pages = "https://$($Matches[1]).github.io/$($Matches[2])/"
    }
    Write-Host ''
    Write-Host '发布完成。'
    if ($pages) { Write-Host "线上地址：$pages" }
    Write-Host '手机拿新版：打开地址后下拉刷新一次；如果仍是旧版，关闭 App 再重开。'
    Write-Host 'Pages 构建约需 1-3 分钟，刚推送完打不开属正常。'
} finally {
    Pop-Location
}
