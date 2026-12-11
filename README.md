# Simple Memo

열자마자 바로 쓰는 메모 PWA. 빌드 없음, 순수 HTML/JS.

## 1. 배포 (GitHub Pages)
1. 새 저장소 생성 (예: `simple-memo`, Public 가능 — 앱 코드만 올라감)
2. 이 폴더의 파일 전체 업로드 (`index.html`, `app.js`, `sw.js`, `manifest.webmanifest`, `icons/`)
3. 저장소 Settings › Pages › Branch: `main` / `(root)` › Save
4. `https://<아이디>.github.io/simple-memo/` 접속 → 홈 화면에 추가(아이폰 Safari 공유 메뉴 / 안드로이드 Chrome 앱 설치)

업데이트 배포 시 `sw.js`의 `VERSION` 값을 올리면 다음 실행 때 새 버전으로 바뀝니다.

## 2. 동기화 (선택)
메모는 항상 기기(IndexedDB)에 먼저 저장되고, 오프라인에서도 동작합니다.
여러 기기 동기화는 **별도 비공개 저장소**를 데이터 저장소로 씁니다.

1. 비공개 저장소 생성 (예: `simplememo-data`, Private, README로 초기화)
2. https://github.com/settings/personal-access-tokens/new
   - Repository access: `simplememo-data`만 선택
   - Permissions › Contents: **Read and write**
3. 앱 › 설정 › 동기화: 사용 체크, 토큰 저장, 기본 저장소 `아이디/simplememo-data`
4. 동기화 시점 선택: 수동 / 변경 후 자동 / 앱 열 때·닫을 때 / 지정 시각

저장 구조: `simplememo/meta.json`(그룹·프리셋), `simplememo/<그룹ID>.json`(메모).
충돌은 메모 단위로 최종 수정시각이 늦은 쪽을 채택합니다.

## 3. 공유 그룹 (예: 병간호 기록)
1. 공유용 비공개 저장소를 하나 더 생성 (예: `care-log`) → Settings › Collaborators에서 간병인 초대
2. 앱 › 설정 › 메모 그룹: 그룹 추가 → 공유 체크 → 저장소 `아이디/care-log` → 초대코드 복사
3. 간병인: 본인 GitHub 토큰에 `care-log` 접근 권한(Contents Read/Write) 부여 → 앱에서 초대코드로 참여
4. 공유 그룹의 메모에는 작성자 이름이 표시되고 `#이름` 태그가 자동으로 붙습니다

> 기본 저장소를 공유하면 '나만의 메모'까지 보이므로, 공유 그룹은 반드시 별도 저장소를 지정하세요.

## 4. AI 요약 (BYOK)
설정 › AI 요약에서 Claude 또는 Gemini API 키 등록 → 연결 테스트로 모델 목록 확인.
목록에서 메모 선택(길게 누르기) 또는 검색 패널에서 기간 지정 → [AI로 취합 요약하기].
키는 브라우저에서 AES-GCM으로 암호화되어 localStorage에 저장되고(복호화 키는 추출 불가 형태로 IndexedDB에 보관), 요약 요청 시 각 제공자 API로만 직접 전송됩니다.

## 5. 빠른 실행
- 아이폰 단축어 'URL 열기': `…/simple-memo/` (바로 입력), `…/?voice=1` (음성 바로 시작), `…/?add=텍스트` (열면서 즉시 저장)
  → 잠금화면 위젯 · 뒷면 탭 · 동작 버튼에 지정
- 안드로이드: 앱 아이콘 길게 누르기 → '새 메모'·'음성 메모' 바로가기, 다른 앱 공유 메뉴 → Simple Memo

## 점검
`…/?selftest=1` 접속 후 브라우저 콘솔에 `[selftest] OK 16 FAIL 0` 확인.
