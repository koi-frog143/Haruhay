param(
    [string]$SenderEmail = 'ownerharuhay@gmail.com',
    [switch]$SkipOwnerBootstrap
)
$ErrorActionPreference = 'Stop'
$SenderEmail = $SenderEmail.Trim().ToLowerInvariant()
if ($SenderEmail -notmatch '^[^\s@]+@[^\s@]+\.[^\s@]+$') { throw 'Enter a valid Gmail sender address.' }

# Process-local environment only; never write passwords to a file or pass them in command arguments.
$names = @('GMAIL_ADDRESS', 'GMAIL_APP_PASSWORD', 'DEV_OWNER_EMAIL', 'DEV_OWNER_PASSWORD')
$previous = @{}
foreach ($name in $names) { $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }
$gmailSecret = $null
$ownerSecret = $null
Push-Location $PSScriptRoot
try {
    $env:GMAIL_ADDRESS = $SenderEmail
    if (-not $env:GMAIL_APP_PASSWORD -or $previous['GMAIL_ADDRESS'] -ne $SenderEmail) {
        $gmailSecret = Read-Host "Google app password for $SenderEmail (16 characters)" -AsSecureString
        $env:GMAIL_APP_PASSWORD = ([System.Net.NetworkCredential]::new('', $gmailSecret)).Password
    }
    $env:GMAIL_APP_PASSWORD = $env:GMAIL_APP_PASSWORD -replace '\s', ''
    if ($env:GMAIL_APP_PASSWORD.Length -ne 16) { throw 'Use the 16-character Google app password. Generate it at https://myaccount.google.com/apppasswords.' }
    if ($SkipOwnerBootstrap) {
        Remove-Item Env:DEV_OWNER_EMAIL, Env:DEV_OWNER_PASSWORD -ErrorAction SilentlyContinue
        Write-Host 'Using the owner account already in the local database.'
    } else {
        if (-not $env:DEV_OWNER_EMAIL) { $env:DEV_OWNER_EMAIL = $SenderEmail }
        if (-not $env:DEV_OWNER_PASSWORD) {
            $ownerSecret = Read-Host 'Haruhay owner password (separate from Gmail; 12+ characters)' -AsSecureString
            $env:DEV_OWNER_PASSWORD = ([System.Net.NetworkCredential]::new('', $ownerSecret)).Password
        }
        if ($env:DEV_OWNER_PASSWORD.Length -lt 12 -or [System.Text.Encoding]::UTF8.GetByteCount($env:DEV_OWNER_PASSWORD) -gt 72) {
            throw 'The Haruhay owner password must be at least 12 characters, at most 72 UTF-8 bytes.'
        }
        Write-Host 'An existing Haruhay account keeps its stored password.'
    }
    Write-Host "Checking Gmail SMTP authentication for $SenderEmail at startup."
    & .\mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=dev,gmail'
    if ($LASTEXITCODE -ne 0) { throw 'The backend did not start successfully. Check the startup error above.' }
}
finally {
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    if ($gmailSecret) { $gmailSecret.Dispose() }
    if ($ownerSecret) { $ownerSecret.Dispose() }
    Pop-Location
}
