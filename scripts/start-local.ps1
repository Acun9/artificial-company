[CmdletBinding()]
param(
    [ValidateRange(1024, 65535)][int]$Port = 8080,
    [ValidateRange(1024, 65535)][int]$DbPort = 55432,
    [ValidatePattern('^[a-z][a-z0-9_]{0,62}$')][string]$Database = 'postgres',
    [string]$DataRoot = (Join-Path $env:LOCALAPPDATA 'ArtificialCompany\prototype-01')
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'postgres-local.ps1')
$projectRoot = Split-Path $PSScriptRoot -Parent
Set-Location -LiteralPath $projectRoot
$DataRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DataRoot)
$clusterDir = Join-Path $DataRoot 'postgres'
$credentialPath = Join-Path $DataRoot 'db-password'
$lock = $null
$startedDb = $false

function Assert-Tool([string]$tool) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Could not find $tool. Check the requirements in README.md."
    }
}

function Assert-Exit([string]$message) {
    if ($LASTEXITCODE -ne 0) { throw "$message (exit $LASTEXITCODE)" }
}

try {
    Assert-Tool 'node.exe'
    # A final backslash can escape the closing quote in a Windows PowerShell native argument.
    & node.exe (Join-Path $PSScriptRoot 'check-data-root.mjs') (Join-Path $projectRoot '.') (Join-Path $DataRoot '.')
    if ($LASTEXITCODE -eq 2) { throw 'DataRoot must be outside the project directory.' }
    Assert-Exit 'Could not check DataRoot'
    $null = New-Item -ItemType Directory -Force -Path $DataRoot
    try {
        $lock = [IO.File]::Open((Join-Path $DataRoot 'instance.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
    } catch [IO.IOException] {
        throw "Another session is using this data directory. Check the open window and http://127.0.0.1:$Port."
    }

    $databasePassword = $null
    if (Test-Path -LiteralPath $credentialPath) {
        $databasePassword = [IO.File]::ReadAllText($credentialPath).Trim()
        if (!$databasePassword) { throw 'The local PostgreSQL password file is empty. Check the selected DataRoot.' }
    } elseif (Test-Path -LiteralPath (Join-Path $clusterDir 'PG_VERSION')) {
        throw "The existing database is missing its db-password file in $DataRoot."
    }

    $pgBin = Resolve-PostgresBin
    $pgCtl = Join-Path $pgBin 'pg_ctl.exe'
    foreach ($tool in 'java.exe','mvn.cmd','npm.cmd') { Assert-Tool $tool }
    $hasher = [Security.Cryptography.SHA256]::Create()
    try {
        $lockBytes = [IO.File]::ReadAllBytes((Join-Path $projectRoot 'package-lock.json'))
        $lockHash = [BitConverter]::ToString($hasher.ComputeHash($lockBytes)).Replace('-', '')
    } finally { $hasher.Dispose() }
    $stamp = Join-Path $projectRoot 'node_modules\.ac-installed'
    if (!(Test-Path -LiteralPath $stamp) -or (Get-Content -Raw $stamp).Trim() -ne $lockHash) {
        & npm.cmd ci --ignore-scripts --no-fund --no-audit --prefer-offline --cache .local/npm-cache
        Assert-Exit 'Could not install the web dependencies'
        [IO.File]::WriteAllText($stamp, $lockHash)
    }
    & npm.cmd run build
    Assert-Exit 'Could not build the web interface'
    & mvn.cmd -ntp -q package -DskipTests
    Assert-Exit 'Could not build the server'

    if (!$databasePassword) {
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $databasePassword = [Convert]::ToBase64String($bytes)
        [IO.File]::WriteAllText($credentialPath, $databasePassword)
    }
    if (!(Test-Path -LiteralPath (Join-Path $clusterDir 'PG_VERSION'))) {
        & (Join-Path $pgBin 'initdb.exe') -D $clusterDir -U ac_local --encoding=UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$credentialPath"
        Assert-Exit 'Could not initialize the local database'
    }

    & $pgCtl status -D $clusterDir *> $null
    if ($LASTEXITCODE -eq 3) {
        & $pgCtl start -w -D $clusterDir -l (Join-Path $DataRoot 'postgres.log') -o "-h 127.0.0.1 -p $DbPort"
        Assert-Exit "PostgreSQL could not start. See $DataRoot\postgres.log"
        $startedDb = $true
    } else { Assert-Exit 'Could not read the local database status' }

    $originalPgPassword = $env:PGPASSWORD
    try {
        $env:PGPASSWORD = $databasePassword
        Assert-LocalPostgresCluster $pgBin $DbPort $clusterDir $Database
    } finally {
        $env:PGPASSWORD = $originalPgPassword
    }

    $env:AC_PORT = "$Port"
    $env:AC_DB_URL = "jdbc:postgresql://127.0.0.1:${DbPort}/$Database"
    $env:AC_DB_USER = 'ac_local'
    $env:AC_DB_PASSWORD = $databasePassword
    Write-Host ""
    Write-Host "Artificial Company 0.5  |  http://127.0.0.1:$Port"
    Write-Host 'When you see "Started ArtificialCompanyApplication", open the address above in your browser.'
    Write-Host 'Press Ctrl+C to stop.'
    & java.exe '-Dfile.encoding=UTF-8' -jar (Join-Path $projectRoot 'target\artificial-company-0.5.0.jar')
    Assert-Exit 'The server exited unexpectedly'
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    if ($startedDb) { & $pgCtl stop -w -D $clusterDir -m fast }
    if ($lock) { $lock.Dispose() }
}
