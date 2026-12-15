<h1 align="center">
  <img src="assets/readme/risupost.svg" width="100%" alt="RisuPost" />
</h1>

<p align="center">
  <strong>PC와 폰을 오가는 AI 채팅·롤플레이</strong><br />
  기기에 저장하고 연결되면 동기화합니다.
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="최신 버전" src="https://img.shields.io/github/v/release/skylight0331/RisuPost?label=RisuPost&amp;color=c92c52&amp;labelColor=231e20" /></a>
  <a href="https://github.com/skylight0331/RisuPost/releases"><img alt="전체 다운로드" src="https://img.shields.io/github/downloads/skylight0331/RisuPost/total?label=downloads&amp;color=83415a&amp;labelColor=231e20" /></a>
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-514548?labelColor=231e20" /></a>
</p>

<p align="center">
  <b><a href="https://github.com/skylight0331/RisuPost/releases/latest">내려받기</a></b> ·
  <a href="https://github.com/skylight0331/RisuPost/releases/tag/v1.0.0">1.0.0 변경점</a> ·
  <a href="docs/ko/post-tools.md">사용법</a> ·
  <a href="https://github.com/skylight0331/RisuPost/issues">문제 신고</a><br />
  <strong>한국어</strong> · <a href="README.en.md">English</a>
</p>

PC를 끄고 나와도 폰에 받아 둔 대화는 열립니다. RisuPost에는 기기마다 Rust 서버가 내장되어 있어 별도 서버 설치가 필요 없습니다. 답변과 삽화를 만들 때는 직접 연결한 모델을 사용합니다. 원격 제공자에는 선택한 내용이 전송되며 요금이 발생할 수 있습니다.

[설치](#설치와-첫-대화) · [기기 연결](#폰과-pc에서-이어-쓰기) · [긴 대화](#긴-대화와-무거운-봇) · [백업](#업데이트와-백업) · [빌드](#소스에서-빌드)

## 1.0에서 달라진 대화

> “해 뜨기 전에 등대 앞에서 만나요. 계단이 백스무 개라 조금 숨이 찰 거예요.”

PC에서 등대지기 하람과 나눈 대화를 폰에서 열어 봅니다. 채팅 메뉴에서 세 도구를 쓸 수 있습니다.

<p align="center">
  <img src="assets/readme/assistant-ko.png" width="32%" alt="AI 도우미에서 처음 보여 줄 메시지를 40개에서 20개로 바꾸는 수정안" />
  <img src="assets/readme/memory-ko.png" width="32%" alt="PostMemory의 새벽 약속과 출처 6, 7, 8번" />
  <img src="assets/readme/storyboard-ko.png" width="32%" alt="삽화 목록에 담은 등대 앞과 찻잔 두 장면" />
  <br /><sub>화면을 누르면 확대됩니다. 정식판에 예시 대화와 Echo 모델의 수정안을 넣어 촬영했습니다.</sub>
</p>

- **[AI 도우미](docs/ko/post-tools.md)**에 “채팅을 열면 최근 대사 20개만 보여 줘”라고 부탁합니다. 현재 값과 제안을 비교해 원하는 변경만 적용합니다. 창을 닫기 전까지 되돌릴 수 있습니다. **앱에서 찾기**로 설정과 [CBS 문법](docs/ko/bot-writing.md)을 검색할 때는 모델을 부르지 않습니다.
- **[PostMemory](docs/ko/long-memory.md)**에 약속을 적고 6~8번 대사를 연결합니다. **회상 연습**에 “등대에 뭘 가져가야 하지?”를 입력하면 여행자는 따뜻한 차를, 하람은 망원경을 챙긴다는 기억과 근거를 확인할 수 있습니다. 원문이 바뀌면 연결된 기억의 회상을 보류합니다. [비슷한 뜻을 다른 말로 물으면 놓칠 수 있어](docs/ko/long-memory.md#같은-단서와-다른-표현으로-물었을-때) 중요한 복선에는 검색어를 붙여 두세요.
- **[삽화 만들기](docs/ko/post-tools.md#삽화-한-장-만들기)**에서 새벽 등대와 찻잔을 두 장면으로 담습니다. 외모와 화풍을 정하고 제공자에 보낼 문구를 확인하세요. 최대 여섯 장을 순서대로 만들어 원문 아래에 붙이거나 보관함에서 볼 수 있습니다.

## 설치와 첫 대화

[최신 릴리즈의 **Assets**](https://github.com/skylight0331/RisuPost/releases/latest)에서 기기에 맞는 파일 하나를 받으세요. 파일명 앞부분의 버전 번호는 바뀝니다.

| 기기 | 고를 파일 |
| --- | --- |
| Windows x64 | `windows_x64-setup.exe`로 끝나는 설치 파일 |
| Android 7.0 이상, 64비트 ARM 폰 | `android_arm64.apk`로 끝나는 파일 |
| Android x86_64 에뮬레이터 | `android_x86_64-emulator.apk`로 끝나는 파일 |
| iPhone·iPad, iOS 18 이상 | [개인 서명이 필요한 실험용 IPA](ios/README.md). 시뮬레이터에서 검증했습니다. |

> [!WARNING]
> 다른 앱에서 옮길 때 원본 백업을 따로 보관하세요. **그룹 채팅은 지원하지 않으며** 불러온 데이터에서 해당 항목이 제외됩니다.

1. **처음 시작할 때** 새로 시작하거나, 다른 기기에서 가져오거나, RisuAI·PocketRisu 로컬 `.bin` 백업을 불러옵니다. risuai.xyz의 암호화된 웹 백업은 직접 열 수 없습니다. 웹에서 계정에 데이터를 저장한 경우 **설정 → 데이터 이전 → RisuAI 계정에서 가져오기**를 확인하세요.
2. **모델을 연결합니다.** 설정의 **모델 프리셋**에서 제공자와 모델을 고르고 필요한 API 키를 등록합니다. 채팅을 연 뒤 **채팅 패널 → 이 채팅 → 모델 바인딩**에서 주 모델을 고릅니다. 요약·장면 묘사에 쓸 보조 모델도 지정할 수 있습니다. 기존 **채팅 봇** 설정을 쓰던 분은 해당 모드로 계속 쓸 수 있습니다.
3. **캐릭터를 엽니다.** 직접 만들거나 카드 PNG·`.charx`를 창에 끌어 놓습니다. `.risum` 모듈과 `.risup` 프리셋도 가져올 수 있습니다. Windows에서는 연결된 파일을 두 번 눌러도 됩니다.
4. **첫 메시지를 보냅니다.** 답변 생성 중 홈이나 다른 채팅으로 이동해도 진행 카드에서 상태와 단어 수를 확인하고 멈출 수 있습니다. 카드를 끌어 옮기거나 접어 두세요.

새 기기는 **New UI**로 시작합니다. 이전에 선택한 화면은 기기별로 유지됩니다.

<details>
<summary>PC와 폰에서 홈·채팅 화면 보기</summary>

<p align="center">
  <img src="assets/readme/pc-home.png" alt="PC 홈" width="49%" />
  <img src="assets/readme/pc-chat.png" alt="답변을 생성하는 동안의 PC 채팅 화면" width="49%" />
</p>
<p align="center">
  <img src="assets/readme/phone-home.png" alt="폰 홈" width="34%" />
  <img src="assets/readme/phone-chat.png" alt="폰 채팅" width="34%" />
</p>

예시 대화로 찍은 New UI 화면입니다. 기존 화면은 **설정 → 디스플레이 → New RisuPost UI 사용**을 끄면 볼 수 있습니다.

</details>

## 폰과 PC에서 이어 쓰기

| 상황 | 방법 |
| --- | --- |
| 폰과 PC에서 따로 사용 | [기기 동기화](docs/ko/mobile-handoff.md). 집에서는 Wi-Fi, 밖에서는 Tailscale 같은 사설망으로 연결합니다. |
| PC에 앱을 설치하기 어려울 때 | [휴대폰 서버](docs/ko/phone-server.md)를 켜고 신뢰하는 PC의 Chrome으로 엽니다. 화면 두 개가 폰에 있는 한 저장소를 씁니다. |
| 두 기기를 동시에 켜기 어려울 때 | [파일로 이어가기](docs/ko/mobile-handoff.md#두-기기를-동시에-켜기-어려울-때). 같은 봇에 암호화된 `.risuchat`을 새 대화로 가져옵니다. |

**첫 연결** · 양쪽에서 먼저 백업하세요. PC의 **설정 → 기기 동기화**에서 다른 기기 접속을 허용하고 비밀번호를 정합니다. 폰의 **기기 추가**에서 같은 네트워크를 검색하거나 주소와 포트를 입력합니다. 처음 합칠 때 어느 쪽 데이터를 남길지 읽고 선택하세요.

**대화 넘기기** · 답변과 편집이 끝나면 채팅 메뉴의 **다른 기기로 넘기기**를 누릅니다. 저장을 마치고 이전 화면이 쉬면 받을 기기의 홈에서 해당 대화를 엽니다. 일반 초안은 원래 기기에 남습니다. **초안과 함께 넘기기**를 선택하면 직접 연결한 기기에서 10분 안에 글만 확인해 기존 입력 뒤에 붙일 수 있습니다. 첨부는 제외됩니다.

**집 밖에서** · 등록한 기기에 사설망 주소를 추가하고 **경로 확인**을 누릅니다. 연결 가능한 주소와 실행 중인 상대 서버가 필요합니다. 잠든 PC나 운영체제가 중단한 앱은 다시 연결된 뒤 따라잡습니다. 파일로 옮길 때는 열쇠를 따로 전달하세요. 삽화 원본과 첨부 파일은 동기화나 백업으로 옮깁니다.

## 긴 대화와 무거운 봇

검색한 대사 주변부터 열어 앞뒤로 읽을 수 있습니다. 긴 대화 캡처는 PNG 여러 장을 ZIP 하나로 저장합니다. 느린 봇에서는 **AI 도우미 → 성능 점검**으로 모듈과 플러그인 규모를 살펴보고, 처음 보여 줄 대사 수와 스트리밍 표시 빈도를 조정해 보세요.

| 같은 PC에서 측정한 작업 | 0.11.1 | 1.0 후보 |
| --- | ---: | ---: |
| 메시지 5천 개 파싱 | 33.0 ms | 7.8 ms |
| 사용자 이름 변경 후 저장 응답 확인 | 98.1 ms | 4.6 ms |
| 전체 20만 메시지 중 대화 한 곳 변경 후 반복 동기화 | 1,678 ms | 237 ms |

합성 데이터로 측정한 결과입니다. 플러그인 8개의 준비 시간은 약 1.24초로 비슷했습니다. 실제 폰 성능, 플러그인 코드, 모델과 네트워크에 따라 체감이 달라집니다. [정식판의 1만 메시지·모듈 60개·플러그인 8개 동시 시험과 측정 조건](docs/ko/performance-1.0.0.md)을 확인하세요.

<details>
<summary>봇 제작과 데이터 관리에 유용한 기능</summary>

- **캐릭터와 세계관** · 페르소나, 로어북, 대체 인사말, 프롬프트와 모델 프리셋, [CBS 표현식](docs/ko/bot-writing.md)을 조합합니다.
- **긴 이야기** · 채팅별 노트와 북마크를 남기고, 대화를 분기하고, [기억 카드의 변경 기록](docs/ko/long-memory.md)을 확인합니다.
- **확장과 표현** · 모듈, 정규식, 트리거, 플러그인, 번역, TTS, 인레이 이미지와 테마를 설정합니다. 신뢰하는 제작자의 확장만 사용하세요.
- **정리** · [잘 쓰지 않는 봇을 비활성화](docs/ko/deactivate-characters.md)하거나 **설정 → 시스템**에서 [플러그인 저장소](docs/ko/plugin-storage.md), 백업, 요청 기록과 용량을 확인합니다.

</details>

## 업데이트와 백업

> [!IMPORTANT]
> 업데이트나 첫 동기화 전에 각 기기의 **설정 → 시스템 → 백업**에서 별도 사본을 보관하세요. Windows 제거 화면에서 **앱 데이터 삭제**를 선택하거나 Android에서 앱을 삭제·초기화하면 로컬 대화도 지워집니다. 업데이트할 때는 기존 설치 위에 설치하세요.

**Windows·Android 0.7.0 이상**은 홈의 업데이트 알림이나 **설정 → 앱 → 지금 확인**을 사용합니다. 그보다 오래된 버전은 최신 설치 파일로 덮어 설치하세요. iOS는 같은 도구와 계정으로 새 IPA에 다시 서명해야 합니다.

<details>
<summary>설치 경고, 앱 서명과 동기화 복구</summary>

- 개인이 관리하는 비공식 빌드입니다. Windows 설치 파일에는 코드 서명 인증서가 없어 SmartScreen 경고가 나올 수 있습니다. 앱 안에서 업데이트할 때는 별도의 업데이트 서명을 확인합니다.
- Android APK는 스토어 외부 설치 파일입니다. 시스템에서 해당 출처의 설치 권한을 요청할 수 있습니다. 앱 업데이트는 파일 해시와 기존 앱 서명을 확인합니다. 시작 화면이 멈추면 Android System WebView와 Chrome의 업데이트를 확인하세요.
- 파일을 직접 받았다면 릴리즈의 `SHA256SUMS.txt`와 대조하세요. `.sig`와 업데이트용 JSON은 앱에서 사용합니다.
- 동기화 때 서로 다른 변경이 있으면 최신 변경을 우선하고 충돌한 대화는 사본도 남깁니다. 두 사본과 **마지막 동기화 전으로 되돌리기**를 확인한 뒤 정리하세요.
- 오류는 [RisuPost Issues](https://github.com/skylight0331/RisuPost/issues)에 기기, 버전과 재현 순서를 남겨 주세요. 로그나 화면에서 API 키, 비밀번호와 개인 대화를 지워 주세요.

</details>

## 소스에서 빌드

<details>
<summary>프런트엔드 · Windows · Android 빌드 방법</summary>

Node.js 22.12 이상, pnpm 10과 Rust(stable)가 필요합니다. Windows 앱은 [Tauri 2 준비물](https://v2.tauri.app/start/prerequisites/), Android 앱은 Android SDK·NDK, JDK, `cargo-ndk`, Rust Android 타깃(`rustup target add aarch64-linux-android x86_64-linux-android`)이 더 필요합니다.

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

iOS와 iPadOS의 빌드·개인 서명, 시뮬레이터 시험은 [iOS 안내](ios/README.md)를 참고하세요.

</details>

## 원본 프로젝트와 라이선스

RisuPost는 [RisuAI](https://github.com/kwaroran/Risuai)에서 출발한 [PocketRisu](https://github.com/PocketRisu/PocketRisu) v1.17.0의 **비공식 포크**입니다. 두 프로젝트를 만든 분들께 감사합니다. RisuPost는 독립적으로 운영하며 두 프로젝트의 지원이나 보증을 받지 않습니다.

원본과 같은 [GPL-3.0](LICENSE)을 따릅니다. 외부 제작자의 플러그인은 포함하지 않습니다. [PocketRisu 원본 README](docs/upstream/README.pocketrisu.md), `i18n/`의 번역본과 일부 이전 안내서는 RisuPost의 메뉴나 동작과 다를 수 있습니다.
