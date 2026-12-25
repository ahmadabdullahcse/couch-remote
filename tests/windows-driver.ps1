# Windows driver test: the C# inside drivers/windows.ps1 must compile, and the driver must
# answer one JSON line per command. Uses only commands that don't press media keys.
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests/windows-driver.ps1
$ErrorActionPreference = 'Stop'
$driver = Join-Path $PSScriptRoot '..\drivers\windows.ps1'
$commands = @('status', 'unknown-command', 'volume 40', 'status')

$output = $commands | powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $driver 2>&1
$lines = @($output | ForEach-Object { "$_" } | Where-Object { $_.Trim() -ne '' })

$failed = 0
function Check($name, $ok, $detail) {
  if ($ok) { Write-Host "  PASS  $name  ($detail)" } else { Write-Host "  FAIL  $name  ($detail)"; $script:failed++ }
}

Check 'one answer per command' ($lines.Count -eq $commands.Count) "$($lines.Count) lines"
for ($i = 0; $i -lt $lines.Count; $i++) {
  try {
    $json = $lines[$i] | ConvertFrom-Json
    # CI machines may have no sound card: then the driver reports an error or a null volume,
    # but it must still answer in JSON.
    Check "'$($commands[$i])' answers JSON" $true $lines[$i]
    if ($null -ne $json.volume -and $commands[$i] -eq 'volume 40') {
      Check 'volume 40 applied' ($json.volume -eq 40) "volume=$($json.volume)"
    }
  } catch {
    Check "'$($commands[$i])' answers JSON" $false $lines[$i]
  }
}

if ($failed) { Write-Host "`n$failed check(s) failed. Raw output:"; $output | ForEach-Object { Write-Host "  $_" }; exit 1 }
Write-Host "`nWindows driver OK."
