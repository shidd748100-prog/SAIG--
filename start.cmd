@echo off
chcp 65001 >nul
cd /d "%~dp0"
set "PY=python.exe"
if exist "%~dp0.venv\Scripts\python.exe" set "PY=%~dp0.venv\Scripts\python.exe"
if exist "%~dp0runtime\python.exe" set "PY=%~dp0runtime\python.exe"
if not exist "%PY%" set "PY=python.exe"
"%PY%" -B -X utf8 launcher.py %1
if errorlevel 1 pause

