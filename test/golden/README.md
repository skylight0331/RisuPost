# 골든 시험(호환성 회귀 장치)

0.8.0에서 카드·모듈 풀기/묶기를 Rust 서버로 옮기고 서버 내부를 최적화하기 전에, **지금(0.7.4, HEAD 93d0c1f9) 동작을 정답으로 고정**해 둔 시험입니다. 이후 변경은 이 스냅샷을 그대로 통과해야 하고, 스냅샷이 바뀌어야 하는 변경은 이유를 적고 따로 승인받습니다.

## 어떻게 도는가
- 시험은 **실제 화면 + 실제 서버**로 돕니다. vitest(node)가 headless chromium을 조종하고, 화면은 시험용 훅 빌드(`VITE_RISUPOST_TEST_HOOKS=1`), 서버는 임시 데이터 폴더에서 띄운 `risupost-server`입니다. 끝나면 데이터 폴더를 지웁니다.
- 앱 코드는 바꾸거나 대신하지 않습니다. `src/ts/testHooks.ts`의 `golden` 항목은 실제 모듈을 꺼내 줄 뿐이고, `harness/page-lib.js`가 가로채는 것은 출구뿐입니다(파일 내려받기, LocalWriter/stream-saver, 알림창 기록).
- 그래서 W4·W5가 풀기/묶기를 서버로 옮겨도 같은 시험이 그대로 유효합니다(화면에서 같은 함수를 부르면 서버를 거쳐 돌아옴).
- 외부 요청은 전부 막습니다(127.0.0.1의 그 서버와 가짜 상류만 허용). 예외 하나: Lua 엔진(wasmoon)이 `unpkg.com/wasmoon@1.16.0/dist/glue.wasm`을 받으려 하므로, 판이 같을 때만 `node_modules/wasmoon/dist/glue.wasm`으로 대신 응답합니다. 실제 AI 호출은 없고 `harness/session.mjs`의 가짜 OpenAI 호환 상류가 요청 본문을 기록합니다.
- 파일 이름이 `*.golden.ts`라서 `pnpm test`(`**/*.test.ts`)·`pnpm test:compat`에는 섞이지 않습니다.

## 실행
```sh
# 1) 시험용 화면 빌드(저장소 dist/는 건드리지 않음). 기본은 git archive HEAD + 작업 트리의 testHooks.ts
node test/golden/harness/build-approot.mjs --out <폴더>            # --ref worktree 로 작업 트리 그대로
# 2) playwright-core (저장소 의존성 아님): 아무 폴더에서 npm i playwright-core@1.57.0
# 3) 실행
GOLDEN_APPROOT=<폴더> GOLDEN_SERVER_BIN=<risupost-server.exe> PLAYWRIGHT_DIR=<playwright-core 설치 폴더> pnpm test:golden
```
| 환경 변수 | 뜻 | 기본값 |
|---|---|---|
| `GOLDEN_APPROOT` | `dist/`가 있는 폴더 | `.claude/scratch/golden/approot` |
| `GOLDEN_SERVER_BIN` | 시험할 서버 | `server/rust/target/release/risupost-server(.exe)` |
| `GOLDEN_CHROME` | chromium | playwright headless shell 1243 → Chrome → Edge |
| `PLAYWRIGHT_DIR` | `node_modules/playwright-core`가 있는 폴더 | 저장소 → `.claude/scratch/golden/pw` |
| `GOLDEN_TMP` | 임시 데이터 폴더 위치 | OS 임시 폴더 |
| `GOLDEN_PORT` | 기본 포트(서버=기본, 가짜 상류=+1, G7 서버=+5) | 6770 |
| `GOLDEN_KEEP=1` | 끝나도 데이터 폴더를 남김 | — |

- 한 번에 파일 하나, 워커 하나, 브라우저 하나(`vitest.config.golden.ts`). 전체 약 2~3분.
- 스냅샷 새로 뜨기: `pnpm test:golden -u` (바뀐 이유를 기록할 것).
- G7의 얼린 백업을 다시 만들 일은 거의 없음: `node test/golden/fixtures/make-backup.mjs` (반드시 **기준 서버(0.7.4)** 로).

## 범위
| 묶음 | 파일 | 시험 | 고정한 것 |
|---|---|---|---|
| 자료 | `fixtures.golden.ts` | 1 | 생성기(`fixtures/gen.mjs`) 결과의 sha-256 목록, 두 번 생성 동일 |
| G1 카드 | `cards.golden.ts` | 10 | charx 최소/최대(에셋 15종 참조: icon·emotion·x-risu-asset·background·user_icon·other, webp·mp3·ttf·unknown, 대문자 확장자, 중복 이름, 100자 넘는 이름, 원격 URI, `ccdefault:`, x_meta·기타 json, 내장 module.risum), 대문자 이름 charx, PNG V2(`chara`+`chara-ext-asset_`), PNG V3(`ccv3`가 `chara`보다 우선), JSON V1/V2/V3(data URI), extensions 없는 V2. 각각 가져오기 → 캐릭터 객체, charx·PNG v3·PNG v2·JSON v3·JSON v2로 내보내기 → 컨테이너 구조 → 다시 가져오기 → 처음과의 차이 목록. `importFileByName` 진입점 |
| G2 모듈 | `modules.golden.ts` | 4 | .risum 에셋 있음/없음 가져오기, .risum·모듈 charx 내보내기 왕복, 모듈↔캐릭터 변환, 캐릭터 charx를 모듈로 가져오기 |
| G3 프리셋 | `presets.golden.ts` | 3 | .risup(v2)·옛 .risupreset(v0)·.json 가져오기, .risup·.json 내보내기(앱과 무관한 디코더로 풀어 확인) 왕복, 키·주소가 비워지는 것 |
| G4 조립 | `assembly.golden.ts` | 4 | 가짜 상류가 받은 **요청 본문**: 로어북(키·재귀·확률 0/100·depth·role·before/after_desc·정규식 키·선택 키), 정규식(입력/출력/요청), CBS, Lua(onStart/onInput/onOutput/editRequest), 모듈 로어북·정규식, 기본 설정(옛 순서)·스트리밍·프롬프트 템플릿 프리셋 2턴. 응답 뒤 채팅·채팅 변수 |
| G5 표시 | (G4 안) | 2 스냅샷 | 채팅 화면이 그린 `.chattext` HTML과 `ParseMarkdown` 직접 호출 결과(표시 정규식·CBS·markdown·Lua editDisplay), CBS 함수 한 줄 |
| G6 플러그인 | `plugins.golden.ts` | 3 | 직접 만든 v3 플러그인 3개(`fixtures/plugins`)를 실제 iframe 샌드박스에서: 인자 저장, 로컬 저장소, beforeRequest/afterRequest, 출력 리스너의 채팅 읽기·쓰기, 채팅 패널(DOMPurify), 설정·버튼 등록, 컨테이너 보이기/숨기기, 제공자 등록·호출, getRootDocument. 권한 창은 "모두 허용" |
| G7 백업 | `backup.golden.ts` | 1 | 0.7.4 서버가 내보낸 얼린 `.bin`(`fixtures/backup/golden-0.7.4.bin`)을 시험 서버가 가져와 다시 내보냈을 때 프레임 이름·에셋 바이트·DB 내용이 같은지 |

G7에서 일부러 안 한 것(이미 있음): Node 서버 백업 왕복(`test/compat/backup-roundtrip` 등), 같은 빌드 Node↔Rust 교차(`server/rust/conformance` 50-backup), 동기화(conformance 50-sync, `sync-e2e.mjs`, `test/compat/chat-delta-sync`).

## 정규화 규칙(숨긴 것이 아니라 이유가 있는 것만)
- uuid → `<uuid:N>`(처음 나온 순서. 같은 id가 두 곳에 있으면 같은 번호).
- 에셋 경로(`assets/…`) → 내용 sha-256 앞 16자 + 크기. **손실 WebP**(내보내기의 `imageCompression` 기본값이 canvas `toDataURL('image/webp', 0.75)`로 PNG를 다시 인코딩)는 브라우저 인코더 판에 따라 바이트가 바뀔 수 있어 `webp-lossy WxH`로만 적음.
- 시각: `time`·`date` 등 ms 시각 → `<time>`, 내보낼 때 찍히는 `modification_date`(현재 ±30일) → `<now>`, 생성 단계 시간 `stageTiming` → `<ms>`.
- charx 안 `card.json`·`module.risum`·`x_meta`는 새 uuid·시각 때문에 해시 대신 풀어서 비교.
- 요청 본문은 객체 키를 정렬: Lua `editRequest`가 메시지를 `json.encode`로 왕복시키는데 Lua `pairs()` 순서가 실행마다 달라 키 순서가 바뀜(의미 없음).
- HTML: svelte 주석 `<!---->`, `svelte-…` 클래스 제거.

## 알려진 빈 곳
- 로어북 `@@position pt_…`, `@@inject_*`, `activate_only_after`/`every` 같은 턴 의존 데코레이터, 메모리(hypa/supa), 번역, 이미지·TTS, 그룹 채팅, 페르소나 설정은 조립 시험에 없음.
- `lowLevelAccess` 카드(가져올 때 확인 창), 암호 걸린 `rcc` PNG, 허브(realm) 가져오기, NAI·ST 프리셋 변환은 없음.
- 플러그인 v2(iframe 아님), MCP, 플러그인 채널, 다른 플러그인 API 대부분은 없음. iOS(WebKit)는 아직 못 돌림.
- 스트리밍은 한 덩어리 SSE만. 상류 오류·중단은 `server/rust/conformance/gen-abort`가 다룸.
- 화면 테마·사용자 CSS/HTML(배경 HTML 렌더) 비교 없음.
- 시험은 Windows + headless shell 1243 + 서버 0.7.4에서만 3회 확인. 다른 chromium 판에서는 G5 HTML이 달라질 수 있음(미확인).
