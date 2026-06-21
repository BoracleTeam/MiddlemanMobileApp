$filePath = 'd:\HCMUT\Boracle\MiddlemanMobileApp\BoracleApp\app\vitals\[metricKey].tsx'
$allLines = Get-Content -LiteralPath $filePath
Write-Host "Original line count: $($allLines.Count)"

# Lines 1-591 (index 0-590) — keep
$part1 = $allLines | Select-Object -First 591
# Lines 1713 onwards (index 1712+) — keep
$part2 = $allLines | Select-Object -Skip 1712

Write-Host "Part 1 lines: $($part1.Count)"
Write-Host "Part 2 lines: $($part2.Count)"

# Combine and write back
$combined = $part1 + $part2
Write-Host "Combined line count: $($combined.Count)"

# Write with trailing newline
$combined | Set-Content -LiteralPath $filePath
Write-Host "Done."
Write-Host "Done."
