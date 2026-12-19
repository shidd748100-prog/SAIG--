@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0" || exit /b 1
set "PY=runtime\python.exe"
if exist "%PY%" goto verify
set "PY=.venv\Scripts\python.exe"
if exist "%PY%" goto checkvenv
where py >nul 2>nul
if errorlevel 1 goto systempython
py -3.12 -m venv .venv
if not errorlevel 1 goto install
:systempython
python -c "import sys; assert sys.version_info[:2]==(3,12)" >nul 2>nul
if errorlevel 1 goto missing
python -m venv .venv
if errorlevel 1 goto failed
goto install
:checkvenv
"%PY%" -B -X utf8 doctor.py
if not errorlevel 1 goto ready
:install
"%PY%" -m pip install --disable-pip-version-check -r requirements.txt
if errorlevel 1 goto failed
:verify
"%PY%" -B -X utf8 doctor.py
if errorlevel 1 goto failed
:ready
"%PY%" -B -X utf8 launcher.py
if errorlevel 1 goto failed
exit /b 0
:missing
echo 请先安装 Python 3.12 x64，或直接使用完整 Windows 便携包。
:failed
echo 启动失败，请检查上方提示、网络和当前文件夹写入权限。
pause
exit /b 1
