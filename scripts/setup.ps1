$ErrorActionPreference = "Stop"

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCommand) {
  Write-Error "Node.js is not installed. Install Node.js 22 LTS, then reopen PowerShell."
  exit 1
}

$nodeVersionText = (& node --version).Trim().TrimStart("v")
try {
  $nodeVersion = [version]$nodeVersionText
} catch {
  Write-Error "Could not determine the installed Node.js version: $nodeVersionText"
  exit 1
}
if ($nodeVersion -lt [version]"20.11.0") {
  Write-Error "Node.js 20.11 or newer is required. Installed version: $nodeVersionText"
  exit 1
}

$npmCommand = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npmCommand) {
  Write-Error "npm.cmd was not found. Reinstall Node.js with npm included, then reopen PowerShell."
  exit 1
}

if (-not (Test-Path ".env")) {
  if (Test-Path "openrouter.env.example") {
    Copy-Item "openrouter.env.example" ".env"
    Write-Host "Created .env from openrouter.env.example. Replace PASTE_YOUR_OPENROUTER_API_KEY_HERE with your OpenRouter key." -ForegroundColor Yellow
  } else {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example. Add your OPENROUTER_API_KEY to enable hosted inference." -ForegroundColor Yellow
  }
}
if (-not (Test-Path "workspace")) {
  New-Item -ItemType Directory -Path "workspace" | Out-Null
}
if (-not (Test-Path "data")) {
  New-Item -ItemType Directory -Path "data" | Out-Null
}

Write-Host "Checking JavaScript syntax..." -ForegroundColor Cyan
& npm.cmd run check
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Running automated tests..." -ForegroundColor Cyan
& npm.cmd test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "Setup complete. Run 'npm.cmd start' to launch the dashboard." -ForegroundColor Green
