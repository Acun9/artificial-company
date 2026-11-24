[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Backup', 'Restore')][string]$Action,
    [Parameter(Mandatory)][string]$Archive,
    [ValidatePattern('^[a-z][a-z0-9_]{0,62}$')][string]$Database = 'postgres',
    [ValidateRange(1024, 65535)][int]$DbPort = 55432,
    [string]$DataRoot = (Join-Path $env:LOCALAPPDATA 'ArtificialCompany\prototype-01')
)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'postgres-local.ps1')
$projectRoot = Split-Path $PSScriptRoot -Parent
$DataRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DataRoot)
$Archive = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Archive)
$credentialPath = Join-Path $DataRoot 'db-password'
$clusterPath = Join-Path $DataRoot 'postgres'
$staging = $null
$originalPassword = $env:PGPASSWORD

function Assert-OutsideDirectory([string]$root, [string]$message) {
    & node.exe (Join-Path $PSScriptRoot 'check-data-root.mjs') (Join-Path $root '.') $Archive
    if ($LASTEXITCODE -eq 2) { throw $message }
    if ($LASTEXITCODE -ne 0) { throw 'Could not verify the archive path.' }
}

try {
    Assert-OutsideDirectory $projectRoot 'Choose an archive path outside the project directory.'
    if ($Action -eq 'Backup') {
        if ([IO.File]::Exists($Archive) -or [IO.Directory]::Exists($Archive)) {
            throw 'Choose an unused archive filename.'
        }
        $directory = Split-Path -Parent $Archive
        if (![IO.Directory]::Exists($directory)) { throw 'Create the archive directory first.' }
    } else {
        if ($Database -in @('postgres', 'template0', 'template1')) { throw 'Restore requires a new database name.' }
        if (![IO.File]::Exists($Archive)) { throw 'Choose an existing archive file.' }
    }
    if (![IO.Directory]::Exists($DataRoot)) { throw 'Start the local office with the selected DataRoot first.' }
    Assert-OutsideDirectory $DataRoot 'Choose an archive path outside DataRoot.'
    $pgBin = $null
    if ($Action -eq 'Restore') {
        $pgBin = Resolve-PostgresBin
        & (Join-Path $pgBin 'pg_restore.exe') --list $Archive | Out-Null
        if ($LASTEXITCODE -ne 0) { throw 'Could not read the PostgreSQL archive.' }
    }
    if (![IO.File]::Exists($credentialPath)) { throw 'Start the local office with the selected DataRoot first.' }
    $databasePassword = [IO.File]::ReadAllText($credentialPath).Trim()
    if (!$databasePassword) { throw 'The local PostgreSQL password file is empty. Check the selected DataRoot.' }
    if (!$pgBin) { $pgBin = Resolve-PostgresBin }
    $connection = @('--no-password', '--host=127.0.0.1', "--port=$DbPort", '--username=ac_local')
    $env:PGPASSWORD = $databasePassword
    $probe = @('--dbname=postgres', '--no-psqlrc', '--no-align', '--tuples-only', '--set=ON_ERROR_STOP=1', '--command=SHOW data_directory')
    $serverPath = & (Join-Path $pgBin 'psql.exe') @connection @probe
    if ($LASTEXITCODE -ne 0 -or !$serverPath) { throw 'Start the local office on the selected database port first.' }
    if ([IO.Path]::GetFullPath($serverPath) -ine [IO.Path]::GetFullPath($clusterPath)) {
        throw 'The running PostgreSQL instance does not match DataRoot.'
    }

    if ($Action -eq 'Backup') {
        $staging = Join-Path $directory ('.office-backup-' + [guid]::NewGuid().ToString('N') + '.tmp')
        & (Join-Path $pgBin 'pg_dump.exe') @connection "--dbname=$Database" --format=custom "--file=$staging"
        if ($LASTEXITCODE -ne 0) { throw 'PostgreSQL could not write the backup.' }
        [IO.File]::Move($staging, $Archive)
        Write-Host "Backup saved to $Archive"
    } else {
        & (Join-Path $pgBin 'createdb.exe') @connection --maintenance-db=postgres --template=template0 $Database
        if ($LASTEXITCODE -ne 0) { throw 'Could not create the destination database. Choose an unused database name.' }
        $restore = @("--dbname=$Database", '--single-transaction', '--exit-on-error', '--no-owner', '--no-privileges', $Archive)
        & (Join-Path $pgBin 'pg_restore.exe') @connection @restore
        if ($LASTEXITCODE -ne 0) {
            throw "Restore failed and its changes were rolled back. The new database '$Database' still exists. Retry with a readable archive and an unused database name."
        }
        Write-Host "Backup restored into new database $Database"
    }
} catch {
    Write-Host $_.Exception.Message -ForegroundColor Red
    exit 1
} finally {
    if ($staging -and [IO.File]::Exists($staging)) { [IO.File]::Delete($staging) }
    $env:PGPASSWORD = $originalPassword
}
