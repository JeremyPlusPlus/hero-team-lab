@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "gameKey=HKCU\Software\Swell Games LLC\IdleHeroTD"
set "destination=%~dp0IdleHeroTD.reg"
set /a copyNumber=1 >nul

:chooseFile
if not exist "%destination%" goto export
set /a copyNumber+=1 >nul
set "destination=%~dp0IdleHeroTD-%copyNumber%.reg"
goto chooseFile

:export
"%SystemRoot%\System32\reg.exe" export "%gameKey%" "%destination%" <nul
if errorlevel 1 goto failed
echo Saved your Idle Hero TD registry export to:
echo "%destination%"
pause
exit /b 0

:failed
echo Export failed. Check the Windows error above.
echo Run this as the Windows user who plays Idle Hero TD, from a folder you can write to.
pause
exit /b 1
