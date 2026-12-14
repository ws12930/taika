@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 江湖风云录 - 本地服务

set PY=
where python >nul 2>nul && set PY=python
if "%PY%"=="" (where py >nul 2>nul && set PY=py)

if "%PY%"=="" (
  echo 未找到 Python，请先安装 Python 或在命令行手动启动静态服务。
  pause
  exit /b 1
)

echo 正在启动《江湖风云录》，请稍候...
start "jianghu-server" /min cmd /c "%PY% -m http.server 4174"
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:4174/
echo.
echo 游戏已在浏览器打开。
echo 地址：http://127.0.0.1:4174/
echo 关闭那个最小化的服务窗口即可停止服务。
echo.
pause
