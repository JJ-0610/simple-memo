# Simple Viewer 아이콘 PNG 생성 (app/icon.svg와 같은 모양)
# 사용: powershell -ExecutionPolicy Bypass -File tools\make-icons.ps1
# 휴대폰이 모서리를 알아서 둥글게 자르므로 PNG는 네모 꽉 찬 바탕으로 만듦
Add-Type -AssemblyName System.Drawing
$app = Join-Path $PSScriptRoot '..\app'
$green = [System.Drawing.ColorTranslator]::FromHtml('#004A00')
$white = [System.Drawing.ColorTranslator]::FromHtml('#F8F8F3')

function New-Icon([int]$size, [string]$file) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.PixelOffsetMode = 'HighQuality'
  $g.Clear($green)
  $k = $size / 512.0
  $P = { param($x, $y) New-Object System.Drawing.PointF ([float]($x * $k)), ([float]($y * $k)) }
  $wb = New-Object System.Drawing.SolidBrush $white
  $gb = New-Object System.Drawing.SolidBrush $green
  # 흰 세로선
  $g.FillRectangle($wb, [float](293.5 * $k), [float]0, [float]([Math]::Max(1, 4.5 * $k)), [float]$size)
  # 책갈피 리본
  $g.FillPolygon($wb, [System.Drawing.PointF[]]@((& $P 324.6 0), (& $P 425.6 0), (& $P 425.6 362.5), (& $P 375 409.5), (& $P 324.6 362.5)))
  # S: 둥근 끝 곡선
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddBezier((& $P 388.5 295), (& $P 383.7 291.8), (& $P 380.3 289.1), (& $P 375 289.1))
  $path.AddBezier((& $P 375 289.1), (& $P 367 289.1), (& $P 360.1 293.6), (& $P 360.1 302.1))
  $path.AddBezier((& $P 360.1 302.1), (& $P 360.1 310.6), (& $P 367 312.7), (& $P 375 315.4))
  $path.AddBezier((& $P 375 315.4), (& $P 383 318), (& $P 390.9 320.7), (& $P 390.9 329.4))
  $path.AddBezier((& $P 390.9 329.4), (& $P 390.9 336.6), (& $P 384.3 340.8), (& $P 375.5 340.8))
  $path.AddBezier((& $P 375.5 340.8), (& $P 367.8 340.8), (& $P 362.5 337.9), (& $P 359.1 333.4))
  $pen = New-Object System.Drawing.Pen $green, ([float](12.5 * $k))
  $pen.StartCap = 'Round'; $pen.EndCap = 'Round'; $pen.LineJoin = 'Round'
  $g.DrawPath($pen, $path)
  # v
  $g.FillPolygon($gb, [System.Drawing.PointF[]]@((& $P 337.3 343), (& $P 352.8 343), (& $P 375 366), (& $P 397.2 343), (& $P 412.9 343), (& $P 375 382)))
  $g.Dispose()
  $bmp.Save((Join-Path $app $file), [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  Write-Output "$file ($size px)"
}
New-Icon 512 'icon-512.png'
New-Icon 192 'icon-192.png'
New-Icon 180 'apple-touch-icon.png'
