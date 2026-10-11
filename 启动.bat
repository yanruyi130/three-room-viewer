@echo off
chcp 65001 >nul
setlocal

REM ============================================================
REM  3D 房间展示页 —— 本地一键启动
REM  双击本文件即可：自动启动本地服务器并打开浏览器
REM  关闭这个黑色窗口 = 停止服务器
REM ============================================================

cd /d "%~dp0"

echo.
echo   ============================================
echo     3D 房间展示页 · 本地启动
echo   ============================================
echo.

REM ---- 检查 Node.js ----
where node >nul 2>nul
if errorlevel 1 (
  echo   [错误] 没有找到 Node.js，请先安装：
  echo          https://nodejs.org
  echo.
  pause
  exit /b 1
)

REM ---- 检查依赖是否已安装 ----
if not exist "node_modules" (
  echo   首次运行，正在安装依赖（大约需要 1-2 分钟）...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo   [错误] 依赖安装失败，请检查网络后重试。
    pause
    exit /b 1
  )
  echo.
)

REM ---- 选一个可用端口（默认 5390）----
set PORT=5390
echo   正在启动服务器，端口：%PORT%
echo.
echo   --------------------------------------------
echo     地址：http://127.0.0.1:%PORT%/
echo     关闭本窗口即可停止服务
echo   --------------------------------------------
echo.

REM ---- 延迟 3 秒后自动打开浏览器 ----
start "" /b cmd /c "timeout /t 3 /nobreak >nul & start http://127.0.0.1:%PORT%/"

REM ---- 前台运行开发服务器（关掉窗口即停止）----
call npm run dev -- --host 127.0.0.1 --port %PORT% --strictPort

echo.
echo   服务器已停止。
pause
