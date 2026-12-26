# 골든 시험(호환성 회귀 장치)

0.8.0에서 카드·모듈 풀기/묶기를 Rust 서버로 옮기고 서버 내부를 최적화하기 전에, **지금(0.7.4, HEAD 93d0c1f9) 동작을 정답으로 고정**해 둔 시험입니다. 이후 변경은 이 스냅샷을 그대로 통과해야 하고, 스냅샷이 바뀌어야 하는 변경은 이유를 적고 따로 승인받습니다.

## 어떻게 도는가
- 시험은 **실제 화면 + 실제 서버**로 돕니다. vitest(node)가 headless chromium을 조종하고, 화면은 시험용 훅 빌드(`VITE_RISUPOST_TEST_HOOKS=1`), 서버는 임시 데이터 폴더에서 띄운 `risupost-server`입니다. 끝나면 데이터 폴더를 지웁니다.
- 앱 코드는 바꾸거나 대신하지 않습니다. `src/ts/testHooks.ts`의 `golden` 항목은 실제 모듈을 꺼내 줄 뿐이고, `harness/page-lib.js`가 가로채는 것은 출구뿐입니다(파일 내려받기 — blob과 0.8.0의 서버 URL(`/api/containers/export/…`) — , LocalWriter/stream-saver, 알림창 기록).
- 그래서 W4·W5가 풀기/묶기를 서버로 옮겨도 같은 시험이 그대로 유효합니다(화면에서 같은 함수를 부르면 서버를 거쳐 돌아옴).
- 외부 요청은 전부 막습니다(127.0.0.1의 그 서버와 가짜 상류만 허용), 예외 없음. 0.8.0부터 Lua 엔진의 wasm과 KaTeX CSS가 앱에 들어 있어(D8 수정) 예전의 "unpkg 요청을 node_modules 파일로 대신 응답" 예외를 없앴습니다. G4의 "no request left the machine"이 허용하는 차단 요청은 `main.ts`가 첫 프레임 뒤에 거는 Google Fonts 스타일시트 하나뿐입니다. 실제 AI 호출은 없고 `harness/session.mjs`의 가짜 OpenAI 호환 상류가 요청 본문을 기록합니다.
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

| `GOLDEN_CONTAINERS` | 카드·모듈 풀기/묶기 경로(0.8.0). 비움 = 서버 경로, `legacy` = 화면 쪽 옛 경로 강제(localStorage `risupost.containers=legacy`), `server-off` = 서버를 `RISUPOST_CONTAINERS=0`으로 띄워 경로가 없을 때의 자동 전환 | 비움 |

- 화면: 0.8.2부터 앱 기본은 New UI지만 골든 시험은 Classic 기준으로 쓰였으므로 `startSession`이 localStorage `risupost-ui-mode=classic`을 미리 넣는다(값이 없을 때만). New UI로 열려면 `startSession({ uiMode: 'new' })`, 앱 기본값 그대로는 `uiMode: 'unset'`.
- 한 번에 파일 하나, 워커 하나, 브라우저 하나(`vitest.config.golden.ts`). 전체 약 2~3분.
- **옛 경로 강제 실행**(0.8.0부터 G1·G2는 두 경로 모두 같은 스냅샷을 통과해야 함):
  ```sh
  GOLDEN_CONTAINERS=legacy GOLDEN_APPROOT=<폴더> GOLDEN_SERVER_BIN=<서버> PLAYWRIGHT_DIR=<폴더> pnpm test:golden
  GOLDEN_CONTAINERS=server-off ... pnpm test:golden   # 서버에 경로가 없을 때 화면이 알아서 옛 경로로 가는지
  ```
  `containers.golden.ts`는 스냅샷 없이, 어느 경로를 탔는지(`globalThis.__risupostContainers`)와 서버 경로에서 "서버 경로 결과 = 같은 세션에서 강제한 옛 경로 결과"(가져오기 결과, 내보낸 컨테이너 내용, 한쪽이 만든 파일을 다른 쪽이 읽은 결과, .risum은 바이트까지)를 확인합니다.
- 다른 사람이 작업 트리의 다른 파일을 고치는 중일 때 내 변경만 시험: `build-approot.mjs --overlay src/ts/a.ts,src/ts/b.ts`(HEAD + 그 파일들). 작업 트리의 `testHooks.ts`가 아직 없는 파일을 가져다 쓰면 `--hooks-from-ref`로 HEAD의 것을 씁니다.
- 스냅샷 새로 뜨기: `pnpm test:golden -u` (바뀐 이유를 기록할 것).
- G7의 얼린 백업을 다시 만들 일은 거의 없음: `node test/golden/fixtures/make-backup.mjs` (반드시 **기준 서버(0.7.4)** 로).

## 1.5.2에서 바뀐 기준

G4와 G6은 기존 배포 코드에 있던 종료 사유와 잘림 여부를 비스트리밍 응답에서 확인한다. 두 턴을 보내는 G4는 첫 턴의 사용량 집계가 끝나므로 모의 서버가 반환한 입력·출력 각 1토큰을 기대한다. G6의 팝업 권한 두 항목은 1.3.1부터 적용된 설정이다. 재로딩 시험은 바로 앞 단계에서 Lua가 붙인 문구도 유지되는지 확인한다.

G8은 변경분 저장과 전체 저장이 연달아 실패해도 재시도한 값이 새로고침 후에 남는지 확인한다. 실제 서버를 쓰는 시험에서 저장 누락을 재현했고, 변경분을 만들기 전의 비교 기준을 오류 시 복원하도록 수정했다.

2026-12-26에 v1.5.1 배포 커밋 `136d03bf8`을 별도 폴더에 풀고 같은 시험을 실행해 차이를 확인했다.

- G14에 기존 Enter 편집 확인 설정을 반영했다. 토크나이저 캐시는 값이 없을 때만 켜며, 직접 끈 설정은 유지한다.
- G16은 v1.5.1부터 보내지 않던 빈 패치와 중복 채팅 업로드를 제외했다. 이에 따라 요청 순서에 따른 ETag와 기본 설정을 포함하는 저장 데이터의 길이와 해시도 바뀐다.
- G17의 기본 대화는 세 줄이고 검색 깊이는 다섯 줄이다. 첫 줄의 `dragon`으로 발동하는 로어가 프롬프트에 한 번 들어가므로 모의 토크나이저 합계와 메시지 수가 바뀐다. 같은 입력에서 미리 보기와 실제 전송을 함께 검사한다.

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
| 컨테이너 경로 | `containers.golden.ts` | 1 + (G1 charx/PNG 5) + (G2 2) | 탄 경로 수(서버/옛/전환), 서버 경로 = 옛 경로(가져오기·내보내기·교차 읽기·risum 바이트). 옛 경로 실행에서는 첫 시험만 |
| G7 백업 | `backup.golden.ts` | 1 | 0.7.4 서버가 내보낸 얼린 `.bin`(`fixtures/backup/golden-0.7.4.bin`)을 시험 서버가 가져와 다시 내보냈을 때 프레임 이름·에셋 바이트·DB 내용이 같은지 |
| G8 시작 중 변경 저장 | `bootsave.golden.ts` | 5 | (스냅샷 없음) ① 바뀐 것 없이 다시 열면 DB 쓰기(`/api/write`·`/api/patch`·채팅 본문) 0건(시작 지연 없음/있음 두 번). ①-2 서버에 키 순서만 다르게 저장된 `colorScheme`(전체 쓰기로 저장)으로 다시 열어도 쓰기 0건. ①-3 패치 500 → 전체 쓰기 500으로 한 번 실패한 저장이 재시도로 서버에 남는지. ③ 저장 루프가 서는 순간(bootstrap의 post-boot-sync 표시 안에서) 부른 `flushSaves()`가 시작 중 플러그인 변경을 쓴 뒤에 true를 돌려주는지. ② 시작 중(저장 루프 시작 전) 플러그인 `setArgument`(`fixtures/plugins/golden-v3-boot.js`가 시작마다 1씩 셈)와 `#import=` 카드 가져오기가 다시 연 뒤에도 남는지. 그 구간을 넓히려고 `/api/backup/boot-reminder` 응답을 3초 붙잡음(느린 기기·켜 둔 백업 알림과 같은 효과). 0.8.0 수정 전 판에서는 ②가 `{count: 2, characters: 1}`로 실패 |
| G9 감정 이미지 | `emotion.golden.ts` | 3 | (스냅샷 없음) 주·보조 모델이 V3 제공자 플러그인(`fixtures/plugins/golden-v3-emotion.js`)일 때 응답 뒤 감정 고르기 요청(max_tokens 30)이 나가고, `CharEmotion`에 "슬픔"이 들어가고, 감정 상자(기본 테마)에 그 그림이 불러와지는지, 알림 없음. 제공자가 바로 답할 때와 **스트림으로 답할 때** 둘 다. 감정 이름에 대문자·공백이 있을 때(`Very Sad`, 답 `very sad`). 0.8.0 수정 전 판에서는 스트림 쪽이 "Unexpected response type"으로, 이름 쪽이 감정 없음으로 실패해 감정 그림이 안 나옴 |

G7에서 일부러 안 한 것(이미 있음): Node 서버 백업 왕복(`test/compat/backup-roundtrip` 등), 같은 빌드 Node↔Rust 교차(`server/rust/conformance` 50-backup), 동기화(conformance 50-sync, `sync-e2e.mjs`, `test/compat/chat-delta-sync`).

## 단위 수준 골든(0.9.0 R0)
0.9.0 리팩터링(R2·R3·R4) 대상 함수를 덮으려고 **브라우저·서버 없이** vitest(happy-dom)에서 실제 모듈을 부르는 골든을 더했습니다. 파일은 대상 모듈 옆 `src/**/*.golden.test.ts`라 `pnpm test`·`pnpm vitest run --dir src`에 함께 돌고, 스냅샷만 여기 `snapshots/G1x/`에 둡니다(`toMatchFileSnapshot`). 다시 뜨기는 그 파일만 `pnpm vitest run --dir src <파일> -u`(바뀐 이유를 기록). 외부 요청·실제 AI 호출 없음.

| 묶음 | 파일 | 시험 | 고정한 것 |
|---|---|---|---|
| G10 트리거 v2 | `src/ts/process/triggers.golden.test.ts` | 9 | `runTrigger`의 효과 116종(v1 15 + v2 101) 전부: 입력(트리거 정의·채팅·캐릭터) → 반환값·DB(채팅 변수·메시지·로어북·설명·페르소나)·밖으로 나간 호출·store. 조건(var/value/chatindex/exists), 모드(display/request 허용 목록, manual), 중첩 실행·재귀 10회 제한, 모듈 트리거, 일찍 끝나는 경로(`undefined` 반환). 마지막 시험이 `triggers.ts`의 `case` 목록과 대조해 빠진 효과가 없는지 확인. 요청·알림·명령·그림·유사도·Lua·토크나이저는 기록하는 가짜(그 효과는 "무엇을 부르고 답을 어떻게 쓰는지"까지만) |
| G11 동시 전송 | `src/ts/process/sendChatConcurrent.golden.test.ts` | 4 | (스냅샷 없음) 실제 `sendChat`→`sendChatPinned`로 두 채팅이 동시에 보낼 때 답·출력 트리거 변수가 각자 채팅에만 들어가는지(먼저 보낸 쪽이 늦게 답할 때, 화면을 옮길 때, 보내기 잠금을 기다릴 때). 요청 계층(`requestChatData`)만 가짜이고 실제 전송처럼 `yieldLane` 안에서 기다림 |
| G13 메모리 | `src/ts/process/memory/hypav3.golden.test.ts` | 7 | `hypaMemoryV3`(기본 구현): 요약 요청 본문, 요약 묶음, 돌려주는 채팅·토큰 수·`memory`, 최근/무작위 선택, `{{slot}}` 프롬프트, 이어서 요약, 오류 결과. 유사도(임베딩)·실험 구현·WebLLM은 밖 |
| G14 setDatabase | `src/ts/storage/setDatabase.golden.test.ts` | 5 | `setDatabase`가 만든 DB 전체: `{}`, 최소 DB, 옛 필드가 섞인 DB, G7의 얼린 0.7.4 백업 DB. 두 번 돌려도 같은지(멱등). uuid는 순번, 시계는 고정 |
| G15 CBS | `src/ts/cbs.golden.test.ts` | 10 | 등록된 CBS 함수 176개 전부(이름·별칭 기준, `_coverage.json`)를 실제 파서로: 기본 / `runVar` 두 번 파싱, 시간대 UTC·로캘 en-US·시계·`Math.random` 고정 |
| G16 저장 요청 | `src/ts/storage/saveLoop.requests.test.ts` | 9 | 실제 저장 루프(`saveDb`)가 가짜 서버(`NodeStorage`에 가짜 fetch)로 보내는 **요청의 종류·순서·본문**: 시작, 루트 수정(패치), 열린 채팅 수정(채팅 본문 + 패치), `trackChatForSave`로 다른 채팅, 해시 불일치 → 전체 쓰기, 남의 etag → 다시 읽고 합친 뒤 저장, `forceFullWrite`, 채팅 올리기 500 → 재시도, `flushSavesFull`. 패치 동기화 켬, uuid 순번. (0.9.0 R1에서 추가) |

## 정규화 규칙(숨긴 것이 아니라 이유가 있는 것만)
- uuid → `<uuid:N>`(처음 나온 순서. 같은 id가 두 곳에 있으면 같은 번호).
- 에셋 경로(`assets/…`) → 내용 sha-256 앞 16자 + 크기. **손실 WebP**(내보내기의 `imageCompression` 기본값이 canvas `toDataURL('image/webp', 0.75)`로 PNG를 다시 인코딩)는 브라우저 인코더 판에 따라 바이트가 바뀔 수 있어 `webp-lossy WxH`로만 적음.
- 시각: `time`·`date` 등 ms 시각 → `<time>`, 내보낼 때 찍히는 `modification_date`(현재 ±30일) → `<now>`, 생성 단계 시간 `stageTiming` → `<ms>`.
- charx 안 `card.json`·`module.risum`·`x_meta`는 새 uuid·시각 때문에 해시 대신 풀어서 비교.
- 요청 본문은 객체 키를 정렬: Lua `editRequest`가 메시지를 `json.encode`로 왕복시키는데 Lua `pairs()` 순서가 실행마다 달라 키 순서가 바뀜(의미 없음).
- HTML: svelte 주석 `<!---->`, `svelte-…` 클래스 제거.

## 결함 목록과 스냅샷 변경 기록
처음 고정할 때 찾은 결함 D1~D8의 설명·재현은 `.claude/release-check/0.8.0-golden.md`. 고쳐서 스냅샷이나 장치가 바뀐 것만 여기 적습니다.

| 결함 | 고친 곳 | 바뀐 것 |
|---|---|---|
| D7 v3 플러그인 코드에 `</script>`가 있으면 플러그인이 전혀 돌지 않음 | `src/ts/plugins/apiV3/factory.ts`(W9a, 2026-11-30): 플러그인 코드를 srcdoc `<script>`에 그대로 넣지 않고, nonce 붙은 작은 로더가 `<` 없는 문자열로 가진 뒤 스크립트 요소로 끼움(실행되는 글자·CSP·sandbox는 그대로) | G6 `install.json`·`intercept.json`·`provider.json`의 `logs["golden-v3-c"]`가 `[]` → `[{ "step": "init-done", "htmlLength": 39 }]`. 세 파일 모두 같은 로그 객체를 담고 있어 셋 다 다시 떴고, 바뀐 줄은 이것뿐(다른 스냅샷 변화 없음). `fixtures/plugins/golden-v3-c.js` 머리말("아무것도 돌지 않음을 고정")은 예전 동작 설명이지만, 파일 길이가 G6 `scriptLength`에 들어가므로 손대지 않음 |
| D1 `importFileByName`이 확장자 대소문자를 구분(`Card.PNG`, `X.CHARX`를 가져오지 않음) | `src/ts/characterCards.ts`(2026-11-30): 확장자 판정을 `src/ts/cardImportRules.ts` `importKindByName`(대소문자 무시)으로. 넘기는 이름은 그대로, 프리셋만 `importPreset`이 확장자를 정확히 비교하므로 확장자만 소문자로 바꾼 이름을 넘김. 끌어다 놓기(`fileDropImport.ts`)도 프리셋·모듈에 같은 처리(분류 자체는 원래 대소문자 무시) | G1 `_importFileByName.json`의 `MAX-UPPER.CHARX`·`v3-card.PNG`가 `returned false, characters 0` → `true, 1`. 이 네 줄뿐 |
| D2 `extensions`가 없는 V2/V3 카드가 TypeError로 실패, 알림 없음 | `characterCards.ts` `importCharacterCardSpec`: `data.extensions?.risuai`(없음·null·`risuai` 없음 = 빈 `extensions`와 같게, 다른 읽기는 원래 `?.`), `data` 자체가 없으면 false(→ JSON 경로의 "데이터 없음" 알림), V3 에셋에 `uri`가 없으면 건너뜀, 로어북 `entries`·`keys`·`content`가 없으면 빈 값. `additionalData.creator`도 없으면 `''`(위 `creator`와 같게) | G1 `v2-no-extensions.json.json`: 오류 → 가져와짐(`returned "number"`, `added 1`)과 캐릭터·내보내기 5종 전체. `v2.json.json`(`extensions: {other:1}`)과 비교해 다른 것은 자료 자체의 차이(이름·설명·첫 마디·`extentions.other`)뿐 |
| D3 `character_version`이 없으면 `"undefined"` 글자가 됨 | `characterCards.ts`: 가져오기 `characterVersion`과 V2/V3 내보내기 `character_version`을 `cardVersionString`(undefined/null → `''`, 새 캐릭터 기본값과 같음, 숫자는 글자로)으로, 가져오기 `additionalData.character_version`은 `?? ''`. 실제 `"undefined"`가 나가던 곳은 **내보내기**(`additionalData`가 없는 캐릭터 — V1 카드, 모듈에서 만든 캐릭터 — 에서 `` `${undefined}` ``). 이미 `"undefined"`로 저장된 캐릭터는 고치지 않음 | G1 `v1.json.json`: 내보내기 5종의 `character_version "undefined"` → `""`, 각 `diffFromFirstImport`에서 `characterVersion: "" -> "undefined"` 줄 삭제, `additionalData` 줄의 `"undefined"` → `""`. G2 `no-assets.risum.json`·`with-assets.risum.json`: 모듈→캐릭터 내보내기의 `character_version "undefined"` → `""` 한 줄씩(같은 원인) |
| D8 Lua 트리거가 인터넷 없이는 동작하지 않음(wasm을 unpkg에서 받음) | `src/ts/process/scriptings.ts`(W9a): `wasmoon/dist/glue.wasm?url`로 같은 판 wasm을 빌드 산출물에 넣고 `new LuaFactory(url)` | 스냅샷 변화 없음. `harness/session.mjs`의 unpkg 대리 응답 예외 삭제 → G4(Lua 트리거 포함)가 외부 요청 없이 통과 |

- 2026-11-30 W9a: 위 두 가지 + KaTeX CSS를 앱에 넣음(`index.html`). 전체 7파일 26시험 통과(스냅샷 갱신 뒤 다시 한 번 통과). **경합 주의**: D7 수정 뒤 G6 install에서 `golden-v3-a`의 `initial-args`가 이미 저장된 값(`"플러그인이 저장한 값"`, 7)으로 읽히는 실행이 생김 — HEAD 빌드 단독 5/5 정상, D7만 얹은 빌드 단독 1/4·전체 수정 빌드 전체 실행 2/5 실패(단독 0/4). 세 플러그인을 잇달아 설치할 때마다 `loadPlugins()`가 모두 다시 띄우므로 A의 앞선 실행이 끊기기 전에 `setArgument`까지 갔는지에 따라 갈리는 경합으로 추정(C가 실제로 돌게 되며 타이밍이 바뀜). 스냅샷은 원래 값("" / 0)으로 둠. → **고침**(같은 날): `plugins.golden.ts` install이 설치마다 지금까지 설치한 플러그인 모두의 `init-done`을 기다리고, 다음 설치 전에 로그(`golden_log`)와 A의 인자를 선언 기본값으로 되돌림. 그래서 A의 모든 실행(기록되는 마지막 실행 포함)이 새로 설치한 상태의 인자에서 시작하고, `loadPlugins()`가 세 플러그인을 원래 순서로 다시 띄우므로 iframe 순서도 그대로. 스냅샷 변화 없음. dcbc1e50 + W9a 파일 빌드로 전체 `pnpm test:golden` 5회 연속 G1~G7 모두 통과(같은 실행의 다른 에이전트 미완성 파일 `containers.golden.ts` 1개만 실패 — 그 작업의 서버 경로가 0.7.4 서버에 없어서).

- 2026-11-30 D1~D3: HEAD 238199a8 + `characterCards.ts`·`fileDropImport.ts`·`cardImportRules.ts` overlay 빌드, 서버 `.claude/scratch/0.8.0/w45/bin`(컨테이너 경로 포함). 위 5개 스냅샷만 다시 뜸. 서버 경로 8파일 34시험, `GOLDEN_CONTAINERS=legacy` 27 통과·7 건너뜀(옛 경로 실행의 컨테이너 비교) — 둘 다 스냅샷 변화 없이 통과. 의미 변환은 화면(`importCharacterCardSpec`·내보내기 카드 조립)에만 있고 `containerServer.ts`는 바이트만 주고받으므로 한 곳 수정으로 두 경로 모두 고쳐짐.

## 알려진 빈 곳
- 로어북 `@@position pt_…`, `@@inject_*`, `activate_only_after`/`every` 같은 턴 의존 데코레이터, 메모리(hypa/supa), 번역, 이미지·TTS, 그룹 채팅, 페르소나 설정은 조립 시험에 없음.
- `lowLevelAccess` 카드(가져올 때 확인 창), 암호 걸린 `rcc` PNG, 허브(realm) 가져오기, NAI·ST 프리셋 변환은 없음.
- 플러그인 v2(iframe 아님), MCP, 플러그인 채널, 다른 플러그인 API 대부분은 없음. iOS(WebKit)는 아직 못 돌림.
- 스트리밍은 한 덩어리 SSE만. 상류 오류·중단은 `server/rust/conformance/gen-abort`가 다룸.
- 화면 테마·사용자 CSS/HTML(배경 HTML 렌더) 비교 없음.
- 시험은 Windows + headless shell 1243 + 서버 0.7.4에서만 3회 확인. 다른 chromium 판에서는 G5 HTML이 달라질 수 있음(미확인).
