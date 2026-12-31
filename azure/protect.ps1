# Turns on error logs, a health check, warnings by email, and a lock against deleting the orders.
# Run it once, after the site has the version with /health:
#   .\azure\protect.ps1 -AppName my-cloth-store -AlertEmail you@example.com
param(
    [Parameter(Mandatory)][string]$AppName,
    [Parameter(Mandatory)][ValidatePattern('^[^@\s]+@[^@\s]+\.[^@\s]+$')][string]$AlertEmail
)
$ErrorActionPreference = 'Stop'
$group = "$AppName-rg"
function Assert-Ok($step) { if ($LASTEXITCODE -ne 0) { throw "$step failed. See the message above." } }

$account = az account show --query name -o tsv
Assert-Ok 'Azure sign-in check (run "az login" first)'
Write-Host "Azure subscription: $account"
Write-Host "Website: $AppName. Warnings go to: $AlertEmail"
if ((Read-Host 'Continue? (y/n)') -ne 'y') { return }

# Azure restarts a site whose health check keeps failing, so make sure that it works first.
try { $null = Invoke-WebRequest "https://$AppName.azurewebsites.net/health" -UseBasicParsing -TimeoutSec 60 }
catch { throw "https://$AppName.azurewebsites.net/health does not answer. Upload the newest version of the site first." }

Write-Host 'Switching on Microsoft.Insights in Azure (can take a few minutes the first time)...'
az provider register --namespace Microsoft.Insights --wait; Assert-Ok 'Switching on Microsoft.Insights'

$sku = az appservice plan show --resource-group $group --name "$AppName-plan" --query sku.name -o tsv
Assert-Ok 'Finding the plan'
$paid = $sku -ne 'F1'
if ($paid) {
    Write-Host 'Health check...'
    az webapp update --resource-group $group --name $AppName --client-affinity-enabled false --set siteConfig.healthCheckPath=/health --output none
    Assert-Ok 'Health check'
} else {
    Write-Host 'The free plan has no health check, so there is no "site is down" email. Run this again after moving to the paid plan.' -ForegroundColor Yellow
}
Write-Host 'Error logs...'
az webapp log config --resource-group $group --name $AppName --docker-container-logging filesystem --output none
Assert-Ok 'Error logs'

Write-Host 'Warnings and lock...'
$sql = az sql server list --resource-group $group --query '[0].name' -o tsv
Assert-Ok 'Finding the database'
az deployment group create --resource-group $group --name protect --template-file (Join-Path $PSScriptRoot 'protect.bicep') `
    --parameters appName=$AppName alertEmail=$AlertEmail sqlServerName=$sql healthCheck=$($paid.ToString().ToLower()) --output none
Assert-Ok 'Warnings and lock'
Write-Host 'Done. Azure sends a first email to confirm the address.'
