# Simple Viewer 인수인계 문서

작성일: 2026-11-26 · 갱신: 2026-12-28 · 앱 버전: `app/version.js` 13.4.0 (서비스워커 캐시 `viewer-13.4.0`)

## 0-00. v13.4 변경 (2026-12-28)

| 영역 | 내용 |
|---|---|
| 파일 이동 | 서재 `#selBtn`(선택 모드: `#library.picking`, `picked` Map) → `#pickBar` 이동 / ⋯ 메뉴 `#itemMove` → `openMove(items)` → `#moveSheet`(폴더 탐색, 새 폴더는 `moveExtra`로 가상 생성). 전체 트리 한 번 조회 후 `commitTree` 한 번, 항목별 `migrateLocal`. 같은 폴더·자기 안·같은 이름은 건너뜀 |
| 자동 서재 이동 | `S.set.idleOn`(기본 false), `S.set.idleMin`(1~120, 기본 3). 입력(pointerdown·keydown·wheel·touchstart·본문 scroll·`pageBy`)마다 `idleTouch()`, 5초마다·앱 복귀 시 `idleCheck()` → `closeBook()`(위치 기록·push·서재). 메모 입력 중이면 보류 |
| 목차 탭 | `#panelSheet .tabs` sticky 고정, 현재 목차 위치는 시트 안 `scrollTop`으로만 맞춤(이전 `scrollIntoView`가 시트를 밀어 탭이 가려짐) |
| 동기화 시점(참고) | 저장: 읽는 중 3분마다(`PUSH_EVERY`), 백그라운드·창 닫기·서재 복귀, 북마크·설정 변경 4초 후, ⟳. 불러오기: 서재·책 열 때, 앱 복귀(30초 경과 시), 새로고침 |
## 0-0. v13.3 변경 (2026-12-11)

| 영역 | 내용 |
|---|---|
| 내보내기 | `openExport(ids)`·`expBuild('md'|'csv'|'kindle')`. CSV는 Readwise 가져오기 열(Highlight,Title,Author,URL,Note,Location,Date, BOM 포함), Kindle은 영문 My Clippings 형식(Location = 진행률×10, 쪽 보기는 page). 이 책: 목차·북마크 창 `#expBookBtn`, 전체: 계정 시트 `#expAllBtn`. 아이폰·아이패드는 `navigator.share`(파일), 그 외 a[download]. 가져오기 기능은 없음 |
| 웹앱 설치 | head 스크립트에서 `beforeinstallprompt`를 `window.__bip`에 보관 → 계정 시트 `#installBtn`이 `prompt()`. iOS(`IOS` 판별, 아이패드 데스크톱 모드 포함)는 `#infoSheet` 안내, 그 외 안내. 설치된 앱(standalone)·`appinstalled` 후 '설치 완료됨' |
| 서재 바탕 | `#setup,#library{background:var(--paper)}` — 브라우저 모드에서 body 바탕(흰색/시스템 다크)과 테마 글자색이 어긋나던 문제 |
| 휴식 닫기 | window capture 단계 pointerdown·mousedown·touchstart·keydown·wheel로 닫고, 이어지는 click·keyup 등은 400ms 동안 한 번 삼킴 |
## 0-1. v13.1·13.2 변경 (2026-12-08~09)

| 영역 | 내용 |
|---|---|
| 이어 읽기 위치 | progress.json `files[*]`에 `d`(기록한 기기 id = `S.local.dev`), `bi`/`ba`(화면 맨 아래 보이는 문단에서 빈 문단 빼고 2문단 위 번호·앵커) 추가. 다른 기기 + 같은 쪽 배치(`pm`)·흐름 보기일 때만 `bi`로 시작, 같은 기기는 기존 `i` |
| 휴식 알림 | `S.set.rest`(기본 false). v13.2부터 기기 시계 기준 매시 00·20·40분(`restSlot`=시×3+분/20). 5초마다 구간 변화 확인, 그때 읽기 화면이 보이고 정각 후 1분 이내면 `#rest` 오버레이(‘휴식’ 100pt + 20초 카운트다운, 누르면 닫힘) |
| 시트 통일(v13.2) | `.sheet` 변수 `--t-title:12pt`(제목: `.field > .lbl`, `.pair .lbl`, `.toggle`, `h2`), `--t-desc:10pt`(설명 `.desc`, 선택지), 선택지 `--opt-h:48px`. `.chips`/`.tabs`는 같은 너비 격자(글꼴만 4칸 고정). 토글은 `<span>제목<span class="desc">설명</span></span>` 구조 |
| 전자잉크 | 테마에서 제외, `S.set.eink`(적용 범위 따름). 기존 `S.local.eink`는 처음 한 번 `S.set`으로 옮김 |
| 설정 | 적용 범위 맨 위, 테마 4종, 글자 굵기 숫자(400~900, 글꼴에 없는 굵기는 `-webkit-text-stroke`로 보강, `FONT_W`), 글자 간격 `S.set.lsp`(px, −1~5, 0.5 단위, 기존 `ls`는 안 씀), ‘서식 정리’ 문구 |
| 삭제 | 화면 스타일(skin), 본문 폭(width), 탭 이름·아이콘. `S.local`에서 해당 키 삭제 |

## 0. v13 변경 요약 (2026-12-08)

| 영역 | 내용 |
|---|---|
| 이름·아이콘 | Simple Viewer. v13.2 아이콘: 진한 녹색(#004A00) 바탕 + 흰 세로선 + 흰 책갈피 리본 안 녹색 S·v(사용자 제공 이미지를 벡터로 다시 그림, 워터마크 제외). 원본 `app/icon.svg`, PNG는 `tools/make-icons.ps1`로 생성 |
| 형식 추가 | DOCX(제목 스타일·표·그림), ODT, FB2(코드표 자동), RTF(\ansicpg, \u), MD, HTML(meta charset), CBZ/ZIP, 이미지 |
| 만화 | `S.set.comic`: single / spread(표지 단독 후 2쪽) / spreadR(오른쪽부터, 좌우 화살표 반대) / webtoon(세로 스크롤, IntersectionObserver로 화면 근처만 그림 로드·해제) |
| TXT 정리 | `S.set.tidy`(빈 줄 숨김·pre-line), `S.set.dlg`(대화문 위아래 간격, 서술 들여쓰기). **CSS만 변경** → 문단 번호·하이라이트 위치 불변 |
| 설정 | 글꼴 3(본명조·나눔명조·나눔고딕)+내 글꼴, 테마 5(라이트·다크·세피아·세이지그린·전자잉크)+RGB 입력, 2열 배치, 글자 간격 `S.set.ls`(em), 고급 설정 접기, 2쪽 보기는 큰 화면(900px 이상)에서만 표시 |
| 노치 | 홈 화면 앱 + 어두운 바탕이면 상태바 스타일 `black-translucent`(본문 바탕이 노치까지), 밝은 바탕은 `default` + theme-color. 색 변경 시 기존 재시작 처리로 반영 |
| 입력 | 키: →/PageDown/Enter/Space/AudioVolumeDown/MediaTrackNext = 다음, 반대 = 이전. mediaSession nexttrack/previoustrack |
| PDF | 캔버스 화소 상한 8MP, 다음 쪽 미리 그리기(최근 4쪽 보관) |
| 버전 관리 | `tools/bump-version.ps1`이 `app/version.js`·`sw.js`·`index.html`의 APP_VERSION을 함께 올림, 설정·계정 시트 하단 버전 표시, v13.2.1부터 알림 없이 자동 업데이트(아래 sw.js 참조), `CHANGELOG.md`, `tools/bump-version.ps1`, `.github/workflows/pages.yml`·`release.yml` |
| 배포 방식 변경 | `app/` 6개 파일 수동 업로드 → 폴더 전체 업로드 + Pages Source "GitHub Actions" |

v13 미검증: 실기기 전반(노치 black-translucent, 볼륨 키 전달 여부, 페이지 터너), 대용량 CBZ 웹툰 성능, GitHub Actions 실제 실행. Playwright 자동 테스트(tv1~tv13)는 작성·수정했으나 작성 PC에서 실행 권한이 막혀 미실행. 문서 해석기(MD·HTML·FB2·RTF)·그림 크기 판독·설정 배치·TXT 정리는 브라우저에서 직접 확인함.

## 1. 목적·요구사항

| 번호 | 요구사항 | 상태 |
|:-:|---|:-:|
| 1 | 클라우드에 둔 TXT(이후 EPUB·PDF 추가)를 읽기 | 완료 |
| 2 | 아이폰·안드로이드·PC 동시 사용 | 완료(PWA) |
| 3 | 어느 기기에서든 직전 위치에서 이어 읽기 | 완료 |
| 4 | 글꼴·크기·색 등 보기 설정 | 완료 |
| 5 | 네이티브 앱(iOS·안드로이드) 확장 | **다음 작업(미착수)** |

- 사용 목적: 개인용. 상업화는 검토만 함(8장).
- 사용자 기기: 아이폰(홈 화면 앱·사파리), 안드로이드 전자잉크 BIGME B6 Color, Windows PC(Chrome).

## 2. 현재 배포 구조

| 구성 | 내용 |
|---|---|
| 앱 | GitHub Pages: `novel-reader` 저장소(공개). `https://[사용자].github.io/novel-reader/` |
| 책 저장 | GitHub `novels` 저장소(비공개). 폴더 자유 구성 |
| 읽기 기록 | `novels` 저장소의 `.novelreader/progress.json` |
| 내 글꼴 | `novels` 저장소의 `.novelreader/fonts/*` |
| 인증 | Fine-grained 토큰(`novels`만, Contents: Read and write). 각 기기에서 입력, localStorage 보관 |
| 업데이트 방법(현재) | 사용자가 GitHub 웹에서 `app/` 파일을 덮어쓰기 업로드 |

폐기한 경로
- MYBOX 직접 연동: 브라우저 직접 접속 차단(CORS로 추정)으로 실패.
- 개인 서버(Python + Caddy + ipTIME 포트포워딩) 패키지: 작성했으나 미사용.

## 3. 기능 현황

| 영역 | 기능 |
|---|---|
| 연결 | 저장소 + 토큰 입력, 공개 저장소 경고 |
| 서재 | 이어 읽기(최근 6), 폴더 탐색(자연 정렬), 보관 상태 표시, 기록 삭제(책별·전체) |
| 파일 관리 | 업로드(여러 개, 끌어다 놓기, `#upload` 주소, 안드로이드 공유하기), 새 폴더, 이름 변경·삭제(Git 데이터 API로 커밋 1개) |
| 형식 | TXT(UTF-8·EUC-KR·UTF-16 자동), EPUB(본문·제목·삽화·목차), PDF(원본 페이지 / 글자만 전환, 원본 위 투명 글자층) |
| 읽기 | 페이지 넘김(기본)·스크롤, 가운데 섬 탭=메뉴 / 나머지 ㄷ자 영역=앞뒤(좌우·위아래 선택), 스와이프, 키보드, 2쪽 보기(넓은 가로 화면) |
| 탐색 | 목차(TXT "제1화" 등 자동 인식), 본문 검색, 진행률 슬라이더 |
| 메모 | 북마크, 4색 하이라이트, 메모(TXT·EPUB·PDF 글자·PDF 원본 모두) |
| 보기 설정 | 글꼴 7종 + 내 글꼴 업로드, 크기, 줄 간격, 좌우·위아래 여백, 굵기, 테마 8종 + 직접 색, 자동 다크모드(시스템/시간) |
| 기기별 설정 | 보기 설정 적용 범위(공통/기기만). 나머지 보기 설정(전자잉크 포함)은 이 범위를 따름 |
| 동기화 | 3분마다·앱 전환·서재 이동 시 저장, 열 때·복귀 시 불러오기, ⟳ 수동 동기화, 충돌 시 합쳐서 재저장 |
| 보관 | 열었던 책을 IndexedDB에 보관(파일 고유값 비교로 변경 시만 재다운로드), 오프라인 열기 |
| 복귀 | 새로고침·앱 재시작 시 읽던 책·위치로 복귀 |

## 4. 코드 구조 (`app/index.html` 단일 파일, 약 2,400줄)

| 구역 | 주요 이름 | 내용 |
|---|---|---|
| head 앞 스크립트 | `__early` | 홈 화면 앱 여부 판별(`html.standalone`), 브라우저면 viewport-fit 해제, 첫 화면 전 테마색 적용 |
| CSS | `:root.themed`, `.eink`, `#rest` | 테마 변수, 전자잉크, 휴식 화면 |
| 상태 | `S`, `DEF`, `S.set`(공유 가능), `S.local`(기기별) | |
| GitHub API | `gh()`, `listDir()`, `downloadBuf()`, `fileSha()` | contents API, raw 다운로드 |
| 파일 조작 | `commitTree()`, `uploadBlob()`, `treeUnder()` | Git 데이터 API(blob→tree→commit→ref, 충돌 시 재시도) |
| 보관 | `IDB`, `loadBook()`, `keepBook()` | IndexedDB `viewer/books` |
| 동기화 | `mergeProg()`, `pullProg()`, `pushProg()`, `markDirty()`, `pushSoon()` | |
| 서재 | `renderRecent()`, `loadFolder()`, `migrateLocal()`, 업로드·`takeShared()` | |
| 리더 엔진 | `fillBlock()`, `layoutPaged()`, `renderPagedFrom()`, `appendBlocks()`, `prependBlocks()`, `turn()`, `goTo()`, `getPos()` | 페이지 모드: CSS 다단 + `translateX` 이동, 블록을 이어 붙여 배치. 스크롤 모드: 300블록 창 |
| PDF | `renderPdf()`, `paintPdfMarks()`, `pdfExtract()`, `setPdfView()` | 원본: canvas + 텍스트층, 글자 모드: 줄→문단 합침, `pageStart`로 쪽 매핑 |
| EPUB | `parseEpub()` | JSZip, spine 순회해 블록 생성, 삽화 크기 미리 계산, nav/ncx 목차 |
| 메모 | `saveNote()`, `noteIdx()`, `selInfo()`, `selInfoPdf()` | |
| 설정 | `applySettings()`, `changeSetting()`, `changeLocal()`, `applySkin()`, `syncChrome()` | |
| 시작 | 파일 끝 즉시실행 함수 | `#upload`/`#shared` 처리, 읽던 책 복귀 |

`app/sw.js`(v13.2.1~): 앱 파일은 기기 보관본 우선(`viewer-<버전>`, 설치 때 `cache:reload`로 새로 받음). 새 버전은 sw.js의 APP_VERSION이 바뀌면 브라우저가 뒤에서 설치·교체(skipWaiting) → 다음 실행부터 적용. 홈 화면 앱이 이어서 켜진 경우 `controllerchange` 후 앱 복귀 시(시트가 열려 있지 않을 때) 위치 저장 후 다시 엶. 글꼴(`viewer-fonts`)·pdf.js·JSZip(`viewer-libs`)은 버전과 무관하게 유지. 안드로이드 공유하기(POST `/share-target`) 처리. 아이콘 주소의 `?i=2`는 아이콘을 바꿀 때 올림(index.html·manifest·sw.js SHELL).

## 5. 데이터 형식

### progress.json
```
{ v: 1,
  files: { "<경로>": { name, i, f, pct, t, a, pm?, pg?, pdfMode?, del? } },
  settings: { font, size, lh, margin, vmargin, bg, fg, tap, mode, axis, spread, dark, darkFrom, darkTo, weight, ls?, tidy?, dlg?, comic?, t },
  notes: { "<경로>": { "<id>": { id, type:"bm"|"hl", i?, f?, s?:{i,o}, e?:{i,o}, c?, text, memo, pm?, pg?, pct, t, del? } } } }
```
- `i`: 블록(문단) 번호, `f`: 문단 안 위치 비율, `a`: 문단 앞 24자(기기 간 문단 번호 어긋남 보정용)
- 만화·이미지: `i`는 쪽 번호, `f`는 웹툰 모드에서 쪽 안 위치 비율
- PDF: `pm`은 기록한 보기("page"/"text"), `pg`는 쪽 번호. 원본 하이라이트의 `s.i/e.i`는 텍스트층 조각 번호
- 합치기 규칙: 책별 기록은 `t`가 큰 쪽, 메모는 항목별 `t`가 큰 쪽. 삭제는 `del: true` 표시(모든 기기 반영)

### 기기 저장
- localStorage(`nr.` 접두): token, repo, branch, settings, local, prog, dirty, nav, cache, open, userFonts, reopenStyle, einkHint
- IndexedDB `viewer/books`: `저장소:경로`(책 원본), `…|text`(PDF 글자 추출), `저장소|font|이름`(내 글꼴)

## 6. 버전 이력 요약

| 버전 | 주요 변경 |
|---|---|
| v6 | 앱 내 업로드·파일 관리, EPUB·PDF, 목차·검색·북마크·하이라이트·메모, 2쪽 보기, 자동 다크모드 |
| v7 | 기록 삭제, 전자잉크 모드, EPUB 위치 어긋남 수정(삽화 크기·앵커) |
| v8 | 메뉴 반투명 제거, 설정창 끌어 닫기, 당겨서 새로고침 차단, 굵기 동기화 |
| v9 | 쪽 이동을 transform 방식으로(오른쪽 밀림 수정), 톱니 아이콘 |
| v10 | 내 글꼴, 설정 적용 범위, 위아래 여백, 끊김 없는 쪽 배치, 눈 편한 테마, PDF 원본 하이라이트, 섬 탭 |
| v11 | 서재·읽기 통합 테마, 아이폰 상단색 재시작 처리, 화면 스타일·본문 폭·탭 설정 |
| v12 | 설정창 흰색 복원, 탭 아이콘 이미지 지정 |
| 13.0.0 | 0장 참조. 이후 이력은 `CHANGELOG.md` |

## 7. 미검증·알려진 문제

| 항목 | 상태 | 내용 |
|---|:-:|---|
| 아이폰 홈 화면 앱 상단(노치) 색 | 미검증 | iOS가 시작 시점 색만 반영 → 색 변경 시 자동 재시작으로 대응. 상태바 스타일 `default` |
| 아이폰 상단 흐림 | 미검증 | iOS 26 상단 가장자리 흐림 처리 회피 목적으로 상태바 아래에 그리지 않게 변경 |
| 사파리 도구막대 자동 축소 | 불가 | 웹에서 제어 불가. 홈 화면 앱 사용 권장 |
| BIGME B6 실제 화질 | 미검증 | 전자잉크 모드로 대응 |
| 대용량(30MB 이상) 실제 GitHub 업로드·폰 성능 | 미검증 | PC Chrome에서 30MB 열기 정상(메모리 약 93MB) |
| PDF 글자 모드 문단 합침 | 한계 | 줄 길이·문장부호 기준 추정 |
| 스캔 이미지 PDF | 한계 | 글자층 없음(OCR된 PDF만 선택 가능) |
| 실기기 테스트 전반 | 미검증 | 자동 테스트는 Chromium 기준 |

## 8. 상업화 검토 결론(참고)
- BaaS 후보: Supabase(기본 월 $25 + 초과 종량, 조직당 여러 프로젝트, 서울 지역 가능), Firebase. 국산 BaaS는 게임 전용 위주.
- 경쟁: Readest(오픈소스 AGPL, 다형식·동기화·TTS)가 기능상 상위 호환 → 상업화는 보류. 사용자에게 Readest 비교 사용을 권고한 상태.
- 저작권: 금지 문구만으로 면책 불가, 저작권법 제102·103조 절차(신고 창구·삭제·반복 침해자 정책) 필요.

## 9. 다음 작업: 네이티브 앱 확장 (결정 대기)

사용자 요청: 웹앱(PWA)을 유지하면서 iOS·안드로이드 네이티브 앱까지 확장 가능한 구조로 전반 개편.

결정 대기 항목(작업 전에 사용자에게 질문할 것)

| 항목 | 선택지 | 비고 |
|---|---|---|
| 방식 | A. 웹 코드 감싸기(Capacitor 등) / B. 네이티브 재작성 | A 권장(현재 코드 대부분 재사용) |
| 배포 범위 | 개인 기기만 / 스토어 출시 / 미정 | 스토어면 심사·계정·결제 정책 검토 필요 |
| 저장소 | GitHub 유지 / BaaS 전환 | 개편 시 교체 가능한 구조로 |

A안 기준 권장 개편 순서
1. 단일 파일 분리: `src/` 아래 기능별 모듈(storage, sync, library, reader-engine, pdf, epub, notes, settings, ui), 빌드 도구(Vite 등) 도입. 결과물은 지금처럼 정적 파일로 GitHub Pages 배포 가능하게 유지.
2. 저장소 어댑터: `GitHubStore` 인터페이스(list, read, write, commit, progress get/put)로 분리 → 이후 BaaS·로컬 파일 저장 추가 대비.
3. 플랫폼 어댑터: 파일 선택, 공유받기, 상태바 색, 화면 꺼짐 방지, 토큰 보관(웹: localStorage / 앱: 보안 저장소)을 한 곳으로.
4. 앱 틀 추가: iOS·안드로이드 프로젝트 생성, 상태바 플러그인으로 상단 색 문제 근본 해결, 공유하기(안드로이드 인텐트·iOS 공유 확장) 연결.
5. 기존 테스트(`tests/`)를 새 구조에서도 통과시키고, 앱 빌드는 실기기 확인 목록 별도 작성.

유의 사항
- iOS 빌드는 Mac(Xcode) 또는 클라우드 빌드 필요. 개인 기기 설치도 애플 계정 정책 적용(무료 계정은 7일 재설치).
- 웹을 단순 포장한 앱은 스토어 심사 거절 가능 → 스토어 출시 시 네이티브 기능 보강 필요.
- 읽기 기록 형식은 웹·앱 공용으로 유지(하위 호환).

## 10. 테스트
`tests/README.md` 참조. 수정 후 `tests/run_all.sh` 실행, 결과 수치를 사용자에게 보고.
