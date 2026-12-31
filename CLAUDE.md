# CLAUDE.md — Simple Viewer 프로젝트 작업 규칙

## 프로젝트
- 개인용 문서·전자책·만화 리더 웹앱(PWA) "Simple Viewer"(이전 이름 Viewer). 상세 맥락은 `HANDOFF.md`를 먼저 읽을 것.
- 배포: 폴더 전체를 GitHub `novel-reader` 저장소에 올리고, GitHub Actions(`.github/workflows/pages.yml`)가 `app/`을 Pages로 배포.
- 책·읽기 기록 저장: 사용자 GitHub 비공개 저장소(`novels`), 브라우저에서 GitHub API 직접 호출.

## 사용자 응대 방식
- 한국어로 답할 것. 결론 먼저, 근거는 그다음. 서론·감상 없이 간결하게.
- 표는 마크다운 표, 셀 내용은 짧게.
- 확인이 필요하거나 선택할 갈림길이 있으면 작업 전에 한 번에 모아서 질문.
- 사용자가 주지 않은 수치는 만들지 말고 `[입력필요]` 표시. 사실과 가정(미검증)을 구분해 표기.
- 사용자는 개발자가 아님(회계 담당자). 적용 방법은 "어느 저장소에 어떤 파일을 덮어쓰기" 수준으로 구체적으로 안내.
- 반박·추가 질문에는 그 지점만 답하고, 이미 말한 유효한 내용은 반복하지 않음.

## 작업 원칙
- 수정 후 반드시 `tests/`의 자동 테스트로 검증하고, 결과(수치)를 보고할 것. 실기기에서만 확인 가능한 항목은 "미검증"으로 명시.
- 버전: 변경 시 `tools/bump-version.ps1`로 `app/version.js`를 올리고 `CHANGELOG.md`에 기록(서비스워커 캐시 이름은 버전에서 자동 생성).
- PowerShell 스크립트(`tools/*.ps1`)는 UTF-8 **BOM 포함**으로 저장(Windows PowerShell 5.1이 BOM 없으면 한글을 깨뜨림).
- 읽기 기록 파일 형식(`.novelreader/progress.json`)은 하위 호환 유지. 필드 삭제·의미 변경 금지, 추가만.
- localStorage 접두 `nr.`, IndexedDB `viewer`, 공유 캐시 `viewer-share` 이름은 기존 기기 데이터 보존을 위해 유지.
- 토큰·비밀값을 코드나 저장소에 넣지 말 것. 토큰은 사용자가 각 기기에서 입력(localStorage 저장).
- 다른 회사 앱의 이름·로고·화면 디자인을 그대로 본뜬 기능은 만들지 않음(이전에 요청받았으나 거절. 대안이던 탭 이름·아이콘 지정 기능은 v13.1에서 사용자 요청으로 삭제).
- 외부 라이브러리는 버전 고정: pdf.js 3.11.174, JSZip 3.10.1 (jsDelivr).
- 지원 제외 형식: HWP, MOBI/AZW, CBR, DJVU(라이선스·희소성).
