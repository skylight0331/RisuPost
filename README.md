<h1 align="center">
  <img src="assets/readme/risupost.svg" width="100%" alt="RisuPost" />
</h1>

<p align="center">
  <strong>PC와 폰을 오가는 AI 채팅·롤플레이</strong><br />
  한 번 연결한 모델로, 폰에서 쓰던 대화를 PC에서도 그대로.
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="최신 버전" src="https://img.shields.io/github/v/release/skylight0331/RisuPost?label=RisuPost&amp;color=c92c52&amp;labelColor=231e20" /></a>
  <a href="https://github.com/skylight0331/RisuPost/releases"><img alt="전체 다운로드" src="https://img.shields.io/github/downloads/skylight0331/RisuPost/total?label=downloads&amp;color=83415a&amp;labelColor=231e20" /></a>
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-514548?labelColor=231e20" /></a>
</p>

<p align="center">
  <b><a href="https://skylight0331.github.io/RisuPost/app/">웹에서 바로 시작</a></b> ·
  <b><a href="https://github.com/skylight0331/RisuPost/releases/latest">내려받기</a></b> ·
  <a href="docs/ko/story-tools.md">2.1.0 사용법</a> ·
  <a href="docs/ko/post-tools.md">삽화 사용법</a> ·
  <a href="docs/ko/risuregion.md">RisuRegion</a> ·
  <a href="https://github.com/skylight0331/RisuPost/issues">문제 신고</a><br />
  <strong>한국어</strong> · <a href="README.en.md">English</a>
</p>

**좋아하는 캐릭터와 대화를 시작하는 데 설정을 전부 배울 필요는 없습니다.** 모델을 연결하고 캐릭터 카드를 열면 준비가 끝납니다. 필요한 설정은 AI 도우미로 찾고, 간직하고 싶은 장면은 삽화로 남기세요.

설치판은 앱 안의 서버에, 브라우저 단독판은 이 기기의 브라우저에 대화를 저장합니다. 답변과 그림은 직접 고른 모델이 만듭니다. 외부 서비스에 보낸 내용은 해당 서비스가 처리하며 요금이 발생할 수 있습니다.

[설치](#설치와-첫-대화) · [기기 연결](#폰과-pc에서-이어-쓰기) · [긴 대화](#긴-대화와-무거운-봇) · [백업](#업데이트와-백업) · [빌드](#소스에서-빌드)

## 2.1.0에서 달라진 점

- **[채팅과 로어북 검색](docs/ko/story-tools.md#채팅과-로어북에서-찾기)**에서 같은 답변에 반복되는 단어도 한 곳씩 찾아 고치세요. PC에서는 Ctrl/⌘ + F, 휴대폰에서는 상단 **⋯ → 채팅 · 로어북 검색**으로 엽니다.
- **[원클릭 이사](docs/ko/story-tools.md#원클릭-이사)**에서 Haejeok, RisuNest, RisuBard의 페르소나와 모듈을 더 잘 찾고 대화와 그림을 묶어 옮깁니다.
- **[읽기와 이야기 도구](docs/ko/story-tools.md)**에서 채팅과 비주얼노벨의 픽셀 배경을 따로 켜세요. 비주얼노벨의 시점과 인물 연출, 만화의 컷 구성을 다듬고, 지난 이야기는 읽은 지점까지만 돌아봅니다.
- **[삽화](docs/ko/post-tools.md)**에서 장면별로 인물의 외형과 의상, 참조할 영역을 정하고 시안을 비교할 수 있습니다. 휴대폰의 상단 버튼과 메시지·입력창 메뉴도 정리했습니다.

## 2.0.0에서 달라진 점

- **긴 답변에서 바로 수정**하려면 고칠 문단을 가리키거나 탭하세요. 연필을 누르면 그 자리에서 원문을 편집하고 되돌릴 수 있습니다.
- **[읽기와 이야기 도구](docs/ko/story-tools.md)**에서 채팅을 한 쪽씩 읽거나 비주얼노벨 화면 10종으로 재생하세요. 읽은 지점까지의 지난 이야기, 세계관 위키, 인물관계도와 연표를 볼 수 있습니다.
- **웹툰 · 망가**에서 고른 장면을 콘티로 만들고, 직접 가져온 그림이나 NovelAI V5 원화에 말풍선을 얹어 저장하세요. **답변 교정**에서는 실수가 의심되는 구절만 골라 고칠 수 있습니다. 자동 정리와 교정은 처음에 꺼져 있습니다.
- **[원클릭 이사](docs/ko/story-tools.md#원클릭-이사)**로 이전 저장소에서 원하는 대화만 추가할 수 있습니다. 설정 홈은 다섯 분류로 나누고, 자주 쓰는 페이지 고정과 최근 설정을 넣었습니다. 목록 맨 위의 **예전 레이아웃으로 돌아가기**로 기존 설정창도 쓸 수 있습니다.
- 긴 답변을 편집하거나 다른 곳에 초점을 옮길 때 화면 전체가 위로 밀리고 아래가 비는 문제를 고쳤습니다.

## 1.7.1에서 달라진 점

- **[New UI 테마 40개](themes/new-ui/README.md)**를 기본형 20개와 전용형 20개로 나눴습니다. 테마 파일이나 묶음 ZIP을 놓으면 첫 테마가 적용되고 나머지는 목록에 저장됩니다. 가져오기 버튼으로는 여러 파일을 함께 추가할 수 있습니다.
- **[메시지에서 삽화와 만화 만들기](docs/ko/post-tools.md#삽화-한-장-만들기)**에서 자동 생성, 로어북 인물 태그, 그림체 프리셋과 네 칸의 프롬프트를 설정하세요. NovelAI V5 Full·Curated는 인물별 프롬프트와 참조 이미지를 지원합니다.
- **[모바일 앱 잠금](docs/ko/post-tools.md#모바일-앱-잠금)**을 켜면 Android와 iPhone·iPad에서 앱을 다시 열 때 기기 암호나 생체 인증을 요청합니다.

## 1.7.0에서 달라진 점

- **긴 대화에서 다음 답변을 더 빨리 준비합니다.** 바뀌지 않은 메시지의 토큰 수를 재사용하고, 전송 범위에서 빠지는 이미지 원본은 가능한 한 읽지 않습니다. 로어북이 다른 항목을 연쇄적으로 불러올 때도 같은 문장을 반복해서 찾는 일을 줄였습니다.
- **답변을 받거나 예전 메시지를 고칠 때도 작업량이 줄었습니다.** 스트리밍 중에는 이전 메시지의 표시 결과를 보존하고, 틀린 이미지 이름을 매번 다시 찾지 않습니다. 대화를 다시 열 때 불필요한 사본 검사를 멈추고, 서버도 1.7.0으로 업데이트하면 조건에 따라 수정한 메시지만 보냅니다.
- **PostCBS가 기본 엔진입니다.** 인벤토리와 상태창처럼 같은 목록이나 변수를 반복해서 읽는 봇에 유용합니다. 예전 봇의 표시가 달라지면 **설정 → 더 많은 설정 → 고급 설정 → 프롬프트·생성 → 이전 RapidCBS로 돌아가기**를 누르세요. 같은 화면에서 JavaScript도 선택할 수 있습니다.
- **PostMemory를 제거했습니다.** 이전에 저장한 원본은 기존 대화에 남지만 새 버전에서 기억 카드를 관리하거나 답변에 자동으로 넣지 않습니다. Hypa V3 요약 기능은 계속 사용할 수 있습니다. 업데이트 전에 전체 백업을 만들어 두세요.
- **처음 실행할 때 불러오는 언어 자료를 줄였습니다.** 한국어와 영어 외 여섯 언어는 필요할 때 불러옵니다. 브라우저 단독판은 오프라인 전환을 위해 여덟 언어를 모두 저장합니다. [성능 비교표](https://skylight0331.github.io/RisuPost/patch-notes/1.7.0/#performance) · [기능별 시험 조건](docs/ko/performance-implementation-1.6.4.md)

## 1.6.4에서 달라진 점

- **플러그인이 쓰기 권한을 요청하면 허용 여부를 직접 선택합니다.** `dbWrite`를 요청하자마자 꺼지던 V3 플러그인을 다시 켜 보세요. 기존에 DB 읽기를 허용했어도 쓰기는 따로 묻습니다. 권한 창이 열린 동안 대상 데이터가 바뀌었다면 다시 읽은 뒤 저장해 주세요.
- **임베딩 검색을 지원합니다.** `embedding`을 허용하면 플러그인이 설정된 모델로 비슷한 문장을 찾을 수 있습니다. 외부 모델을 사용하면 텍스트가 제공업체에 전송되고 요금이 발생할 수 있습니다.
- **잘못 거부했다면** 설정 → 플러그인에서 해당 플러그인의 메뉴를 열어 **권한 응답 초기화**를 누르세요. 다음에 권한을 요청할 때 다시 선택할 수 있습니다. [개발자용 권한 목록](plugins.md#permissions)

## 1.6.3에서 달라진 점

- **네 번 재연결한 뒤에도 상대 기기를 계속 찾습니다.** 양쪽 앱을 업데이트하고 [자동 동기화](docs/ko/mobile-handoff.md)를 켜세요. 두 기기가 각각 홈, 기기 동기화, 쉬는 중 화면 중 어디에 있어도 저장한 변경을 주고받습니다.
- **큰 파일은 끊긴 지점부터 이어받습니다.** 양쪽이 모두 1.6.3 이상이면 8 MiB가 넘는 이미지와 첨부 파일을 나누어 전송합니다. **전송 상세**에서 이름과 방향, 현재 전송량과 누적 진행률을 확인할 수 있습니다.
- **긴 대화에서 최신 메시지를 먼저 표시합니다.** 앱을 열 때와 대화를 전환할 때 같은 기록을 반복해서 읽고 계산하는 작업을 줄였습니다.

## 이어 쓰기

- **중요한 대사에 북마크를 남기세요.** 이후 대화에서 다시 볼 내용은 채팅 노트에 정리할 수 있습니다.
- **폰에서 쓰던 채팅을 PC 앱으로 여세요.** [휴대폰 서버](docs/ko/phone-server.md) 주소를 입력하고 **앱에서 열기**를 누르면 Windows와 Linux 앱 안에 전용 창이 열립니다. 그 창에서 쓴 대화는 휴대폰에 저장됩니다.

## 매일 쓰는 기능

- **자리를 옮겨도 같은 대화.** [휴대폰 서버](docs/ko/phone-server.md)를 켜면 PC 앱이나 브라우저에서 폰에 있는 채팅을 엽니다. 활성 기기는 초록색으로 표시되고, 다른 화면은 편집 전에 알려 줍니다.
- **읽던 곳에서 바로 답장.** 위로 스크롤해도 입력창이 아래에 남습니다. 모바일 앱은 백그라운드에서 수신량과 진행 단계를 알리고, 답변이 완성되면 소리로 알려 줍니다. 시스템 알림 권한과 앱 실행 상태에 따라 달라집니다.
- **설정을 헤매는 시간 줄이기.** 홈·채팅·설정의 [AI 도우미](docs/ko/post-tools.md)에서 사용법을 무료로 검색하거나 모델이 제안한 변경을 확인하고 적용하세요. 왼쪽 홈과 페르소나 사이에서 **프롬프트**를 바로 열 수 있습니다.
- **같은 인물, 다양한 장면.** [삽화](docs/ko/post-tools.md#같은-인물로-여러-시안-만들기)에 인물과 의상을 저장하고 구도·조명·참조 그림을 바꿔 보세요. 시안을 네 장까지 비교하거나 1~6컷 만화로 만들고 말풍선을 고칠 수 있습니다. 컷 수는 직접 범위를 정하거나 자동으로 맡기세요.
- **Mac과 Linux에서도.** Mac은 DMG, Linux는 Debian 패키지와 AppImage로 설치하세요. [개인용 웹 서버](docs/ko/web.md)는 Windows와 Linux에서 실행할 수 있습니다. iPhone은 서명 없이 Safari에서도 열 수 있습니다.

<details>
<summary>AI 도우미와 삽화 화면 사용법</summary>

<p align="center">
  <img src="assets/readme/assistant-ko.png" width="46%" alt="AI 도우미에서 처음 보여 줄 메시지를 40개에서 20개로 바꾸는 수정안" />
  <img src="assets/readme/illustrations-ko.jpg" width="46%" alt="삽화 설정의 자동 삽화와 그림체 프리셋, 프롬프트 입력란" />
  <br /><sub>AI 도우미 1.0과 삽화 설정 1.7.1의 예시 화면입니다. 이미지를 누르면 확대됩니다.</sub>
</p>

- **[AI 도우미](docs/ko/post-tools.md)**는 설정과 [CBS 문법](docs/ko/bot-writing.md)을 기기 안에서 찾습니다. 모델에 보낼 자료는 직접 고르고, 변경안은 항목별로 검토하고 창을 닫기 전까지 되돌릴 수 있습니다.
- **[삽화](docs/ko/post-tools.md#삽화-한-장-만들기)**는 채팅 메시지의 그림 아이콘으로 생성합니다. 결과를 본문 아래에 붙여도 대사 원문은 유지됩니다.

</details>

## 설치와 첫 대화

**iPhone만 있다면** Safari에서 [웹판 열기](https://skylight0331.github.io/RisuPost/app/) → **공유 → 홈 화면에 추가** → 새 아이콘에서 시작하세요. PC나 서명이 필요 없습니다. **오프라인 열기 준비 완료**가 뜨면 저장한 대화를 연결 없이 읽을 수 있습니다. [모델 연결과 암호화 백업](docs/ko/web.md)을 확인하세요. 이 웹판은 1.1.0 출시 후 별도로 공개했습니다.

[최신 릴리즈의 **Assets**](https://github.com/skylight0331/RisuPost/releases/latest)에서 기기에 맞는 파일 하나를 받으세요. 파일명 앞부분의 버전 번호는 바뀝니다.

| 기기 | 고를 파일 |
| --- | --- |
| Windows x64 | `windows_x64-setup.exe`로 끝나는 설치 파일 *(설치·실행 시 WebView2 오류가 나면 Microsoft Edge WebView2 Evergreen Standalone Installer x64를 설치하거나 아래 `RisuPost-Web`을 사용하세요. Chrome 재설치나 기본 브라우저 변경은 영향을 주지 않습니다.)* |
| Mac, macOS 15 이상 | Apple Silicon과 Intel 공용 `macos_universal.dmg` |
| Android 7.0 이상, 64비트 ARM 폰, 최신 System WebView | `android_arm64.apk`로 끝나는 파일 |
| Android x86_64 에뮬레이터 | `android_x86_64-emulator.apk`로 끝나는 파일 |
| iPhone·iPad, iOS 18 이상 | [개인 서명이 필요한 실험용 IPA](ios/README.md). 시뮬레이터에서 검증했습니다. |
| Linux x86_64 | 설치는 `linux_amd64.deb`, 한 파일로 실행하려면 `linux_x86_64.AppImage` |
| 개인용 웹 서버 | [Windows x64 · Linux x64 · Linux ARM64](docs/ko/web.md) |

**Mac에 설치하려면** DMG를 열고 **RisuPost**를 **응용 프로그램(Applications)** 폴더로 드래그하세요. 디스크 이미지를 추출한 뒤 응용 프로그램에서 RisuPost를 엽니다. AltStore나 주기적인 재서명은 필요 없습니다.

Mac 앱은 임시 서명(ad hoc)으로 빌드하며 Apple의 개발자 ID 서명과 공증을 받지 않았습니다. 처음 열 때 개발자 확인 경고가 뜨면 공식 릴리스의 `SHA256SUMS.txt`와 파일을 대조하세요. 출처와 파일을 신뢰할 때만 **시스템 설정 → 개인정보 보호 및 보안 → 그래도 열기**를 선택하세요. [Apple의 안전한 앱 실행 안내](https://support.apple.com/ko-kr/102445)

> [!WARNING]
> 다른 앱에서 옮길 때 원본 백업을 따로 보관하세요. **그룹 채팅은 지원하지 않으며** 불러온 데이터에서 해당 항목이 제외됩니다.

1. **처음 시작할 때** 새로 시작하거나, 다른 기기에서 가져오거나, RisuAI·PocketRisu 로컬 `.bin` 백업을 불러옵니다. risuai.xyz의 암호화된 웹 백업은 직접 열 수 없습니다. 웹에서 계정에 데이터를 저장한 경우 **설정 → 데이터 이전 → RisuAI 계정에서 가져오기**를 확인하세요.
2. **모델을 연결합니다.** 설정의 **모델 프리셋**에서 제공자와 모델을 고르고 필요한 API 키를 등록합니다. 채팅을 연 뒤 **채팅 패널 → 이 채팅 → 모델 바인딩**에서 주 모델을 고릅니다. 요약·장면 묘사에 쓸 보조 모델도 지정할 수 있습니다. 기존 **채팅 봇** 설정을 쓰던 분은 해당 모드로 계속 쓸 수 있습니다.
3. **캐릭터를 엽니다.** 직접 만들거나 카드 PNG·`.charx`를 창에 끌어 놓습니다. `.risum` 모듈과 `.risup` 프리셋도 가져올 수 있습니다. Windows에서는 연결된 파일을 두 번 눌러도 됩니다.
4. **첫 메시지를 보냅니다.** 답변 생성 중 홈이나 다른 채팅으로 이동해도 진행 카드에서 상태와 단어 수를 확인하고 멈출 수 있습니다. 카드를 끌어 옮기거나 접어 두세요.

새 기기는 **New UI**로 시작합니다. 이전에 선택한 화면은 기기별로 유지됩니다. Linux에서는 내려받은 폴더에서 `sudo apt install ./RisuPost_2.1.0_linux_amd64.deb`로 설치하거나, AppImage 파일 속성에서 실행을 허용한 뒤 여세요.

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

**설정 → 디스플레이 → 현재 테마 프리셋 → New UI 테마**에서 [테마 20종과 프리셋 40개](themes/new-ui/README.md)를 비교할 수 있습니다. **New UI 기본형**은 기존 화면 배치를 유지하고 **테마 전용형**은 테마별 사이드바와 대화 도구를 사용합니다. 두 버전은 각각 저장됩니다.

</details>

## 폰과 PC에서 이어 쓰기

| 상황 | 방법 |
| --- | --- |
| 휴대폰 한 곳에 저장 · 기본 | [휴대폰 서버](docs/ko/phone-server.md)를 켜고 PC에서 **앱에서 열기** 또는 **브라우저로 열기**를 선택합니다. 두 화면이 폰에 있는 한 저장소를 씁니다. |
| 폰과 PC에서 따로 사용 | [두 기기 동기화](docs/ko/mobile-handoff.md). 집에서는 Wi-Fi, 밖에서는 Tailscale 같은 사설망으로 연결합니다. |
| PC에 저장된 대화를 iPhone에서 열기 | [PC 앱으로 공유하거나 개인용 웹 서버 사용](docs/ko/web.md). Safari에서 열고 홈 화면에 추가합니다. |
| 두 기기를 동시에 켜기 어려울 때 | [파일로 이어가기](docs/ko/mobile-handoff.md#두-기기를-동시에-켜기-어려울-때). 같은 봇에 암호화된 `.risuchat`을 새 대화로 가져옵니다. |

폰의 **설정 → 기기 동기화 → 휴대폰 서버**에서 주소를 선택하고 서버를 켜세요. PC 앱의 같은 메뉴에 주소를 입력하고 **앱에서 열기**를 누릅니다. 두 화면의 인증서 지문이 일치하면 새 창에 접속 비밀번호를 입력하세요. **활성 기기 · 이 화면** 표시가 있는 곳에서 편집하세요. 비활성 화면에서 수정한 내용은 저장되지 않을 수 있습니다.

<details>
<summary>각 기기에 저장하고 동기화하려면</summary>

**첫 연결** · 양쪽에서 먼저 백업하세요. PC의 **설정 → 기기 동기화 → 두 기기 동기화**에서 다른 기기 접속을 허용하고 비밀번호를 정합니다. 폰의 **기기 추가**에서 같은 네트워크를 검색하거나 주소와 포트를 입력합니다. 처음 합칠 때 어느 쪽 데이터를 남길지 읽고 선택하세요.

**대화 넘기기** · 답변과 편집이 끝나면 채팅 메뉴의 **다른 기기로 넘기기**를 누릅니다. 저장을 마치고 이전 화면이 쉬면 받을 기기의 홈에서 해당 대화를 엽니다. 일반 초안은 원래 기기에 남습니다. **초안과 함께 넘기기**를 선택하면 직접 연결한 기기에서 10분 안에 글만 확인해 기존 입력 뒤에 붙일 수 있습니다. 첨부는 제외됩니다.

**집 밖에서** · 등록한 기기에 사설망 주소를 추가하고 **경로 확인**을 누릅니다. 연결 가능한 주소와 실행 중인 상대 서버가 필요합니다. 잠든 PC나 운영체제가 중단한 앱은 다시 연결된 뒤 따라잡습니다. 파일로 옮길 때는 열쇠를 따로 전달하세요. 삽화 원본과 첨부 파일은 동기화나 백업으로 옮깁니다.\n\n</details>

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
- **긴 이야기** · 채팅별 노트와 북마크를 남기고, 원하는 지점에서 대화를 분기할 수 있습니다.
- **확장과 표현** · 모듈, 정규식, 트리거, 플러그인, 번역, TTS, 인레이 이미지와 테마를 설정합니다. 신뢰하는 제작자의 확장만 사용하세요.
- **정리** · [잘 쓰지 않는 봇을 비활성화](docs/ko/deactivate-characters.md)하거나 **설정 → 시스템**에서 [플러그인 저장소](docs/ko/plugin-storage.md), 백업, 요청 기록과 용량을 확인합니다.

</details>

## 업데이트와 백업

> [!IMPORTANT]
> 업데이트나 첫 동기화 전에 각 기기의 **설정 → 시스템 → 백업**에서 별도 사본을 보관하세요. Windows 제거 화면에서 **앱 데이터 삭제**를 선택하거나 Android에서 앱을 삭제·초기화하면 로컬 대화도 지워집니다. 업데이트할 때는 기존 설치 위에 설치하세요.

**Mac**에서는 RisuPost를 종료하고 새 DMG의 앱으로 응용 프로그램 폴더의 기존 앱을 교체하세요. 기본 데이터는 `~/Library/Application Support/app.risupost.desktop/`에 따로 저장됩니다.

**Windows·Android 0.7.0 이상**은 홈의 업데이트 알림이나 **설정 → 앱 → 지금 확인**을 사용합니다. 그보다 오래된 버전은 최신 설치 파일로 덮어 설치하세요. iOS는 같은 도구와 계정으로 새 IPA에 다시 서명해야 합니다. Linux와 개인용 웹 서버는 백업 후 새 패키지로 업데이트합니다. 브라우저 단독판은 **이 기기 저장 및 백업**에서 `.risuweb` 백업을 받은 뒤 **저장 후 업데이트**를 누르세요.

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
<summary>프런트엔드 · Windows · macOS · Linux · 웹 · Android · iOS 빌드 방법</summary>

Node.js 22.12 이상, pnpm 10과 Rust(stable)가 필요합니다. Windows 앱은 [Tauri 2 준비물](https://v2.tauri.app/start/prerequisites/), Android 앱은 Android SDK·NDK, JDK, `cargo-ndk`, Rust Android 타깃(`rustup target add aarch64-linux-android x86_64-linux-android`)이 더 필요합니다.

**화면(프런트엔드)**

```sh
pnpm install
pnpm build            # dist/
pnpm build:web        # dist-web/ · 서버 없이 /RisuPost/app/에서 실행
```

**Windows 앱**

```sh
node src-tauri/scripts/prepare-bundle.mjs     # dist/ 를 앱에 넣을 묶음으로
cd src-tauri
pnpm dlx @tauri-apps/cli@2 build --config tauri.bundle.conf.json
```

`tauri.bundle.conf.json`은 앱 안 업데이트용 서명 파일도 만들기 때문에, 자기 서명 키를 `TAURI_SIGNING_PRIVATE_KEY` 환경 변수로 넣어야 합니다. 결과는 `src-tauri/target/release/bundle/nsis/`에 생깁니다.

**Mac 앱과 공용 DMG**

Xcode 명령줄 도구가 설치된 Mac에서 프런트엔드를 빌드한 뒤 저장소 루트에서 실행합니다.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
node src-tauri/scripts/prepare-bundle.mjs
pnpm dlx @tauri-apps/cli@2.13.1 build --ci --target universal-apple-darwin --bundles app,dmg -- --locked
```

DMG는 `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`에 생성됩니다. [macOS 빌드](.github/workflows/macos.yml)는 같은 DMG를 Apple Silicon과 Intel에서 각각 설치하고 실행합니다. 두 검사가 모두 통과하면 `RisuPost-macos-universal` 산출물을 풀고 해당 폴더를 `prepare-release.mjs`의 `--macos`에 지정합니다.

**Linux 앱과 개인용 웹 서버**

[Tauri의 Linux 의존성](https://v2.tauri.app/start/prerequisites/)을 설치한 뒤 저장소 루트에서 실행합니다. [빌드와 실행 검사](.github/workflows/linux.yml)도 참고하세요.

```sh
node src-tauri/scripts/prepare-bundle.mjs
pnpm dlx @tauri-apps/cli@2.13.1 build --ci --bundles deb,appimage -- --locked
cargo build --locked --release --manifest-path server/rust/Cargo.toml -p risupost-server-bin --features personal-web --bin risupost-web
python3 scripts/release/package_web.py --exe server/rust/target/release/risupost-web --out release/web
```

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
