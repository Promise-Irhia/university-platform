# Points the phone app at this PC's current network address.
$cfg = Get-NetIPConfiguration |
    Where-Object { $_.IPv4DefaultGateway -ne $null -and $_.NetAdapter.Status -eq "Up" } |
    Select-Object -First 1

$ip = $cfg.IPv4Address | Select-Object -First 1 -ExpandProperty IPAddress
if (-not $ip) { Write-Host "No active network found." -ForegroundColor Red; return }

$envFile = "D:\university-platform\mobile\.env"
$line = "EXPO_PUBLIC_API_URL=http://${ip}:3000"

# Keep any other settings in the file, and replace only the address line.
$rest = @()
if (Test-Path $envFile) {
    $rest = @(Get-Content $envFile | Where-Object { $_ -notmatch '^\s*EXPO_PUBLIC_API_URL=' })
}
Set-Content -Path $envFile -Value ($rest + $line)

Write-Host "Phone app will use $line" -ForegroundColor Green
Write-Host "Now restart Expo:  cd D:\university-platform\mobile ; npx expo start -c"
