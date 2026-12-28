@echo off
setlocal DisableDelayedExpansion
rem Raid Ledger: copy game logs to an ordinary user folder for Chrome.
rem No admin rights, game changes, deletions, or network requests.
rem Optional arguments: source-folder destination-folder --once
set "source=C:\Program Files (x86)\Steam\steamapps\common\Escape from Tarkov\build\Logs"
set "destination=%USERPROFILE%\Raid Ledger Logs"
if not "%~1"=="" set "source=%~1"
if not "%~2"=="" set "destination=%~2"
for %%I in ("%source%") do set "source=%%~fI"
for %%I in ("%destination%") do set "destination=%%~fI"
if /I "%source%"=="%destination%" goto invalid
if not exist "%source%\" goto missing
if not exist "%destination%\" mkdir "%destination%"
if not exist "%destination%\" goto invalid
echo Raid Ledger log helper
echo Reads from: "%source%"
echo Copies to:  "%destination%"
echo.
echo In Ledger, choose the COPY folder printed above, then start syncing.
echo Leave this window open while playing. Close it to stop copying.
echo Copies application and notification logs only. Existing copies are kept.
echo.
:copy
robocopy "%source%" "%destination%" *application*.log *notifications*.log /S /XJ /XD "%destination%" /COPY:DT /DCOPY:T /R:0 /W:0 /NJH /NJS /NDL /NFL /NP
set "result=%ERRORLEVEL%"
if %result% GEQ 8 echo Some logs could not be copied. Check the source path and access permissions.
if /I "%~3"=="--once" exit /b %result%
timeout /t 8 /nobreak >nul
goto copy
:missing
echo The Tarkov Logs folder was not found:
echo "%source%"
echo Launch Tarkov once, or see the helper instructions in Ledger for other paths.
if /I not "%~3"=="--once" pause
exit /b 16
:invalid
echo The copy folder could not be created, or it is the same as the source.
if /I not "%~3"=="--once" pause
exit /b 16
