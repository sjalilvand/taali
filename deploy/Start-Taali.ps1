$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $root
$config = Get-Content -Raw -Encoding UTF8 (Join-Path $root 'data\server.json') | ConvertFrom-Json
$env:TAALI_PASSWORD = $config.password
$env:TAALI_SESSION_KEY = $config.sessionKey
$env:TAALI_DB = Join-Path $root 'data\taali.sqlite3'
$env:TAALI_SECURE_COOKIE = '0'
$serverArgs = @('-m', 'uvicorn', 'backend.main:app', '--host', '127.0.0.1', '--port', '8096')
if ($config.publicHttp) {
    $serverArgs = @('-m', 'uvicorn', 'backend.main:app', '--host', '0.0.0.0', '--port', '8096')
}
if ($config.certificate) {
    $env:TAALI_SECURE_COOKIE = '1'
    $serverArgs = @(
        '-m', 'uvicorn', 'backend.main:app', '--host', '0.0.0.0', '--port', '8096',
        '--ssl-certfile', $config.certificate, '--ssl-keyfile', $config.privateKey
    )
}
$log = Join-Path $root 'data\server.log'
# Windows PowerShell can surface redirected native stderr as non-terminating errors.
$ErrorActionPreference = 'Continue'
& (Join-Path $root '.venv\Scripts\python.exe') @serverArgs 2>> $log
exit $LASTEXITCODE
