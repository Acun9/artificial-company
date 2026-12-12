# Run in a separate PowerShell process. Only generated fixture data is used.
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'postgres-local.ps1')
Set-Location -LiteralPath (Split-Path $PSScriptRoot -Parent)
$bin = Resolve-PostgresBin
# Resolve the runtime itself. A Windows PATH shim can launch a child JVM
# that would outlive the process handle used for cleanup.
$runtime = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME 'bin\java.exe' } else { 'java.exe' }
$tempRoot = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).ProviderPath
$folderName = 'ac-verify-' + [guid]::NewGuid().ToString('N')
$folder = (New-Item -ItemType Directory -Path (Join-Path $tempRoot $folderName)).FullName
$cluster = Join-Path $folder 'postgres'
$passwordFile = Join-Path $folder 'db-password'
$started = $false

function Get-TestPort {
    $listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
        return $listener.LocalEndpoint.Port
    } finally { $listener.Stop() }
}

function Assert-TestExit([string]$stage) {
    if ($LASTEXITCODE -ne 0) { throw "$stage failed (exit $LASTEXITCODE)" }
}

function Invoke-OfficeSuite([string]$database, [bool]$pilot) {
    $env:AC_PORT = [string](Get-TestPort)
    $env:AC_TEST_URL = "http://127.0.0.1:$env:AC_PORT"
    $env:AC_DB_URL = "jdbc:postgresql://127.0.0.1:${dbPort}/$database"
    $env:AC_TEST_DATABASE = $database
    $env:AC_ALLOW_LEGACY_REGISTRATION = 'true'
    $env:AC_TRIAL_WEEKLY_ROLES = $pilot.ToString().ToLowerInvariant()
    $env:AC_TRIAL_APPEAL_REVIEWER = "test_reviewer_$database"
    $env:AC_TEST_APPEAL_REVIEWER = $env:AC_TRIAL_APPEAL_REVIEWER
    $output = Join-Path $folder "app-$database.log"
    $errors = Join-Path $folder "app-$database.err"
    $server = Start-Process -FilePath $runtime -ArgumentList @('-Dfile.encoding=UTF-8', '-jar', 'target\artificial-company-0.5.1.jar') `
        -WindowStyle Hidden -PassThru -RedirectStandardOutput $output -RedirectStandardError $errors
    try {
        $deadline = (Get-Date).AddSeconds(60)
        while ($true) {
            if ($server.HasExited -or (Get-Date) -gt $deadline) { throw 'Test office failed to start' }
            try {
                $response = Invoke-WebRequest -UseBasicParsing -Uri "$env:AC_TEST_URL/" -TimeoutSec 2
                if ($response.StatusCode -eq 200) { break }
            } catch [System.Net.WebException] { }
            Start-Sleep -Milliseconds 300
        }
        if ($pilot) {
            & node.exe --test tests/pilot-rehearsal.mjs
        } else {
            & node.exe --test tests/acceptance.mjs tests/browser.mjs
        }
        Assert-TestExit "Office suite ($database)"
    } catch {
        Get-Content -LiteralPath $output,$errors -Tail 15
        throw
    } finally {
        if (!$server.HasExited) {
            & taskkill.exe /PID $server.Id /T /F | Out-Null
            if (!$server.WaitForExit(10000)) { throw 'Could not stop the test server' }
        }
        $server.Dispose()
    }
}

try {
    # Do not inherit live model, GitHub, trial or database settings from Start.cmd.
    Get-ChildItem Env:AC_* | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }
    $dbPort = Get-TestPort
    $env:AC_TEST_DB_PORT = [string]$dbPort
    $env:AC_TEST_PSQL = Join-Path $bin 'psql.exe'
    $env:AC_DB_USER = 'ac_local'
    $env:AC_DB_PASSWORD = [guid]::NewGuid().ToString('N')
    [IO.File]::WriteAllText($passwordFile, $env:AC_DB_PASSWORD)
    & (Join-Path $bin 'initdb.exe') -D $cluster -U ac_local --encoding=UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$passwordFile" | Out-Null
    Assert-TestExit 'Database initialization'
    & (Join-Path $bin 'pg_ctl.exe') start -w -D $cluster -l (Join-Path $folder 'postgres.log') -o "-h 127.0.0.1 -p $dbPort"
    Assert-TestExit 'Database startup'
    $started = $true
    $env:PGPASSWORD = $env:AC_DB_PASSWORD
    Assert-LocalPostgresCluster $bin $dbPort $cluster
    $env:AC_JOB_TEST_DB_URL = "jdbc:postgresql://127.0.0.1:${dbPort}/postgres"
    $env:AC_JOB_TEST_DB_USER = $env:AC_DB_USER
    $env:AC_JOB_TEST_DB_PASSWORD = $env:AC_DB_PASSWORD
    & npm.cmd run build
    Assert-TestExit 'Web build'
    & mvn.cmd -ntp package
    Assert-TestExit 'Java tests and packaging'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $jarPath = (Resolve-Path -LiteralPath 'target\artificial-company-0.5.1.jar').ProviderPath
    $jar = [IO.Compression.ZipFile]::OpenRead($jarPath)
    try {
        $packaged = $jar.Entries.FullName | Where-Object { $_ -match '^BOOT-INF/classes/static/assets/.*[^/]$' }
    } finally { $jar.Dispose() }
    $assets = (Resolve-Path -LiteralPath 'web\dist\assets').ProviderPath
    $expected = Get-ChildItem -LiteralPath $assets -File -Recurse | ForEach-Object {
        'BOOT-INF/classes/static/assets/' + $_.FullName.Substring($assets.Length + 1).Replace('\', '/')
    }
    if (!$expected -or !$packaged -or (Compare-Object $expected $packaged -CaseSensitive)) {
        throw 'Packaged assets do not match web/dist/assets.'
    }
    $jobs = [xml](Get-Content -Raw 'target/surefire-reports/TEST-tr.artificialcompany.ProjectAgentJobsTest.xml')
    if ([int]$jobs.testsuite.tests -lt 1 -or [int]$jobs.testsuite.skipped -gt 0) { throw 'PostgreSQL job tests did not run' }
    & npm.cmd test
    Assert-TestExit 'Layout, launcher and setup'
    Invoke-OfficeSuite 'postgres' $false
    & (Join-Path $bin 'createdb.exe') -h 127.0.0.1 -p $dbPort -U ac_local -w -T template0 pilot
    Assert-TestExit 'Pilot database'
    Invoke-OfficeSuite 'pilot' $true
} finally {
    if ($started) {
        & (Join-Path $bin 'pg_ctl.exe') stop -w -D $cluster -m fast
        Assert-TestExit 'Database shutdown'
    }
    $resolved = (Resolve-Path -LiteralPath $folder).ProviderPath
    if ($resolved -eq (Join-Path $tempRoot $folderName) -and !(Test-Path -LiteralPath (Join-Path $cluster 'postmaster.pid')) `
            -and !(Get-ChildItem -LiteralPath $resolved -Recurse -Attributes ReparsePoint)) {
        Remove-Item -LiteralPath $resolved -Recurse
    }
}
