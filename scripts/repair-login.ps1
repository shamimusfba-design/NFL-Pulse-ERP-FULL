$ErrorActionPreference = "Stop"
Write-Host "NFL Pulse ERP admin/login repair" -ForegroundColor Cyan
Copy-Item ".env" "apps/api/.env" -Force
$env:SEED_RESET_PASSWORDS = "1"
& npm.cmd run db:seed
$env:SEED_RESET_PASSWORDS = $null
if ($LASTEXITCODE -ne 0) { throw "Seed failed" }
Write-Host "Admin reset/seed complete: admin@nfl.local / ChangeMe123!" -ForegroundColor Green
