# Sets one value in .env.local without echoing it to the screen or shell history.
#   powershell -ExecutionPolicy Bypass -File scripts\set-env.ps1 TWELVE_DATA_API_KEY
param([Parameter(Mandatory = $true)][string]$Name)

$path = Join-Path (Split-Path $PSScriptRoot -Parent) '.env.local'
if (-not (Test-Path $path)) { Set-Content -Path $path -Value '' }

$secure = Read-Host "Paste $Name and press Enter (input is hidden)" -AsSecureString
$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try { $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim() }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }

if (-not $value) { Write-Host "Nothing entered; .env.local unchanged."; exit 1 }

$lines = [IO.File]::ReadAllLines($path)
$found = $false
$out = foreach ($l in $lines) {
  if ($l -match "^$([regex]::Escape($Name))=") { $found = $true; "$Name=$value" } else { $l }
}
if (-not $found) { $out = @($out) + "$Name=$value" }
[IO.File]::WriteAllLines($path, [string[]]$out, (New-Object Text.UTF8Encoding $false))
Remove-Variable value
Write-Host "$Name saved to .env.local ($((Get-Item $path).FullName))."
