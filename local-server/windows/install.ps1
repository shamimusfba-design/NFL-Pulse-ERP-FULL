# Installs or updates the NFL Pulse ERP local server on Windows 10/11 or Windows Server (64-bit).
# Run it through INSTALL-NFL-ERP.bat. Data, uploaded files, settings and backups are never removed.
param(
  [string]$ErpRoot = 'C:\NFL-ERP',
  [string]$PgFolder = '',   # folder of a PostgreSQL 17 that is already on this PC (holds bin, lib, share); empty = download it
  [switch]$Unattended   # no window at the end and no question on a mistake (used by the automatic test)
)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # downloads are many times slower with the progress bar
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$NodeVersion = '22.24.0'
$PgVersions = '17.12-1', '17.11-1', '17.10-1', '17.9-1', '17.8-1', '17.7-1', '17.6-1'   # the first one that can be downloaded is used
$TaskName = 'NFL Pulse ERP'
$ServiceSid = 'S-1-5-20'   # NETWORK SERVICE: may run the ERP but has no rights over the rest of the PC

function Say([string]$text) { Write-Host "`n== $text" -ForegroundColor Cyan }
function Native([string]$what, [scriptblock]$block) {
  & $block
  if ($LASTEXITCODE -ne 0) { throw "$what failed (code $LASTEXITCODE)" }
}

# ---------- administrator rights ----------
$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Write-Host 'Windows will ask for permission. Choose Yes.'
  $list = "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -ErpRoot `"$ErpRoot`""
  if ($PgFolder) { $list += " -PgFolder `"$PgFolder`"" }
  $p = Start-Process powershell.exe -ArgumentList $list -Verb RunAs -PassThru -Wait
  exit $p.ExitCode
}

function Get-Download([string]$url, [string]$file, [string]$sha256) {
  for ($try = 1; $try -le 4; $try++) {
    try {
      Invoke-WebRequest -Uri $url -OutFile $file -UseBasicParsing
      $got = (Get-FileHash $file -Algorithm SHA256).Hash
      if ($sha256 -and $got -ne $sha256) { throw "The downloaded file is not the expected one ($got)" }
      return
    } catch {
      if ($try -eq 4) { throw "Download failed: $url`n$($_.Exception.Message)" }
      Write-Host "  Trying again: $($_.Exception.Message)"
      Start-Sleep -Seconds (5 * $try)
    }
  }
}

function Expand-Runtime([string]$name, [string]$version, [string]$url, [string]$sha256, [string]$inner) {
  $zip = Join-Path $ErpRoot "runtime\$name.zip"
  $temp = Join-Path $ErpRoot "runtime\$name-new"
  if (Test-Path $temp) { Remove-Item $temp -Recurse -Force }
  Get-Download $url $zip $sha256
  Expand-Archive $zip $temp -Force
  Set-Content (Join-Path $temp "$inner\nfl-version.txt") $version
  # Moved into place last, so a half unpacked folder is never used.
  Move-Item (Join-Path $temp $inner) (Join-Path $ErpRoot "runtime\$name")
  Remove-Item $temp -Recurse -Force
  Remove-Item $zip -Force
}
function Install-Postgres {
  $target = Join-Path $ErpRoot 'runtime\pgsql'
  if (Test-Path (Join-Path $target 'nfl-version.txt')) { return }
  if ($PgFolder) {
    Say "Copying PostgreSQL from $PgFolder"
    if (-not (Test-Path (Join-Path $PgFolder 'bin\pg_dump.exe'))) { throw "No PostgreSQL in $PgFolder" }
    $version = & (Join-Path $PgFolder 'bin\postgres.exe') --version
    if ($version -notmatch ' 17\.') { throw "PostgreSQL 17 is needed, this is: $version" }
    foreach ($d in 'bin', 'lib', 'share') {
      robocopy (Join-Path $PgFolder $d) (Join-Path $target $d) /E /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
      if ($LASTEXITCODE -ge 8) { throw "Copying PostgreSQL failed (code $LASTEXITCODE)" }
    }
    Set-Content (Join-Path $target 'nfl-version.txt') $version
    return
  }
  foreach ($version in $PgVersions) {
    $url = "https://get.enterprisedb.com/postgresql/postgresql-$version-windows-x64-binaries.zip"
    try { Invoke-WebRequest -Uri $url -Method Head -UseBasicParsing | Out-Null } catch { continue }
    Say "Downloading PostgreSQL $version"
    Expand-Runtime 'pgsql' $version $url '' 'pgsql'
    return
  }
  throw 'PostgreSQL could not be downloaded. Check the internet connection of this PC and try again.'
}

function Wait-Erp {
  $file = Join-Path $ErpRoot 'data\status.json'
  $shown = ''
  $deadline = (Get-Date).AddMinutes(25)
  while ((Get-Date) -lt $deadline) {
    Start-Sleep -Seconds 2
    $line = Get-Content (Join-Path $ErpRoot 'logs\server.log') -Tail 1 -Encoding UTF8 -ErrorAction SilentlyContinue
    if ($line -and $line -ne $shown) { $shown = $line; Write-Host "  $line" }
    $status = $null
    try { $status = Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json } catch { }
    if ($status -and $status.version -eq (Get-Content (Join-Path $ErpRoot 'current.txt') -Raw).Trim()) {
      if ($status.state -eq 'ready') { return $status }
      if ($status.state -eq 'failed') { throw "The ERP did not start: $($status.detail)" }
    }
  }
  throw 'The ERP did not become ready in 25 minutes.'
}
function Start-Erp {
  Remove-Item (Join-Path $ErpRoot 'data\status.json') -Force -ErrorAction SilentlyContinue
  Start-ScheduledTask -TaskName $TaskName
  Wait-Erp
}
function Stop-Erp {
  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $task) { return }
  if (Test-Path $server) { & $node $server stop }
  for ($i = 0; $i -lt 30 -and (Get-ScheduledTask -TaskName $TaskName).State -eq 'Running'; $i++) { Start-Sleep -Seconds 1 }
  Stop-ScheduledTask -TaskName $TaskName
}

$log = Join-Path $env:TEMP "nfl-erp-install-$(Get-Date -Format yyyyMMdd-HHmmss).log"
Start-Transcript $log | Out-Null
try {
  $source = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
  $node = Join-Path $ErpRoot 'runtime\node\node.exe'
  $server = Join-Path $ErpRoot 'server.mjs'
  $current = Join-Path $ErpRoot 'current.txt'
  $update = Test-Path $current
  Say $(if ($update) { 'Updating NFL Pulse ERP. The present version keeps running until the new one is ready.' } else { 'Installing NFL Pulse ERP. This takes about 10 to 20 minutes.' })

  # ---------- checks ----------
  if (-not [Environment]::Is64BitOperatingSystem) { throw 'A 64-bit Windows is needed.' }
  if ([Environment]::OSVersion.Version.Major -lt 10) { throw 'Windows 10, Windows 11 or Windows Server 2016 and later is needed.' }
  $free = (Get-PSDrive ($ErpRoot.Substring(0, 1))).Free / 1GB
  if ($free -lt 10) { throw ("Only {0:N1} GB is free on this disk. At least 10 GB is needed." -f $free) }
  if (-not $update) {
    foreach ($port in 3000, 4000, 5433) {
      $used = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($used) { throw "Port $port is already used by '$((Get-Process -Id $used.OwningProcess).ProcessName)'. Close the old ERP windows (START-NFL-PULSE) or that program and run this again." }
    }
  }

  # ---------- folders: only administrators and the server account may look inside ----------
  foreach ($d in '', 'data', 'logs', 'backups', 'versions', 'runtime') { New-Item -ItemType Directory -Force (Join-Path $ErpRoot $d) | Out-Null }
  Native 'Setting folder rights' { icacls $ErpRoot /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "*${ServiceSid}:(OI)(CI)RX" /Q | Out-Null }
  foreach ($d in 'data', 'logs', 'backups') { Native 'Setting folder rights' { icacls (Join-Path $ErpRoot $d) /grant "*${ServiceSid}:(OI)(CI)M" /Q | Out-Null } }

  # ---------- Node.js and PostgreSQL ----------
  $nodeZip = @('node', $NodeVersion, "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-x64.zip", '4263b6f719b291ceec663d4416100e745429f3981e76eb97d362409e635e3366', "node-v$NodeVersion-win-x64")
  $nodeMark = Join-Path $ErpRoot 'runtime\node\nfl-version.txt'
  $nodeOld = (Test-Path $nodeMark) -and (Get-Content $nodeMark -Raw).Trim() -ne $NodeVersion   # replaced after the server has stopped
  if (-not (Test-Path $nodeMark)) { Say "Downloading Node.js $NodeVersion"; Expand-Runtime @nodeZip }
  Install-Postgres
  if (-not (Test-Path "$env:SystemRoot\System32\vcruntime140_1.dll") -or -not (Test-Path "$env:SystemRoot\System32\msvcp140.dll")) {
    Say 'Installing the Microsoft Visual C++ runtime (needed by the database)'
    $vc = Join-Path $ErpRoot 'runtime\vc_redist.x64.exe'
    Get-Download 'https://aka.ms/vs/17/release/vc_redist.x64.exe' $vc ''
    if ((Get-AuthenticodeSignature $vc).Status -ne 'Valid') { throw 'The Microsoft runtime download is not signed.' }
    $p = Start-Process $vc -ArgumentList '/install /quiet /norestart' -Wait -PassThru
    if ($p.ExitCode -notin 0, 1638, 3010) { throw "The Microsoft runtime was not installed (code $($p.ExitCode))" }
  }

  # ---------- compile the new version beside the old one ----------
  $id = Get-Date -Format 'yyyyMMdd-HHmmss'
  $app = Join-Path $ErpRoot "versions\$id"
  Say 'Copying the program'
  robocopy $source $app /E /XD "$source\.git" node_modules .next dist uploads /XF .env .env.local /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "Copying failed (code $LASTEXITCODE)" }
  try {
    Native 'Compiling the ERP' { & $node (Join-Path $app 'local-server\server.mjs') build $app }
  } catch {
    Remove-Item $app -Recurse -Force -ErrorAction SilentlyContinue
    throw
  }

  # ---------- switch over ----------
  Say 'Starting the new version'
  $previous = if ($update) { (Get-Content $current -Raw).Trim() } else { $null }
  Stop-Erp
  if ($nodeOld) { Remove-Item (Join-Path $ErpRoot 'runtime\node') -Recurse -Force; Expand-Runtime @nodeZip }
  Copy-Item (Join-Path $app 'local-server\server.mjs') $server -Force
  Copy-Item (Join-Path $app 'local-server\windows\tools.ps1') $ErpRoot -Force
  foreach ($tool in 'BACKUP-NOW', 'RESTORE-BACKUP', 'RESET-ADMIN-PASSWORD', 'STATUS') { Copy-Item (Join-Path $app 'local-server\windows\tool.bat') (Join-Path $ErpRoot "$tool.bat") -Force }
  Set-Content $current $id -NoNewline -Encoding ASCII
  # Written here once: the server account may not create files in the main folder itself.
  $login = Join-Path $ErpRoot 'FIRST-LOGIN.txt'
  if (-not (Test-Path $login)) {
    Set-Content $login "NFL ERP - first passwords. Keep this file private.`r`n" -Encoding ASCII
    Native 'Setting file rights' { icacls $login /grant "*${ServiceSid}:M" /Q | Out-Null }
  }
  if (-not $update) {
    # A second disk, when there is one, gets a copy of every backup.
    $config = Join-Path $ErpRoot 'data\config.json'
    if (-not (Test-Path $config)) {
      $disk = Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' -and $_.FileSystem -eq 'NTFS' -and "$($_.DriveLetter)" -ne $ErpRoot.Substring(0, 1) -and $_.SizeRemaining -gt 20GB } | Sort-Object SizeRemaining -Descending | Select-Object -First 1
      if ($disk) {
        $extra = "$($disk.DriveLetter):\NFL-ERP-Backup"
        New-Item -ItemType Directory -Force $extra | Out-Null
        Native 'Setting folder rights' { icacls $extra /inheritance:r /grant '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' "*${ServiceSid}:(OI)(CI)M" /Q | Out-Null }
        [IO.File]::WriteAllText($config, (@{ extraBackupFolders = @($extra) } | ConvertTo-Json))
      }
    }
  }

  $action = New-ScheduledTaskAction -Execute $node -Argument "`"$server`" run" -WorkingDirectory (Join-Path $ErpRoot 'data')
  $settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -Priority 4
  $who = New-ScheduledTaskPrincipal -UserId 'NT AUTHORITY\NETWORK SERVICE' -LogonType ServiceAccount
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger (New-ScheduledTaskTrigger -AtStartup) -Settings $settings -Principal $who -Force | Out-Null

  # Other PCs and the TV on the factory network may open the screens; nothing from the internet.
  Get-NetFirewallRule -Name 'NFL-Pulse-ERP' -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  $webPort = 3000
  try { $saved = (Get-Content (Join-Path $ErpRoot 'data\config.json') -Raw | ConvertFrom-Json).webPort; if ($saved) { $webPort = $saved } } catch { }
  New-NetFirewallRule -Name 'NFL-Pulse-ERP' -DisplayName 'NFL Pulse ERP' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $webPort -Profile Any -RemoteAddress LocalSubnet, '10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16' | Out-Null
  # A sleeping server serves nobody.
  powercfg /change standby-timeout-ac 0
  powercfg /change hibernate-timeout-ac 0

  try {
    $status = Start-Erp
  } catch {
    $reason = $_.Exception.Message
    if ($previous -and (Test-Path (Join-Path $ErpRoot "versions\$previous"))) {
      Write-Host "`n$reason`nGoing back to the previous version." -ForegroundColor Yellow
      Stop-Erp
      Copy-Item (Join-Path $ErpRoot "versions\$previous\local-server\server.mjs") $server -Force
      Set-Content $current $previous -NoNewline -Encoding ASCII
      Start-Erp | Out-Null
      throw "The update was not installed. The previous version is running again. Reason: $reason"
    }
    throw
  }

  # The version before this one is kept; older ones go.
  Get-ChildItem (Join-Path $ErpRoot 'versions') -Directory | Where-Object { $_.Name -notin $id, $previous } | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }

  $desktop = [Environment]::GetFolderPath('CommonDesktopDirectory')
  Set-Content (Join-Path $desktop 'NFL ERP.url') "[InternetShortcut]`r`nURL=http://localhost:$webPort/" -Encoding ASCII

  Say 'NFL Pulse ERP is running'
  Write-Host 'On this computer: the "NFL ERP" icon on the desktop.'
  Write-Host 'On other PCs and the TV (same network), one of these addresses:' -ForegroundColor Green
  $status.addresses | ForEach-Object { Write-Host "   $_" -ForegroundColor Green }
  Write-Host "It starts by itself whenever this computer is switched on. Tools and backups: $ErpRoot"
  if (-not $Unattended) {
    if (-not $update) { Start-Process notepad.exe (Join-Path $ErpRoot 'FIRST-LOGIN.txt') }
    Start-Process "http://localhost:$webPort/"
    Read-Host "`nPress Enter to close"
  }
  $code = 0
} catch {
  Write-Host "`nERROR: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host "Details: $log and $ErpRoot\logs"
  if (-not $Unattended) { Read-Host 'Press Enter to close' }
  $code = 1
} finally {
  Stop-Transcript | Out-Null
}
exit $code
