# 자동 테스트

가짜 GitHub(API·Git 데이터 API 포함)를 Playwright로 가로채서 앱을 실제 브라우저(Chromium)로 조작·검증한다.

## 준비
```
pip install playwright pillow reportlab
python -m playwright install chromium
mkdir -p libs && cd libs
npm pack pdfjs-dist@3.11.174 jszip@3.10.1
for f in *.tgz; do tar xzf $f; mv package ${f%.tgz}; done
cd ..
```
- 라이브러리 위치를 바꾸려면 환경변수 `VIEWER_LIBS`, 앱 위치는 `VIEWER_APP`(기본 `../app`), 결과물은 `VIEWER_OUT`(기본 `./out`).

## 실행 순서(앞 테스트가 만든 저장소 상태를 다음 테스트가 사용)
| 파일 | 검증 내용 |
|---|---|
| tv1.py | 업로드(TXT·EPUB·PDF·미지원 제외), 새 폴더, 파일·폴더 이름 변경·삭제 → `out/repo.pkl` 생성 |
| tv2.py | TXT 목차·검색·북마크·하이라이트·메모·위아래 탭·자동 다크모드·2쪽 보기 줄 잘림·두 기기 동기화 → `out/repo2.pkl` |
| tv3.py | EPUB(목차·삽화·쪽 넘김), PDF 원본·글자 모드 전환, 검색, 북마크, 2쪽 PDF |
| tv4.py | 안드로이드 공유하기(서비스워커), `#upload` 주소, 위아래 탭, PDF 2쪽 |
| tv5.py `<포트>` | EPUB 삽화 많은 책의 기기 간 위치 일치 |
| tv7.py | 설정창 끌어 닫기, 새로고침 후 읽던 책 복귀, 글자 굵기 동기화 |
| tv8.py | 쪽마다 왼쪽 시작 위치 동일(밀림 없음), 톱니 아이콘, 상태바 색 태그 |
| tv9b.py | 쪽 하단 빈칸(마지막 쪽 제외 1줄 미만) |
| tv10.py | 6,000문단 책 700쪽 연속 넘김 연속성 |
| tv13.py | 새 형식(DOCX·ODT·FB2·RTF·MD·HTML·CBZ·이미지), 만화 한 쪽·양면·웹툰·위치 복귀, 서식 정리, 설정 2열·RGB·테마4·적용 범위 맨 위·글자 간격/굵기 숫자·전자잉크 모드·휴식 알림(아무 입력으로 닫기)·북마크 내보내기 형식, 볼륨·PageUp 키 (PASS/FAIL 출력) |

tv11.py·tv12.py는 v13.1에서 삭제된 기능(화면 스타일·본문 폭·탭 이름/아이콘)용이라 run_all에서 뺌(참고용 보관).

Windows: `powershell -ExecutionPolicy Bypass -File tests\run_all.ps1` (라이브러리는 `npm pack` 대신 registry.npmjs.org의 tgz를 받아 `tar -xzf`로 `libs/pdfjs-dist-3.11.174`, `libs/jszip-3.10.1`에 풀어도 됨)

판정 기준: 각 테스트 출력의 `errors []`, 줄 잘림 수 `0`, 기대 위치 일치.
(tv3의 404 두 건은 내 글꼴 폴더가 없을 때의 정상 응답)
