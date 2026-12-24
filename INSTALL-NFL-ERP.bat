@echo off
rem First install and every later update of the NFL Pulse ERP local server. Double-click it.
title NFL Pulse ERP - install or update
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0local-server\windows\install.ps1" %*
if errorlevel 1 (
  echo.
  echo The installation did not finish. Send a photo of this window.
  pause
  exit /b 1
)
