# Moves the website between the free plan and the paid plan. Orders, passwords and the address stay the same.
#   .\azure\plan.ps1 -AppName my-cloth-store -Plan Paid
#   .\azure\plan.ps1 -AppName my-cloth-store -Plan Free
param(
    [Parameter(Mandatory)][string]$AppName,
    [Parameter(Mandatory)][ValidateSet('Free', 'Paid')][string]$Plan
)
$ErrorActionPreference = 'Stop'
$group = "$AppName-rg"
function Assert-Ok($step) { if ($LASTEXITCODE -ne 0) { throw "$step failed. See the message above." } }

$now = az appservice plan show --resource-group $group --name "$AppName-plan" --query sku.name -o tsv
Assert-Ok 'Finding the plan (run "az login" first)'
Write-Host "Website: $AppName. Plan now: $now. New plan: $Plan"
if ($Plan -eq 'Paid') { Write-Host 'The paid plan (B1) costs money every month until you switch back.' -ForegroundColor Yellow }
if ((Read-Host 'Continue? (y/n)') -ne 'y') { return }

# "Always on" exists only on the paid plan, so it goes off before and on after.
if ($Plan -eq 'Free') {
    az webapp config set --resource-group $group --name $AppName --always-on false --output none; Assert-Ok 'Switching always-on off'
    az appservice plan update --resource-group $group --name "$AppName-plan" --sku F1 --output none; Assert-Ok 'Changing the plan'
} else {
    az appservice plan update --resource-group $group --name "$AppName-plan" --sku B1 --output none; Assert-Ok 'Changing the plan'
    az webapp config set --resource-group $group --name $AppName --always-on true --output none; Assert-Ok 'Switching always-on on'
}

Write-Host 'Checking the website...'
$ok = $false
for ($i = 0; $i -lt 30 -and -not $ok; $i++) {
    try { $ok = (Invoke-WebRequest "https://$AppName.azurewebsites.net/health" -UseBasicParsing -TimeoutSec 60).StatusCode -eq 200 } catch { Start-Sleep 5 }
}
if (-not $ok) { throw "The plan is changed, but https://$AppName.azurewebsites.net/health does not answer. Open the site to check it." }
Write-Host "Done: https://$AppName.azurewebsites.net"
Write-Host "Before a full run of deploy.ps1, set planSku in azure\settings.bicepparam to $(if ($Plan -eq 'Free') { 'F1' } else { 'B1' })."
