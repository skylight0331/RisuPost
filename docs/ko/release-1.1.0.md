# RisuPost 1.1.0

**폰에 두고 PC에서 바로 열거나, 두 기기에 각각 저장하세요.** Linux 앱과 개인용 웹 버전이 추가됐습니다. iPhone에서는 Safari로 접속해 홈 화면에 추가할 수 있습니다.

## 업데이트 전에

각 기기의 **설정 → 시스템 → 백업**에서 사본을 보관하세요. 기존 Windows·Android 앱은 삭제하지 말고 업데이트하세요. Android에서는 Android System WebView와 Chrome도 최신 버전으로 유지하세요. 이미 연결된 두 기기의 동기화 설정은 유지됩니다.

## 달라진 사용법

- **설정 → 기기 동기화**를 처음 열면 **휴대폰 서버**가 먼저 보입니다. 신뢰할 수 있는 Wi-Fi나 Tailscale에서 주소를 선택하고 직접 켜세요. PC 브라우저로 접속하면 휴대폰에 바로 저장합니다. 두 기기에 사본이 필요하면 **두 기기 동기화**를 고르세요.
- **활성 기기 · 이 화면**을 확인하고 편집하세요. 비활성 기기에서도 화면을 계속 사용할 수 있지만 편집과 초안이 저장되지 않을 수 있습니다. 원래 기기에서 저장을 마친 뒤 쓸 기기를 활성화하세요.
- 채팅을 위로 스크롤해도 **입력창이 아래에 고정**됩니다. 이전에 끈 설정은 유지합니다. 홈·채팅·설정에서 **AI 도우미**를 열고 New UI 왼쪽에서 **프롬프트**를 바로 찾을 수 있습니다.
- 모바일 앱에서 시스템 알림을 허용하면 백그라운드에서 답변 진행 단계와 수신량을 확인하고 완료 알림을 받을 수 있습니다. 잠금 화면의 답변 미리보기는 기본으로 꺼져 있습니다. 소리는 기기 설정을 따릅니다.
- **삽화**에서 인물·의상, 구도, 조명, 컷 구성과 태그 치환을 정하고 화풍을 저장하거나 파일로 옮기세요. 지원하는 제공자에 참조 그림을 보낼 수 있습니다. 최대 4개 시안을 비교하거나 6장면을 순서대로 그립니다. 요청마다 비용이 생길 수 있습니다. 보관함에 내 그림을 넣고 즐겨찾기와 검색으로 관리하세요.

<details>
<summary>휴대폰 화면으로 보기</summary>

| AI 도우미 | 삽화 편집 |
| --- | --- |
| ![AI 도우미의 대화, 앱에서 찾기, 성능 점검](../../assets/readme/v1.1/assistant-mobile.png) | ![장면과 화풍, 시안 수를 고르는 삽화 편집기](../../assets/readme/v1.1/illustration.png) |
| **장면 목록** | **다른 화면에서 이어 쓰기** |
| ![장면을 순서대로 만들고 각 메시지에 표시하는 설정](../../assets/readme/v1.1/storyboard.png) | ![비활성 화면에서 이어 쓰거나 계속 둘러보는 선택지](../../assets/readme/v1.1/inactive.png) |

</details>

## 어떤 파일을 받나요?

| 기기 | 파일 이름 |
| --- | --- |
| Windows x64 | `windows_x64-setup.exe`로 끝나는 설치 파일 |
| Android 64비트 ARM 폰 | `android_arm64.apk`로 끝나는 파일 |
| Android x86_64 에뮬레이터 | `android_x86_64-emulator.apk`로 끝나는 파일 |
| Linux x86_64 | `linux_amd64.deb` 또는 실행 권한을 준 `linux_x86_64.AppImage` |
| 개인용 웹 서버 | `web_windows_x64.zip` 또는 `web_linux_x64.tar.gz` |
| iOS 18 이상 | Safari 접속 또는 개인 서명이 필요한 실험용 `.ipa` |

웹은 직접 실행하는 개인용 서버입니다. 앱에서 공유한 저장소와 별도 웹 패키지의 저장소는 구분됩니다. 처음에는 서버를 실행한 기기에서 비밀번호를 만드세요. 외부 접속에는 실행 중인 서버와 연결 가능한 사설망이 필요합니다. 운영체제가 앱을 중지하면 동기화·생성·알림도 멈출 수 있습니다. iOS 앱은 시뮬레이터로 시험한 실험판입니다.

[기기 연결](https://github.com/skylight0331/RisuPost/blob/v1.1.0/docs/ko/mobile-handoff.md) · [웹과 iPhone](https://github.com/skylight0331/RisuPost/blob/v1.1.0/docs/ko/web.md) · [AI 도우미와 삽화](https://github.com/skylight0331/RisuPost/blob/v1.1.0/docs/ko/post-tools.md) · [English](https://github.com/skylight0331/RisuPost/blob/v1.1.0/README.en.md)
