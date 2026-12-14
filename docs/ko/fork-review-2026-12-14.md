# RisuPost 0.10.0 포크 기능 비교

2026년 12월 14일 기준으로 RisuPost main `fb017249`와 아래 공개 저장소의 최근 릴리스 및 기본 브랜치 변경을 비교했다. GitHub에서 RisuAI 관련 저장소를 최근 활동순으로 검색하고 원본의 포크 목록도 확인했다. 표는 선별한 10개 저장소의 검토 범위다. 모든 포크의 전체 커밋을 검증한 목록은 아니다.

## 포크별 적용 범위

| 저장소와 검토 버전 | 확인한 내용 | RisuPost 처리 |
|---|---|---|
| [PocketRisu 1.19.0](https://github.com/PocketRisu/PocketRisu/releases/tag/v1.19.0) | 설정 검색, 토큰 계산, 파일 선택, 카드 내보내기, 에셋 페이지, 재시도, 인레이 생성 시각, 분리 저장 복원, Lua 이미지 프롬프트 | 설정 결과 이동, 프리셋 토큰 계산, 파일 취소, 이미지 오류 처리, 카드 복사 절감, 페이지 표시, 재시도 초기화, 플러그인 생성 시각 적용. 분리 저장 복원 및 Lua 확장 미적용 |
| [PocketRisu 1.18.0](https://github.com/PocketRisu/PocketRisu/releases/tag/v1.18.0) | 스와이프와 변수 안의 인레이, 빈 번역, 채팅 복구 및 저장 안정성 | 클라이언트와 Rust 서버에서 숨은 이미지 참조 검사. 빈 번역을 성공으로 저장하지 않도록 수정. 저장 복구 로직은 기존 RisuPost 구현 유지 |
| [RisuNest 1.6.0](https://github.com/rsyumi/RisuNest/releases/tag/app-v1.6.0) | 이전·다음 캐릭터, 플레이그라운드, 페르소나 목록, WebP, createInlay, 상시 실행, iOS Live Activity | 단축키와 목록 정리 적용. 페르소나 목록은 기존 구현 사용. 네이티브 WebP 처리, 플러그인 쓰기 API, 백그라운드 실행 및 Live Activity 미적용 |
| [PocketRisu-Kei 2.5.1](https://github.com/seto-sama/PocketRisu-Kei/releases/tag/kei-v2.5.1) | UTF-8 파일명, 연결 복구, 요청 중단, 스냅샷 압축 | 파일명 길이와 확장자 보존 적용. Revenant 복구 서비스 미도입 |
| [hazelle 0.9.9](https://github.com/jiniill/hazelle/releases/tag/v0.9.9) | 긴 채팅의 메시지 재사용, 스크롤 위치, 작업 수명 | 기존 RisuPost 스크롤 기준점과 단계별 렌더링 유지. 메시지 DOM 직접 참조와 변경된 행 갱신, 화면 전환 시 지연 스크롤 취소 구현 |
| [HaejeokRisuai b7870](https://github.com/nevaeh5379/HaejeokRisuai/releases/tag/b7870) | 설정 위 대화상자, 설정 중 채팅 목록 유지, 모델 대체 순서 | RisuPost의 다이얼로그 계층과 Classic 및 New UI가 달라 전역 레이어·사이드바 변경 보류 |
| [Uimori 0.56.9](https://github.com/woduseh/Uimori/releases/tag/v0.56.9) | 다컷 삽화 프롬프트 병렬 처리, 보조 모델, 생성 큐 | 별도 삽화 처리 구조가 필요하며 동시 요청과 비용이 늘 수 있어 미도입 |
| [Risuai-NodeOnly](https://github.com/EVSkyFall/Risuai-NodeOnly/commit/e7609dd) | 플러그인별 선택·초기화 순서 관리 | 해당 포크의 프리셋 큐는 미이식. RisuPost의 기존 플러그인 권한 유지 |
| [Android-RisuAI](https://github.com/AutokratorKR/Android-RisuAI/commit/581a0aa) | 대화 일괄 편집, 실행 취소, TXT·HTML·PNG 미리보기 | 모바일 전용 편집기와 전체 로그 렌더링은 미도입 |
| [RisuTanium](https://github.com/yor42/RisuTanium/commit/da633ac) | 최근 기기별 검증 기록 | 조사한 최신 변경에서 직접 이식할 실행 코드 미선정 |
| [Risuai-Android](https://github.com/mjqezdf/Risuai-Android/commit/ceda0cd) | 배포 의존성 및 문서 | Android 전용 빌드 구성 유지, 의존성 일괄 변경 미적용 |

## 사용자가 확인할 변화

- 설정 검색에서 위아래 방향키로 결과를 고르고 Enter로 이동한다. 한글 조합 확정은 결과를 열지 않는다.
- 모델 프리셋의 토크나이저 지정값, 모델 프로필 권장값, 기존 모델 계산 순서로 사용한다. 채팅에 포함되는 과거 대화의 범위와 HypaMemory 요약 시점이 바뀔 수 있다.
- 캐릭터 이동은 이름순이며 숨긴 캐릭터, 휴지통, 임시 캐릭터 및 플레이그라운드를 건너뛴다. 홈에서 다음 캐릭터를 누르면 첫 캐릭터가 열린다.
- 카드 기본 파일명은 캐릭터 이름을 사용한다. JSON은 기존 _export 접미사를 유지한다. 전체 이름을 UTF-8 기준 255바이트 이내로 제한한다.
- 이미지 갤러리는 48개, 채팅 스티커 선택기는 100개씩 표시한다. 스티커의 오디오는 썸네일 URL을 요청하지 않는다.
- 채팅 첨부는 파일을 한 개씩 읽는다. 읽거나 디코딩하지 못하면 파일명을 알리고 다음 파일로 진행한다. 전송 전 첨부 ID는 현재 입력 화면이 유지되는 동안 채팅별로 분리한다. 앱 재시작 시 첨부 목록을 복원하지 않는다.
- V3 플러그인의 readInlay 결과에 생성 시각이 있는 경우 created가 Unix 밀리초로 제공된다. 소유자 정보는 포함하지 않는다.
- 빈 LLM 번역은 기존 번역 또는 원문으로 표시한다. 자동 반복 요청을 줄이기 위한 임시 기록은 최대 256개이며 캐시 삭제와 앱 재시작으로 초기화된다.

## 성능 검증 기준

| 항목 | 코드와 자동 테스트로 확인할 기준 |
|---|---|
| 스트리밍 | 500개 행에서 마지막 응답 갱신 시 기존 컨테이너 재사용. 해시가 같은 서로 다른 텍스트도 정상 교체 |
| 번역 목록 | 202개 저장 키의 검색에 100개 단위 일괄 읽기 3회. 빈 결과 제외 및 중복 제거 |
| 토큰 캐시 | 일반 모델 1,500개 이내, 추정 데이터 용량은 모바일 8 MiB, 그 외 24 MiB. 프리셋별 토큰 수 캐시는 별도 2 MiB |
| 번역 캐시 | LLM 8 MiB, 일반 번역 정방향·역방향 각각 2 MiB. 영구 저장 데이터는 캐시 퇴출과 무관 |
| 이미지 | 갤러리 1,000개 중 48개 버튼과 최대 3개 확대 슬라이드. 스티커 1,000개 중 첫 페이지 100개 URL |
| 첨부 참조 | 스와이프 및 변수 검색, Rust 서버의 채팅 저장소 전체 복사 제거. 이전 보관본은 깊은 참조 색인이 있는 경우 이를 보완 자료로 사용 |

상한은 문자열과 토큰 배열 데이터의 추정치다. 자바스크립트 엔진 부가 비용, WebView, 디코딩된 이미지, WASM을 포함한 앱 전체 메모리 상한은 아니다. 실기기에서 긴 대화 스크롤, 이미지 확대 스와이프, 전력 소비와 온도는 별도로 측정해야 한다.
