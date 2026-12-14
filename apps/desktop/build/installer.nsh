; Landed Desktop's NSIS additions (electron-builder `nsis.include`).
;
; An update installs over the running app. Landed starts its own processes from the install
; folder (the bundled Node for the API and the workers, Postgres): if any is still running, its
; files are locked, the old version is removed and the new one cannot be written, and Landed is
; gone. So before anything is touched, every process started from a Landed install folder
; (`...\Landed\resources\...`) is ended. Data in %APPDATA%\Landed is never touched.
!macro customInit
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-Process | Where-Object { $$_.Path -and ($$_.Path -like '*\Landed\resources\*') } | Stop-Process -Force -ErrorAction SilentlyContinue"`
  Pop $0
  Sleep 1500
!macroend
