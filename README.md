<p align="center">
  <img src="assets/readme/logo.png" alt="RisuPost 로고" width="112" />
</p>

<h1 align="center">RisuPost</h1>

<p align="center">
  <b>PC와 폰에 각각 설치해서 쓰는 AI 채팅·롤플레이 앱</b><br />
  기기마다 앱 안에 서버가 들어 있고, 같은 네트워크의 기기끼리 데이터를 맞춥니다.
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="최신 릴리스" src="https://img.shields.io/github/v/release/skylight0331/RisuPost?label=release&color=c92c52" /></a>
  <a href="https://github.com/skylight0331/RisuPost/releases"><img alt="내려받기 수" src="https://img.shields.io/github/downloads/skylight0331/RisuPost/total?label=downloads&color=555" /></a>
  <a href="LICENSE"><img alt="라이선스 GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-blue" /></a>
  <img alt="플랫폼 Windows, Android" src="https://img.shields.io/badge/platform-Windows%20%7C%20Android-lightgrey" />
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="최신 버전 내려받기" src="https://img.shields.io/badge/%EB%82%B4%EB%A0%A4%EB%B0%9B%EA%B8%B0-Windows%20%C2%B7%20Android-c92c52?style=for-the-badge" /></a>
</p>

<p align="center">
  <b>한국어</b> | <a href="README.en.md">English</a>
</p>

---

RisuPost는 [PocketRisu](https://github.com/PocketRisu/PocketRisu) v1.17.0을 바탕으로 만든 **비공식 포크**입니다. PocketRisu는 [RisuAI](https://github.com/kwaroran/Risuai)의 포크이고, RisuPost는 두 프로젝트와 관계가 없습니다.

PocketRisu는 PC 한 대에서 서버를 돌리고 다른 기기는 브라우저로 접속하는 방식입니다. RisuPost는 **기기마다 앱을 설치**하고, 각 기기가 자기 데이터를 가진 채로 **서로 동기화**하는 방식입니다. PC가 꺼져 있어도 폰에서 그대로 쓸 수 있습니다.

<p align="center">
  <img src="assets/readme/pc-home.png" alt="PC 화면: New UI 홈" width="49%" />
  <img src="assets/readme/pc-chat.png" alt="PC 화면: 응답을 받는 중인 채팅과 위쪽 생성 카드" width="49%" />
</p>
<p align="center">
  <img src="assets/readme/phone-home.png" alt="폰 화면: 홈" width="30%" />
  &nbsp;&nbsp;
  <img src="assets/readme/phone-chat.png" alt="폰 화면: 채팅" width="30%" />
</p>
<p align="center"><sub>New UI 화면입니다. 봇과 대화는 설명용으로 직접 만든 예시입니다.</sub></p>

## 무엇이 다른가요

| | |
|---|---|
| **기기마다 서버 내장** | 서버를 Rust로 다시 만들어 앱 안에 넣었습니다. 따로 서버를 켜거나 Node.js를 설치할 필요가 없습니다. |
| **[기기 간 동기화](docs/ko/mobile-handoff.md)** | 같은 Wi-Fi나 Tailscale 등의 사설망에서 PC와 폰을 연결합니다. 채팅 메뉴에서 다른 기기로 넘기면 저장과 동기화를 확인한 뒤 해당 대화를 열 수 있습니다. |
| **[PostMemory](docs/ko/long-memory.md)** | 채팅별로 출처가 있는 기억 카드, 인물의 별명, 바뀐 약속과 이전 기록을 관리합니다. 회상 연습과 직전 회상으로 어떤 내용이 선택됐는지 확인합니다. |
| **[AI 도우미](docs/ko/post-tools.md)** | 앱에서 설정과 설명서를 검색하고, 원하는 수정안을 요청해 적용 전후를 비교합니다. 성능 점검과 내장 검색은 기기에서 처리합니다. |
| **[봇 만들기](docs/ko/bot-writing.md)** | 도우미에서 CBS 함수 이름과 별칭, 문법 예시를 찾아봅니다. |
| **[대화 삽화](docs/ko/post-tools.md#삽화-한-장-만들기)** | 설정한 이미지 제공자로 한 장씩 그리거나 장면 목록을 만들고, 완성한 그림을 메시지 아래와 보관함에서 봅니다. |
| **[긴 대화 탐색](docs/ko/performance-1.0.0.md)** | 검색한 대사 주변부터 열고 앞뒤로 읽습니다. 화면을 넘어가는 긴 채팅 캡처는 여러 PNG로 나눠 ZIP으로 저장합니다. |
| **Windows 앱 · Android 앱** | Windows 설치 파일과 Android APK로 배포합니다. |
| **앱 안에서 업데이트** | 새 버전이 나오면 홈 화면과 알림에 표시되고, 누르면 다시 설치하지 않고 업데이트됩니다. (0.7.0 이상) |
| **New UI** | 홈, 캐릭터 목록, 채팅 패널을 새로 짠 화면입니다. 설정 > 디스플레이에서 켜고 끌 수 있고, 기본값은 기존 Classic UI입니다. |
| **응답 생성 카드** | 응답을 받는 동안 위쪽 카드에 받은 단어 수와 상태(응답 대기 중 / 추론 중 / 출력 중)가 보입니다. 카드는 끌어서 옮기고 접을 수 있고, 위치는 기기마다 기억합니다. |
| **응답 중에도 이동** | 응답을 받는 동안 설정, 홈, 다른 봇, 다른 채팅으로 갈 수 있습니다. 돌아오면 이어서 보이고, 다른 화면에서도 카드로 멈출 수 있습니다. |
| **끌어다 놓아 가져오기** | 캐릭터 카드(.charx, 카드 PNG 등), 모듈(.risum), 프리셋(.risup) 파일을 창에 끌어다 놓으면 바로 가져옵니다. Windows에서는 이 파일들을 두 번 눌러 열 수도 있습니다. |

RisuAI와 PocketRisu에서 물려받은 기능(여러 AI 서비스 연결, 로어북, 정규식 스크립트, 플러그인 등)은 그대로 쓸 수 있습니다. 처음 시작할 때 RisuAI나 PocketRisu의 `.bin` 백업 파일을 불러올 수 있습니다. (risuai.xyz 웹 버전에서 내보낸 암호화된 백업은 읽지 못합니다.)

## 내려받기와 설치

[최신 릴리스](https://github.com/skylight0331/RisuPost/releases/latest)의 **Assets**에서 기기에 맞는 파일 하나를 받으세요.

| 기기 | 파일 |
|---|---|
| Windows (64비트) | `RisuPost_<버전>_windows_x64-setup.exe` |
| Android 폰 (Android 7.0 이상) | `RisuPost_<버전>_android_arm64.apk` |
| Android 에뮬레이터 (PC에서 돌리는 가상 기기) | `RisuPost_<버전>_android_x86_64-emulator.apk` |

일반 폰에는 `arm64` 파일을 쓰세요. `x86_64-emulator` 파일은 에뮬레이터용입니다.

iPhone·iPad용 실험판은 서명되지 않은 IPA입니다. 설치에는 별도 서명이 필요합니다. [지원 범위와 설치 안내](ios/README.md)를 확인하세요.

### Windows

1. `...windows_x64-setup.exe`를 실행해 설치합니다.
2. "Windows의 PC 보호" 창이 뜨면 **추가 정보 → 실행**을 누릅니다. 코드 서명 인증서가 없는 개인 빌드라서 뜨는 경고입니다.

### Android

1. 폰에서 `...android_arm64.apk`를 받아 엽니다.
2. "출처를 알 수 없는 앱" 설치를 허용하라는 안내가 나오면, APK를 연 앱(브라우저나 파일 앱)에 허용해 줍니다.
3. Play 프로텍트 경고가 뜰 수 있습니다. 개인 빌드라서 그렇습니다.

## 업데이트

- **0.7.0 이상:** 앱 안에서 업데이트합니다. 홈 화면의 "업데이트 가능"을 누르거나 설정 > 앱에서 지금 확인하세요.
  - Windows: 내려받은 뒤 자동으로 설치하고 앱을 다시 켭니다.
  - Android: 처음 한 번은 RisuPost에 "이 출처 허용"이 필요하고, 시스템 설치 확인 창이 뜰 수 있습니다.
- **0.6.3 이하:** 새 설치 파일을 받아 **기존 설치 위에 그대로** 설치하세요. 데이터는 유지됩니다.

## 데이터 지키기

> [!WARNING]
> - 업데이트하거나 다시 설치할 때 **앱 데이터를 지우지 마세요.** 위에 덮어 설치하면 데이터는 그대로 남습니다.
> - **Windows**에서 앱을 제거할 때 나오는 **앱 데이터 삭제**(Delete the application data) 칸을 체크하면 대화와 캐릭터가 모두 지워집니다.
> - **Android**에서 앱을 삭제하거나 시스템 설정에서 앱 데이터를 지우면 데이터도 함께 사라집니다. 업데이트는 삭제하지 말고 위에 설치하세요.
> - 업데이트 전에는 앱의 백업 기능으로 백업을 하나 만들어 두기를 권합니다.

## 기기 간 동기화

각 기기는 데이터를 자기 안에 저장하고 혼자서도 동작합니다. 등록한 기기끼리 연결될 때마다 바뀐 내용을 합치므로, 꺼져 있던 기기는 나중에 켜졌을 때 따라잡습니다.

1. 중심이 될 기기(예: PC)에서 **기기 동기화** 설정을 열고 **"다른 기기가 이 기기와 동기화하도록 허용"** 을 켭니다. 이때 이 기기의 비밀번호를 정합니다.
2. 다른 기기(예: 폰)에서 **기기 추가 → 같은 네트워크에서 기기 찾기**를 누르거나 주소를 직접 입력하고, 1에서 정한 비밀번호를 넣습니다. 새로 설치한 앱이라면 첫 화면의 **"다른 기기에서 가져오기"** 로 시작해도 됩니다.
3. 처음 한 번은 두 기기의 데이터를 어떻게 합칠지 고릅니다(상대 기기 것 가져오기, 양쪽 모두 유지 등).

이후에는 자동으로 합칩니다. 양쪽에서 모두 바뀐 항목은 더 최근에 바뀐 쪽을 남기고, 채팅은 다른 쪽 버전을 "충돌 사본"으로 함께 남깁니다. 결과가 마음에 들지 않으면 "마지막 동기화 전으로 되돌리기"를 쓸 수 있습니다.

<details>
<summary>집 밖에서도 동기화하려면</summary>

양쪽 기기에 Tailscale 같은 사설망 앱을 설치하고 같은 사설망에 연결하세요. 기존 연결에 사설망 주소를 추가하고 **경로 확인**으로 점검할 수 있습니다. PC의 전원이 꺼지거나 운영체제가 앱을 중단한 동안에는 다음 연결까지 기다려야 합니다. 미리 같은 봇을 준비했다면 [파일로 이어가기](docs/ko/mobile-handoff.md#두-기기를-동시에-켜기-어려울-때)로 대화 한 개와 선택한 초안 문장을 암호화해 옮길 수 있습니다. [기기 전환 안내](docs/ko/mobile-handoff.md)에서 저장 확인, 화면이 꺼졌을 때의 동작과 충돌 처리 방법을 확인하세요.

</details>

처음 동기화하기 전에는 양쪽 기기 모두 백업을 만들어 두세요.

## 지금 상태

- **실험적인 프로젝트입니다.** 한 사람이 관리합니다. 소중한 데이터는 꼭 백업해 두세요.
- **개인 빌드입니다.** Windows 설치 파일에는 코드 서명 인증서가 없고, Android APK도 스토어를 거치지 않으므로 설치할 때 경고가 뜰 수 있습니다.
- 앱 안 업데이트는 받은 파일을 확인한 뒤 설치합니다(Windows는 업데이트 서명, Android는 파일 해시와 설치된 앱과 같은 서명인지).
- 문제는 [Issues](https://github.com/skylight0331/RisuPost/issues)에 남겨 주세요. 원본 프로젝트(PocketRisu, RisuAI)에는 RisuPost 문제를 보내지 말아 주세요.

## 소스에서 빌드

<details>
<summary>펼쳐 보기</summary>

필요한 것: Node.js 22.12 이상, pnpm 10, Rust(stable). Windows 앱은 [Tauri 2 준비물](https://v2.tauri.app/start/prerequisites/), Android 앱은 Android SDK·NDK, JDK, `cargo-ndk`, Rust Android 타깃(`rustup target add aarch64-linux-android x86_64-linux-android`)이 더 필요합니다.

**화면(프런트엔드)**

```sh
pnpm install
pnpm build            # dist/
```

**Windows 앱**

```sh
node src-tauri/scripts/prepare-bundle.mjs     # dist/ 를 앱에 넣을 묶음으로
cd src-tauri
pnpm dlx @tauri-apps/cli@2 build --config tauri.bundle.conf.json
```

`tauri.bundle.conf.json`은 앱 안 업데이트용 서명 파일도 만들기 때문에, 자기 서명 키를 `TAURI_SIGNING_PRIVATE_KEY` 환경 변수로 넣어야 합니다. 결과는 `src-tauri/target/release/bundle/nsis/`에 생깁니다.

**Android 앱**

```sh
python android/scripts/stage.py     # Rust 서버(.so)와 dist/ 를 APK에 넣을 자리로
cd android
./gradlew assembleDebug             # app/build/outputs/apk/debug/
```

직접 빌드한 APK는 배포본과 서명이 달라서, 배포본이 설치된 폰에는 위에 덮어 설치되지 않습니다.

공개용 APK는 디버깅을 끈 `assembleRelease`로 만듭니다. 기존 배포용 서명 키를 보유한 관리자는 `./gradlew assembleRelease -Prisupost.signUpgrade=true`로 기존 인증서를 유지하고, `scripts/release/prepare-release.mjs`의 `--previous-apk`에 직전 공개 APK를 지정해 업데이트 호환성을 검사합니다. 키 파일은 저장소에 넣지 마세요.

</details>

## 원본 프로젝트와 라이선스

RisuPost는 다음 프로젝트 위에 만들어졌습니다. 두 프로젝트를 만든 분들께 감사드립니다.

- [**RisuAI**](https://github.com/kwaroran/Risuai) — 원본 앱
- [**PocketRisu**](https://github.com/PocketRisu/PocketRisu) — RisuAI를 자체 호스팅용으로 다듬은 포크. RisuPost는 그 v1.17.0에서 갈라져 나왔습니다.

RisuPost는 두 프로젝트와 무관한 **비공식 포크**이며, 두 프로젝트가 RisuPost를 지원하거나 보증하지 않습니다.

- 라이선스: [GPL-3.0](LICENSE) (원본과 같음)
- 서드파티 플러그인은 이 저장소에 포함되어 있지 않습니다.
- PocketRisu의 원래 README는 [docs/upstream/README.pocketrisu.md](docs/upstream/README.pocketrisu.md)에 보관해 두었습니다. `i18n/` 폴더의 번역 README들과 `docs/` 아래 언어별 안내서도 PocketRisu 것이라 RisuPost와 다른 내용이 있습니다.
