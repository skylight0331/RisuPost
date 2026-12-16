# RisuPost iOS (실험판)

> **실험판입니다. 실제 iPhone·iPad에서 한 번도 확인하지 않았습니다.** 이 프로젝트에는 Mac도, 유료 Apple 개발자 계정도, 시험용 기기도 없습니다. GitHub Actions의 macOS 러너에서 빌드하고 **iOS 시뮬레이터로만** 확인합니다. 최소 iOS 18.

## 서명 없이 iPhone에서 쓰기

**iPhone 하나로 시작하려면** Safari에서 [RisuPost 웹판](https://skylight0331.github.io/RisuPost/app/)을 열고 **공유 → 홈 화면에 추가**를 선택하세요. 새 아이콘을 열고 모델과 캐릭터를 연결하면 됩니다. 브라우저 안에 저장된 대화는 **오프라인 열기 준비 완료** 후 연결 없이 다시 읽을 수 있어요. 삭제에 대비해 [암호화 백업](../docs/ko/web.md)을 따로 받아 두세요.

## 서버에 저장된 대화 열기

이미 PC에 RisuPost가 있다면 **설정 → 기기 동기화 → 휴대폰 서버 → PC를 서버로 두고 iPhone·다른 브라우저에서 열기**에서 공유를 시작합니다. Safari에서 주소를 열고 지문을 대조한 뒤 로그인하세요. 또는 항상 켜 두는 컴퓨터에서 [개인용 RisuPost Web](../docs/ko/web.md)을 실행합니다. 신뢰할 수 있는 HTTPS 연결에서 Safari의 공유 메뉴 → **홈 화면에 추가**를 선택하세요. **웹 앱으로 열기**가 보이면 켭니다.

이 연결 방식에서는 서버가 켜져 있어야 합니다. iPhone 자체에서 서버를 실행하거나 네이티브 알림을 쓰려면 아래의 실험용 IPA를 사용하세요. 설치를 바꾸기 전에 중요한 자료를 백업하세요.

## 채팅 화면과 백그라운드 알림

입력창은 기본으로 채팅 아래쪽에 고정됩니다. 이전에 고정을 끈 경우 선택이 유지됩니다. 앱에서 **백그라운드 답변 알림**과 시스템 알림을 허용하면 실행 중인 앱에서 진행 단계와 수신량을 알리고, 완료 시 시스템 알림음을 요청합니다. 무음 모드·집중 모드나 iOS의 앱 일시 정지에 따라 소리 또는 알림이 지연되거나 생략될 수 있습니다. 미리보기는 기본으로 꺼져 있습니다. 긴 생성은 앱을 열어 두고 확인하세요.

## 구조

```
ios/
  project.yml               XcodeGen 정의(.xcodeproj는 CI에서 생성, 저장소에 넣지 않음)
  RisuPost/                 Swift 껍데기 (UIKit + WKWebView)
    AppDelegate.swift       시작 준비, 메모리 경고, 종료
    SceneDelegate.swift     창, 파일로 열기, 앞/뒤 전환
    ServerHost.swift        Rust 서버 시작·정지·포트·플러시·백그라운드 연장
    WebViewController.swift 화면, 시작 대기·다시 시도, 링크·내려받기·알림창, 페이지 프로세스 복구
    Downloads.swift         WKDownload → 공유 시트("파일에 저장" 포함)
    IncomingFiles.swift     .charx/.png/.risum/.risup 열기 → 서버 → 화면이 가져오기
    Notifications.swift     답변 진행과 완료 로컬 알림
    Info.plist              ATS(NSAllowsLocalNetworking), 로컬 네트워크 문구, 문서 형식
    Assets.xcassets         아이콘(branding/logo/icon-1024.png를 불투명하게), 시작 배경색
  RisuPostUITests/          XCUITest (첫 실행 → 홈 → 캐릭터 만들기 → 다시 실행해 유지 확인 → 파일로 열기 → 내려받기)
  altstore/source.json      AltStore/SideStore source 틀 (scripts/make-altstore-source.py가 채움)
  scripts/                  CI 도우미(아래)
server/rust/crates/ios/     Rust staticlib(librisupost_ios.a) + include/risupost_ios.h
.github/workflows/ios.yml   수동 실행 워크플로
```

Android 껍데기(`android/`)와 같은 모양입니다: 서버(`server/rust/crates/server`)가 앱 프로세스 안에서 `127.0.0.1:<port>`로 돌고, WKWebView가 그 주소의 화면(Svelte, `dist/`)을 엽니다. Tauri 모바일은 쓰지 않습니다.

### 껍데기 ↔ 서버 (C ABI, `risupost_ios.h`)
| 함수 | 쓰는 곳 |
|---|---|
| `risupost_ios_init(data_dir)` | 시작 시 한 번. 로그 `<data>/logs/server.log` + stderr |
| `risupost_ios_start(data_dir, app_zip, port, attempts, token, device, version)` | 서버 시작, 포트 반환(실패 -1 + `risupost_ios_last_error`) |
| `risupost_ios_stop(ms)` | 저장 + WAL 정리 후 정지(재시작·종료) |
| `risupost_ios_flush(ms)` | 앱이 뒤로 갈 때 미뤄 둔 저장을 디스크로(쿠키 없이) |
| `risupost_ios_set_visible(bool)` | 앞/뒤 상태(무거운 선택 작업은 뒤에서 미룸) |
| `risupost_ios_release_memory()` | 메모리 경고 |
| `risupost_ios_open_file(path, name)` | 열린 파일을 화면에 넘김(`/api/app/page-events`) |
| `risupost_ios_set_callbacks(notify, open_url)` | 서버 → 껍데기: 알림, Safari로 열기 |

### 껍데기 ↔ 화면 (`src/ts/native/shell.ts`의 `'ios'`)
- 문서 시작 시 서버 origin에서만 `window.__RISUPOST_SHELL__ = {token}`(비밀번호 없이 `/api/shell-login`), `window.__RISUPOST_IOS__ = {version}`.
- 화면 → 껍데기: `webkit.messageHandlers.risupostIOS.postMessage({type:'ready'})`(화면 준비), `{type:'busy', busy}`(응답 생성 중).
- 나머지는 Windows와 같은 서버 경로 `/api/app/*`: 열린 파일(page-events), 알림(notify), 새 버전 안내(update — iOS에서는 "설치" 대신 릴리스 페이지를 Safari로 엶).

### 데이터
- 데이터: `Application Support/RisuPost/data`(iCloud/기기 백업 대상, 파일 앱에는 안 보임). 저장 형식·동기화 규격은 다른 판과 같습니다.
- 화면: 앱 번들의 `payload.zip`(`dist/`, `.map` 제외)을 풀지 않고 서버가 바로 읽습니다(Android와 같은 규칙).
- 포트: 처음 실행 때 6117부터 빈 포트를 골라 기억하고 계속 씁니다. 화면의 IndexedDB·localStorage가 주소(origin) 단위라 포트가 바뀌면 그쪽 설정이 처음 상태처럼 보입니다(서버에 있는 대화·캐릭터는 그대로).
- 번들 ID: `dev.risupost.ios`.

## 빌드 (GitHub Actions)
1. 저장소 Actions → **iOS (experimental)** → *Run workflow*에서 실행합니다. Apple Silicon을 배정받기 어려우면 **macos-15-intel**을 선택하세요. 시뮬레이터는 실행 기기의 아키텍처에 맞추고, 배포 IPA는 항상 ARM64로 빌드합니다. 작업은 읽기 권한만 사용합니다.
2. 단계: `pnpm build`(동봉 플러그인 없이) → `stage-payload.py` → Rust(`aarch64-apple-ios-sim`, `aarch64-apple-ios`) → XcodeGen → 시뮬레이터 빌드 → XCUITest → 스모크 확인(`sim-smoke.sh`) → 기기용 서명 없는 빌드 → IPA → AltStore source.
3. 산출물: `RisuPost-<버전>-ios-unsigned-experimental`(IPA + sha256 + `altstore-source.json`), `ios-simulator-results`(스크린샷, server.log, 빌드·시험 로그, xcresult).

Mac이 있으면 같은 순서를 손으로 할 수 있습니다:
```sh
pnpm install && pnpm build
python3 ios/scripts/stage-payload.py
sim=aarch64-apple-ios-sim
if [ "$(uname -m)" = x86_64 ]; then sim=x86_64-apple-ios; fi
rustup target add aarch64-apple-ios "$sim"
FAST=1 ios/scripts/build-rust.sh "$sim"
ios/scripts/build-rust.sh aarch64-apple-ios
(cd ios && xcodegen generate) && open ios/RisuPost.xcodeproj
```

## 설치 (사용자)
IPA는 **서명이 없어 그대로는 설치되지 않습니다.** 자기 Apple ID로 다시 서명하는 도구가 필요합니다: SideStore(처음 한 번만 PC), AltStore(AltServer, PC 필요), Sideloadly(PC 필요).
- **무료 Apple ID는 7일마다 다시 서명해야 합니다.** 기한이 지나면 앱이 열리지 않습니다(데이터는 남아 있을 것으로 보지만 확인 못 함). 동시에 3개 앱, 주당 App ID 10개 제한이 있습니다.
- 도구·Apple ID를 바꾸면 번들 ID가 달라져 **빈 데이터의 별도 앱**으로 깔릴 수 있습니다. 바꾸기 전에 설정에서 백업을 내보내세요.
- 앱 안 자동 업데이트는 없습니다. 새 버전이 나오면 홈의 업데이트 카드가 알려 주고, 누르면 릴리스 페이지가 열립니다. 같은 도구로 덮어 설치하세요.

## 한계 (사실대로)
- **뒤로 가면 멈춥니다.** iOS는 앱이 뒤로 가면 곧 앱 전체(서버 포함)를 멈춥니다. 응답 생성 중이면 iOS가 허락하는 짧은 시간(보통 30초 안팎, 문서에 정확한 값 없음)만 더 받습니다. 그동안 받은 부분은 서버가 기록해 두고, 돌아오면 화면이 이어 받습니다(`jobRecovery`). 길게 나가 있으면 끊깁니다. Android처럼 상시 실행은 불가능합니다.
- **기기 간 동기화는 "다른 기기에 붙는 쪽"으로 쓰세요.** 자동 탐색(UDP 브로드캐스트)은 무료 서명으로 받을 수 없는 권한이 필요해 동작하지 않을 것으로 봅니다 → 동기화 설정에서 PC·휴대폰 주소를 직접 입력. 처음 연결할 때 로컬 네트워크 권한 창이 뜹니다. iPhone을 허브로 쓰는 것은 앱이 앞에 있을 때만 됩니다.
- **메모리**: 화면이 큰 편이라 오래된 기기에서 웹 화면 프로세스가 메모리로 종료될 수 있습니다(자동으로 다시 불러옴, 1분에 3번 넘으면 다시 시도 버튼). 시뮬레이터는 Mac 메모리를 써서 확인할 수 없습니다.
- 웹 검사기(Safari)는 Mac이 있어야 해서 쓸 수 없습니다. 문제가 생기면 설정 > 개인정보 보호 및 보안 > 분석 및 향상의 기록, 또는 앱의 백업/로그로만 알 수 있습니다.

## 시뮬레이터로 확인하는 것 / 못 하는 것
| CI에서 자동 확인 | 확인 못 함(실기기만) |
|---|---|
| Swift 컴파일, Rust staticlib 링크(시뮬레이터·기기 둘 다 링크) | 기기용 바이너리가 실제로 뜨는지 |
| 앱 시작 → 서버 바인드 → `GET /` 200 → 화면 준비 신호 | iOS 메모리 한도, 웹 프로세스 강제 종료 빈도 |
| 첫 실행 선택 → 홈, 스크린샷 | 백그라운드 정지의 실제 시간, 화면 잠금 |
| 긴 채팅을 위로 스크롤하고 키보드를 열었을 때 입력창 위치 | 실제 키보드·기종별 안전 영역, 잠금 화면 알림음 |
| 뒤로 갔다 돌아와도 서버 응답 | 로컬 네트워크 권한 창, LAN 동기화 |
| 다시 실행해도 저장 유지(첫 실행 창이 다시 안 뜸) | 재서명 도구를 거친 IPA의 설치·실행, 7일 만료 뒤 데이터 |
| 캐릭터 만들기, 파일로 열기(.charx·.CHARX·카드 PNG, 디버그 빌드의 시험용 실행 인자로 넘김), 페이지 내려받기 → 공유 시트 | 성능 수치(러너가 폰보다 빠름), iOS 17 이하, 파일 앱·AirDrop에서 실제로 "열기"를 누르는 경로 |

## AltStore / SideStore source
릴리스에 IPA를 붙인 뒤, 같은 실행의 산출물 `altstore-source.json`(또는 직접 `python3 ios/scripts/make-altstore-source.py --ipa <ipa> --out source.json [--previous <이전 source.json>]`)을 게시하면 사이드로드 도구가 새 판을 알려 줍니다. 내려받기 주소는 `https://github.com/<release-repo.txt>/releases/download/v<버전>/<IPA 파일 이름>`이라 IPA를 그 이름 그대로 `v<버전>` 릴리스에 붙여야 합니다. 형식: https://faq.altstore.io/developers/make-a-source (권한 목록이 IPA와 다르면 AltStore가 설치를 거부하므로 privacy 문구는 Info.plist에서 읽어 넣음). SideStore가 같은 형식을 받는지는 확인하지 않았습니다.
