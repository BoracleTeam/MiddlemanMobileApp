$c = Get-Content 'd:\HCMUT\Boracle\MiddlemanMobileApp\BoracleApp\app\vitals\BoracleUniversalChart.tsx'
# Remove lines 643-644 (index 642-643)
$firstPart = $c[0..641]
$lastPart = $c[645..($c.Length - 1)]
$combined = $firstPart + $lastPart
$combined | Set-Content 'd:\HCMUT\Boracle\MiddlemanMobileApp\BoracleApp\app\vitals\BoracleUniversalChart.tsx'
Write-Host "Fixed. Total lines: $($combined.Length)"
