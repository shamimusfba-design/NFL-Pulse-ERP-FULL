param([string]$Tool)
$ErrorActionPreference = 'Stop'
$erpRoot = $PSScriptRoot
$node = Join-Path $erpRoot 'runtime\node\node.exe'
$server = Join-Path $erpRoot 'server.mjs'

switch ($Tool) {
  'BACKUP-NOW' { & $node $server backup }
  'STATUS' { & $node $server status }
  'RESET-ADMIN-PASSWORD' { & $node $server reset-admin }
  'RESTORE-BACKUP' {
    Add-Type -AssemblyName System.Windows.Forms
    $dialog = New-Object System.Windows.Forms.OpenFileDialog
    $dialog.Title = 'Choose the backup to go back to'
    $dialog.InitialDirectory = Join-Path $erpRoot 'backups'
    $dialog.Filter = 'NFL ERP backup (*.dump)|*.dump'
    if ($dialog.ShowDialog() -ne 'OK') { Write-Host 'Nothing was changed.'; return }
    Write-Host "Everything entered after this backup will be replaced:`n  $($dialog.FileName)" -ForegroundColor Yellow
    Write-Host 'A backup of the present data is saved first.'
    if ((Read-Host 'Type YES to go back to it') -cne 'YES') { Write-Host 'Nothing was changed.'; return }
    # The server account can always read its own backup folder, but not a USB disk.
    $backups = Join-Path $erpRoot 'backups'
    $file = $dialog.FileName
    if ((Split-Path $file -Parent) -ne $backups) {
      $from = Split-Path $file -Parent
      Copy-Item $file $backups -Force
      $web = [IO.Path]::ChangeExtension($file, '.web.json')
      if (Test-Path $web) { Copy-Item $web $backups -Force }
      if (Test-Path (Join-Path $from 'uploads')) { Copy-Item (Join-Path $from 'uploads') $backups -Recurse -Force }
      $file = Join-Path $backups (Split-Path $file -Leaf)
    }
    & $node $server restore $file
  }
  default { throw "Unknown tool: $Tool" }
}
