@echo off
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d=(Get-Date).DayOfWeek; if($d -ne 'Saturday' -and $d -ne 'Sunday'){ Set-Location '%~dp0'; pnpm run log-timesheet }"