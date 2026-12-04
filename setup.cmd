@echo off
rem Double-click to set up OmniRoute + OpenCode (free models) on Windows.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
pause
