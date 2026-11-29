@echo off
REM Creates the Expo app in .\mobile and copies the app code into it.
cd /d "%~dp0"
if exist mobile (
  echo The "mobile" folder already exists. Delete it first if you want to start over.
  exit /b 1
)
echo [1/4] Creating the Expo project (this takes a few minutes)...
call npx --yes create-expo-app@latest mobile --template default --yes
if errorlevel 1 goto :fail

echo [2/4] Removing the starter screens...
cd mobile
if exist app rmdir /s /q app
if exist components rmdir /s /q components
if exist hooks rmdir /s /q hooks
if exist constants rmdir /s /q constants
if exist app-example rmdir /s /q app-example

echo [3/4] Copying the university app code...
xcopy /e /i /y "..\mobile-overlay\*" "." >nul
if errorlevel 1 goto :fail

echo [4/4] Installing secure storage and writing settings...
call npx expo install expo-secure-store
if errorlevel 1 goto :fail
> .env echo EXPO_PUBLIC_API_URL=http://192.168.1.9:3000

echo.
echo Done. Start the app with:
echo     cd mobile
echo     npx expo start
exit /b 0

:fail
echo.
echo Setup failed. Scroll up for the first error message.
exit /b 1
