@echo off
setlocal
cd /d "%~dp0"

set "TINY_WAR_NODE=node"
where node >nul 2>nul
if errorlevel 1 set "TINY_WAR_NODE=C:\Program Files\WindowsApps\OpenAI.CodexPrimaryRuntime.v26-1123-915-0_26.1123.915.0_x64__3k8sg7r9htsxt\dependencies\node\bin\node.exe"
"%TINY_WAR_NODE%" --version >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable. Installe Node.js puis relance ce fichier.
  pause
  exit /b 1
)

"%TINY_WAR_NODE%" tiny-war.mjs
if errorlevel 1 pause
