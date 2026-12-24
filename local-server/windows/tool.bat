@echo off
rem Copied by the installer as BACKUP-NOW.bat, RESTORE-BACKUP.bat, RESET-ADMIN-PASSWORD.bat and STATUS.bat.
title NFL Pulse ERP - %~n0
net session >nul 2>&1
if errorlevel 1 (
  powershell.exe -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools.ps1" %~n0
echo.
pause
