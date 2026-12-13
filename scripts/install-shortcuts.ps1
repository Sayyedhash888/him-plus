$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root 'release\HIM+-win32-x64\HIM+.exe'
$icon = Join-Path $root 'release\HIM+-win32-x64\HIM+.ico'

if (-not (Test-Path -LiteralPath $target)) {
  throw "Packaged app not found at $target. Run npm run package:win first."
}

$programs = [Environment]::GetFolderPath('Programs')
$desktop = [Environment]::GetFolderPath('Desktop')
$shell = New-Object -ComObject WScript.Shell

foreach ($directory in @($programs, $desktop)) {
  $legacyShortcut = Join-Path $directory 'HIM+.lnk'
  if (Test-Path -LiteralPath $legacyShortcut) {
    Remove-Item -LiteralPath $legacyShortcut -Force -ErrorAction SilentlyContinue
  }
  $shortcutPath = Join-Path $directory 'HIM+ UDE.lnk'
  $shortcut = $shell.CreateShortcut($shortcutPath)
  $shortcut.TargetPath = $target
  $shortcut.WorkingDirectory = Split-Path -Parent $target
  $shortcut.IconLocation = "$icon,0"
  $shortcut.Description = 'HIM+ UDE - Unified Development Environment'
  $shortcut.Save()
  Write-Output "Shortcut: $shortcutPath"
}

Write-Output "Start Menu: $programs"
Write-Output "Desktop: $desktop"

# Use .NET Registry API so the literal `*` key for all files is never treated as a wildcard.
$contextMenus = @(
  @{ SubKey = 'Software\Classes\Directory\Background\shell\HIMPlus'; Arg = '%V' },
  @{ SubKey = 'Software\Classes\Directory\shell\HIMPlus'; Arg = '%1' },
  @{ SubKey = 'Software\Classes\*\shell\HIMPlus'; Arg = '%1' }
)

foreach ($entry in $contextMenus) {
  $key = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($entry.SubKey, $true)
  try {
    $key.SetValue('', 'Open with HIM+ UDE')
    if (Test-Path -LiteralPath $icon) {
      $key.SetValue('Icon', "`"$icon`"")
    }
    $cmdKey = $key.CreateSubKey('command', $true)
    try {
      $cmdKey.SetValue('', "`"$target`" `"$($entry.Arg)`"")
    } finally {
      $cmdKey.Close()
    }
  } finally {
    $key.Close()
  }
  Write-Output "Context menu: HKCU\$($entry.SubKey)"
}
