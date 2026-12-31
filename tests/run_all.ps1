# Windows용 전체 테스트 실행: powershell -ExecutionPolicy Bypass -File tests\run_all.ps1
Set-Location $PSScriptRoot
$env:PYTHONIOENCODING = 'utf-8'
foreach ($t in 'tv1','tv2','tv3','tv4') { "== $t"; python "$t.py" }
"== tv5"; python tv5.py 8799
foreach ($t in 'tv7','tv8','tv9b','tv10','tv13') { "== $t"; python "$t.py" }
