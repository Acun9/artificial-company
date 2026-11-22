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
