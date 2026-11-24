function Resolve-PostgresBin {
    $found = Get-Command pg_ctl.exe -ErrorAction SilentlyContinue
    if ($found) { return (Split-Path $found.Source -Parent) }
    $installs = Get-ChildItem -Directory -Path "$env:ProgramFiles\PostgreSQL\*" -ErrorAction SilentlyContinue |
        Sort-Object { $_.Name -as [version] } -Descending
    foreach ($install in $installs) {
        $bin = Join-Path $install.FullName 'bin'
        if (Test-Path -LiteralPath (Join-Path $bin 'pg_ctl.exe')) { return $bin }
    }
    throw 'PostgreSQL could not be found. Add its bin directory to PATH.'
}

function Assert-LocalPostgresCluster([string]$pgBin, [int]$dbPort, [string]$clusterPath,
    [string]$database = 'postgres') {
    $probe = @('--host=127.0.0.1', "--port=$dbPort", '--username=ac_local', '--no-password',
        "--dbname=dbname=$database connect_timeout=5", '--no-psqlrc', '--no-align', '--tuples-only', '--set=ON_ERROR_STOP=1',
        '--command=SHOW data_directory')
    $serverPath = & (Join-Path $pgBin 'psql.exe') @probe
    if ($LASTEXITCODE -ne 0 -or !$serverPath) {
        throw "Could not connect to PostgreSQL database '$database' on port $dbPort. Check DataRoot, DbPort and Database."
    }
    if ([IO.Path]::GetFullPath($serverPath) -ine [IO.Path]::GetFullPath($clusterPath)) {
        throw 'The running PostgreSQL instance does not match DataRoot.'
    }
}
