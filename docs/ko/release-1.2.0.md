# RisuPost 1.2.0

**예전 약속은 남은 일과 끝난 일로 나누고, 폰에서 쓰던 채팅은 PC 앱으로 이어 가세요.**

[다운로드](https://github.com/skylight0331/RisuPost/releases/tag/v1.2.0) · [설치 없이 웹에서 시작](https://skylight0331.github.io/RisuPost/app/) · [PostMemory 사용법](https://github.com/skylight0331/RisuPost/blob/v1.2.0/docs/ko/long-memory.md)

## PostMemory

처음이라면 채팅에서 **PostMemory → 이 채팅에 균형 적용**만 눌러 보세요. 긴 대화에서 밀려난 원문과 저장한 기억을 기기에서 찾습니다. 검색 자체에는 모델을 따로 호출하지 않아요. 실제 답변에 포함된 기억은 입력 토큰을 사용합니다.

| 하고 싶은 일 | 이렇게 해 보세요 |
| --- | --- |
| 오래된 대화 정리 | **검토함 → 한 번에 정리**에서 주요 문장을 고르세요. 후보가 이미 있으면 **후보 더 찾기**를 먼저 누릅니다. |
| 예전 약속 이어 가기 | **시점·내용 수정**에서 그때의 사건, 아직 남은 약속, 끝난 약속을 구분하세요. |
| AI가 잘못 요약한 내용 확인 | **원문 대조 필요**가 붙은 후보에서 인용문을 비교하고 수정하세요. |
| 실제로 무엇을 기억하는지 보기 | **회상 연습**으로 미리 확인하고 전송 후 **직전 회상**에서 근거를 살펴보세요. |

이번 버전에서는 과거 사건으로 표시한 문장의 위치를 확인할 수 있으면 같은 답변의 다른 정보도 계속 찾습니다. 원문과 세부 정보가 일치하는 후보만 일괄 승인 대상으로 보여 줍니다. **장기기억 끄기**를 누르면 자동 수집도 멈추고 기존 카드와 검토함은 남습니다.

## 휴대폰 서버를 PC 앱에서 열기

1. 휴대폰의 **설정 → 기기 동기화 → 휴대폰 서버**를 켭니다.
2. 같은 Wi-Fi 또는 Tailscale에 연결한 Windows·Linux PC에서 같은 메뉴를 열고 폰 주소를 입력합니다.
3. **앱에서 열기**를 누릅니다. 두 화면의 인증서 지문을 확인하고 일치하면 전용 창에 접속 비밀번호를 입력하세요. Mac에서는 **브라우저로 열기**를 사용하세요.

전용 창은 휴대폰 서버의 대화를 읽고 그곳에 저장합니다. PC에 있던 대화는 그대로 남습니다. 폰 서버와 네트워크 연결을 유지하고, 편집은 활성 화면에서 하세요. 두 기기 각각에 사본이 필요하다면 **두 기기 동기화**를 선택하세요. [연결 방법 보기](https://github.com/skylight0331/RisuPost/blob/v1.2.0/docs/ko/phone-server.md)

데스크톱 앱에서 링크를 열 때 나타나던 `plugin:opener|open_url not allowed by ACL` 오류와 동기화 대기 문구가 설정 버튼을 가리던 문제도 고쳤습니다.

<details>
<summary>기기별 설치와 업데이트</summary>

업데이트 전에 각 기기에서 백업을 보관하세요. 기존 Windows·Android 앱은 삭제하지 않고 업데이트합니다.

| 기기 | 받을 파일 |
| --- | --- |
| Windows x64 | `windows_x64-setup.exe` |
| macOS 15 이상 | Apple Silicon·Intel 공용 `macos_universal.dmg` · Apple 공증을 받지 않은 임시 서명판 |
| Android ARM64 | `android_arm64.apk` · 버전 코드 42 |
| Android x86_64 에뮬레이터 | `android_x86_64-emulator.apk` |
| Linux x86_64 | `linux_amd64.deb` 또는 `linux_x86_64.AppImage` |
| iPhone·iPad | Safari로 [웹판](https://skylight0331.github.io/RisuPost/app/)을 열고 홈 화면에 추가하거나 실험용 미서명 IPA를 개인 서명해 설치 |
| 개인용 웹 서버 | `web_windows_x64.zip` 또는 `web_linux_x64.tar.gz` |

브라우저 단독판은 해당 브라우저에 저장합니다. 사이트 데이터 삭제 전에 백업을 내보내세요. 개인용 웹 서버와 휴대폰 서버에 접속하면 그 서버에 저장됩니다.

</details>
