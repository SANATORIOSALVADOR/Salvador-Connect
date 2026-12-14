@echo off
setlocal
rem ============================================================================
rem  Sanatorio del Salvador - quitar el acceso por nombre (sanatorio.salvador.connect)
rem  Para las PCs donde se instalo el acceso por nombre: lo saca del archivo hosts
rem  y deja el acceso directo del escritorio entrando por la IP del sistema.
rem  Se puede ejecutar varias veces. Si la PC nunca lo tuvo, no cambia nada.
rem ============================================================================
set "NOMBRE=sanatorio.salvador.connect"
set "URL=http://172.20.1.134:8085/"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Pidiendo permisos de administrador...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

set "HOSTS=%SystemRoot%\System32\drivers\etc\hosts"
set "TMPH=%TEMP%\hosts.sanatorio.tmp"
echo.
echo  Quitando %NOMBRE% de esta PC...
attrib -r "%HOSTS%" >nul 2>&1
findstr /i /c:"%NOMBRE%" "%HOSTS%" >nul 2>&1
if %errorlevel% equ 0 (
  copy /y "%HOSTS%" "%HOSTS%.bak-sanatorio" >nul
  findstr /v /i /c:"%NOMBRE%" "%HOSTS%" > "%TMPH%"
  copy /y "%TMPH%" "%HOSTS%" >nul
  del "%TMPH%" >nul 2>&1
)
ipconfig /flushdns >nul

rem Acceso directo del escritorio: ahora entra por la IP.
> "%PUBLIC%\Desktop\Sanatorio del Salvador.url" (
  echo [InternetShortcut]
  echo URL=%URL%
)

echo.
echo  LISTO. El sistema se abre con: %URL%
echo  El acceso directo "Sanatorio del Salvador" del escritorio ya entra por esa direccion.
start "" "%URL%"
echo.
pause
