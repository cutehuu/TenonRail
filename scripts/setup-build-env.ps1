# 鲁班锁 · 本机构建环境：Gradle / npm / 临时目录统一到 G 盘的 tenonrail 目录（避免 C 盘沙箱占满）
# 用法（管理员 PowerShell，一次性）：powershell -ExecutionPolicy Bypass -File scripts/setup-build-env.ps1

$repo = '<PROJECT_HOME>'
$gradleHome = Join-Path $repo '.gradle'
$cacheRoot = Join-Path $repo '.cache'
$npmCache = Join-Path $cacheRoot 'npm'
$tmpDir = Join-Path $repo '.tmp'

foreach ($d in @($gradleHome, $npmCache, $tmpDir)) {
    New-Item -ItemType Directory -Force -Path $d | Out-Null
}

[Environment]::SetEnvironmentVariable('GRADLE_USER_HOME', $gradleHome, 'User')
[Environment]::SetEnvironmentVariable('npm_config_cache', $npmCache, 'User')
[Environment]::SetEnvironmentVariable('TEMP', $tmpDir, 'User')
[Environment]::SetEnvironmentVariable('TMP', $tmpDir, 'User')

Write-Host "GRADLE_USER_HOME = $gradleHome"
Write-Host "npm_config_cache = $npmCache"
Write-Host "TEMP/TMP         = $tmpDir"
Write-Host ''
Write-Host '已写入当前用户环境变量。请关闭并重新打开终端 / Cursor 后生效。'
Write-Host 'Cursor Agent 沙箱仍可能写 C:\Users\...\Temp\cursor-sandbox-cache；'
Write-Host '若 C 盘再次占满，运行: scripts/clean-c-build-cache.ps1'
