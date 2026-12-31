# First time:       .\azure\deploy.ps1 -AppName my-cloth-store
# After code edits: .\azure\deploy.ps1 -AppName my-cloth-store -CodeOnly
# Only build:       .\azure\deploy.ps1 -AppName my-cloth-store -BuildOnly
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$')][string]$AppName,
    [string]$Location = 'centralindia',
    [switch]$CodeOnly,
    [switch]$BuildOnly
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot
$group = "$AppName-rg"
$out = Join-Path $root 'publish'
$zip = Join-Path $root 'publish.zip'

function Assert-Ok($step) { if ($LASTEXITCODE -ne 0) { throw "$step failed. See the message above." } }

# Returns what is wrong with a password, or nothing when it is fine.
function Get-PasswordProblem($text, $other) {
    if ($text.Length -lt 12) { return "It has $($text.Length) characters. Use at least 12." }
    # -cnotmatch, because -notmatch treats small and capital letters as the same.
    if ($text -cnotmatch '[a-z]') { return 'Add a small letter (a-z).' }
    if ($text -cnotmatch '[A-Z]') { return 'Add a capital letter (A-Z).' }
    if ($text -notmatch '[0-9]') { return 'Add a number (0-9).' }
    if ($text -match '[;''"=\s{}]') { return 'Do not use spaces or any of these characters: ; '' " = { }' }
    if ($text -match 'storeadmin') { return 'Do not use the database user name (storeadmin) in it.' }
    if ($text -ceq $other) { return 'Use a different password from the first one.' }
}

function Read-Password($prompt, $other) {
    while ($true) {
        $secure = Read-Host $prompt -AsSecureString
        $text = (New-Object System.Net.NetworkCredential('', $secure)).Password
        $problem = Get-PasswordProblem $text $other
        if (-not $problem) { return $text }
        Write-Host "$problem Please try again." -ForegroundColor Yellow
    }
}

if (-not $BuildOnly) {
    $account = az account show --query name -o tsv
    Assert-Ok 'Azure sign-in check (run "az login" first)'
    Write-Host "Azure subscription: $account"
    Write-Host "Website: $AppName, resource group: $group"
    if ((Read-Host 'Continue? (y/n)') -ne 'y') { return }
    if (-not $CodeOnly) {
        # A new subscription has these services switched off. Switching them on is free.
        foreach ($service in 'Microsoft.Web', 'Microsoft.Sql') {
            Write-Host "Switching on $service in Azure (can take a few minutes the first time)..."
            az provider register --namespace $service --wait
            Assert-Ok "Switching on $service"
        }
    }
}

if (-not $CodeOnly -and -not $BuildOnly) {
    # A full run writes all settings again, which removes the WhatsApp keys.
    $ErrorActionPreference = 'Continue' # the first time there is no site yet, and that is fine
    $keys = az webapp config appsettings list --resource-group $group --name $AppName --query "[?name=='WhatsApp__AccessToken'].name" -o tsv 2>$null
    $ErrorActionPreference = 'Stop'
    if ($keys) {
        Write-Host 'This removes the WhatsApp keys from the site. Run azure\whatsapp.ps1 again afterwards, or use -CodeOnly to keep them.' -ForegroundColor Yellow
        if ((Read-Host 'Continue? (y/n)') -ne 'y') { return }
    }
}

Write-Host '--- Building ---'
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
if (Test-Path $zip) { Remove-Item $zip -Force }
Push-Location (Join-Path $root 'web')
try {
    if (-not (Test-Path node_modules)) { npm.cmd ci; Assert-Ok 'npm ci' }
    npm.cmd run build; Assert-Ok 'Angular build'
} finally { Pop-Location }
dotnet publish (Join-Path $root 'api') -c Release -o $out --nologo; Assert-Ok '.NET publish'
New-Item -ItemType Directory -Force (Join-Path $out 'wwwroot') | Out-Null
Copy-Item (Join-Path $root 'web\dist\web\browser\*') (Join-Path $out 'wwwroot') -Recurse -Force
# Compress-Archive writes Windows-style paths that break on Linux, so use the tar that comes with Windows.
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $out '*'; Assert-Ok 'Creating the zip'
if ($BuildOnly) { Write-Host "Built $zip"; return }

if (-not $CodeOnly) {
    Write-Host '--- Creating the Azure resources ---'
    try {
        $env:DEPLOY_APP_NAME = $AppName
        Write-Host 'Passwords need 12 or more characters, with small letters, capital letters and numbers.'
        $env:DEPLOY_SHOP_PASSWORD = Read-Password 'Choose the password for the shop login'
        $env:DEPLOY_SQL_PASSWORD = Read-Password 'Choose a different password for the SQL database' $env:DEPLOY_SHOP_PASSWORD
        az group create --name $group --location $Location --output none; Assert-Ok 'Creating the resource group'
        az deployment group create --resource-group $group --name main --parameters (Join-Path $PSScriptRoot 'settings.bicepparam') --output none
        Assert-Ok 'Creating the resources'
    } finally {
        Remove-Item Env:DEPLOY_* -ErrorAction SilentlyContinue
    }
}

Write-Host '--- Uploading the website ---'
az webapp deploy --resource-group $group --name $AppName --src-path $zip --type zip --output none
Assert-Ok 'Uploading'
Write-Host 'Checking the website...'
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
    try { $ok = (Invoke-WebRequest "https://$AppName.azurewebsites.net/health" -UseBasicParsing -TimeoutSec 20).StatusCode -eq 200 } catch { Start-Sleep 5 }
}
if (-not $ok) { throw "The files are uploaded, but https://$AppName.azurewebsites.net/health does not answer. Open the site to check it." }
Write-Host "Done: https://$AppName.azurewebsites.net   Shop login: https://$AppName.azurewebsites.net/admin"
