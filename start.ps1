# Starts the API and the website on this computer. Press Ctrl+C to stop both.
$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot

foreach ($port in 5080, 4200) {
    if (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue) {
        throw "Port $port is already in use. The site may already be running in another window."
    }
}
if (-not (Test-Path "$root\api\appsettings.Development.json")) {
    throw 'api\appsettings.Development.json is missing. README.md shows what to put in it.'
}
if (-not (Test-Path "$root\web\node_modules")) {
    npm.cmd --prefix "$root\web" ci
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed. See the message above.' }
}

# Build into a short path, because Windows cannot load the SQL driver from a very long one.
$build = Join-Path $env:TEMP 'order-tracker-build'
$api = Start-Process dotnet -NoNewWindow -PassThru -ArgumentList @(
    'run', '--project', "`"$root\api`"", '--launch-profile', 'http', '--artifacts-path', "`"$build`"")
try {
    Write-Host 'Starting the API (the first time takes longer)...'
    $ready = $false
    for ($i = 0; $i -lt 120 -and -not $ready; $i++) {
        if ($api.HasExited) { throw 'The API stopped. See the message above.' }
        Start-Sleep 1
        try { $ready = (Invoke-WebRequest http://localhost:5080/api/store -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 } catch {}
    }
    if (-not $ready) { throw 'The API did not start within 2 minutes.' }

    Write-Host ''
    Write-Host 'Customer page: http://localhost:4200'
    Write-Host 'Shop page:     http://localhost:4200/admin'
    Write-Host 'Shop login:    see api\appsettings.Development.json'
    Write-Host 'Press Ctrl+C to stop.'
    Write-Host ''
    $env:NG_CLI_ANALYTICS = 'false' # otherwise Angular stops to ask about sharing usage data
    npm.cmd --prefix "$root\web" start
} finally {
    if (-not $api.HasExited) { taskkill.exe /T /F /PID $api.Id | Out-Null }
}
