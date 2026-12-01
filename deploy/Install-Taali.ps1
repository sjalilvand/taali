[CmdletBinding()]
param(
    [string]$DashboardHtml,
    [string]$Certificate,
    [string]$PrivateKey,
    [string]$PythonPath,
    [switch]$AllowHttp,
    [string]$AllowedRemoteAddress
)

$ErrorActionPreference = 'Stop'
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this script in an elevated PowerShell window.'
}
if ([bool]$Certificate -ne [bool]$PrivateKey) {
    throw 'Provide both PEM files for HTTPS.'
}
if ($AllowHttp -and ($Certificate -or -not $AllowedRemoteAddress)) {
    throw 'Use -AllowHttp with -AllowedRemoteAddress and without PEM files.'
}
if ($AllowedRemoteAddress -and -not ($Certificate -or $AllowHttp)) {
    throw 'An inbound firewall rule requires explicit HTTPS or -AllowHttp.'
}

function Invoke-Checked {
    param([string]$Program, [string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program exited with code $LASTEXITCODE." }
}

function Find-Python312 {
    param([string]$ExplicitPath)
    $ErrorActionPreference = 'Continue'
    if ($ExplicitPath) {
        $resolved = (Resolve-Path -LiteralPath $ExplicitPath -ErrorAction Stop).Path
        $candidates = @(@{ Path = $resolved; Prefix = @() })
    } else {
        $launcher = Get-Command py.exe -CommandType Application -ErrorAction SilentlyContinue
        $onPath = Get-Command python.exe -CommandType Application -ErrorAction SilentlyContinue
        $candidates = @(
            @{ Path = $launcher.Source; Prefix = @('-3.12') }
            @{ Path = (Join-Path $env:ProgramFiles 'Python312\python.exe'); Prefix = @() }
            @{ Path = $onPath.Source; Prefix = @() }
        )
        foreach ($key in @(
            'HKLM:\SOFTWARE\Python\PythonCore\3.12\InstallPath',
            'HKCU:\SOFTWARE\Python\PythonCore\3.12\InstallPath',
            'HKLM:\SOFTWARE\WOW6432Node\Python\PythonCore\3.12\InstallPath'
        )) {
            $entry = Get-Item -LiteralPath $key -ErrorAction SilentlyContinue
            if ($entry) {
                $executable = $entry.GetValue('ExecutablePath')
                if (-not $executable -and $entry.GetValue('')) {
                    $executable = Join-Path ($entry.GetValue('')) 'python.exe'
                }
                $candidates += @{ Path = $executable; Prefix = @() }
            }
        }
        if ($env:LOCALAPPDATA) {
            $candidates += @{ Path = (Join-Path $env:LOCALAPPDATA 'Programs\Python\Python312\python.exe'); Prefix = @() }
        }
    }

    foreach ($candidate in $candidates) {
        if (-not $candidate.Path -or $candidate.Path -like '*\Microsoft\WindowsApps\*') { continue }
        if (-not (Test-Path -LiteralPath $candidate.Path -PathType Leaf)) { continue }
        $command = $candidate.Path
        $probeArgs = $candidate.Prefix + @('--version')
        $version = & $command @probeArgs 2>$null
        if ($LASTEXITCODE -eq 0 -and $version -match '^Python 3\.12\.') { return $candidate }
    }
    if ($ExplicitPath) { throw "The specified -PythonPath did not run Python 3.12: $ExplicitPath" }
    throw 'Python 3.12 was not found. If already installed, pass -PythonPath with the full path to python.exe.'
}

$root = Split-Path -Parent $PSScriptRoot
if ($DashboardHtml) { $DashboardHtml = (Resolve-Path -LiteralPath $DashboardHtml).Path }
Set-Location -LiteralPath $root

if ($Certificate) {
    foreach ($pemPath in @($Certificate, $PrivateKey)) {
        if (-not (Test-Path -LiteralPath $pemPath -PathType Leaf)) {
            throw "TLS file not found: $pemPath. Supply the actual PEM paths. The scheduled task has not been stopped."
        }
    }
    $Certificate = (Resolve-Path -LiteralPath $Certificate).Path
    $PrivateKey = (Resolve-Path -LiteralPath $PrivateKey).Path
}

$python = Join-Path $root '.venv\Scripts\python.exe'
if (-not (Test-Path -LiteralPath $python)) { $python312 = Find-Python312 -ExplicitPath $PythonPath }
if ($Certificate) {
    $tlsPython = $python
    $tlsArgs = @()
    if ($python312) {
        $tlsPython = $python312.Path
        $tlsArgs = $python312.Prefix
    }
    Invoke-Checked $tlsPython ($tlsArgs + @(
        '-c', 'import ssl,sys; ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER).load_cert_chain(sys.argv[1], sys.argv[2], password=lambda: bytes())',
        $Certificate, $PrivateKey
    ))
}

$npmPath = (Get-Command npm.cmd -CommandType Application -ErrorAction SilentlyContinue).Source
if (-not $npmPath) { $npmPath = Join-Path $env:ProgramFiles 'nodejs\npm.cmd' }
if (-not (Test-Path -LiteralPath $npmPath -PathType Leaf)) {
    throw 'npm.cmd was not found. If Node.js is already installed, add its installation directory to PATH or open a fresh elevated PowerShell.'
}
$env:Path = "$(Split-Path -Parent $npmPath);$env:Path"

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
    Invoke-Checked $npmPath @('ci')
    Invoke-Checked $npmPath @('run', 'build')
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
    $config.certificate = $Certificate
    $config.privateKey = $PrivateKey
    $config | Add-Member -NotePropertyName publicHttp -NotePropertyValue $false -Force
}
if ($AllowHttp) {
    $config.certificate = ''
    $config.privateKey = ''
    $config | Add-Member -NotePropertyName publicHttp -NotePropertyValue $true -Force
}
$config | ConvertTo-Json | Set-Content -LiteralPath $configFile -Encoding UTF8

$actionArgs = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $PSScriptRoot 'Start-Taali.ps1')
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $actionArgs -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskPrincipal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $taskPrincipal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

$url = if ($config.certificate) { 'https://127.0.0.1:8096' } else { 'http://127.0.0.1:8096' }
for ($attempt = 0; $attempt -lt 15; $attempt++) {
    # Probe loopback independently of the public certificate's hostname.
    $health = & curl.exe -k -f -s --max-time 2 "$url/api/health" 2>$null
    if ($LASTEXITCODE -eq 0 -and $health -match '"ok":true') {
        if ($AllowedRemoteAddress) {
            $firewallName = 'Taali TCP 8096'
            $existingRule = Get-NetFirewallRule -Name 'Taali-8096-Inbound' -ErrorAction SilentlyContinue
            if ($existingRule) {
                $existingRule | Set-NetFirewallRule -RemoteAddress $AllowedRemoteAddress -Enabled True
            } else {
                New-NetFirewallRule -Name 'Taali-8096-Inbound' -DisplayName $firewallName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8096 -RemoteAddress $AllowedRemoteAddress | Out-Null
            }
            Get-NetFirewallRule -DisplayName 'Taali HTTPS TCP 8096' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
        }
        Write-Host "Taali is running on port 8096. Task: $taskName"
        return
    }
    Start-Sleep -Seconds 1
}
throw "Health check failed. Review data\server.log and Get-ScheduledTaskInfo -TaskName $taskName."
