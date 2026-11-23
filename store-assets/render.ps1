# Renders the Chrome Web Store images from store-assets\src\*.html with headless Chrome.
# Usage:  powershell -ExecutionPolicy Bypass -File store-assets\render.ps1 [name-without-extension ...]
param([string[]]$Only)

$ErrorActionPreference = 'Stop'
$chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$src = Join-Path $root 'src'
$out = Join-Path $root 'output'
$profile = Join-Path $env:TEMP 'arena-plus-store-render'
New-Item -ItemType Directory -Force $out | Out-Null

# name = width,height[,scale]  (Chrome Web Store sizes; popup-shot is an input for 03-columns)
$sizes = [ordered]@{
  'popup-shot'       = '320,700,2'
  '01-hero'          = '1280,800'
  '02-bang-for-buck' = '1280,800'
  '03-columns'       = '1280,800'
  '04-notifications' = '1280,800'
  '05-every-board'   = '1280,800'
  'promo-small'      = '440,280'
  'promo-marquee'    = '1400,560'
  'kofi-cover'       = '1500,500'
}

foreach ($name in $sizes.Keys) {
  if ($Only -and ($Only -notcontains $name)) { continue }
  $html = Join-Path $src "$name.html"
  if (-not (Test-Path $html)) { Write-Warning "missing $html"; continue }
  $parts = $sizes[$name] -split ','
  $scale = if ($parts.Count -gt 2) { $parts[2] } else { '1' }
  # Intermediate renders go next to the captures, final images to output\
  $png = if ($name -eq 'popup-shot') { Join-Path $root "captures\$name.png" } else { Join-Path $out "$name.png" }
  $url = 'file:///' + ($html -replace '\\', '/' -replace ' ', '%20')
  $args = @('--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    "--user-data-dir=`"$profile`"", "--window-size=$($parts[0]),$($parts[1])", "--force-device-scale-factor=$scale",
    '--virtual-time-budget=8000', '--allow-file-access-from-files', "--screenshot=`"$png`"", "`"$url`"")
  # Chrome logs harmless warnings to stderr; keep them out of the console
  Start-Process -FilePath $chrome -ArgumentList $args -Wait -NoNewWindow -RedirectStandardError (Join-Path $env:TEMP 'arena-plus-render.log')
  Write-Output ("{0} -> {1}" -f $name, $png)
}
