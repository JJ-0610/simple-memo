# Simple Memo icon PNGs from icons/icon-source.webp (green glyph on white)
# Usage: powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
# Extracts the green glyph (alpha from darkness) and redraws it in #004806.
# Transparent background; apple-touch and maskable get a full-bleed white square (phones round the corners).
Add-Type -AssemblyName PresentationCore, WindowsBase
$icons = Join-Path $PSScriptRoot '..\icons'
$src = (Resolve-Path (Join-Path $icons 'icon-source.webp')).Path
$bg = [System.Windows.Media.Colors]::White
$ink = @(0x00, 0x48, 0x06)   # R,G,B of the glyph
$dec = [System.Windows.Media.Imaging.BitmapDecoder]::Create([Uri]$src, 'None', 'OnLoad')
$bmp = New-Object System.Windows.Media.Imaging.FormatConvertedBitmap $dec.Frames[0], ([System.Windows.Media.PixelFormats]::Bgra32), $null, 0
$W = $bmp.PixelWidth; $H = $bmp.PixelHeight
$px = New-Object byte[] ($W * $H * 4); $bmp.CopyPixels($px, $W * 4, 0)
# glyph bounding box: dark green pixels only (gray shadow and stray light pixels are excluded)
$gx0 = $W; $gy0 = $H; $gx1 = 0; $gy1 = 0
for ($y = 0; $y -lt $H; $y += 1) { for ($x = 0; $x -lt $W; $x += 1) {
  $i = ($y * $W + $x) * 4
  if ($px[$i + 1] - $px[$i + 2] -gt 40 -and $px[$i + 2] -lt 60 -and $px[$i + 1] -lt 130) { if ($x -lt $gx0) { $gx0 = $x }; if ($x -gt $gx1) { $gx1 = $x }; if ($y -lt $gy0) { $gy0 = $y }; if ($y -gt $gy1) { $gy1 = $y } }
} }
$pad = 6; $gx0 -= $pad; $gy0 -= $pad; $gx1 += $pad; $gy1 += $pad
$gw = $gx1 - $gx0 + 1; $gh = $gy1 - $gy0 + 1
Write-Output "glyph $gx0,$gy0 ${gw}x$gh"
# glyph in ink color with alpha from darkness of the red channel (premultiplied BGRA)
$g = New-Object byte[] ($gw * $gh * 4)
for ($y = 0; $y -lt $gh; $y++) { for ($x = 0; $x -lt $gw; $x++) {
  $j = (($y + $gy0) * $W + ($x + $gx0)) * 4
  $r = ($px[$j + 2] * $px[$j + 3] + 255 * (255 - $px[$j + 3])) / 255   # red over white (source may have its own transparency)
  $a = [int][Math]::Max(0, [Math]::Min(255, (235 - $r) * 255 / 215))
  $o = ($y * $gw + $x) * 4
  $g[$o] = [byte]($ink[2] * $a / 255); $g[$o + 1] = [byte]($ink[1] * $a / 255); $g[$o + 2] = [byte]($ink[0] * $a / 255); $g[$o + 3] = $a
} }
$glyph = [System.Windows.Media.Imaging.BitmapSource]::Create($gw, $gh, 96, 96, [System.Windows.Media.PixelFormats]::Pbgra32, $null, $g, $gw * 4)

function New-Icon([int]$size, [double]$scale, [string]$file, [switch]$white) {
  $dv = New-Object System.Windows.Media.DrawingVisual
  [System.Windows.Media.RenderOptions]::SetBitmapScalingMode($dv, 'HighQuality')
  $dc = $dv.RenderOpen()
  if ($white) { $dc.DrawRectangle((New-Object System.Windows.Media.SolidColorBrush $bg), $null, (New-Object System.Windows.Rect 0, 0, $size, $size)) }
  $k = $size * $scale / [Math]::Max($gw, $gh); $w = $gw * $k; $h = $gh * $k
  $dc.DrawImage($glyph, (New-Object System.Windows.Rect (($size - $w) / 2), (($size - $h) / 2), $w, $h))
  $dc.Close()
  $rt = New-Object System.Windows.Media.Imaging.RenderTargetBitmap $size, $size, 96, 96, ([System.Windows.Media.PixelFormats]::Pbgra32)
  $rt.Render($dv)
  $enc = New-Object System.Windows.Media.Imaging.PngBitmapEncoder
  $enc.Frames.Add([System.Windows.Media.Imaging.BitmapFrame]::Create($rt))
  $fs = [System.IO.File]::Create((Join-Path $icons $file)); $enc.Save($fs); $fs.Close()
  Write-Output "$file ($size px)"
}
# transparent background, except where the OS would fill transparency with black
New-Icon 512 0.86 'icon-512.png'
New-Icon 192 0.86 'icon-192.png'
New-Icon 32 0.94 'favicon-32.png'
New-Icon 180 0.62 'apple-touch-icon.png' -white       # iOS home screen: transparent -> black
New-Icon 512 0.54 'icon-maskable-512.png' -white      # Android adaptive icon, glyph inside the 80% safe zone
