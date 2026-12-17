# 鲁班锁 · 清理 C 盘 Cursor 沙箱 / 临时构建缓存（勿删 <PROJECT_HOME>\.gradle）
# 用法：powershell -ExecutionPolicy Bypass -File scripts/clean-c-build-cache.ps1

$ErrorActionPreference = 'SilentlyContinue'

$targets = @(
    "$env:LOCALAPPDATA\Temp\cursor-sandbox-cache",
    "$env:TEMP\cursor-sandbox-cache",
    "$env:LOCALAPPDATA\Temp\gradle-home"
)

foreach ($t in $targets) {
    if (-not (Test-Path -LiteralPath $t)) {
        Write-Host "Skip (missing): $t"
        continue
    }
    Write-Host "Removing: $t"
    Remove-Item -LiteralPath $t -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $t) {
        cmd /c "rmdir /s /q `"$t`"" 2>$null
    }
    if (Test-Path -LiteralPath $t) {
        Write-Host "FAILED: $t"
    } else {
        Write-Host "OK: $t"
    }
}

$eCache = @(
    '<PROJECT_HOME>\.gradle',
    '<PROJECT_HOME>\.cache\npm',
    '<PROJECT_HOME>\.cache\tmp'
)
foreach ($d in $eCache) {
    New-Item -ItemType Directory -Force -Path $d | Out-Null
}

Write-Host 'Done. Gradle/npm 缓存应使用 <PROJECT_HOME>\.gradle 与 <PROJECT_HOME>\.cache\（见运维手册 §3.4）'
