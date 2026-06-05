@echo off
title MayuFace 智慧人臉辨識相簿整理工具 - 啟動器
chcp 65001 >nul

echo ==========================================================
echo       MayuFace 智慧人臉辨識相簿整理工具 啟動中...
echo ==========================================================
echo.

:: 1. 偵測 Python 環境
set PYTHON_CMD=python
where %PYTHON_CMD% >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo [提示] 找不到預設 python 指令，嘗試偵測常見路徑...
    if exist "C:\Users\%USERNAME%\miniconda3\python.exe" (
        set PYTHON_CMD="C:\Users\%USERNAME%\miniconda3\python.exe"
    ) else if exist "C:\Users\%USERNAME%\anaconda3\python.exe" (
        set PYTHON_CMD="C:\Users\%USERNAME%\anaconda3\python.exe"
    ) else (
        echo [ERROR] 系統找不到 Python 執行環境！
        echo 請安裝 Python 並將其加入系統 PATH 中，或使用 Conda 環境。
        pause
        exit /b 1
    )
)

:: 2. 檢查與安裝必要的依賴套件
echo 檢查套件依賴性...
%PYTHON_CMD% -c "import fastapi, uvicorn, deepface" >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo.
    echo ----------------------------------------------------------
    echo [提示] 偵測到缺少 FastAPI、Uvicorn 或 DeepFace 套件，正在進行安裝...
    echo (這可能需要幾分鐘的時間，請保持網路連線...)
    echo ----------------------------------------------------------
    %PYTHON_CMD% -m pip install fastapi uvicorn deepface tf-keras pandas pillow
    if %ERRORLEVEL% neq 0 (
        echo [ERROR] 安裝套件失敗！請手動執行: pip install fastapi uvicorn deepface tf-keras pandas pillow
        pause
        exit /b 1
    )
) else (
    echo 所有依賴套件均已就緒。
)

echo.
echo ==========================================================
echo   正在啟動本地 Web 伺服器...
echo   自動為您打開瀏覽器，如果沒有，請手動開啟瀏覽器輸入：
echo   http://127.0.0.1:5000
echo ==========================================================
echo.

:: 3. 非同步開啟網頁瀏覽器 (延遲2秒，等伺服器就緒)
start /b cmd /c "timeout /t 2 >nul && start http://127.0.0.1:5000"

:: 4. 啟動 FastAPI 伺服器 (阻塞主視窗)
cd /d "%~dp0"
%PYTHON_CMD% app.py

pause
