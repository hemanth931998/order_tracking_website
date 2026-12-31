# Saves the live database, tables and orders, in one .bacpac file on this computer, then checks that the file works.
#   .\database\backup.ps1 -AppName my-cloth-store
# The file holds customer names and phone numbers. Keep it private, and never put it on GitHub.
param(
    [Parameter(Mandatory)][string]$AppName,
    [string]$Folder
)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

if (-not $Folder) { $Folder = Join-Path $root 'backups' }
$group = "$AppName-rg"
$server = az sql server list --resource-group $group --query '[0].{name:name,host:fullyQualifiedDomainName,user:administratorLogin}' -o json | ConvertFrom-Json
Assert-Ok 'Finding the database (run "az login" first)'
if (-not $server) { throw "There is no database server in $group." }
New-Item -ItemType Directory -Force $Folder | Out-Null
$file = Join-Path $Folder ("orders-{0:yyyy-MM-dd-HHmm}.bacpac" -f (Get-Date))

Write-Host "Backup of $($server.name) to $file"
Write-Host 'Azure must let this computer in for a few minutes. The rule is removed at the end.'
if ((Read-Host 'Continue? (y/n)') -ne 'y') { return }
$password = Read-Secret 'Database password (not the shop login password)'

Open-Firewall $group $server.name
try {
    Invoke-SqlPackage /Action:Export "/TargetFile:$file" "/SourceServerName:$($server.host)" /SourceDatabaseName:ClothStoreOrders `
        "/SourceUser:$($server.user)" "/SourcePassword:$password" /SourceEncryptConnection:True
} finally { Close-Firewall $group $server.name }

Test-Backup $file
