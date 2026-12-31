# 버전 올리기: app/version.js 버전을 올리고, CHANGELOG.md의 "다음 버전" 내용을 새 버전 항목으로 옮김
# 사용 예)
#   powershell -ExecutionPolicy Bypass -File tools\bump-version.ps1 -Part patch -Note "PDF 넘김 오류 수정"
#   powershell -ExecutionPolicy Bypass -File tools\bump-version.ps1 -Part minor
# -Part: major(큰 변경) / minor(기능 추가) / patch(오류 수정, 기본값)
# -Note: 적으면 변경 이력에 한 줄 추가(이미 "다음 버전"에 적어 두었다면 생략)
param(
  [ValidateSet('major', 'minor', 'patch')][string]$Part = 'patch',
  [string]$Note = ''
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$verFile = Join-Path $root 'app\version.js'
$logFile = Join-Path $root 'CHANGELOG.md'
$utf8 = New-Object System.Text.UTF8Encoding $false

$js = [IO.File]::ReadAllText($verFile, $utf8)
if ($js -notmatch "APP_VERSION\s*=\s*'(\d+)\.(\d+)\.(\d+)'") { throw 'app/version.js에서 버전을 찾지 못했습니다.' }
$ma = [int]$Matches[1]; $mi = [int]$Matches[2]; $pa = [int]$Matches[3]
switch ($Part) { 'major' { $ma++; $mi = 0; $pa = 0 } 'minor' { $mi++; $pa = 0 } 'patch' { $pa++ } }
$new = "$ma.$mi.$pa"
$js = [regex]::Replace($js, "APP_VERSION\s*=\s*'[^']*'", "APP_VERSION = '$new'")
[IO.File]::WriteAllText($verFile, $js, $utf8)
# 같은 버전을 서비스워커(바뀌어야 기기가 새 버전을 받음)와 index.html(화면 표시)에도 적용
foreach ($f in 'app\sw.js', 'app\index.html') {
  $p = Join-Path $root $f
  $t = [IO.File]::ReadAllText($p, $utf8)
  $t = [regex]::Replace($t, "APP_VERSION\s*=\s*'\d+\.\d+\.\d+'", "APP_VERSION = '$new'")
  [IO.File]::WriteAllText($p, $t, $utf8)
}

$log = [IO.File]::ReadAllText($logFile, $utf8)
$head = '## [다음 버전]'
$i = $log.IndexOf($head)
if ($i -lt 0) { throw 'CHANGELOG.md에서 "## [다음 버전]" 제목을 찾지 못했습니다.' }
$after = $log.Substring($i + $head.Length)
$j = $after.IndexOf("`n## [")
$body = if ($j -ge 0) { $after.Substring(0, $j) } else { $after }
$rest = if ($j -ge 0) { $after.Substring($j) } else { '' }
# 안내 주석은 "다음 버전"에 남기고, 실제 내용만 새 버전으로 옮김
$comment = [regex]::Match($body, '<!--[\s\S]*?-->').Value
$content = [regex]::Replace($body, '<!--[\s\S]*?-->', '').Trim()
if ($Note) { $content = ($content + "`n- " + $Note).Trim() }
if (-not $content) { $content = '- (내용 없음)' }
$date = Get-Date -Format 'yyyy-MM-dd'
$log = $log.Substring(0, $i) + $head + "`n" + $comment + "`n`n## [$new] - $date`n" + $content + "`n" + $rest
[IO.File]::WriteAllText($logFile, $log, $utf8)

Write-Output "버전: $new"
Write-Output "다음 단계: 바뀐 파일(app 폴더, CHANGELOG.md)을 GitHub 저장소에 올리면 자동 배포되고 릴리스(v$new)가 만들어집니다."
