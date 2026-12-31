# Simple Viewer

개인용 문서·전자책·만화 뷰어(PWA). GitHub 비공개 저장소에 둔 파일을 아이폰·안드로이드·PC 어디서나 읽고, 읽던 위치·북마크·하이라이트·메모를 같은 저장소에 저장해 이어 읽습니다.

- 지원 형식: TXT(UTF-8·CP949/EUC-KR·UTF-16 자동), EPUB, PDF(OCR 글자층 선택 가능), DOCX, ODT, FB2, RTF, Markdown, HTML, 만화(CBZ/ZIP), 이미지(JPG·PNG·WEBP·GIF)
- 제외 형식: HWP, MOBI/AZW(아마존), CBR(RAR), DJVU
- 현재 버전: `app/version.js` 참고, 변경 내용은 `CHANGELOG.md`

## 폴더 구성
| 경로 | 내용 |
|---|---|
| `app/` | 배포되는 앱 파일 전체(GitHub Pages로 공개) |
| `app/version.js` | 앱 버전(한 곳에서 관리) |
| `CHANGELOG.md` | 변경 이력 |
| `tools/bump-version.ps1` | 버전 올리기(버전 번호 + 변경 이력 정리) |
| `tools/make-icons.ps1` | 아이콘 PNG 다시 만들기 |
| `.github/workflows/` | 자동 배포(pages.yml), 자동 릴리스(release.yml) |
| `tests/` | 자동 테스트(Playwright) |
| `HANDOFF.md`, `CLAUDE.md` | 인수인계·작업 규칙 |

## 처음 설정(한 번만)
1. 이 폴더 전체를 앱 저장소(예: `novel-reader`)에 올립니다. GitHub 웹에서 "Add file → Upload files"로 폴더째 끌어다 놓아도 됩니다.
2. 저장소 **Settings → Pages → Build and deployment → Source**를 **GitHub Actions**로 바꿉니다.
3. **Actions** 탭에서 "배포(GitHub Pages)"가 초록색으로 끝나면 `https://[사용자].github.io/[저장소]/`에서 열립니다.

## 새 버전 내는 방법
1. 바뀐 내용을 `CHANGELOG.md`의 `## [다음 버전]` 아래에 적습니다(선택).
2. PC에서 버전 올리기:
   ```powershell
   powershell -ExecutionPolicy Bypass -File tools\bump-version.ps1 -Part patch -Note "고친 내용"
   ```
   - `-Part`: `patch`(오류 수정) / `minor`(기능 추가) / `major`(큰 변경)
3. 바뀐 파일(`app/` 안 파일들, `CHANGELOG.md`)을 저장소에 올립니다.
4. 자동으로 배포되고, 버전 태그(예: `v13.0.1`)와 릴리스가 만들어집니다(Actions 탭에서 확인).
5. 각 기기에서 앱을 열면 "새 버전이 있습니다 → 업데이트" 알림이 뜹니다. 설정(톱니) → "새 버전 확인"으로 직접 확인할 수도 있습니다.

## 책 저장소
- 책은 별도 **비공개** 저장소(예: `novels`)에 둡니다. 앱 첫 화면에서 저장소 이름과 토큰(Fine-grained, 해당 저장소만, Contents: Read and write)을 입력합니다.
- 읽기 기록: `novels` 저장소의 `.novelreader/progress.json`, 내 글꼴: `.novelreader/fonts/`
