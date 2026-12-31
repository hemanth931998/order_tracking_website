# Puts the keys from Meta into the settings of the live site. Messages stay off until you switch them on in the shop page.
#   .\azure\whatsapp.ps1 -AppName my-cloth-store
param([Parameter(Mandatory)][ValidatePattern('^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$')][string]$AppName)
$ErrorActionPreference = 'Stop'

function Read-Key($prompt, $pattern, [switch]$Secret) {
    while ($true) {
        if ($Secret) { $text = (New-Object System.Net.NetworkCredential('', (Read-Host $prompt -AsSecureString))).Password }
        else { $text = Read-Host $prompt }
        $text = $text.Trim()
        if ($text -match $pattern) { return $text }
        Write-Host 'That does not look right. Copy it again from Meta and paste it here.' -ForegroundColor Yellow
    }
}

Write-Host "This changes the settings of https://$AppName.azurewebsites.net and restarts it (about a minute)."
$phone = Read-Key 'Phone number ID (numbers only, not the phone number itself)' '^\d{10,20}$'
$token = Read-Key 'Access token (permanent, from a system user)' '^[A-Za-z0-9_-]{50,}$' -Secret
$secret = Read-Key 'App secret' '^[a-f0-9]{32}$' -Secret
$verify = [guid]::NewGuid().ToString('N')

az webapp config appsettings set --resource-group "$AppName-rg" --name $AppName --output none --settings `
    "WhatsApp__PhoneNumberId=$phone" "WhatsApp__AccessToken=$token" "WhatsApp__AppSecret=$secret" "WhatsApp__VerifyToken=$verify"
if ($LASTEXITCODE -ne 0) { throw 'Saving the keys failed. See the message above.' }

Write-Host ''
Write-Host 'Saved. Now enter these two in Meta (WhatsApp > Configuration > Webhook), then subscribe to "messages":'
Write-Host "  Callback URL: https://$AppName.azurewebsites.net/api/whatsapp/webhook"
Write-Host "  Verify token: $verify"
