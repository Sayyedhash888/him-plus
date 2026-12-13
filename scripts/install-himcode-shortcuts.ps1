# Creates Desktop and Start Menu shortcuts for the HIM+ IDE portable build.
#
# The executable is located relative to this script, so the checkout can live
# anywhere. Pass -Target explicitly to point at a build outside the repository.
param(
  [string]$Target = ''
)

$ErrorActionPreference = 'Stop'

if (-not $Target) {
  $repoRoot = Split-Path -Parent $PSScriptRoot
  $Target = Join-Path $repoRoot 'release\HIM+Code-win32-x64\HIM+Code.exe'
}

if (-not (Test-Path -LiteralPath $Target)) {
  throw "HIM+ IDE executable not found: $Target`nBuild or unpack the HIM+ IDE distribution first, or pass -Target."
}

$target = (Resolve-Path -LiteralPath $Target).Path
$shell = New-Object -ComObject WScript.Shell
$workingDirectory = Split-Path -Parent $target
$desktop = [Environment]::GetFolderPath('Desktop')
$programs = [Environment]::GetFolderPath('Programs')
foreach ($directory in @($desktop, $programs)) {
  $legacyShortcut = Join-Path $directory 'HIM+ Code.lnk'
  if (Test-Path -LiteralPath $legacyShortcut) {
    Remove-Item -LiteralPath $legacyShortcut -Force -ErrorAction SilentlyContinue
  }
  $shortcutPath = Join-Path $directory 'HIM+ IDE.lnk'
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $target
  $shortcut.WorkingDirectory = $workingDirectory
  $shortcut.IconLocation = "$target,0"
  $shortcut.Description = 'HIM+ IDE'
  $shortcut.Save()
  Write-Output "created $shortcutPath"
}
