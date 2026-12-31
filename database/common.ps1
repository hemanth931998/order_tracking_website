# Shared by backup.ps1 and restore.ps1.
$root = Split-Path $PSScriptRoot
$rule = 'backup-from-this-computer'

function Assert-Ok($step) { if ($LASTEXITCODE -ne 0) { throw "$step failed. See the message above." } }

function Read-Secret($prompt) {
    (New-Object System.Net.NetworkCredential('', (Read-Host $prompt -AsSecureString))).Password
}

# Microsoft's tool for .bacpac files. Its version is in .config\dotnet-tools.json.
function Invoke-SqlPackage {
    Push-Location $root
    try {
        dotnet tool restore | Out-Null; Assert-Ok 'Getting SqlPackage'
        dotnet tool run sqlpackage -- $args; Assert-Ok 'SqlPackage'
    } finally { Pop-Location }
}

function Open-Firewall($group, $server) {
    $ip = (Invoke-RestMethod 'https://api.ipify.org' -TimeoutSec 20).Trim()
    az sql server firewall-rule create --resource-group $group --server $server --name $rule --start-ip-address $ip --end-ip-address $ip --output none
    Assert-Ok 'Letting this computer in'
    Start-Sleep 10 # the rule needs a moment
}

function Close-Firewall($group, $server) {
    az sql server firewall-rule delete --resource-group $group --server $server --name $rule --output none
    if ($LASTEXITCODE -ne 0) { Write-Host "Remove the firewall rule '$rule' of $server in the Azure portal." -ForegroundColor Yellow }
}

function Get-Count($database, $table) {
    $c = New-Object System.Data.SqlClient.SqlConnection "Server=(localdb)\MSSQLLocalDB;Database=$database;Integrated Security=True;Connect Timeout=60"
    try { $c.Open(); $q = $c.CreateCommand(); $q.CommandText = "SELECT COUNT(*) FROM [$table]"; $q.ExecuteScalar() } finally { $c.Dispose() }
}

function Remove-CheckDatabase($name) {
    $c = New-Object System.Data.SqlClient.SqlConnection 'Server=(localdb)\MSSQLLocalDB;Database=master;Integrated Security=True;Connect Timeout=60'
    try {
        $c.Open(); $q = $c.CreateCommand()
        $q.CommandText = "IF DB_ID('$name') IS NOT NULL BEGIN ALTER DATABASE [$name] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [$name]; END"
        [void]$q.ExecuteNonQuery()
    } finally { $c.Dispose() }
}

# A backup is only good when it can be restored, so restore it into a temporary local database and count.
function Test-Backup($file) {
    $check = 'BackupCheck' + [guid]::NewGuid().ToString('N').Substring(0, 8)
    Write-Host 'Checking the backup by restoring it on this computer...'
    try {
        Invoke-SqlPackage /Action:Import "/SourceFile:$file" '/TargetServerName:(localdb)\MSSQLLocalDB' "/TargetDatabaseName:$check" /TargetTrustServerCertificate:True
        $counts = foreach ($t in 'Orders', 'Payments', 'OrderStatusHistory', 'Measurements') { "$t $(Get-Count $check $t)" }
    } finally { Remove-CheckDatabase $check }
    Write-Host ''
    Write-Host "The backup works. It has: $($counts -join ', ')." -ForegroundColor Green
    Write-Host "File: $file ($([math]::Round((Get-Item $file).Length / 1KB)) KB)"
    Write-Host 'Copy it to a second safe place, such as a private Google Drive folder or a USB drive.'
}
