# Puts a backup file into the empty database of a new site. Do it after "terraform apply" and before uploading the code.
#   .\database\restore.ps1 -AppName my-cloth-store -File .\backups\orders-2026-12-31-0900.bacpac
param(
    [Parameter(Mandatory)][string]$AppName,
    [Parameter(Mandatory)][string]$File
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')
$File = (Resolve-Path $File).Path

$group = "$AppName-rg"
$server = az sql server list --resource-group $group --query '[0].{name:name,host:fullyQualifiedDomainName,user:administratorLogin}' -o json | ConvertFrom-Json
Assert-Ok 'Finding the database (run "az login" first)'
if (-not $server) { throw "There is no database server in $group." }

Write-Host "Restore $File into $($server.name). This works only when the database is still empty."
if ((Read-Host 'Continue? (y/n)') -ne 'y') { return }
$password = Read-Secret 'Database password of the new site'

Open-Firewall $group $server.name
try {
    Invoke-SqlPackage /Action:Import "/SourceFile:$File" "/TargetServerName:$($server.host)" /TargetDatabaseName:ClothStoreOrders `
        "/TargetUser:$($server.user)" "/TargetPassword:$password" /TargetEncryptConnection:True
} finally { Close-Firewall $group $server.name }
Write-Host 'Done. Now upload the code with azure\deploy.ps1 -CodeOnly.'
