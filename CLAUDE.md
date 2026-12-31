# Simple Memo — Claude Code 인수인계

claude.ai 채팅(2026-12-11)에서 v1을 만들었고, 이 문서를 기준으로 Claude Code에서 이어서 작업한다.

## 작업 규칙 (사용자 선호)
- 응답은 한국어로, 결론부터 간결하게. 서론·쿠션어는 쓰지 않는다.
- 진행 중 사용자가 골라야 할 갈림길이 있으면 질문을 한 번에 모아서 먼저 묻는다.
- 수정을 설명할 때는 변경점만 보여준다.
- 사용자는 회계 담당자다(개발 전문가 아님). git과 배포 절차는 단계별로 안내한다.

## 제품 목표
- 앱을 열자마자 메모할 수 있어야 한다(카카오톡 '나에게 쓰기' 방식). 단순함이 최우선 가치다.
- 하단 입력창에 커서가 놓인 채로 시작한다. 새 메모 버튼을 누를 필요가 없다.
- 메모는 아래에서 위로 쌓인다(최신이 맨 아래).
- PC(900px 이상) 화면은 왼쪽 1/4이 목록(제목+미리보기), 오른쪽이 바로 쓰는 입력창이다. 입력창 폭은 좁게/넓게/전체 중 설정한다.
- 배포는 GitHub Pages(PWA)로 한다. 동기화는 사용자의 비공개 GitHub 저장소로 한다.
- 용도: 개인 메모 + 병간호 기록 공유 그룹(간병인 여러 명).

## 구조
빌드·프레임워크·npm 의존성 없이 순수 HTML/JS로 만들었다. 이 방식을 유지한다.

| 파일 | 역할 |
|---|---|
| `index.html` | 마크업 + 전체 CSS(라이트/다크, 모바일/데스크톱 미디어쿼리), CSP meta |
| `boot.js` | 테마 색을 첫 화면 전에 적용(`smTheme`) |
| `app.js` | 앱 전체 로직(약 1,170줄, 아래 섹션 순서) |
| `sw.js` | 오프라인 캐시(캐시 우선, 버전 단위 교체). **배포 시 `VERSION`과 app.js `APP_VERSION`을 같이 올리고 `CHANGELOG.md`에 기록할 것(앱 안에는 변경 내역 표시 안 함).** 안 올리면 사용자에게 새 파일이 전달되지 않는다 |
| `manifest.webmanifest` | PWA 설치, 앱 바로가기(새 메모/음성), share_target(GET) |
| `icons/` | 192/512/maskable/apple-touch/favicon PNG. 원본 `icon-source.webp` |
| `tools/make-icons.ps1` | 원본에서 초록 그림만 추출해 투명 배경 + `#004806` 그림 PNG 생성(아이폰·maskable만 흰 바탕) (Windows PowerShell, WPF) |
| `CHANGELOG.md` | 버전별 변경 내역 (개발용, 앱에 표시 안 함) |
| `README.md` | 사용자용 배포·설정 안내 |

`app.js` 섹션 순서: base64 → IndexedDB(`DB`) → 암호화(`Secrets`) → 설정(`DEF`, `S`) → 정화·텍스트(`sanitize`, `textOf`, `tagsOf`) → 메모 모델(`newMemo`, `ingest`, `mergeLists`, `mergeBody`, `upsert`, `tombstone`) → 필터·정렬 → 렌더링 → 공용 UI(`sheet`, `toast`) → 작성기(편집·이미지·OCR·음성·서식툴바·프리셋) → 선택·병합 → AI 요약 → GitHub 동기화 → 가져오기/내보내기 → 설정 화면 → 이벤트 바인딩 → `selfTest` → `init`

## 데이터
- **로컬 저장:** IndexedDB `simplememo`
  - `memos` 저장소(keyPath `id`)
  - `kv` 저장소: `settings`, `syncState`, `kek`
- **메모 객체:** `{id, groupId, body(정화된 HTML), createdAt, updatedAt, author, images[dataURL], eventDate('YYYY-MM-DD'|null), deleted, tags[], extraTags?, cats[], pinned(고정 시각|0), trashedAt(휴지통 시각|0)}`
  - 제목 = 본문 첫 줄(별도 필드 없음)
  - 태그 = 본문의 `#단어` + 공유 그룹 작성자 태그 + `extraTags`(병합·가져오기 시 보존)
  - 삭제 = 휴지통(`trashedAt`), 30일 뒤 `purgeTrash`가 tombstone(`deleted:true`, 본문 비움)으로 바꾼다. tombstone은 동기화를 위해 영구 보관한다.
  - 카테고리: `S.cats=[{id,name}]`(meta.json으로 동기화), 메모의 `cats`는 id 배열(여러 개). `S.viewCat`(기기별)로 보기 필터.
- **본문 HTML 화이트리스트:** `P DIV BR B STRONG I EM U MARK H3 SPAN TIME UL OL LI`
  - 클래스는 `big seg segp chk on`만 허용하고, 그 외 속성은 전부 제거한다.
  - 외부 입력(동기화, 가져오기, 붙여넣기)은 반드시 `ingest`/`sanitize`를 거친다.
  - 붙여넣기는 일반 텍스트만 받는다.
- **설정 `S`:** `DEF`와 deepMerge해 로드한다. 새 설정은 `DEF`에 기본값만 추가하면 기존 사용자에게도 적용된다.

## 동기화 (GitHub Contents API, 클라이언트 직접 호출)
- **토큰:** 사용자 PAT(fine-grained, Contents RW)를 `Secrets`에 암호화해 저장한다.
- **파일 구성:** `simplememo/meta.json`(그룹·프리셋·카테고리, `metaUpdatedAt` 기준 전체 LWW), `simplememo/<groupId>.json`(메모 배열)
- **충돌 처리:** 메모 단위로 `updatedAt`이 큰 쪽을 택한다(LWW, `mergeLists`).
  - PUT이 409/422를 받으면 다시 읽고 병합해 최대 3회 재시도한다(`syncFile`).
- **ETag:** `If-None-Match`를 보내 변경이 없으면 304로 다운로드를 생략한다.
  - 1MB를 넘는 파일은 git blobs API로 읽는다.
- **`SS`(syncState):** `{[groupId|_meta]: {at, sha, etag}, _last, _err}`. 대기 건수 = `updatedAt > SS[groupId].at`
- **동기화 시점(v2.1부터 설정 없음):** 입력 멈춘 뒤 5초(계속 쓰면 60초마다) · 앱 열 때 · 숨김/닫기(pagehide) · 다시 보임/창 포커스(10초 이내 중복 생략, `syncSoon`) · 온라인 복귀 · 보는 동안 1분 폴링 · 수동. 전체 on/off만 있다. GitHub API는 무료(시간당 5,000회, 304는 한도 제외).
- **공유 그룹:** 그룹별 `repo`를 따로 지정하고 간병인을 그 저장소 collaborator로 초대한다.
  - 초대코드 형식: `SM1.` + base64(JSON `{id,name,repo}`)
- 개인 그룹 id는 모든 기기에서 고정값 `'me'`다(기기 간 동기화 전제).

## AI 요약 (BYOK) — 사용자 지침 준수 사항
- 키는 외부 서버나 DB로 보내지 않는다.
- 저장 방식:
  - 암호문은 localStorage `sm.secret.<claude|gemini|github>`에 둔다.
  - 복호화 키는 추출 불가(non-extractable) AES-GCM CryptoKey로 IndexedDB `kek`에 둔다.
  - '키 삭제'를 누르면 즉시 제거하고, 남은 비밀값이 없으면 kek도 지운다.
- 호출: 브라우저에서 제공자 API로 직접 SSE 스트리밍한다.
  - Claude: `anthropic-dangerous-direct-browser-access: true` 헤더를 붙인다.
  - Gemini: `streamGenerateContent?alt=sse`, thought 파트는 걸러낸다.
- 기본 모델: `claude-sonnet-5-5`, `gemini-flash-latest`
  - '연결 테스트'가 models API로 실제 사용 가능 목록을 불러와 datalist를 채운다.
- UI 흐름:
  - 키 입력은 password 마스킹, 옆에 키 발급 링크와 '연결 테스트' 버튼
  - 목록에서 기간 필터를 걸거나 다중 선택 → [AI로 취합 요약하기] 액션바
  - 프롬프트는 메모를 `[작성일]/[제목]/[본문]` 형식으로 시간순 병합해 구성
  - 결과는 스트리밍으로 표시하고 [새 메모로 저장]·[클립보드 복사] 제공
- 오류 안내: 키 없음, 401/403, 429, 404(모델), 529/503, 네트워크 오류
- 추가로 넣은 것: 요약 방식 선택(일반 / 간병·건강 리포트 / 할 일 추출 / 직접 입력)

## 요구사항 23개 구현 상태
| # | 항목 | 상태 |
|---|---|---|
| 1 | 진입 즉시 하단 입력창 포커스 | 완료 (iOS는 키보드 자동 표시 불가 — OS 제약) |
| 2 | PC 좌 1/4 목록 + 우 입력, 폭 좁게/넓게/전체 | 완료 |
| 3 | 음성 메모, 시작 모드 설정 | 완료 (Web Speech API, ko-KR, 첫 권한 허용 필요) |
| 4 | 아래→위 쌓임 | 완료 (정렬 방향 asc = 최신이 아래) |
| 5·10 | 타임스탬프 연/월/일/시/분 표시 항목 선택, 24h/12h, 0 채움 | 완료 (`fmtTs`) |
| 6 | 정렬: 작성시간/최근 수정/일정일/제목 + 방향 | 완료 |
| 7 | 빠른 실행 | 대체안: iOS 단축어 URL(`?voice=1`, `?add=`), 안드로이드 바로가기·공유 대상 (웹앱은 위젯 불가) |
| 8 | 리스트/카드, 길게 눌러 다중선택 → 병합(시간순, 작성시간 앞에 표시) | 완료 |
| 9 | 병합 시 시간 왼쪽 열 정렬 옵션 | 완료 (`.seg` grid) |
| 11·12 | 크로스플랫폼 동기화, 오프라인·로컬 저장 | 완료 (GitHub) |
| 13 | 마지막 동기화 이후 변경 확인, 동기화 시점 설정, 전체 on/off | 완료 (동기화 시트: 변경 건수·마지막 변경시각·원격 변경 확인) |
| 14 | #태그 검색 | 완료 |
| 15 | 달력 탭 | 완료 (작성일 + 메모별 '일정일' 표시) |
| 16 | 체크리스트·프리셋 퀵버튼(사용자 정의) | 완료 (완료체크/선택/숫자/체크리스트 4종) |
| 17 | 그룹, 공유 그룹 작성자 표시 | 완료 |
| 18 | 작성자 자동 태그 | 완료 |
| 19 | 선택 후 우클릭/길게 눌러 형광펜·크게·제목 | 완료 (+굵게, 지우기, 다른 메모로 이동/복사/새 메모 분리) |
| 20 | 서식 묶음(글꼴·크기·줄간격·자간·좌우/상하 여백) | 완료 / 화자 음성 식별은 대체안(작성자 태그) |
| 21 | 사진 + OCR | 완료 (Tesseract.js 5.1.1 CDN, kor+eng, 첫 사용 시 온라인 필요) |
| 22 | 타 메모앱 연동 | 대체안: 가져오기(Simple Memo/Simplenote/Google Keep JSON, TXT/MD), 내보내기(JSON/MD/Simplenote), 메모 공유(Web Share) |
| 23 | AI 요약 BYOK | 완료 |

## v2 (2026-12-30) 변경 요약
- 디자인: `디자인컨셉.md` 규칙 적용(흰 배경, 강조색 `#004806`, 1px 선, 그림자 없음, 1.5px 선형 SVG 아이콘 스프라이트 `#i-*`). 다크모드 제거. PC 목록 폭 1/5.
- 상단: 왼쪽 ☰(달력·여러 개 선택·AI 요약·지금 동기화·업데이트·설정, 동기화/업데이트 상태 점), 가운데 메모방 드롭다운(공유방은 "메모방 · 사용자이름"), 오른쪽 🔍(전체 메모방 검색). 헤더 높이 고정.
- 입력창: 왼쪽 +(새 메모·전체화면·체크리스트·태그·일정일·퀵슬롯), 오른쪽 사진·음성. 전송 버튼 없음.
- 작성 흐름: 입력하면 600ms 뒤 메모 자동 생성/저장(`flushEdit`). 완료 = 모바일에서 입력창 벗어남(blur), PC Ctrl+Enter/Esc, + 메뉴 '새 메모'. 방금 만든 빈 메모는 완료 시 삭제.
- 동기화 기본값 `onchange`(실시간): 입력 멈춘 뒤 5초, 계속 쓰면 20초마다, 1분마다 원격 받기.
- 메모방에서 내 메모는 오른쪽(연녹색), 다른 사람 메모는 왼쪽(회색)+이름.
- 수정 이력: IndexedDB v2 `revs` 저장소(이 기기만, 메모당 50개). 편집 시작 직전·10분마다·동기화로 덮어쓰기 직전 보관.
- 앱 업데이트: 새 SW는 대기 → 자동(메모 안 쓸 때) 또는 설정/메뉴에서 수동 적용(`SKIP_WAITING`).
- 웹앱 설치: `beforeinstallprompt`를 app.js 최상단에서 보관, 설정 › 앱 설치에서 플랫폼별 분기(iOS 안내 시트, 기타 안내).
- iOS 확대 방지: 모든 입력칸 16px 이상(레이아웃 커졌다 작아지는 현상 원인 추정).
- `textOf` 버그 수정: "제목<div>본문</div>"에서 줄바꿈이 사라져 제목·본문이 붙던 문제.

## v2.1 (2026-12-31) 변경 요약
- 새 아이콘(사용자 제공 이미지 → `tools/make-icons.ps1`).
- 목록: 대화 말풍선·카드 제거 → 꽉 찬 행(`.mrow`, 제목 60%·시간 40% / 내용 2줄, 모든 행 같은 높이 `--row-h`), 날짜 구분. 상단 고정 메모는 목록 위 `#pinBox`(최대 2행).
- 포스트 모드(`S.layout='post'`, `S.postGrid` 1x2~3x3): 누르면 선택, 길게 누르기/PC 더블클릭 = 열기. PC에서는 목록 폭 1/2.
- 카테고리(여러 개), 휴지통(30일), 상단 고정. 상단 드롭다운 = 메모방 + 카테고리 + 휴지통.
- 모바일: 메모를 열어도 전체화면 아님. 입력 박스 안에 +·카메라·마이크, 최대 25vh. 키보드 표시 중(`html.kbd`) 하단 안전영역 여백 제거. 문서 스크롤 고정(`body{position:fixed}`, visualViewport scroll/resize 시 `scrollTo(0,0)`).
- 달력 칸 고정 42px(날짜·개수·일정 점만). 글꼴: 제목 크기(`fmt.tsize`)·본문 크기 분리. 설정 화면은 Simple Viewer 구성(굵은 항목명+설명, 같은 폭 선택 버튼, −/+).
- 음성: 인식기 객체 재사용(앱이 켜져 있는 동안 권한 재요청 방지).

## v2.2 (2026-12-31) 변경 요약 — 상세는 CHANGELOG.md
- 모바일 흐름: 시작 = 전체화면 새 메모(`startScreen`, `S.startMode` text/list/voice, 5분 이상 숨김 후 복귀 시 다시), ✓ `#btnList`·← `#btnDone` = `goList`, 목록에서 메모 열면 전체화면. 전체화면 높이는 `--app-h`(키보드 위까지).
- 행 높이: `--row-pad`(S.rowSize s/m/l = 5/8/12px) · `--row-lines`(S.rowLines 0~2) → `--row-h`. 날짜 구분 제거.
- 고정 메모 순서: `bindPinDrag` → `reorderPins` → `applyPinOrder`(pinned = base − i). PC 분할바 `bindSplitter` → `S.listW`/`S.postW`(%, 15~40, 기기별) → `--list-w`.
- 달력: `.mdot`(메모) + `.n`(개수), `.evdot`(일정, 테두리 점).
- OCR: `prepOCR`(확대·흑백·명암) + `tessWorker` 재사용, `S.ocr='ai'`면 `aiOCR`(streamAI에 image 인자).
- 글꼴: `GFONTS` 3종(Google Fonts, CSP style-src/font-src 추가, SW가 캐시), 내 글꼴 `u:<파일명>` — IndexedDB kv `font:<이름>`에 보관, 동기화 시 `simplememo/fonts/<이름>` 업로드·다운로드(blobs API), 목록 `S.userFonts`는 meta.json `fonts`로 동기화(`validFonts`).

## v2.3 (2026-12-31) 변경 요약 — 상세는 CHANGELOG.md
- 테마: `boot.js`(head에서 동기 로드, CSP상 인라인 금지)가 localStorage `sm.theme`로 첫 화면 전에 `--tbg`/`--tfg` 적용, `window.smTheme`(colors·nightOn·apply)을 app.js와 공유. 나머지 색은 CSS `color-mix`로 파생(`--sub` 62%, `--line` 18%, `--c`=글자색). 설정 `S.theme{bg,fg}`·`dark`·`darkFrom/To`·`eink`(기기별, 동기화 안 함). 아이폰 홈 화면 앱에서 설정으로 바탕색을 바꾸면 한 번 다시 연다(`sm.reopenSet`, Simple Viewer와 같음).
- 설정 UI: `--t-title`/`--t-desc`/`--opt-h`, 버튼 줄 `.btns`(같은 폭)/`.btns.c2`(2열), 시트 `.row`도 같은 폭.
- 목록 행 `.r1` = `.ttl` | `.rw`(작성자·메모방, 줄어듦) | `.rt`(날짜, 고정). 달력 개수 `calCounts`. 표시용 메모방 이름 `gName`.
- 모바일 입력창: `.crow` grid(글자 1행 / 아이콘 2행), editor focus 시 항상 `setExpanded(true)`.
- 아이콘: `make-icons.ps1`이 원본 알파를 반영, 투명 배경(apple-touch·maskable만 흰 바탕). 아이콘 링크 `?i=3`.

## 미완료 · 후속 과제 (우선순위 순)
0. **v2.2 미검증:** Google Fonts·내 글꼴 저장소 업로드·AI OCR·Tesseract 실제 인식(개발 환경 외부 네트워크 제한). 고정 메모 드래그는 터치 실기기 확인 필요.
1. ~~첫 실행 안내 화면~~ 완료(2026-12-30, `openOnboarding`): 이름 입력 + 이 기기에만 저장 / GitHub 동기화 / 초대코드 참여. `S.onboarded`로 1회만, 메모가 이미 있는 기존 사용자는 건너뜀.
1-1. **노치 불투명 버그:** 헤더를 흰색 불투명+safe-area로 고치고 문서 스크롤을 막았으나 실제 아이폰에서 확인 필요.
1-2. ~~아이콘 PNG~~ 완료(v2.1).
1-3. **iOS 제약(웹앱으로 해결 불가):** 키보드 위 ∧∨✓ 입력 보조 막대, 홈 화면 앱의 마이크 권한 재요청, 자동 키보드 표시. 필요하면 네이티브 래핑(후속 5).
1-4. **미검증:** 미리보기 브라우저에서 서비스 워커 등록이 환경 문제로 실패해 v2.0→v2.1 자동 업데이트는 실제 배포 후 확인 필요. 노치 흐려짐 수정도 아이폰 실기기 확인 필요.
2. **실서버 검증 미완:** 개발 환경 네트워크 제한으로 GitHub API, Anthropic/Gemini API, Tesseract CDN을 실제로 호출해 보지 못했다(동기화는 mock 서버로만 검증). 배포 후 실제 토큰·키로 확인이 필요하다.
3. **사진 저장 방식:** 사진을 메모 JSON에 dataURL로 넣는다(`shortcut:` 주석 있음). 사진이 많아지면 동기화 파일이 커지므로 사진을 별도 파일(`simplememo/img/<hash>.jpg`)로 분리해야 한다.
4. **tombstone 정리:** 삭제 기록이 영구히 쌓인다. 장기적으로 오래된 삭제 기록 정리 기능이 필요하다.
5. **네이티브 앱:** iOS·안드로이드 홈 위젯과 잠금화면이 필요하면 Capacitor 등 네이티브 래핑을 검토한다. 같은 사용자의 소설 뷰어 앱도 비슷한 확장을 계획 중이다.

## 알려진 동작 · 주의
- **CSP:** `index.html` meta에 정의되어 있다. 외부 도메인을 추가하면 `connect-src`/`script-src`를 같이 고쳐야 한다(Tesseract는 `wasm-unsafe-eval` 필요).
- **콘솔 메시지:** Chrome에서 `sanitize` 호출 시 "inline event handler violates CSP" 메시지가 뜰 수 있다. 차단된 것이라 정상이며 실행되지 않는다.
- **아이폰 저장소:** Safari와 홈 화면 앱은 IndexedDB를 따로 쓴다. 홈 화면 앱으로 쓰도록 안내했다.
- **수식 서식:** `document.execCommand`(insertHTML/formatBlock/bold)를 쓴다. deprecated지만 주요 브라우저에서 동작한다.
- **배포 형태:** GitHub Pages는 무료 계정이면 Public 저장소만 가능하다. 앱 저장소는 Public, 데이터 저장소는 Private로 분리한다.

## 검증 방법
```bash
python3 -m http.server 8765        # 저장소 폴더에서
# 브라우저: http://localhost:8765/?selftest=1 → 콘솔 "[selftest] OK 31 FAIL 0"
```
- `selfTest()`의 검증 항목: sanitize, textOf, tagsOf, fmtTs(24h/12h/부분표시), mergeLists, mergeBody, ingest, b64, matchQuery(검색), pushRev(이력), ingest 카테고리·고정·휴지통, validCats, alive, 고정 순서(applyPinOrder), validFonts, 글꼴 스택, 달력 개수(calCounts), 메모방 이름(gName), 테마 색(smTheme.colors), RGB 변환
- 서비스 워커가 캐시 우선이라, 개발 중 파일을 고친 뒤에는 DevTools에서 SW 등록 해제·캐시 삭제 후 새로고침할 것.
- 로직을 바꾸면 해당 assert를 같이 추가한다.
- v1 확인 내역: Playwright로 모바일(390px)·데스크톱(1280/2048/2560px) 렌더링(가로 스크롤 없음), 입력·병합·달력·설정, 2기기 mock 동기화(추가·삭제 전파) 확인
