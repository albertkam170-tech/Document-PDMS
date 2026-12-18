# Starts the portable local PostgreSQL used for development (Windows, no Docker).
# Runs it detached with its own hidden console, so closing a terminal does not stop it.
#   powershell -ExecutionPolicy Bypass -File scripts\db-start.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\db-start.ps1 -Stop
param([switch]$Stop)

$pg = Join-Path $env:LOCALAPPDATA 'Programs\postgresql-16.16'
$ctl = Join-Path $pg 'pgsql\bin\pg_ctl.exe'
$data = Join-Path $pg 'data'
$log = Join-Path $pg 'postgres.log'
if (-not (Test-Path $ctl)) { Write-Error "PostgreSQL not found in $pg"; exit 1 }

$listening = { [bool](Get-NetTCPConnection -LocalPort 5432 -State Listen -ErrorAction SilentlyContinue) }

if ($Stop) {
  & $ctl -D $data stop -m fast
  exit $LASTEXITCODE
}

if (& $listening) { 'PostgreSQL is already running on localhost:5432'; exit 0 }

Start-Process -FilePath $ctl -ArgumentList "-D `"$data`" -l `"$log`" -o `"-c listen_addresses=localhost`" start" -WindowStyle Hidden
for ($i = 0; $i -lt 30 -and -not (& $listening); $i++) { Start-Sleep -Milliseconds 500 }
if (& $listening) { 'PostgreSQL started on localhost:5432' } else { Write-Error "PostgreSQL did not start; see $log"; exit 1 }
