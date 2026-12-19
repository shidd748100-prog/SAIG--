@echo off
cd /d "%~dp0"
".venv\Scripts\python.exe" -B -X utf8 launcher.py
if errorlevel 1 pause
