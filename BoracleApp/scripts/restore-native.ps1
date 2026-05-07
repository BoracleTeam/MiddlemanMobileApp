/**
 * restore-native.ps1
 * 
 * Script để restore native code sau khi chạy expo prebuild.
 * Chạy: .\restore-native.ps1
 */

param(
    [string]$BackupFolder = ""
)

$ErrorActionPreference = "Stop"

# Tìm backup folder mới nhất nếu không specify
if ([string]::IsNullOrEmpty($BackupFolder)) {
    $backups = Get-ChildItem -Path "d:\HCMUT\Boracle\MiddlemanMobileApp\BoracleApp" -Directory |
        Where-Object { $_.Name -like "android-backup-*" } |
        Sort-Object LastWriteTime -Descending
    
    if ($backups.Count -eq 0) {
        Write-Host "❌ Không tìm thấy backup folder!" -ForegroundColor Red
        exit 1
    }
    
    $BackupFolder = $backups[0].FullName
    Write-Host "📁 Sử dụng backup mới nhất: $BackupFolder" -ForegroundColor Cyan
}

$SourcePath = Join-Path $BackupFolder "android\app\src\main\java\com\sangquangnqs"
$DestPath = "d:\HCMUT\Boracle\MiddlemanMobileApp\BoracleApp\android\app\src\main\java\com\sangquangnqs"

# Kiểm tra backup tồn tại
if (-not (Test-Path $SourcePath)) {
    Write-Host "❌ Backup folder không hợp lệ: $SourcePath" -ForegroundColor Red
    exit 1
}

# Restore native files
Write-Host "🔄 Đang restore native code..." -ForegroundColor Yellow

$filesToRestore = @(
    "BleForegroundService.kt",
    "MainActivity.kt", 
    "MainApplication.kt"
)

foreach ($file in $filesToRestore) {
    $src = Join-Path $SourcePath $file
    $dest = Join-Path $DestPath $file
    
    if (Test-Path $src) {
        Copy-Item $src -Destination $dest -Force
        Write-Host "  ✅ Restored: $file" -ForegroundColor Green
    } else {
        Write-Host "  ⚠️  Not found in backup: $file" -ForegroundColor Yellow
    }
}

Write-Host ""
Write-Host "✅ Restore hoàn tất!" -ForegroundColor Green
Write-Host ""
Write-Host "Tiếp theo, chạy:" -ForegroundColor Cyan
Write-Host "  npx expo run:android" -ForegroundColor White
