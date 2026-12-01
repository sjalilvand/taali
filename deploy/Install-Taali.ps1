[CmdletBinding()]
param(
    [string]$DashboardHtml,
    [string]$Certificate,
    [string]$PrivateKey,
    [string]$AllowedRemoteAddress
)

$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script in an elevated PowerShell window.'
}
if ([bool]$Certificate -ne [bool]$PrivateKey -or ($AllowedRemoteAddress -and -not $Certificate)) {
    throw 'Provide both PEM files for HTTPS. An inbound firewall rule requires HTTPS.'
}

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE." }
}

function Find-Python312 {
    $ErrorActionPreference = 'Continue'
    $launcher = Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue
    $onPath = Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue
    $candidates = @(
        @{ Path = $launcher.Source; Prefix = @('-3.12') }
        @{ Path = (Join-Path $env:ProgramFiles 'Python312\python.exe'); Prefix = @() }
        @{ Path = $onPath.Source; Prefix = @() }
    )
    foreach ($candidate in $candidates) {
        if (-not $candidate.Path -or $candidate.Path -like '*\Microsoft\WindowsApps\*') { continue }
        if (-not (Test-Path -LiteralPath $candidate.Path -PathType Leaf)) { continue }
        $command = $candidate.Path
        $probeArgs = $candidate.Prefix + @('-c', 'import sys; sys.exit(sys.version_info[:2] != (3, 12))')
        & $command @probeArgs 2>$null
        if ($LASTEXITCODE -eq 0) { return $candidate }
    }
    throw 'Python 3.12 was not found. Install the Windows x64 release for all users, then open a fresh elevated PowerShell. See deploy/Windows-Server-2025.md.'
}

$root = Split-Path -Parent $PSScriptRoot
if ($DashboardHtml) { $DashboardHtml = (Resolve-Path -LiteralPath $DashboardHtml).Path }
Set-Location -LiteralPath $root

$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { $python312 = Find-Python312 }
$npm = Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue
if (-not $npm) { throw 'npm.cmd was not found. Install Node.js 24 LTS for all users, then open a fresh elevated PowerShell.' }

# The scheduled task runs as SYSTEM. Only local administrators and SYSTEM can alter its files.
Invoke-Checked 'icacls.exe' @(
    $root, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F'
)
Invoke-Checked 'icacls.exe' @((Join-Path $root '*'), '/reset', '/T', '/Q')

$taskName = 'Taali-8096'
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing -and $existing.State -eq 'Running') {
    Stop-ScheduledTask -TaskName $taskName
    for ($wait = 0; $wait -lt 30; $wait++) {
        if ((Get-ScheduledTask -TaskName $taskName).State -ne 'Running') { break }
        Start-Sleep -Seconds 1
    }
    if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running') { throw 'Existing task is still running.' }
}

if ($python312) {
    Invoke-Checked $python312.Path ($python312.Prefix + @('-m', 'venv', '.venv'))
}
Invoke-Checked $python @('-m', 'pip', 'install', '-r', 'requirements.txt')
Push-Location 'frontend'
try {
    Invoke-Checked $npm.Source @('ci')
    Invoke-Checked $npm.Source @('run', 'build')
} finally { Pop-Location }

$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force -Path $data | Out-Null
$env:TAALI_DB = Join-Path $data 'taali.sqlite3'
if ($DashboardHtml) {
    Invoke-Checked $python @('-m', 'backend.import_dashboard', $DashboardHtml)
}

$configFile = Join-Path $data 'server.json'
if (Test-Path -LiteralPath $configFile) {
    $config = Get-Content -Raw -Encoding UTF8 $configFile | ConvertFrom-Json
} else {
    $config = [pscustomobject]@{ password = ''; sessionKey = ''; certificate = ''; privateKey = '' }
    $password = Read-Host 'Set a strong administrator password (at least 16 characters)' -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
    try { $config.password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
    if ($config.password.Length -lt 16) { throw 'Password is too short.' }
    $bytes = New-Object byte[] 48
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $config.sessionKey = [Convert]::ToBase64String($bytes)
}
if ($Certificate) {
    $config.certificate = (Resolve-Path -LiteralPath $Certificate).Path
    $config.privateKey = (Resolve-Path -LiteralPath $PrivateKey).Path
}
$config | ConvertTo-Json | Set-Content -LiteralPath $configFile -Encoding UTF8

$actionArgs = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $PSScriptRoot 'Start-Taali.ps1')
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArgs -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskPrincipal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

$firewallName = 'Taali HTTPS TCP 8096'
if ($AllowedRemoteAddress) {
    Get-NetFirewallRule -DisplayName $firewallName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $firewallName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8096 -RemoteAddress $AllowedRemoteAddress | Out-Null
}
$url = if ($config.certificate) { 'https://127.0.0.1:8096' } else { 'http://127.0.0.1:8096' }
for ($attempt = 0; $attempt -lt 15; $attempt++) {
    # Probe loopback independently of the public certificate's hostname.
    $health = & curl.exe -k -f -s --max-time 2 "$url/api/health" 2>$null
    if ($LASTEXITCODE -eq 0 -and $health -match '"ok":true') {
        Write-Host "Taali is running on port 8096. Task: $taskName"
        return
    }
    Start-Sleep -Seconds 1
}
throw "Health check failed. Review data\server.log and Get-ScheduledTaskInfo -TaskName $taskName."
