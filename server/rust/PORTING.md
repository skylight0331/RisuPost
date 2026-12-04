# RisuPost 서버 Rust 이식 점검표 (0.4.0)

Node 서버(`server/node/`)를 Rust로 다시 써서 앱에서 Node 런타임을 없앤다. **화면(SPA)·HTTP API·디스크 형식·동기화 규격은 그대로**이고, 옮기는 동안 Node 서버가 기준 구현이다. 경로 하나를 옮길 때마다 대조 시나리오를 추가하고 대조를 통과시킨 뒤 이 파일의 상태를 고친다.

> **0.9.0부터**: Node 서버(`server/node/`)·hono·Docker·termux·`node-sidecar` 빌드는 저장소에서 지웠다. 대조의 기준은 이제 Node가 아니라 **고정해 둔 Rust 응답 기록**(`conformance/recorded/`)이다. 지금 쓰는 명령과 절차는 [`conformance/README.md`](conformance/README.md)에 있고, 이 파일에 남은 Node·`node-shim.cjs`·`run-node-test.mjs`·`--target node` 이야기는 이식 당시의 기록이다. `/hub-proxy/*` 경로도 0.9.0에서 뺐다(화면·플러그인 API가 쓰지 않음).

상태 표기: `미착수` / `진행` / `구현`(대조 전) / `대조 통과` / `부분`(일부 키·분기만 대조 통과, 나머지는 501). 대조를 거치지 않은 것은 `대조 통과`로 적지 않는다.

---

## 0. 공개 API (확정) — 다음 담당은 이 위에서 시작

### value API 확정 (`value.rs`, `jsjson.rs`, `risusave.rs`, `jshash.rs`, `jsonpatch.rs`)
- `Value` = JS 값: `Undefined | Null | Bool | Num(f64) | Str(JsStr) | Bin(Bytes) | Arr(Arc<Vec>) | Obj(Arc<Obj>) | Ext(i8, Bytes)`. 복제는 싸다(Arc/Bytes). 고칠 때는 `obj_mut()`/`arr_mut()`/`set()`/`delete()`(copy-on-write → 안 건드린 가지는 이전 값과 공유).
- 읽기: `v.get("k")`(없으면 Undefined), `v.at(i)`, `as_str/as_f64/as_arr/as_obj`, `truthy()`, `is_nullish()`, `has("k")`(= `in`), `deep_eq`, `normalized()`(= normalizeJSON). `Obj`는 JS 키 순서(정수 키 먼저)를 지킨다. 객체 리터럴: `jsobj!{"a" => 1.0, "b" => "x"}`.
- JSON: `jsjson::parse(bytes)`(JSON.parse), `jsjson::stringify(&v)`/`to_vec(&v)`(JSON.stringify, JS 숫자 형식), `number_to_string`, `to_js_string`(= `String(v)`), `quote`.
- msgpack/RisuSave: `risusave::decode(&bytes, &DecodeOptions{normalize, resolve_remote})`(4개 저장 형식 + 대체 경로, ensureBotPresetIds 포함), `risusave::encode_legacy(&v)`(헤더 + msgpack), `pack`/`unpack`. **인코딩은 msgpackr와 바이트까지 같다**(객체는 항상 map16 등) — DB 읽기 본문·`x-db-etag`가 Node와 동일함을 대조로 확인.
- 해시: `jshash::calculate_hash(&v)`(Node calculateHash와 비트 일치, Node 표본 453개 시험), `hex(h)`, `RootHashes`(패치 해시 캐시), `message_fingerprint`/`prefix_fingerprint`(대화 델타).
- JSON Patch: `jsonpatch::apply_patch(&doc, &ops)`(fast-json-patch validate 의미, 원본 불변·가지 공유).
- HTTP: `express::json_value(status, &Value)`(Value 응답), `express::error(status, msg)`(Node의 `next(err)` 경로 — logs.db에 한 줄 남는다), `body::parse_js(headers, body)`(JSON을 바로 Value로).

### DB 캐시 API 확정 (`db.rs`, `state.rs`)
- 저장 큐 = `AppState::storage_queue: Arc<tokio::Mutex<DbState>>`. 동기 코드는 `state.with_db(|ctx, st| { ... }).await`로 blocking 풀에서 큐를 잡고 돈다(Node의 `queueStorageOperation`과 같은 FIFO). kv만 쓸 일은 `state.kv(|kv| ...)`.
- 읽기: `ctx.load_cache_if_missing(st, create_backup)?` → `st.cache`(클라이언트 뷰: 대화 stub, 에셋 서술자, 정규화됨). 대화 본문: `ctx.ensure_chat_store(st)?` → `st.chat_store[chaId][chatId]`.
- 디스크 모양(내보내기·백업): `ctx.flush_pending(st)?` 뒤 kv의 `database/database.bin`을 읽거나 `ctx.hydrate_for_disk(st, view)?`. 보관 캐릭터 인라인은 `archive::decode_payload`.
- 쓰기: 뷰를 바꿨으면 `ctx.commit_patch(st, next, &touched_top_keys, touches_root)` + `ctx.refresh_etag(st)` + `ctx.schedule_persist(5s)`. 디스크의 DB를 직접 갈아 끼웠으면(가져오기·스냅샷 복원) `ctx.invalidate(st)`.
- 스냅샷 핵심: `snapshots::create_backup_and_rotate`, `trim`, `delete_snapshot`, `list_keys`, `limits`; 플러그인 저장소: `plugin_storage::{list, entries_raw, get, set, remove, snapshot_to, restore_from, drop_snapshot, gc_blobs, snapshot_sizes, migrate_from_db}`(연결을 받으므로 `kv.tx(|c| ...)` 안에서 묶어 쓴다). kv 묶음 쓰기: `kv.tx(|c| { kv::raw::set(c, ..)?; ... })`.
- 에셋 매니페스트: `ctx.manifests`(`AssetManifestStore`: strip/hydrate/put/live/page/resolve/apply_operations/verify/stats).

### progress API 확정 (`progress.rs`, 2번) — 3·5·6번이 진행률을 알릴 때
- `let job = progress::start(kind, id: Option<&str>, total: f64, phase: &str) -> Job` (= `progress.start(kind, {id, total, phase})`; 안전한 `id`(`/^[\w.:-]{1,80}$/`)는 그대로 써서 클라이언트가 먼저 폴링할 수 있다, 아니면 `<kind>-<ms36>-<seq36>`). 같은 id로 다시 시작하면 교체(자리 유지).
- `Job`(복제 가능, Send+Sync): `id()`, `update(done: Option<f64>, total: Option<f64>, phase: Option<&str>)`(절대값, 유한수만), `phase(name, done, total: Option<f64>)`(단계 전환 + done 재설정), `finish(phase)`(done = total), `fail(msg)`(빈 문자열 → "failed"), `snapshot()`.
- 조회: `progress::get(id) -> Option<Snapshot>`, `progress::list(kind: Option<&str>) -> Vec<Snapshot>`, `Snapshot::to_value()`(Node JSON 모양: percent는 소수 첫째 자리 내림, total 0이면 null/끝나면 100). 레지스트리는 프로세스 전역(Node 모듈과 같음), 끝난 작업 10분 뒤·50개 넘으면 오래된 것부터 정리.
- Node 사용처 대응: maintenance `progress.start('orphan-purge', {id, phase:'scan'})` → `progress::start("orphan-purge", id, 0.0, "scan")`, `job.phase('delete', {total})` → `job.phase("delete", 0.0, Some(total))`, `job.update(done)` → `job.update(Some(done), None, None)`, `job.finish()` → `job.finish("done")`.

### 에셋·인레이 API 확정 (`assets.rs`, `inlays.rs`, 2번) — 3·5·6번이 쓰는 목록·읽기·쓰기·삭제
- **에셋(kv `assets/<name>`, 형식 그대로)**: `assets::list(&kv) -> Vec<(key, bytes)>`(값 안 읽음 = `kvListWithSizes('assets/')`), `assets::stats(&kv) -> Stats{count, bytes}`(질의 1번), `assets::read/write/delete(&kv, key ..)`, `assets::write_if_missing(&kv, key, bytes) -> bool`(동기화 합집합: 있으면 안 바꿈), `assets::probe(&kv, key) -> Option<Probe{updated_at, len, is_text, is_blob, head}>`, `assets::open_stream(db_path, key, len) -> Body`(전용 읽기 전용 연결 + 읽기 트랜잭션 하나로 256 KiB씩, 메모리에 통째로 안 올림), `assets::file_stream(path)`, MIME 규칙 `ext_mime`/`detect_mime`/`mime_for_key`.
- **인레이(`save/inlays`)**: `let st = InlayStore::new(&save_dir)` (상태 없음, 모든 호출은 블로킹 파일 I/O → blocking 풀에서).
  - 목록: `st.list() -> Vec<InlayEntry{id, ext, path, size, mtime_ms}>`(= `listInlayFiles` + stat; `.migrated_to_fs`·`*.meta.json` 제외), `st.total_bytes()`(= `sumInlayFsBytes`).
  - 읽기: `st.resolve(id) -> Option<PathBuf>`, `st.stat(id)`, `st.read(id) -> Option<InlayFile{bytes, ext, path, mtime_ms, size, mime}>`, `st.read_sidecar(id) -> Option<Sidecar{ext, name, kind, height, width}>`, `st.asset_payload(&kv, id)`(/api/read `inlay/` JSON), `st.info_payload(&kv, id)`(`inlay_info/`).
  - 쓰기·삭제: `st.write(id, ext, bytes, &Sidecar)`(같은 id의 이전 파일·썸네일 지우고 사이드카 ext 맞춤), `st.write_sidecar(id, &Sidecar)`, `st.delete(id)`(= `deleteInlayFile`: 원본 + 그 판 썸네일 + 사이드카; 위험한 id만 Err), 경로 `st.file_path(id, ext)`, `st.sidecar_path(id)`, `st.thumb_path(id, mtime, size)`, `st.dir()`, `st.thumb_dir()`.
  - 파일 이름 단위(동기화·백업): `st.list_raw() -> Vec<(name, bytes)>`(sync `isInlayName` 규칙 = 데이터·사이드카만, 썸네일·표지·부분 파일 제외), `st.read_raw(name)`, `st.write_raw_if_missing(name, bytes) -> bool`(`.partial-<pid>-name`에 쓰고 rename, 있으면 안 바꿈).
  - 5번 요청 모양: `inlays::list_files(save_dir)`, `inlays::sidecar_path(save_dir, id)`, `inlays::delete_file(save_dir, id)`(위 메서드의 함수판; `InlayFile {id, ext, path}` 대신 `InlayEntry`).
  - id 검사 `inlays::is_safe_id`: Node 규칙(`/`·`\`·NUL·`.`·`..`)보다 엄격(`:`, 제어 문자, `<>"|?*`, 끝 점·공백, DOS 장치 이름 거부).


### 앱 껍데기 훅 API 확정 (`app_shell.rs`, 5번) — 껍데기 통합 담당이 쓴다
- Node 판의 껍데기 통로는 HTTP다: 껍데기가 `x-risupost-shell: <token>`(루프백)으로 `GET /api/app/shell-events`를 25초 롱폴해 `{type:"notify",title,body}` / `{id,type:"pick-folder",title,start}`를 받고, 고른 폴더는 `POST /api/app/shell-events/reply {id,path}`, 앱으로 연 파일은 `POST /api/app/open-files {paths}`. Rust 독립 실행 파일(`risupost-server`)은 이 통로를 그대로 쓴다(대조 `60-app-shell`).
- 서버가 껍데기 프로세스 안에서 돌 때는 HTTP 대신 훅을 단다:
  ```rust
  use risupost_server::app_shell::{self, ShellHooks};
  struct Hooks; // 껍데기 쪽
  impl ShellHooks for Hooks {
      fn notify(&self, title: &str, body: &str) { /* OS 알림 */ }
      fn pick_folder(&self, title: &str, start: &Path) -> Option<PathBuf> { /* 폴더 대화상자(블로킹 가능) */ }
  }
  let bridge = app_shell::bridge(&cfg.data_dir);   // 데이터 폴더당 하나, 프로세스 끝까지 유지
  bridge.set_hooks(Arc::new(Hooks));              // start 전·후 언제든. clear_hooks()로 HTTP 통로로 되돌림
  let handle = risupost_server::start(cfg)?;
  bridge.open_files(&["C:\\x\\card.charx".into()]) -> usize  // POST /api/app/open-files 대신 (같은 규칙: 절대 경로, .charx/.risum/.risup, ≤ 2 GiB, 50개)
  ```
  - 훅이 있으면 `/api/app/notify`·`/api/app/pick-folder`가 훅을 부르고(`pick_folder`는 blocking 풀에서, 10분 넘으면 null), 껍데기는 "연결됨"으로 친다(`canPickFolder`). 화면 쪽 경로·응답은 두 방식이 같다. 훅이 없으면 Node와 똑같이 이벤트 큐 + 롱폴.
  - 경로는 껍데기 토큰(`Config.shell_token`)이 있을 때만 생긴다(Node와 같음). `data-location`은 `RISUPOST_SHELL_PLATFORM=windows` + `RISUPOST_DEFAULT_DATA_DIR`일 때만.
  - 순수 함수도 공개: `validate_target`, `read_moving_marker`, `clear_interrupted_move`, `same_path`, `is_inside`, `free_bytes`, `resolve`(= `path.resolve`), `CONFIG_FILE`, `MOVING_MARKER` — `src-tauri/src/data_location.rs`의 옮기기 쪽과 같은 규칙.
- 유지 관리 핵심(`maintenance.rs`, 5번, 다른 묶음이 재사용 가능): `uncleanable(db)`, `add_live_manifest_refs`, `add_archived_character_refs`, `plugin_storage_asset_refs`, `list_archive_metas`, `upgrade_archive_metas`, `compute_asset_sweep(ctx, st, include_assets, grace, include_remotes, label)`(저장 큐 안에서), `orphan_archive_rows`. 모두 읽을 수 없는 참조원을 만나면 Err(= 지우지 않음).

### 메모리 압박 API (`memory.rs`, 0.6.0) — 껍데기가 `onTrimMemory`/`onLowMemory` 때 부른다
- `risupost_server::release_memory() -> memory::Released`(어느 스레드에서나, tokio 런타임 안·밖 모두 가능, **기다리지 않음**: 바쁜 잠금은 건너뜀). 이 프로세스에서 시작된 모든 서버(`server.rs`가 `memory::register_server`로 등록, 약한 참조)의 다시 만들 수 있는 캐시를 비운다: 에셋 매니페스트 LRU(`AssetManifestStore::clear_cache`), DB 클라이언트 뷰의 인코딩·패치 해시 캐시(`DbCtx::release_derived` — 저장 큐를 `try_lock`으로 잡았을 때만), 주입한 `index.html`(`Statics::clear_index_cache`), SQLite 페이지 캐시(`Kv::try_shrink_memory`, `LogsDb::try_shrink_memory` = `PRAGMA shrink_memory`), 그리고 `memory::add_releaser(f)`로 등록된 훅(동기화의 디코드 캐시·보관 행 캐시 — `sync/server_sync.rs`가 등록). 다음 요청이 같은 값으로 다시 채운다(`tests/mem_release.rs`).
- **일부러 남김**: DB 클라이언트 뷰(`DbState::cache`)와 대화 본문 저장소(`chat_store`) — 내려쓰기 전 변경(5초 디바운스), 메모리에만 있는 상태(`pending_activations`·`unlisted_posts`), 다시 읽을 때 디코드 최대치가 메모리 압박 직후에 오는 문제 때문에 내리지 않는다. 진행 중인 요청 상태, 정적 zip 색인(항목 수백 개, 수십 KB), 진행 상황 레지스트리도 그대로.
- 훅 규칙: `add_releaser(move || -> bool)` — 소유자가 사라졌으면 false(등록 해제), 안에서 막히는 잠금 금지(`try_lock`).
- 안드로이드: `crates/android` `trim_memory(level)`이 `release_memory()` 뒤 allocator purge를 한다. Windows 껍데기는 부르지 않는다.

### 정적 파일 zip 출처 (`Config.app_zip`, `statics_zip.rs`, 4단계) — 껍데기가 `dist`를 풀지 않게 **[확정, 안드로이드 담당 투입 가능]**
- 새 필드(추가만, 기존 필드·`start`/`from_map` 서명 그대로): `Config.app_zip: Option<risupost_server::AppZip>`, `AppZip { path: PathBuf, offset: u64, length: Option<u64>, prefer_gzip: bool }`. `None`(기본)이면 지금처럼 `app_root/dist` 폴더.
- 환경 변수로도 된다(`Config::from_map`이 읽음): `RISUPOST_APP_ZIP=<파일 경로>`, `RISUPOST_APP_ZIP_OFFSET=<시작 바이트>`(기본 0), `RISUPOST_APP_ZIP_LENGTH=<길이>`(기본 파일 끝까지), `RISUPOST_APP_ZIP_PREFER_GZIP=1`.
- **안드로이드**: `payload.zip`을 APK에 압축 없이 넣고(`androidResources { noCompress += "zip" }` 또는 `aaptOptions.noCompress`), Kotlin에서 `context.assets.openFd("payload.zip").use { fd -> path = context.applicationInfo.sourceDir; offset = fd.startOffset; length = fd.length }` 세 값을 넘긴다. 지금 `crates/android`의 `android_config`는 env 맵을 만들어 `from_map`을 부르므로 거기에 `RISUPOST_APP_ZIP`·`_OFFSET`·`_LENGTH`·`_PREFER_GZIP=1` 네 줄을 넣거나, 돌려받은 `cfg.app_zip = Some(AppZip{..})`로 채우면 된다(서명 변경 불필요). 그러면 `AppFiles.kt`의 풀기·`filesDir/app/dist`가 필요 없다(`app_root`는 그대로 넘겨도 쓰지 않는다 — zip이 있으면 dist는 zip에서만).
- **Windows·시험**: 독립 zip 파일 경로만 주면 된다(`offset` 0, `length` None).
- zip 안 위치: 루트에 `index.html`이 있으면 루트가 dist, 없고 `dist/index.html`이 있으면 `dist/`가 dist(지금 payload.zip 모양 그대로 됨). 지원: 저장(stored)·deflate 항목, ZIP64, 시각은 확장 타임스탬프(0x5455)·NTFS(0x000a) 추가 필드, 없으면 DOS 시각(UTC로 읽음). 다른 압축 방식 항목은 경고 후 없는 것으로.
- **잘못된 zip은 `start`가 Err**(`StartError("app zip …")`, 껍데기는 이것을 보고 폴더 방식으로 후퇴): 끝 레코드(EOCD)가 없음, 중앙 디렉터리 항목 수가 끝 레코드와 다름(오프셋·길이가 틀리면 여기서 걸린다), 파일이 하나도 없음, `index.html`(루트 또는 `dist/`)이 없음, `index.html`의 지역 머리가 `PK\3\4`가 아님. 길이가 실제 zip보다 길어 뒤에 다른 바이트가 붙은 경우는 오프셋이 다 맞으므로 받아들인다. 단위 시험 `statics_zip::open_checks`(정상·오프셋 ±1·짧은 길이·잘린 파일 2종·index.html 없음).
- 동작: 시작할 때 중앙 디렉터리만 읽어 색인(파일 464개 dist 기준 시작 시간 차이 없음, 대기 메모리 차이 없음), 요청마다 그 항목만 위치 읽기. 응답은 폴더와 같다(경로 규칙·점 파일·`..`·디렉터리 301·MIME·Cache-Control·Last-Modified·Range/416→500·304·412·HEAD·`GET /` 주입·압축 협상). **ETag 규칙만 다르다**: 폴더 `W/"<크기hex>-<mtime ms hex>"`, zip `W/"<크기hex>-<항목 시각 ms hex>-<CRC-32 8자리 hex>"` — zip을 고정 시각으로 만들어도 내용이 바뀌면 ETag가 바뀐다. Last-Modified는 항목 시각(폴더 mtime과 값이 다름). 이름은 대소문자 구분(Windows 폴더는 구분 안 함, 안드로이드 ext4는 구분 — 안드로이드와 같다).
- 압축: deflate 항목을 압축 계층이 gzip으로 보낼 응답(협상 결과 gzip, 압축 대상 형식, 1 KiB 이상, Range 없음, GET)이면 **다시 압축하지 않고** 저장된 deflate 데이터에 gzip 머리 10바이트 + zip의 CRC-32·원래 크기(꼬리 8바이트)를 붙여 그대로 보낸다(Content-Length 있음). `prefer_gzip`이면 클라이언트가 br도 받더라도 gzip을 받으면 이 길로 간다(Node는 br을 고른다 — 풀었을 때 내용은 같다. 루프백 WebView에서는 br이 이득이 없으므로 **안드로이드는 켜는 것을 권장**). 그 밖(br 협상, 저장 항목, Range)은 항목을 흘려 풀면서(deflate는 Range 시작까지 풀어 버림) 기존 압축 경로로.
- 잰 값(Windows, 릴리스, 같은 dist를 zip 100.9 MB로, 5회 중앙값): tokenizer.json 17.5 MB gzip 요청 폴더 656 ms → zip 8.4 ms, ts.worker.js 1.4 MB gzip 203 → 2.9 ms; br 요청은 폴더 319 / zip 334 ms(같은 경로), `prefer_gzip`이면 21.7 ms. wasm 20.6 MB(저장 항목) 끝까지 34–74 ms(폴더 45–60 ms). 최대 Working Set 폴더 44 MB / zip 42 MB / zip+prefer_gzip 12 MB(brotli 인코더 버퍼가 안 생김).
- 대조: `run.mjs --rust-app-zip <zip>`(Rust만 zip, Node는 폴더; 정적 ETag는 크기 부분과 형식만, Last-Modified는 형식만 비교) — `00-static` 38/38(폴더 모드도 38/38). `spa-flow.mjs`(Rust, `RISUPOST_APP_ZIP`+`PREFER_GZIP`)도 폴더·Node와 같은 결과. 단위 시험 `statics_zip::tests`(큰 파일 안 오프셋에 든 zip, 저장·deflate, Range, gzip 그대로 보내기의 CRC 확인).

---

## 1. 구조 결정

### 1.1 크레이트 배치
```
server/rust/                    독립 cargo workspace (target/ 은 여기만, Cargo.lock 커밋)
  crates/server/   risupost-server   lib `risupost_server` — 서버 본체(라우트·저장소·작업). Tauri·안드로이드·실행 파일이 공유
  crates/server-bin/ risupost-server-bin  bin `risupost-server` — 개발·대조 시험용 독립 서버 (Node와 같은 env·cwd 규칙)
  crates/android/  risupost-android  cdylib `librisupost_android.so` — JNI 진입점 2개
  conformance/     대조 시험 장치 (Node 스크립트, 의존성 없음)
```
- **src-tauri와의 연결: 경로 의존성.** workspace로 묶지 않는다(src-tauri는 자기 Cargo.lock·target을 유지). 통합 단계에서 `src-tauri/Cargo.toml`에 `risupost-server = { path = "../server/rust/crates/server" }` 한 줄을 넣고, `main.rs`의 `spawn_server`(node.exe 실행)를 `risupost_server::start(Config{..})` 호출로 바꾼다. 지금은 src-tauri를 고치지 않았다.
- 라이브러리 진입점: `risupost_server::start(Config) -> ServerHandle`(전용 스레드 + 자체 tokio 런타임, 바인드 후 반환, `handle.port`), `handle.shutdown(timeout)`(내려쓰기 + WAL TRUNCATE 후 반환), `run(cfg, shutdown_future, on_listening)`(이미 런타임이 있을 때).
- 껍데기 프로세스 안에서 돌기 때문에 **`panic = "unwind"`**(요청 하나의 버그가 앱 전체를 죽이지 않게. tokio가 작업 단위로 잡는다).

### 1.2 크레이트 선택 (기준: 시작 시간·메모리·바이너리 크기·큰 데이터 처리량·안드로이드 교차 컴파일)
| 용도 | 선택 | 이유 |
|---|---|---|
| 비동기 런타임 | tokio (multi-thread, worker 2, blocking ≤ 8, 스택 1 MiB) | 단일 사용자 서버. 작업자 2개로 메모리 최소, SQLite·압축은 blocking 풀 |
| HTTP 서버 | axum 0.8 (`http1`만, 기본 기능 끔) + hyper | 가장 널리 쓰임, 작음. HTTP/2·TLS 서버 기능 불필요(루프백) |
| SQLite | rusqlite 0.37 `bundled` | 같은 SQLite를 정적 링크 → Windows·안드로이드 동일 동작, NDK clang으로 빌드 확인됨 |
| JSON | serde_json `preserve_order` | 키 순서 보존(JSON.stringify 출력과 같은 순서) |
| msgpack | (다음 단계) `rmp` 저수준 + 자체 값 트리 | 아래 1.3. msgpackr와 **바이트 동일일 필요 없음**(값이 같게 디코드되면 됨) |
| 해시·JWT | sha2, sha1, hmac, subtle, (md-5: DB 묶음에서 추가) | JWT는 HS256 하나뿐 → jsonwebtoken 크레이트 대신 직접 (수십 줄) |
| 압축 | flate2(miniz_oxide, 순수 Rust) + brotli(순수 Rust, 품질 4 = Node와 같음) | C 의존 없음 → 교차 컴파일 쉬움 |
| HTTP 클라이언트 (프록시·모델 작업·동기화·계정 가져오기) | reqwest 0.12, `default-features=false`, rustls + **ring** + webpki-roots, stream | aws-lc-rs는 cmake/NASM 필요. 안드로이드 Node가 `--use-bundled-ca`(Mozilla CA)를 쓰므로 webpki-roots가 같은 신뢰 목록 |
| WebSocket (proxy-stream-jobs) | axum `ws` 기능(tokio-tungstenite 0.29) | 한 경로뿐. 시험용 클라이언트는 dev-dependency로 같은 판 |
| 묶음 G/H 보조 | `reqwest` 기능 `stream gzip brotli deflate zstd`(zstd는 C 라이브러리 zstd-sys — undici가 zstd를 풀기 때문), `url`(WHATWG), `regex`(로그 가리기), `chrono` clock(지역 날짜), `ring` 직접(RS256 — rustls가 이미 끌어옴, `rsa` 크레이트 불필요) | 클라이언트 3개: fetch형(압축 해제·리다이렉트 20), manual(hub), raw(node:http형: 해제·리다이렉트 없음). 모두 `no_proxy`(Node는 *_PROXY를 안 읽음), referer 끔 |
| UDP 탐색 | tokio::net::UdpSocket + socket2(broadcast/reuseaddr) + if-addrs(지향 브로드캐스트 주소) | |
| 이미지(썸네일·webp 재압축) | `image` 0.25(png·zune-jpeg·gif·image-webp 디코더, 순수 Rust) + `webp` 0.3(libwebp C, 손실 인코더), 기능 `images`(기본) | 손실 WebP 인코더는 libwebp뿐(`zenwebp`는 신생). arm64 NDK 빌드 확인(E 절) |
| 로깅 | `log` + 자체 stdout 로거(안드로이드는 liblog) | tracing 계열 생략(크기) |
| JNI | jni 0.21 | |

릴리스 프로필: `opt-level=3, lto="fat", codegen-units=1, strip=true, panic=unwind`. 크기 우선 변형 `--profile release-small`(opt-level="s").

### 1.3 데이터 계층 설계 (형식·API는 그대로, 이득은 구현에서)
Node 판: `database/database.bin`(msgpack 문서 하나)을 통째로 디코드해 `dbCache`(클라이언트 뷰: 대화는 stub, 에셋 배열은 매니페스트 서술자)와 `fullChatStore`(chaId→chatId→대화)를 메모리에 두고, 패치마다 `structuredClone`·전체 해시·5초 디바운스 후 **문서 전체를 다시 인코딩·청크 분할·기록**한다.

Rust 판에서 형식을 바꾸지 않고 얻는 이득:
1. **값 트리 공유(Arc) + 경로 복사(path copying)**: 패치는 바뀐 경로만 새로 만든다(`clonePatchSnapshot`의 최상위 키 단위 복제보다 세밀). 이전 루트는 해시 캐시와 함께 그대로 남는다.
2. **증분 해시**: `calculateHash`는 객체를 키 해시의 **순서 무관 합**으로 만든다 → 바뀐 하위 트리만 다시 계산하고 부모는 `old - h(old child) + h(new child)`로 갱신(노드마다 해시 캐시). Node의 최상위 키 캐시보다 깊다.
3. **영(0) 복사 읽기**: msgpack bin/str을 원본 버퍼 슬라이스(`bytes::Bytes`)로 들고 있는다. 대화·에셋 바이트를 복사하지 않음.
4. **스트리밍 인코딩**: `/api/read`(DB), 백업 내보내기, 스냅샷은 값 트리를 바로 응답·파일로 흘려 쓴다(전체 Buffer 중간 생성 없음). 백업 가져오기는 프레임 파서로 스트리밍(Node와 동일) + 5000개 단위 트랜잭션.
5. **블로킹 분리**: SQLite·압축·인코딩은 blocking 풀, 저장 큐(`queueStorageOperation`)는 tokio FIFO Mutex 하나(`AppState::storage_queue`).
6. **대화 지연 로딩**: `fullChatStore`를 처음부터 다 디코드하지 않고 DB 버퍼 안의 위치(오프셋)만 기억했다가 `/api/chat-content` 요청 때 디코드.
7. **청크 기록 최적화**: 내려쓰기 때 CDC 경계는 바이트로 정해지므로, 바뀌지 않은 앞부분 청크는 해시를 다시 넣지 않고 건너뛴다(INSERT OR IGNORE 비용 절감).
8. **정적 파일**: `/assets`(해시 파일명, immutable)의 br/gzip 결과를 메모리 LRU에 캐시(Node는 요청마다 압축). 안드로이드 CPU 절약 효과가 큼.

형식을 바꿔야 얻는 이득(**이번엔 안 함, 0.5 이후 제안**):
- DB 문서를 캐릭터·대화 단위 kv 행으로 분해(쓰기 증폭 제거, 6 GB급 저장소에서 패치당 수 MB 재기록 없앰). 동기화 entity 모델(`sync/entities.cjs`)과 같은 단위라 자연스럽다.
- 에셋을 SQLite 밖 파일(내용 주소)로 이동, 백업 `.bin` 대신 zip/tar 스트림.
- 클라이언트 해시를 순서 의존 64비트로 교체(충돌 여지 축소).
- `dist/*.map`(176개)를 앱 번들에서 제외 — 형식 변경 아님, 번들 크기 즉시 감소(별도 제안).

### 1.4 안드로이드: Kotlin 껍데기 + JNI cdylib (채택)
- 비교: (A) 지금 Kotlin 껍데기 유지 + `librisupost_android.so`를 `System.loadLibrary`, `NativeServer.start/stop` JNI 2개. (B) Tauri 모바일로 껍데기 재작성.
- **A 채택.** WebView 처리·파일 열기·알림·`ServerFlush`·MulticastLock·업데이트 흐름을 그대로 두고 Node 자식 프로세스만 걷어 낸다. B는 껍데기 전체 재작성 + Tauri 모바일 플러그인 성숙도 위험, 얻는 것은 코드 공유뿐(서버 코드는 A에서도 공유됨).
- A의 대가: 서버가 앱 프로세스 안에서 돈다(별도 프로세스 격리 없음) → `panic=unwind` 필수, `ServerService`의 프로세스 감시·재시작 코드는 "start 실패 시 -1" 처리로 단순화.
- **arm64 교차 컴파일 확인됨**: `cargo ndk -t arm64-v8a --platform 24 build --release -p risupost-android` → ELF aarch64 `.so`(strip, panic=unwind; 1단계 때 약 5.0 MB, 모든 묶음이 들어간 지금 약 14.5 MB), 외부 의존은 `liblog/libdl/libm/libc`뿐, `Java_dev_risupost_local_NativeServer_start/stop` 내보냄. (rusqlite bundled C 코드도 NDK clang으로 빌드됨.) 기기 실행은 아직 안 해 봄.
- APK에서 빠지는 것: `libnode.so`(Termux Node) + `payload.zip` 안의 `node_modules`·`server/`. `dist/`는 계속 필요(APK assets → filesDir로 풀기는 유지하거나, 다음에 `AssetManager`에서 직접 서빙).

### 1.5 대상 밖
- 화면 쪽에서 도는 것(플러그인, 모델 호출 직접 경로, 토크나이저 등)은 옮기지 않는다.
- `/api/self-update`(포터블 자기 업데이트), `cloudflared` 터널, `/api/termux-notify`: 앱 껍데기에서는 쓰지 않는다(껍데기는 `RISU_TUNNEL_DISABLED=true`, `RISU_UPDATE_CHECK=false`). Rust 판에서는 403/503 같은 "사용 불가" 응답만 Node와 같게 두는 것을 제안(아래 묶음 L).

---

## 2. 대조 시험 장치 사용법

> 0.9.0부터의 사용법은 [`conformance/README.md`](conformance/README.md). 아래는 Node 서버와 나란히 돌리던 때의 설명이다(옵션 일부는 바뀌었다).

```
cd server/rust && cargo build --release -p risupost-server-bin
node server/rust/conformance/run.mjs [--only 20-storage] [--target both|node|rust] [--tmp <임시폴더>] [--port-base 6210] [--keep] [--verbose]
```
- 시나리오: `conformance/scenarios/NN-묶음.json`. 각 파일마다 Node(`src-tauri/sidecar/server-main.cjs`)·Rust 서버를 **빈 임시 데이터 폴더**로 띄우고(포트 base, base+1), 단계를 차례로 양쪽에 보낸 뒤 정규화해 비교, 끝나면 stdin을 닫아 정상 종료시키고 폴더를 지운다. 결과는 `conformance/.out/last-run.json`.
- 단계 필드: `method`, `path`, `headers`, 본문(`json` | `text` | `bin_b64` | `raw`), `capture`(`{"T":"json.token"}`, `header.etag`, `cookie.risu-session`, `text`), `expect`(`status`, `json` 경로값), `compare`(`body`: json|text|bytes|none, `ignore`: JSON 경로 목록, `headers`/`ignore_headers`), `no_compare`. 동작 단계: `{"action":"restart"}`(같은 폴더로 재시작), `{"action":"swap"}`(**Node↔Rust 데이터 폴더 맞바꿔 재시작** = 서로가 만든 DB 열기 시험), `{"action":"sleep","ms":N}`.
- 치환: `{{PASSWORD}}`(실행마다 무작위), 캡처 변수, `{{hex:키}}`, `{{b64:텍스트}}`, `{{sha256:텍스트}}`, `{{repeat:N,문자열}}`. 시나리오 `env`로 서버 환경 변수 추가.
- 기본 정규화: JWT 문자열 → `<jwt>`, Set-Cookie 토큰 → `<hex>`, `res.send` ETag의 sha1 부분, RateLimit-Reset/Retry-After 초. 비교 헤더 기본 목록은 `run.mjs`의 `DEFAULT_HEADERS`. 압축 응답은 풀어서 비교(인코딩 이름은 비교).
- SPA 부팅 확인: `node server/rust/conformance/spa-boot.mjs --server rust|node [--set-password] [--shot x.png]` (headless Chrome/Edge, CDP 포트 6219).
- 기존 vitest 서버 시험을 Rust로 돌리기(테스트 파일 수정 없음): `RISUPOST_TEST_SERVER_BIN=<.../risupost-server.exe> NODE_OPTIONS="--require <repo>/server/rust/conformance/node-shim.cjs" pnpm vitest run --config vitest.config.server.ts <파일>`. 시험들이 `spawn(node, [server/node/server.cjs])`로 띄우는 것을 shim이 Rust 실행 파일로 바꾼다(가짜 시험으로 확인함). 불가: `hubProxy.test.ts`(서버 프로세스에 `--require fakeHub` 주입), 그리고 아직 안 옮긴 경로를 쓰는 시험들. 대상 시험: archiveBatch, archiveRestore, autoSweep, backupDownload, duplicateIds, shellLogin, sync/sync-e2e (나머지 server 시험은 모듈 단위라 Node 전용). `run-node-test.mjs`(4단계 보강)는 복사본의 남은 `import.meta.url`을 원본 파일 기준으로 바꾸고, `child.kill('SIGTERM')`을 shim의 stdin 닫기로 바꾼다(`RISUPOST_SHIM_STDIN_STOP=1`: shim이 Rust 서버의 정상 종료를 기다렸다 끝남 — Windows에서 SIGTERM = shim 강제 종료라 시험이 데이터 폴더를 여는 동안 서버가 아직 닫는 중이던 경합, `disk I/O error` 제거). 4단계 결과 6개 파일 36/36 통과.
- **compat 시험 묶음(`test/compat/*.test.ts`, 25개 파일)을 Rust로**: `RISUPOST_SHIM_RM_RETRY=1 RISUPOST_TEST_SERVER_BIN=<exe> NODE_OPTIONS="--require <repo>/server/rust/conformance/node-shim.cjs" npx vitest run --config vitest.config.compat.ts` (TMP/TEMP는 스크래치로). `spawnServer.ts`가 `spawn(node, [server/node/server.cjs])`로 띄우므로 shim이 Rust로 바꾼다. `RISUPOST_SHIM_RM_RETRY=1`은 시험 프로세스 쪽 `fs.promises.rm`만 EBUSY/EPERM에서 다시 시도한다(Windows SIGTERM = shim 강제 종료 직후 폴더 삭제 경합; 시험 코드는 그대로). 4단계 결과: Node 153 통과·6 건너뜀 / Rust 153 통과·6 건너뜀(같은 159개).
- 흐름: 경로를 옮긴다 → 그 묶음 시나리오 파일에 단계 추가(정상·오류·인증 실패·경계값) → `run.mjs --only <묶음>` 통과 → 아래 표 상태를 `대조 통과`로.
- **가짜 상류(묶음 G 확장)**: 시나리오에 `"mock": true`를 두면 `run.mjs`가 `conformance/mock-target.mjs`를 `--mock-port`(기본 base+2)에 한 번 띄우고 `{{MOCK}}` = 그 주소. 경로별 동작(상태 없음, 양쪽에 같은 응답): `/echo`(받은 메서드·경로·헤더·본문을 JSON으로), `/sse?n=&delay=`, `/enc/<gzip|deflate|br|zstd>`, `/big?kb=&len=1&ck=`(ck KiB씩 쓰기), `/status?code=&ct=&body=`, `/redirect?code=&to=`, `/headers`(지울/남길 헤더 묶음), `/cut?n=`(중간 소켓 끊기), `/hang?ms=`, `/stall`(헤더+첫 조각 뒤 무응답). 외부로는 아무것도 안 나간다. 단독 실행: `node conformance/mock-target.mjs <포트>`.
- 단계 필드 추가: `risu_url`(encodeURIComponent 해서 `risu-url` 헤더로), `risu_header`(JSON → encodeURIComponent → `risu-header`), `"until": true`(+`until_tries`/`until_ms`: `expect`가 맞을 때까지 같은 요청 반복 — 작업 상태 기다리기), `compare.drop`(양쪽에서 지울 JSON 경로 — 한쪽만 보내는 것이 문서화된 키일 때만), `compare.pick`(`{"content": ["필드",...]}` 배열 원소에서 그 필드만), 응답이 본문 중간에 끊기면 실패 대신 기록에 `"aborted": true`. **WebSocket 단계** `{"ws": "/proxy-stream-jobs/{{J}}/ws?risu-auth={{T}}", "until_types": ["done","error"], "timeout_ms": N}`: 업그레이드 상태(101/401/404)와 받은 메시지를 비교(ping 제외, jobId 가림, 연속 `chunk`는 디코드해 합침 — TCP 조각 경계가 달라서, `upstream_headers`의 `date` 제외, `ignore_ws_headers`, `ws_chunk_json_drop`). repo `node_modules/ws` 사용. `{{repeat:N,문자열}}`은 이제 문자열 안의 쉼표도 유지.
- 대조로 보기 어려운 것(실시간 꼬리·WS 실시간 전달·클라이언트가 끊었을 때 상류 취소·hub-proxy·Google 토큰 교환)은 `cargo test -p risupost-server --test g4_proxy`(로컬 axum 가짜 상류, Google 키는 시험 때 Node로 생성·검증).
- 측정: `node server/rust/conformance/bench-proxy.mjs --rust-bin <exe> [--port-base 6215] [--runs 5] [--conc 50]` (가짜 상류 대상 TTFB·처리량·동시 스트림 메모리, 아래 10절).
- **DB 문서 비교**: `compare.body: "risusave"`(11바이트 머리 제거 후 msgpackr 디코드해 값 비교, 바이너리는 `{"$bin":hex}`), 캡처 `risusave.<경로>`, 본문 `"risusave": <값>`(msgpackr로 인코딩해 보냄), `{{json:VAR}}`(캡처한 JSON 값을 그대로 본문에), `{{prefixfp:N:VAR}}`(대화 델타 지문). JSON의 `etag`/`currentEtag`와 `x-db-etag`의 md5, `timings`는 정규화. 실제로는 Rust 인코딩이 msgpackr와 바이트까지 같아 DB 본문도 그대로 일치한다.
- 큰 데이터 측정: `node server/rust/conformance/bench-db.mjs [--chars 200 --chats 10 --msgs 100] [--target both|node|rust]`(합성 데이터만). SPA 흐름: `node server/rust/conformance/spa-flow.mjs --server rust|node [--data <폴더>] [--keep-data <폴더>] [--password ..] [--message ..] [--steps ..]`(외부·모델 요청은 브라우저에서 차단). 해시 표본 재생성: `node server/rust/conformance/gen-hash-fixtures.cjs`.

---

## 3. 묶음별 점검표

조사 범위: HTTP 경로 155개(server.cjs 100 — `/proxy*` 10개 포함, 모듈 34 — app-shell 9·maintenance 7·model-jobs 10·request-logs 6·progress 1·search 1, sync 21) + WebSocket 1(`/proxy-stream-jobs/<id>/ws`) + 정적 파일 + LAN 동기화 리스너(16100)·UDP 탐색(16101). 1단계에서 23개 경로(+정적·GET /)가 전부 또는 일부 대조 통과.

SPA 첫 실행 때 Node에 보내는 순서(이 순서대로 옮기면 화면이 한 단계씩 더 나아간다): `GET /` → `/api/test_auth` → `POST /api/crypto` → `POST /api/set_password` → `POST /api/login` → `POST /api/session` → `GET /api/risu-account/status` → `GET /api/read`(DB) → `POST /api/write`(DB) ×2 → `GET /api/plugin-storage/index` → `GET /api/list` → `GET /api/backup/boot-reminder` → `GET /api/update-check` → `GET /api/sync/status` → `GET /api/model-jobs?unclaimed=1|active=1` → `GET /api/pending-sends`. Rust는 지금 `/api/session`까지 통과하고 DB 읽기(501)에서 오류 화면.

인증 표기: **CA** = `checkAuth`(헤더 `risu-auth` JWT; 없음/만료/서명오류 = **400** `{error}`, 예외 500), **PA** = `checkProxyAuth`(=CA), **CK** = `risu-session` 쿠키(`sessionAuthMiddleware`, 실패 401 빈 본문), **DL** = 쿠키 또는 CA, **AS** = `checkActiveSession`(423 `{error:'Session deactivated'}` / 계정 가져오기 중 423 `ACCOUNT_IMPORT_ACTIVE`; 옵션 changesData/replacesData/allowDuringAccountImport), **SH** = 껍데기 전용(`x-risupost-shell` = 토큰, 루프백), 없음 = 인증 없음. 파일:줄은 `server/node/` 기준(작성 시점).

### 공통 (express 동작) — 소유: 1단계(완료분), 이후 `express.rs`·`body.rs`·`state.rs` 소유자 = 묶음 B 담당
| 항목 | 상태 | 비고 |
|---|---|---|
| 미들웨어 순서: compression → static `/assets`(1y immutable) → static `dist`(index:false, max-age 0) → json(100mb) → termux-notify → raw octet-stream(2gb, `/api/backup/import` 제외) → text(100mb) | 대조 통과 | server.cjs 1306-1406 |
| `res.send/json` Content-Type, 약한 ETag(`W/"len-sha1b64[0..27]"`), 304 신선도 | 대조 통과 | `express.rs` |
| 압축 필터(`shouldCompress` 1266): br(q4) > gzip > deflate, 1 KiB 문턱, `Vary: Accept-Encoding`, proxy/backup 다운로드/SSE/ndjson/미디어 제외, octet-stream 포함 | 대조 통과 | 1 MiB 이상·길이 모르는 본문은 조각마다 압축해 흘려보냄(3단계 3번, 12절) |
| 기본 404 페이지(`Cannot GET /x`, CSP), 잘못된 메서드도 404 | 대조 통과 | |
| 디렉터리 301 리다이렉트, dotfile·경로 탈출 무시, Range 206, 잘못된 Range → **500 JSON(파일 Content-Type)** (Node 실제 동작) | 대조 통과 | |
| 오류 미들웨어 형식 `{error: message}`, 413 entity.too.large, 그 외 500 + logs.db 기록 | 대조 통과 | `express::error` → `server.rs` `error_log_layer`가 `error`/`express` 행(`20-storage` 마지막 단계). Node `logger.*`(server.cjs 84곳)의 logs.db 행은 G/H 경로만 — H 절 |
| 라우트 끝 `/` 허용(Express strict:false) | 대조 통과(/api/*) | 대소문자 무시 매칭은 안 함 |
| 본문 파서 오류 순서: Node는 인증보다 먼저 본문을 파싱(잘못된 JSON → 인증 없이도 500) | 의도적 차이 | Rust는 인증 먼저(미인증 대용량 업로드 버퍼링 방지). 단 **선언된 길이가 한도를 넘는 본문**은 버퍼링 없이 판정되므로 Node처럼 라우트·인증 전에 413(`body::early_limit_layer`, 나머지 본문을 읽어 버린 뒤 응답 — 보내는 중인 클라이언트가 연결 끊김 대신 413을 받는다). compat `request-too-large` 통과 |
| 본문 `Content-Encoding` (body-parser 1.20 `inflate`) | 대조 통과 | **4단계에서 고침**(전에는 gzip 본문을 그대로 받아 400 — SPA의 대화 저장 `saveChatContentDelta`가 gzip으로 보내므로 실제 영향). gzip(여러 멤버)·deflate(zlib)를 풀고 한도는 푼 크기에 적용, identity 외 다른 값은 500 `unsupported content encoding "<x>"`, 깨진 본문 500 `incorrect header check`, 파서가 받지 않는 형식이면 무시(`20-storage` 10단계, compat `chat-delta-sync` gzip 2건) |

### A. 정적 파일·앱 진입 (1단계)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/` | 3381 | 없음 | dist/index.html을 node-html-parser로 다시 직렬화(주석 제거, `<x />`→`<x >`) + `<head>` 첫머리에 `__NODE__/__PATCH_SYNC__` 스크립트 | 대조 통과 (index.html 구조가 바뀌면 `statics::reserialize` 재확인) |
| 정적 `dist/**`, `/assets/**` | 1310-1314 | 없음 | send 0.19 헤더(ETag `W/"size-mtimeMs"`(반올림), Last-Modified, Accept-Ranges), mime@1.6 표(`mime_table.rs`) | 대조 통과(폴더 38/38, zip 출처 `--rust-app-zip` 38/38 — 0절 "정적 파일 zip 출처") |

### B. 인증·세션 (1단계)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/api/test_auth` | 3968 | 없음 | 비번 없음 `{status:'unset'}`; JWT 또는 쿠키 유효 → `{status:'success',token}`; 아니면 `incorrect` | 대조 통과 |
| POST `/api/login` | 3987 | 없음, 제한기 | `{password}` trim 비교(클라이언트는 sha256 hex 전송). 400 `Password not set`/`Password incorrect` | 대조 통과 |
| POST `/api/shell-login` | 4007 | 토큰 있을 때만 등록, 루프백·XFF 없음 | `{token}` sha256 timingSafe 비교, 403 `Shell login refused` | 대조 통과 |
| 로그인 제한기 | 2255 | | express-rate-limit 8: 30초 10회, login·shell-login **공유**, IPv6는 /56, draft-6 헤더, 429 + Retry-After | 대조 통과 |
| POST `/api/token/refresh` | 4033 | CA(만료 허용) | `{token}` | 대조 통과 |
| GET `/api/session/lock-status` | 4041 | CA | `x-session-id` → `{state}` | 대조 통과 |
| POST `/api/session/claim` | 4050 | CA | 400/409/503/423 | 대조 통과 |
| POST `/api/session` | 4083 | CA | 부팅 등록 + `Set-Cookie: risu-session=<32B hex>; HttpOnly; SameSite=Strict; Max-Age=604800; Path=/`, `save/__sessions` 저장 | 대조 통과 |
| POST `/api/set_password` | 4362 | **없음** | 비었을 때만 `save/__password`에 기록; 이미 있으면 400 text/html `already set` | 대조 통과 (Node는 password 누락 시 unhandled rejection으로 **프로세스 종료**, Rust는 500 — 의도적 차이) |
| POST `/api/crypto` | 4271 | **없음** | `{data}` sha256 hex를 text/html로 | 대조 통과 |
| 세션 잠금(session-lock.cjs) | 전체 | | `session_lock.rs`로 이식, 단위 시험 | 대조 통과(시나리오 10) |
| `save/__password`, `__jwt_secret`(64B hex, HMAC 키 = 그 문자열), `__instance_id`(UUID), `__sessions`(JSON `[[token,expMs]]`) | 1495-1523, 2060-2090 | | swap 시나리오로 Node↔Rust 상호 인식 확인 | 대조 통과 |

### C. 저장소 기본 (1단계, 일부)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/api/read` | 4373 | CA | 헤더 `file-path` = hex(utf8 키), trim·소문자, `__password` 리터럴 허용, Node `Buffer.from(hex)` 관대 디코드. 없는 키 → 200 빈 본문. TEXT로 저장된 값은 `; charset=utf-8` **대조 통과**: 일반 키·`database/database.bin`(D)·`inlay/`·`inlay_info/`(E, `50-assets`) |
| POST `/api/write` | 4683 | CA+AS | 본문 octet-stream(BLOB)/text(TEXT 저장)/그 외 500 `Too few parameter values were provided`. 저장 큐 안에서 **대조 통과**: 일반 키·DB 키(D)·inlay(E, `50-assets`: 파일+사이드카, 잘못된 id 500, 데이터 URI 오류) |
| GET `/api/remove` | 4487 | CA+AS | `assets/`·`remotes/` 409, 스냅샷 키는 `deleteSnapshot`(→ F), inlay → E | **대조 통과**: 일반·409(`20-storage`), inlay(E `50-assets`), 스냅샷 키(`50-backup`: 삭제 → 읽기 빈 본문 → 다시 삭제) |
| GET `/api/list` | 4530 | CA | 헤더 `key-prefix`(평문, latin1로 해석), 범위/LIKE 규칙(db.cjs prefixRange) | **대조 통과**(`inlay/` 파일+kv 합집합은 E `50-assets`) |
| POST `/api/assets/bulk-read` | 5411 | CA | JSON 키 배열, `Accept: application/octet-stream`이면 `[u32BE n]([u32BE klen][k][u32BE vlen][v])*`, 아니면 `[{key,value:b64}]` | **대조 통과**(`inlay_info/` 사이드카 포함, E `50-assets`) |
| POST `/api/assets/bulk-write` | 5479 | CA+AS | `[{key,value:b64}]`, 50개씩 트랜잭션, DB 키 400 (저장 큐 안 거침 — Node와 같음) | 대조 통과 |
| POST `/api/db/flush` | 4913 | CK | `flushPendingDb` 후 `{success, etag?}` | 대조 통과 (D) |
| kv 계층(db.cjs + chunkStore.cjs) | | | 같은 스키마·pragma, 16 MiB 초과 `database/database.bin`·`archive/*`는 CDC 청크(`\0RISUCHUNKED\0` 표지), 스냅샷은 매니페스트 복사, GC | 대조 통과(swap 시나리오, 청크 문턱 1 KiB로 상호 읽기·덮어쓰기) |
| 옛 hex 파일 → kv 이전(`save/.migrated_to_sqlite`) | db.cjs 53 | | | 구현(대조 전) |

### D. DB 문서·패치·대화 — 2단계 1번 담당 (`db.rs`, `routes/db.rs`, `archive.rs`, `asset_manifest.rs`, `plugin_storage.rs`, `snapshots.rs` + 공용 `value`/`jsjson`/`risusave`/`jshash`/`jsonpatch`)
| 경로/기능 | 위치 | 인증 | 상태 | 비고 |
|---|---|---|---|---|
| GET `/api/read` (DB 키) | 4373 | CA | 대조 통과 | 본문·`x-db-etag`가 Node와 바이트 동일, 304 |
| POST `/api/write` (DB 키) | 4683- | CA+AS | 대조 통과 | `x-if-match` 409, 응답의 serverHash/keyHashes/characterHashes 일치, plugin storage DB-wins 분리 |
| POST `/api/patch` (DB 키) | 4928 | CA+AS | 대조 통과 | 가드 409 4종, 해시 불일치 진단, plugin kv op, 빈 패치, 루트 배열 400, move/copy/test. 다른 kv 키 패치는 2번이 처리(E·I, `51-search`) |
| GET/POST `/api/chat-content/:chaId/:chatIndex` | 6590, 6635 | CA / CA+AS | 대조 통과 | 저장소·디스크 경로, 델타 GET/POST(409 포함), 재시작 후 유지 |
| POST `/api/db/flush` | 4921 | CK | 대조 통과 | 대기 중 내려쓰기 즉시 실행 |
| GET `/api/plugin-storage/index`, `/all` | 4441, 4457 | CA | 대조 통과 | `/all`은 Node처럼 스트림(읽기 전용 연결·읽기 트랜잭션 하나, 64 KiB 조각, 깊이 4 채널 → 메모리는 저장소 크기와 무관), chunked, ETag 없음, 압축 대상(`30-db`: 평문·br·gzip 3단계) |
| `/api/asset-manifests/*` (stats, owner GET/PATCH, :id, resolve) | 5285-5414 | CA(+AS) | 대조 통과(owner PATCH 포함: append/rename/replace, 낡은 id 409, 잘못된 index·type, 빈 ops, 없는 owner, 재시작 뒤 유지 — `32-db-legacy`) | manifest id·sha256이 Node와 같다(JSON 직렬화 일치). stats `storedBytes`만 다르다(deflateRaw level 3: zlib vs miniz 출력 크기 차이, 진단용 수치) |
| 캐릭터 보관 archive / activate / archived/inline / purge-orphans / DELETE, archive-batch | 7553-7771 | CA(+AS) | 대조 통과(archive-batch: 빈·중복 400, 없는 id·잘못된 id 결과, 뒤이은 activate — `32-db-legacy`) | 인덱스 행의 `assetRefs`/`inlayRefs*` 포함 |
| 부팅 이전 작업 | | | 대조 통과 | REMOTE 블록 이전(`remotes/` 유지), 옛 cold storage 캐릭터·대화 복원(`32-db-legacy`: 블록 DB + REMOTE + cold stub → 재시작 → 읽기·대화 3종), upstream cold plugin storage(`_coldpluginIndex`/`_coldplugin`) 복원 + `nodeOnlyPluginStorageRecovery` 기록(3단계 3번, `51-account-import`의 가져온 DB로 대조) |
- 시나리오: `30-db.json`(46단계: 전체 쓰기→읽기→304→매니페스트→대화→패치 가드→플러시→재시작→swap→패치→재시작), `31-db-archive-delta.json`(25단계: 보관→stub 패치→인라인→활성화→복귀→델타). SPA 흐름은 `spa-flow.mjs`(새로 시작→캐릭터 생성→메시지→새로고침→서버 재시작, Node 폴더↔Rust 폴더 교차 열기)로 확인.
- 의도적 차이: 패치 적용 중 오류(500) 때 Node는 dbCache를 버려 아직 안 쓴 패치까지 잃고 다음 요청을 409로 만든다. Rust는 마지막 정상 뷰를 유지한다.
- 남은 일(1번 범위): 없음. upstream cold plugin storage 복원·owner PATCH·archive-batch 대조는 3단계에서 끝냄, `plugin-storage/all` 스트리밍은 4단계(이어받은 3번)에서 끝냄.
- 내려쓰기 청크 기록(4단계): `kv::put_value_tx`가 이전 매니페스트를 읽어 같은 자리(seq)의 해시가 같으면 그 행을 건너뛰고, 이전 매니페스트에 있던 청크는 INSERT를 건너뛴다(바뀐 행만 `INSERT OR REPLACE`, 줄어든 꼬리는 DELETE). 결과 행은 새로 쓴 것과 같다(단위 시험 `chunked_rewrite_matches_fresh_write`: 가운데 수정·덧붙임·줄임·원래대로). 디스크 형식 그대로.

### E. 에셋·인레이 — 2단계 2번 담당 (`assets.rs`, `inlays.rs`, `thumbs.rs`, `routes/assets.rs`; `storage.rs`의 inlay 분기는 호출 한 줄씩)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/api/asset/:hexKey` (kv) | 4247 | CK(401 빈 본문) | ETag `"<updated_at>"`, 값 읽기 전 304 선검사(정확히 같을 때 `Cache-Control`만), 그 밖의 신선도(`*`·목록·약한 비교·`no-cache`)는 `res.send` 규칙, MIME = 키 확장자 표 → 매직바이트, TEXT 행은 `; charset=utf-8`, 404 `no-store`, octet-stream은 압축 대상 | **대조 통과**(`50-assets`). 2 MiB 이상 blob은 전용 읽기 전용 연결·읽기 트랜잭션으로 256 KiB씩 흘려보냄(Node는 통째로 Buffer) |
| GET `/api/asset/:hexKey` (`inlay/`) | 4207 | CK | 파일, ETag `"<floor mtimeMs>"`, MIME 확장자 → 매직, 2 MiB 이상은 파일 스트림 | **대조 통과** |
| GET `/api/asset/:hexKey` (`inlay_thumb/`) | 4225 | CK | 사이드카가 image + png/jpg/jpeg/gif/webp일 때만(아니면 404, 캐시 헤더 없음), 파일 없음 404 no-store, ETag `"thumb-<floor mtime>"`, `.thumbs/<id>.<mtime>-<size>.webp` 캐시(tmp → rename), 320 px 안에 맞춤·확대 안 함·EXIF 회전, WebP Q75 | **대조 통과**(형식·치수·밴드·디코드 가능: `compare.body: "image"`, 6가지 원본·EXIF 6·투명 PNG·GIF·WebP, 캐시 적중·304, swap 뒤 서로의 캐시 사용) |
| `/api/read`·`/api/write`·`/api/remove`·`/api/list`·bulk-read의 `inlay/`·`inlay_info/` 분기 | 4402, 4729, 4514, 4545, 5439 | CA(+AS) | 파일 `save/inlays/<id>.<ext>` + `<id>.meta.json`, 읽기 페이로드 `{ext,name,type,height,width,data}`(서명은 텍스트), 파일 없으면 kv 행, 목록은 파일 id + kv 키 합집합, 쓰기·삭제 뒤 kv `inlay/`·`inlay_thumb/`·`inlay_info/` 삭제, 쓰기는 저장 큐 안 | **대조 통과**(`50-assets`) |
| GET `/api/inlays/references` | 7438 | CA | 저장 큐 안: 대화 저장소 전체 + `archive-meta` `inlayRefs`(없거나 잘못되면 500 fail closed) | **대조 통과**(`51-search`, 보관 전·후·swap) |
| POST `/api/inlays/compress` | 8900 | CK+AS | SSE `data: {type:progress|done|error,…}`, png/jpg/jpeg/gif/bmp 중 사이드카가 image인 것, 더 작을 때만 `<id>.webp`로 교체 | **대조 통과**(이벤트 순서·개수·compressed/skipped; `totalSaved`는 인코더 차이로 비교 제외). bmp는 Node(wasm-vips 로더 없음)처럼 실패 → skipped |
| 부팅: `migrateInlaysToFilesystem`(`inlays/.migrated_to_fs`) | 1997 | | `save/inlays` 생성, 옛 kv `inlay/<id>` → 파일 + 사이드카, 1회 | 구현 + cargo test(대조: 표지가 첫 부팅에 생기므로 HTTP로 재현 불가) |
| `/api/patch` 비-DB 키 | 4977- | CA+AS | RisuSave 값 디코드 → `calculateHash` → 적용 | **대조 통과**(`51-search` 8단계, 깨진 값 1단계는 risusave 차이로 비교 제외 — 12절) |
- 시나리오: `50-assets.json`(119단계, `gen-assets-scenario.cjs`가 wasm-vips로 시험 이미지를 그려 만든다), `51-search.json`(79단계, `gen-search-scenario.cjs`). 둘 다 swap(서로의 폴더 열기) 포함.
- 이미지 크레이트(1.2 표): `image` 0.25(기본 기능 끔, png·jpeg(zune-jpeg)·gif·webp 디코더 = 순수 Rust) + `webp` 0.3(`libwebp-sys`, C, `cc`로 빌드 — 손실 WebP 인코더 중 널리 쓰이는 것은 libwebp뿐; `image`의 WebP 인코더는 무손실만). 기능 플래그 `images`(기본 켬). 축소는 `imageops::thumbnail`(면적 평균, 빠름). 치수 규칙은 vips와 같게 긴 변 320·짧은 변 반올림(`thumbs::thumb_dims`, 641×480→320×240, 640×427→320×214, 1001×333→320×106 등 10가지 대조 확인).
- 의도적 차이: ① 출력 WebP 바이트(vips는 메타데이터를 넣어 VP8X 컨테이너, Rust는 VP8 단일 청크 — 둘 다 손실 WebP). ② 재압축(`/compress`)에서 EXIF 방향을 픽셀에 적용(vips는 EXIF 태그를 유지; 보이는 그림은 같고 저장된 치수만 가로·세로가 바뀜). ③ ICC 프로필 변환 안 함. ④ 인레이 id 검사가 더 엄격(`:`·제어 문자·`<>"|?*`·끝 점/공백·DOS 장치 이름 → 500 `Invalid inlay id`). ⑤ 비-DB 키 `/api/patch`: Node는 키별 캐시에 두고 5초 뒤 기록(그동안 `/api/read`는 옛 값, `/api/write`와 섞이면 캐시가 낡음), Rust는 매번 저장값을 읽어 바로 기록. ⑥ 썸네일 생성은 동시에 최대 (코어/2, 1~3)개(Node는 전역 1개 직렬), 같은 썸네일은 한 번만 만든다. ⑦ 검색은 저장 큐를 잠깐 잡고 뷰·대화 Arc를 복제한 뒤 큐 밖에서 병렬로 훑는다(Node는 큐 없이 이벤트 루프에서).
- 큰 에셋: 압축 대상(octet-stream) 응답은 1 MiB 이상이면 공용 압축 계층이 조각마다 압축해 흘려보낸다(3단계에서 고침 — 12절). 이미지·영상·음성은 압축 안 하므로 그대로 흘러간다.

### F. 백업·스냅샷·복원 — 3단계 3번 담당 (`backup.rs`, `routes/backup.rs`, `account_import.rs`)
- **상태: 아래 표의 경로 전부 대조 통과.** `50-backup`(70단계 — 4단계에서 `/api/remove` 스냅샷 키 4단계 추가: 내보내기 4종·추정, 가져오기 오류 4종, 교차 가져오기 Node↔Rust, 서버 백업 저장·목록·내려받기·복원·삭제·경로·부팅 알림, 스냅샷 한계·목록·복원·삭제, 저장 폴더 이전 scan/execute/upload(zip)/cleanup), `51-account-import`(44단계, 아래), 대용량 왕복은 `bench-backup.mjs`(10절 F 측정). 단위 시험: 프레임 부호화·분할 수신, 이름 규칙.
- 계정 가져오기(`/api/risu-account/*`): 외부 요청 없이 **측별 로컬 가짜 계정 서버**(`test/compat/helpers/fakeRisuAccount.ts`의 `startFakeAccountServer`, 127.0.0.1·OS가 고른 포트, `run.mjs`의 `"fake_account": true`)로 대조. 가짜 서버가 받은 요청 순서·키·상태(`fake_log`)가 Node와 같다(DB 읽기의 `|<uuid>` 꼬리만 가림). 흐름: 잘못된·틀린 토큰, prepare(REMOTE 캐릭터·cold 캐릭터·플러그인 cold 색인), download(빠진 에셋 1개 → downloaded에서 멈춤), 시작된 동안 쓰기 423·lock-status stale, apply → 데이터 교체·세션 무효화, 다시 가져오기 → 재시작 → needs-login·staged → 새 로그인으로 이어받기 → cancel → 스테이징 삭제. 비교 제외: `result.bytesReceived`(스테이징 DB를 gzip으로 저장 — fflate와 flate2 출력 길이가 다름), DB의 `nodeOnlyPluginStorageRecovery[].at`·대화 `lastDate`·새로 만든 프리셋 id(시각·난수).
- 진행 상황: 모든 가져오기(`/api/backup/import` 두 방식, 서버 백업 복원, 계정 apply)가 2번의 `progress` API로 `backup-import` 작업을 알린다(= `wrapImportWithProgress`: receive → 받은 바이트가 total에 닿으면 apply, 끝 finish/실패 fail). 스냅샷 생성은 Node도 진행률을 알리지 않으므로 훅 없음.
- 의도적 차이: 내보내기 프레임 순서(아래 "백업 순서 판단"), 계정 스테이징 DB의 gzip 바이트.

| 경로 | 위치 | 인증 | 요점 |
|---|---|---|---|
| GET `/api/backup/export/settings-estimate` | 5636 | CA | |
| GET `/api/backup/export` | 5651 | DL | `target=upstream|nodeonly`, `mode=settings`, `moduleAssets=0`; octet-stream 첨부 `risu-backup-<ms>[-upstream].bin`, 정확한 content-length, `x-risu-backup-assets`, 역압 스트리밍, 압축 금지 |
| POST `/api/backup/import/prepare` | 5810 | CA+AS | `{size}` → 409/413/507 |
| POST `/api/backup/import` | 5843 | CA+AS(replacesData) | 스트리밍 본문(본문 파서 없음), 415/413, `Accept: application/x-ndjson`이면 progress(200ms)/heartbeat(`BACKUP_NDJSON_HEARTBEAT_MS`)/done/error 줄, 업로드 정체 감시(`POCKETRISU_BACKUP_UPLOAD_STALL_MS`), 소켓 타임아웃 0 |
| POST `/api/backup/server/save`, GET `list`, POST `restore`, DELETE `:filename`, GET `download/:filename`, GET/PUT `path`, GET/PUT `/api/backup/boot-reminder` | 6066-6321, 8820-8890 | CA(+AS)/DL | 서버 백업 폴더(`config/server-backup-path`, `save/__backup_path` 표지), `.bin.tmp` 후 rename, 부팅 시 1시간 넘은 `.tmp` 정리(1468), statfs 여유 공간 검사 |
| GET/PUT `/api/db/snapshots/limits`, GET/DELETE `/api/db/snapshots`, POST `restore` | 8638-8810 | CA(+AS) | kv `database/dbbackup-<round(ms/100)>.bin`, 기본 20개/500 MB(`config/snapshot-max-count|bytes`), 한계 계산은 청크 한계 비용, 플러그인 저장소 스냅샷 동반(`plugin-storage-snapshot/<id>`, `plugin-storage-blob/<sha256>`) |
| 스냅샷 생성(`createBackupAndRotate` 314) | | | 내려쓰기 후, 쿨다운 `POCKETRISU_BACKUP_INTERVAL_MS`(5분) — 주기 타이머 없음 |
| `/api/migrate/save-folder/*` (scan, execute, upload(zip), cleanup/scan, cleanup/execute) | 6858-7000 | CA+AS | 옛 hex 파일 폴더 |
| `/api/risu-account/*` (config, status, prepare, download, cancel, apply) | 6001-6065 | CA(+AS 허용) | 외부 `https://sv.risuai.xyz`(`POCKETRISU_RISU_ACCOUNT_URL`), 스테이징 `save/account_import_staging/`, 계정 가져오기 동안 모든 쓰기 423. **SPA 부팅이 status를 부른다**(404면 경고만) |
- 백업 `.bin` 형식: 머리·압축 없음, 프레임 `[u32LE nameLen][name][u32LE dataLen][data]` 반복(이름 ≤ 1024 B). 내보내기 순서: `assets/*`(이름은 basename), `coldstorage/<uuid>.json`(평문 JSON; kv에는 gzip), `inlay_meta/*`, `inlay/<id>.<ext>`(파일), `inlay_sidecar/<id>` — sortKey `localeCompare` 정렬, **마지막** `database.risudat`(DB 값 그대로, 플러그인 행·보관 캐릭터가 있으면 다시 인코딩). 서버 저장은 정렬 없이 같은 순서. 가져오기는 `encryption.risudat {type:'account'}` 거부(`BACKUP_ENCRYPTED`), DB 해석 실패 `BACKUP_DATABASE_UNREADABLE`, 중복 이름 거부, 5000개마다 커밋(`synchronous=OFF`), 최종 트랜잭션에서 접두어별 정리, 인레이 폴더 교체, WAL TRUNCATE.
- 난점: `localeCompare` 정렬(ICU 기본 콜레이션) — 순서가 결과 파일 바이트를 바꾼다. 대조는 프레임 집합 비교로 하거나 Rust에서 ICU4X collator(크기 증가) 사용 여부 결정. 가져오기 진행 이벤트 타이밍은 비교 제외.

#### 백업 순서 판단 (3단계 3번 담당) — ICU 안 씀, "내용 동치"로 대조
- **결론: 파일 바이트가 Node와 같을 필요가 없다.** Rust 내보내기는 sortKey를 **바이트 순**으로 정렬하고, 대조는 프레임 집합(이름순으로 정렬한 `{name, data}` 목록, `database.risudat`는 풀어서 값 비교)으로 한다(`run.mjs` `compare.body: "backup"`).
- 근거 1 — 가져오기는 순서와 무관하다(Node `importBackupFromSource` 3015-3378, Rust `backup::Importer`). 에셋·`coldstorage/`·`inlay_meta/`는 이름마다 독립된 kv 행 하나. `inlay/<id>.<ext>`와 `inlay_sidecar/<id>`는 id로 묶는 map이라 어느 쪽이 먼저 와도 같다. `database.risudat`는 끝까지 붙잡아 두었다가 마지막 트랜잭션에서 쓴다(위치 무관). 중복 이름은 순서와 상관없이 거부한다. 순서에 기대는 것은 "DB는 마지막"뿐인데, 이 규칙은 그대로 지킨다(정렬 대상 밖).
- 근거 2 — 이 저장소 안에서 백업 파일을 읽는 다른 쪽도 순서를 보지 않는다: 5번의 백업 자가 점검(프레임 수·바이트 합·빠진 에셋), 서버 저장 백업(Node에서도 정렬하지 않음). 원조 RisuAI로 가져가는 `target=upstream` 파일은 "DB 마지막"만 보장하면 되는 것으로 보았다(원조 가져오기 코드는 이 저장소에 없어 대조하지 않음).
- 근거 3 — 바이트 일치를 요구하는 소비자가 없다(백업 파일 해시·etag를 어디에도 저장·비교하지 않음, 내보내기 이름에는 시각이 들어가 어차피 매번 다르다).
- 대가: ICU4X collator(데이터 포함 1 MB 이상)를 들이지 않는다. 같은 데이터에서 Node 파일과 Rust 파일의 프레임 **순서만** 다를 수 있다(ASCII 이름에서는 대소문자·기호 위치 차이). 대조 결과: Node `.bin` → Rust 가져오기, Rust `.bin` → Node 가져오기 모두 같은 DB·에셋·대화·플러그인 저장소(50-backup).

### G. 모델 작업·프록시 — 2단계 4번 담당 (`proxy.rs`, `proxy_stream.rs`, `model_jobs.rs`, `routes/proxy.rs`, 보조 `jscoerce.rs`)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET(+HEAD)/POST/PUT/PATCH/DELETE `/proxy`, `/proxy2` (10) | 3485-3703, 3868-3879 | CA | 대상 `risu-url`(decodeURIComponent) 또는 `?url=`, 헤더 `risu-header`(JSON) 없으면 들어온 헤더 전부, `X-SERVER-REGISTER` → `save/__authcode`(POST 계열만), `risu-timeout-ms`, 유휴 감시 max(600s, timeout), 응답 헤더 제거 목록, `Cache-Control: private, no-store`, 청크 스트리밍, 504 메시지. SSRF 필터 없음(Node와 같게 둠) | **대조 통과**(40-proxy 53단계) + cargo test(첫 조각이 상류 끝나기 전에 도착, 클라이언트가 끊으면 상류 요청 취소) |
| GET/POST `/hub-proxy/*` (2) | 3767-3866 | 사실상 없음(대문자 `Authorization` 검사는 늘 거짓 → 그 분기 생략) | `https://sv.risuai.xyz` 고정, `redirect:'manual'` + 같은 출처 1회 따라감, 다른 출처 502 | 구현 + cargo test(로컬 기준 주소로 헤더 제거·origin·리다이렉트 안/밖). **대조 불가**(주소 고정) |
| POST `/proxy-stream-jobs`, DELETE `/:jobId` (2), **WebSocket** `/proxy-stream-jobs/<id>/ws`(`?risu-auth=`) (1) | 2241-2745, 3883-3945, GC 9757 | PA | 로컬 대상만(`sanitizeTargetUrl`, IPv6 리터럴은 Node처럼 거부), 이벤트 JSON, 버퍼 512개/2 MiB, ping, GC 60초 | **대조 통과**(42-proxy-stream 27단계, WS 단계 포함) + cargo test(연결 중 실시간 push) |
| `/api/model-jobs*` (6), `/api/pending-sends*` (4) | model-jobs.cjs 672-780 | PA | `save/model-jobs.db`(같은 스키마·ALTER 이전), 저널 `save/model-jobs/<id>.journal`, 재생+꼬리, 부팅 시 running → failed('server restart'), 부팅+10분 정리 | **대조 통과**(41-model-jobs 59단계, 45-g4-swap: 서로의 DB·저널 열기) + cargo test(중간에 붙어도 바이트 정확, 꼬리는 실시간, DB에 비밀·쿼리 없음) |
| POST `/api/model-preset/google-service-account/token` (1) | 4282-4367 | CA | RS256 서명 → Google 토큰 교환(주소 고정) | **부분**: 검증·거부 경로 대조 통과(44-google-token 12단계). 서명+교환은 cargo test(로컬 엔드포인트, Node `createVerify`로 서명 검증). 성공 경로 **대조 불가**(주소 고정, 외부 요청 금지). 서명은 `ring`(이미 rustls 의존) — `rsa` 크레이트 불필요 |
- 구현 요점(재현한 undici·Express 의미): `new Headers()` 규칙(ByteString 변환 오류 문구, 값 앞뒤 공백 제거, 토큰 아닌 이름·개행 값 오류 문구 그대로, 대소문자 다른 같은 이름은 `, `로 합침), `host` 무시·`connection`은 close만 반영, `content-length`는 실제 길이와 같을 때만(다르면 `fetch failed`), `transfer-encoding`/`keep-alive`/`upgrade`/`expect` → `fetch failed`, 기본 `accept: */*`·`accept-language: *`·`sec-fetch-mode: cors`·`user-agent: node`·`accept-encoding`(http `gzip, deflate` / https `br, gzip, deflate`), 문자열 본문에 `text/plain;charset=UTF-8`. JSON 본문은 Express가 파싱한 뒤 `JSON.stringify` 결과(정수 키 먼저, JS 숫자 형식 — `jsjson`), 본문 없음/urlencoded → `"{}"`(Node 버그 그대로). 리다이렉트 20회, 303/302-POST → GET(본문·content 헤더 제거), 다른 출처면 authorization·cookie 제거. 응답: 압축 해제(gzip/deflate/br/zstd), set-cookie는 마지막 것만(`new Headers` → 객체), `res.set`의 charset 덧붙임(`text/*`, `application/json|javascript`), 204/304는 Node처럼 500(`pipeline(null)` 오류 문구) + 이미 설정된 헤더 유지, 본문 중간 상류 끊김·타이머 만료는 연결 끊기(종료 청크 없음), logs.db 기록(POST 계열 `[Proxy] <METHOD> <url>`, GET `GET /proxy2 — <msg>` source express).
- **의도적 차이**: ① `risu-url`/`risu-header`의 잘못된 % 인코딩 — Node는 try 밖 `decodeURIComponent` → unhandled rejection으로 **프로세스 종료**, Rust는 500 `{"error":"URI malformed"}`. ② `risu-header` JSON 파싱 오류 문구(V8 ≠ serde, 상태 500은 같음). ③ model-jobs·proxy-stream-jobs의 상류 요청에 `accept: */*`가 붙는다(reqwest가 항상 넣음, node:http는 없음 — LLM API 동작에 영향 없음, 대조에서 `drop`). ④ proxy-stream-jobs에서 GET/HEAD에 bodyBase64가 있으면 Node는 `content-length`만 보내고 본문은 안 보내 상류가 멈추는데, Rust는 본문도 길이도 안 보냄. ⑤ 오류 메시지 세부(`err.message`)는 대표 경우만 Node 문구로 맞춤(ECONNREFUSED, 타임아웃, fetch failed, URL 파싱, 자격 증명 URL, 헤더 오류); 그 밖의 네트워크 오류 문구·logs.db `description`(스택)은 다르다. ⑥ Upgrade 요청이 `/proxy-stream-jobs/*/ws`가 아닌 경로로 오면 Node는 소켓을 끊고, Rust는 보통 HTTP로 응답. ⑦ Express 대소문자 무시·끝 `/` 허용 매칭은 `/proxy*`, `/proxy-stream-jobs`에서 안 함.
- 난점(남은 것): undici의 다중 `content-encoding`(`gzip, br`) 해제, raw deflate 감지, `data:` URL fetch는 미구현(쓰는 곳 없음).

### H. 요청 기록·사용량·클라이언트 로그 — 2단계 4번 담당 (`logs_db.rs`, `request_logs.rs`)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| POST/GET/DELETE `/api/logs` (3) | 4560-4627 | CA(+AS) | `save/logs.db`, 5000행 유지(100회마다), origin `client` 강제, 1000개 초과 413, 같은 가리기 정규식 15개·UTF-16 단위 자르기 | **대조 통과**(43-logs, 45-g4-swap) |
| `/api/request-logs` POST/GET, `/usage`, `/stats`, `/:id`, DELETE (6) | request-logs.cjs 580-700 | CA(+AS) | `save/request-logs.db`(같은 스키마·열 추가 이전, incremental vacuum, 256 MiB/플러그인 32 MiB/최소 50행, 20회마다+부팅 회전, 부팅 시 URL 다시 가리기), 본문 2 MiB 머리+꼬리, `day`는 서버 지역 시간대(chrono Local) | **대조 통과**(43-logs 41단계 중 request-logs 25단계, 45-g4-swap) + 단위 시험(회전) |
| 서버 오류 기록(logger.* → logs.db) | logs.cjs | | `logs_db::LogsDb::for_save_dir(save)`(데이터 폴더당 하나) `.server(level, source, message, description)` | **부분**: 묶음 G/H 경로의 오류는 기록(대조 통과: 40-proxy 마지막 단계). 공용 오류 미들웨어(500 → `express` 행)와 부팅 info 행은 미연결 → 12절 요청 |
| uncaught 처리(`uncaughtException`/`unhandledRejection` → logs.db 후 종료) | logs.cjs 331 | | Rust는 panic이 작업 단위로 잡힘 | 미착수(제안: 껍데기가 아닌 실행 파일에서만 panic hook으로 `uncaught` 행 기록) |

### I. 검색·진행 상황·유지 관리·통계
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/api/search/chats` | search.cjs 208 | CA | 커서 base64url JSON, 스니펫 | **대조 통과**(`51-search`: 순서·AND·구절·한글·NFD 질의·UTF-16 스니펫·이모지·길이가 바뀌는 소문자(İ)·끝 시그마·9개 항·쪽 넘김·잘못된/음수 커서·limit 경계·휴지통·보관·재시작·swap) + cargo test(병렬 = 순차) — 2번 |
| GET `/api/chat-stats` | chat-stats.cjs (0.5.0) | CA | 한 캐릭터의 채팅별 메시지 수·내 메시지 수·글자 수(UTF-16)·첫/마지막 메시지 시각, 본문을 못 읽으면 null, 휴지통·보관 404, 콜드 스토리지 읽기만 (`chat_stats.rs`) | **대조 통과**(`52-chat-stats` 35단계, 생성기 `gen-chat-stats-scenario.cjs`: 콜드·없는 콜드·배열 콜드·이상한 값·인증·400/404·중복 id·보관·재시작·swap) + cargo test |
| GET `/api/progress` | progress.cjs 100 | CA | 메모리, 끝난 작업 10분, 최대 50 | **대조 통과**(`51-search`: 인증·목록·kind·없는 id 404) + cargo test(상태 전이·percent) — 2번 |
| `/api/maintenance/orphans/preview`·`/purge`, `/trash/preview`·`/purge`, `/backup-selftest`(GET), `/run`, `/settings`(PUT) (7) | maintenance.cjs 395-725 | CA(+AS: purge) | 자가 점검 타이머: 부팅 3분 후, 이후 10분마다 확인, 기본 24시간 간격(`config/maintenance/backup-selftest-*`). 0.3.1 규칙: 보관 행 `inlayRefsAll`/`inlayRefsVersion: 2`, 옛 행은 계획할 때 payload로 올림(미리보기도 올림 — Node와 같음), payload를 못 풀면 그 실행에서 인레이 0개 | **대조 통과**(`63-maintenance` 51단계: 미리보기·정리·휴지통·v1 행 올림·풀 수 없는 payload면 인레이 안 지움·초안·플러그인 저장소 참조·progress·자가 점검 실패/성공) + 단위 시험 10개(`maintenance.test.ts` 그대로) — 5번 (`maintenance.rs`) |
| GET `/api/db/stats`, `/stats/characters`, `/stats/modules` (3) | 8095-8521 | CA | statfs(fs4), sqlite pragma 값, etag. 고아 수는 같은 fail-closed 참조 검사, 읽을 수 없으면 `available:false` | **대조 통과**(`63-maintenance`; `/api/db/stats`는 파일·디스크·pragma·청크·kv 바이트처럼 두 서버의 SQLite 파일 모양에 달린 값만 제외하고 비교) — 5번 (`routes/stats.rs`) |
| POST `/api/db/assets/purge-orphans`, `/auto-sweep`, `/api/db/optimize`, `/api/db/wal-checkpoint` (4) | 8523-8642 | CA+AS | optimize: 여유 2.2배 필요, gcChunks → TRUNCATE → `temp_store=FILE` → VACUUM | **대조 통과**(`63-maintenance`) + Node 시험 `autoSweep.test.ts` 13/13 통과(`run-node-test.mjs`로 Rust 대상 실행) — 5번 |

### J. 앱 껍데기 (app-shell.cjs, 토큰 있을 때만) — 2단계 5번 담당 (`app_shell.rs`, 훅 API는 0절)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/api/app/info`, POST `data-location`, `pick-folder`, `notify`, GET `page-events`(롱폴 25s), GET `open-files/:id` (6) | app-shell.cjs 291-400 | CA(+루프백) | `data-location.json`(기본 폴더), 표지 `.risupost-moving`, 409 코드 INVALID·SAME(→unchanged)·NESTED·NOT_DIR·HAS_DATA·CONFLICT·NOT_EMPTY·NO_DATA·INTERRUPTED·NOT_WRITABLE·NO_SPACE | **대조 통과**(`60-app-shell` 43단계: 검증 코드 전부, 반쯤 복사된 폴더 정리는 표지에 적힌 것만, 시험 쓰기가 만든 폴더 정리, 취소, 열린 파일 한 번만, 셸 롱폴 + 알림; `62-update-enabled`: Windows 아닌 플랫폼) + 단위 시험(`app-shell.test.ts`의 검증·표지·큐) + cargo test `g5_app_shell`(훅: 알림·폴더 고르기·`open_files`, HTTP 통로 폴더 고르기 왕복) |
| GET `/api/app/shell-events`(롱폴), POST `shell-events/reply`, POST `open-files` (3) | 401-433 | SH | 훅이 있으면 껍데기가 이 경로를 안 써도 된다(0절) | **대조 통과**(`60-app-shell`) + cargo test |
| POST `/api/termux-notify` (1) | server.cjs 1318 | CA+루프백 | PREFIX 없으면 503 | **대조 통과**(`61-misc`: 인증·forwarded 403·503). Termux에서 실제 알림 실행은 시험 안 함 |
- 의도적 차이: `open-files/:id` 응답에 `Content-Length`가 없고 압축도 안 한다(Node는 압축 미들웨어가 길이를 지우고 br/gzip으로 흘림; Rust 압축 계층은 길이 있는 본문을 통째로 모아 압축하므로 최대 2 GiB를 메모리에 올리지 않으려고). 바이트는 같다. `NOT_WRITABLE`의 `error` 문구는 OS 오류 문자열이라 Node와 다르다.

### K. 기기 간 동기화 — 3단계 6번 담당 (`sync/*.rs`: `entities`·`index`·`reconcile`·`decide`·`store`·`session`·`local_data`·`blobs`·`lan`·`server_sync`, 시험 `sync/tests/*`)
조사 기준: **PROTOCOL 6** (`server/node/sync/`, 0.6.0; 아래 "0.6.0 자동 동기화"가 프로토콜 5 위에 더한 것). Node 기기와 Rust 기기가 서로 짝짓고 동기화된다(네 조합 e2e 통과, 아래).

**0.6.0 자동 동기화(프로토콜 6)** — 설계 기록 `.claude/release-check/0.6.0-sync.md`
- 방식: meta `settings.mode` = `auto`(기본) | `ask`. 0.5.0의 `settings.ask`는 읽지 않는다(모두 auto로 옮겨 감). POST `settings`는 `{mode}` 또는 옛 `{ask}`(true→ask) → `{ok, mode, ask}`. `/version`·`/status`에 `mode`, `screen`.
- 화면 보고: POST `/api/sync/presence {screen: home|sync|other|hidden}` + `x-session-id`(CA, 400: 세션 없음·모르는 값) → `{ok, screen, dataEpoch, syncing}`. TTL 25 s(`POCKETRISU_SYNC_PRESENCE_TTL_MS`), hidden은 즉시 지움. 서버 화면 상태 = `ready`(1개 이상, 모두 home/sync) | `busy` | `none`. 화면이 옮겨 가면 1.5 s 뒤 notice, 모두 ready가 된 순간 짝이 있으면 1.5 s 뒤 pass.
- pass: 첫 짝짓기는 조건 없음, 한쪽이라도 ask면 프로토콜 5 그대로(질문). auto는 이쪽 `ready` && 상대 `/version.screen == ready`일 때만 데이터 — 아니면 파일만 주고받고(같은 버전 쌍이면 한 번) 상태 `standby` + `screens{here,there}`, 상대에게 POST `question {standby:{here,there}}`(뒤집어서; 바뀔 때만, 풀리면 `null`) → 상대 `status.inbound[].standby`(60 s 안에 부른 기기만). 이쪽 ready + 대기 중이면 질문 폴링 주기(3 s)로 확인. ask→auto로 바뀌면 질문을 지우고 settled를 버리고 상대에게 질문 철회.
- 판정: index 항목에 `m`(이 기기 시계, 실제로 바뀐 시각). reconcile `order(id)` = `changeOrder(l.m, r.m − offset)`: |차| < `CHANGE_MARGIN_MS`(5 s, `POCKETRISU_SYNC_CHANGE_MARGIN_MS`) + uncertainty 이거나 m·clock 없음 → 기존 t 규칙 + conflict `uncertain: true`(보고 `uncertain` 개수). 대화 사본·순서 합치기·수정>삭제 그대로. 적용 가드: 이쪽은 `ready()`를 쓰기 직전(저장소 큐 안), 상대는 apply `requireReady:true` → 받는 쪽이 큐 안에서 자기 화면 확인, 아니면 `{ok:false, rev, refused:'screen'}` → `SYNC_NOT_READY`(side) → standby(기록 없음).
- `m` 기록(store refresh): 적용 밖에서 해시가 달라진 엔티티 = 사용자 변경 → `m = min(now, Host::changed_at(id) ?? now)`(plugin 행 updated_at, 그 밖 database.bin 쓰기 시각), meta `used = {at, v:2}`(최대값). 제외: `device:*`, `char:`의 selectedChat만 바뀐 것(meta에만 `k` = selectedChat 뺀 해시를 두고 전송 색인에서는 뺀다), 첫 색인, 동기화 적용(올린 것은 상대 m을 시계 보정 `Math.round(m ∓ offset)`, 나머지는 m 유지). 로컬 삭제 묘비도 m. `lastUsedAt` = used.at(v:2만; 옛 `{at, version}`·`syncWrote`는 버림). notice: 30 s 주기 pass 뒤(화면이 busy가 아니면)와 화면 이동 뒤, dataVersion이 마지막 감지와 다를 때 `store::notice`.
- **다른 기기의 "열어 둔 대화" 행(0.6.0 후속)**: 다른 기기의 `risuPostDevices` 행은 meta `devices`(+ `devicesEpoch`)에 두고 database.bin에는 이 기기 행만 둔다(호스트 read_full_db가 meta 행을 얹고, replace_full_db가 다른 기기 행을 meta로 뺀다; DB에 남은 옛 행은 meta가 덮음). apply의 바뀐 엔티티가 모두 다른 기기의 `device:*` upsert뿐이면(remove 없음) `Host::replace_device_rows`로 meta만 고친다 — DB 쓰기·`epoch` 증가·세션 회수 없음(화면 안 다시 불러옴), incoming 기록은 `changed:false`. 또 이미 같은 해시인 upsert는 쓰지 않는다(그래서 보내기만 한 쪽도 안 씀). `/status`에 `devices`·`devicesEpoch`, presence 응답에 `devicesEpoch`, 보고에 `rowsPulled`(알림은 pulled − rowsPulled). 이어하기 카드는 status의 `devices`를 읽는다. 사용 시각의 `k`는 selectedChat과 body.lastInteraction(대화를 열기만 해도 바뀜)을 뺀 해시. **lastInteraction(0.6.0)**: 캐릭터 엔티티의 내용 해시 `h` 자체에서 body.lastInteraction을 뺀다(`entityHash`/`entity_hash`; 색인·apply의 같은 값 건너뛰기·base 모두 이 해시) — 대화를 열기만 한 것은 차이가 아니다. 색인 항목에 `l`(그 값, 숫자일 때). pass가 어떤 캐릭터의 char·chats·chat 엔티티를 옮기면 session이 `{chaId: max(l_local, l_remote)}`를 양쪽 apply에 `lastInteraction`으로 곁들이고, 어차피 DB를 쓰는 쪽은 자기 값과 비교해 더 나중 값으로 맞춘다(따로 쓰기 없음; 그래서 진 쪽을 받지 않는 승자는 자기 값 유지). 0.6.0 이전 색인 항목(`k` 없음)의 캐릭터는 해시 규칙이 바뀐 것이라 사용으로 치지 않는다. 표본: db 2개(lastInteraction 숫자·문자열·null), pass `last-interaction`; 기존 표본은 바뀌지 않음(생성 캐릭터에 그 필드가 없음). 메모리 압박: `memory::add_releaser`에 동기화 디코드·해시 캐시 비우기(try_lock)를 등록(`server_sync.rs` 안).
- 기록: outgoing 항목에 `mode`(first|auto|ask), `uncertain`, conflicts `{id, kind, winner?, name?, uncertain?}`(이름은 session `names`), 화면 대기 중 파일만 옮긴 pass는 `standby`. 보고 요약에 `auto`, `uncertain`, standby면 `{standby, screens, files}`.

**규격(프로토콜 5)**
- 묶은 본문: msgpackr `Packr({useRecords:false})` / `Unpackr({int64AsType:'number'})`, `application/octet-stream`(index·entities·blobs·blobs/read 응답, entities·apply·blobs/read·blobs/write 요청). 그 밖은 JSON. Rust는 `risusave::pack/unpack`(msgpackr와 바이트 동일)을 그대로 쓴다.
- 인증: 피어 경로는 헤더 `x-sync-token` → meta `tokens[sha256hex(token)] = {deviceId, name, pairedAt}`(없으면 401 `SYNC_UNAUTHORIZED`), 쉬는 기기는 데이터 경로에서 409 `SYNC_PAUSED`(version·question·base는 쉬는 중에도 받음). pair는 CA(로그인 JWT), UI 경로는 전부 CA.
- 피어 경로 11개: GET `hello`(인증 없음 `{app:'risupost-sync', protocol:5, deviceId, name}`), POST `pair`, GET `version`(`{version, protocol, addresses, ask, lastUsedAt, now, decision, question}` / 쉬면 `{protocol, paused:true, addresses}`), POST `question`(`{question}`·`{paused}` 보관만, 데이터 안 바꿈), GET `index`(`{deviceId, rev, entries:{id:{h,t,f?}}}`), POST `entities`(`{ids}`→`{values}`), POST `apply`(`{expect, upserts:{id:{v,t}}, removes}`→`{ok, rev, changed?}` — expect가 하나라도 다르면 아무것도 안 씀), GET `blobs`, POST `blobs/read`, POST `blobs/write`(`{written}`), POST `base`(JSON `{base}`).
- UI 경로 14개: GET `status`, POST `peers`(짝짓기 + 첫 동기화, `firstSync` ∈ adopt-remote|adopt-local|merge-local|merge-remote), DELETE `peers/:id`, POST `peers/:id/urls`, GET `history`(최근 200), POST `run`, POST `answer`(`{role, peerId, signature, choice, picks, recentWinner?}`, 선택지 merge-local|merge-remote|merge-recent|take-remote|take-local|later, 항목별 local|remote|both. 응답에 `choice`·`via`), POST `settings`(`{ask}`), POST `pause`(`{paused}`, 재시작 뒤에도 유지), GET/POST `lan`(`PASSWORD_REQUIRED`), POST `undo`, POST `discover` + `/api/session/release`(세션 잠금 `release`).
- 엔티티 id: `root:<key>`, `list:<key>`·`item:<key>:<itemKey>`(KEYED_ARRAYS: modules·botPresets·personas·plugins·modelPresets·hypaV3Presets·**setupBundles**), `list:characters`·`char:<chaId>`·`chats:<chaId>`·`chat:<chaId>:<chatId>`, `plugin:<key>`(플러그인 저장소 행), `device:<deviceId>`(risuPostDevices 행). INDEX_REFS(botPresetsId·selectedPersona)는 `{$syncRef: itemKey}`. 보관 캐릭터는 `$syncArchived` 표지를 단 일반 캐릭터로, 기기별 설정 42개 키(`DEVICE_SETTINGS`)·`nodeOnlyArchivedCharacters`·`pluginCustomStorage`는 동기화에서 빠진다.
- 해시 = SHA-1(정규 피드) base64url: `n`(null/undefined) `t`/`f` `d<String(n)>;`(-0→0) `s<utf8len>:<str>` `b<len>:<bytes>` `D<ms>;` `[<n>:…]` `{<n>:` + 키(undefined 값 제외, UTF-16 순 정렬) `}`. rev = 살아 있는 (id, h) 쌍(UTF-16 정렬) 배열의 해시. 질문 서명 = sha256(JSON `[[id,l,r]…]`) base64url.
- 판정: base(마지막 합의 해시) 대비 3자 판정, 대화 충돌은 사본(`syncConflict {of, from, at}`, 이름 `(충돌 사본|conflict copy)`), 수정이 삭제를 이김(캐릭터는 대화 따라 살림), 순서 목록 합치기, 나머지 최신 우선(같으면 id 작은 쪽), 모양 다른 묶음은 건드리지 않음(skipped), 묻기 켜짐(기본)이면 차이가 있을 때 질문만 하고 적용 안 함, 기기 행만 다르면 quiet, 답은 서명이 같을 때만(아니면 `stale` 질문), 두 기기 답 중 먼저 준 것 하나만 통째로.
- **"합치기(최근에 사용한 기기 우선)" `merge-recent`**(0.4.0, 프로토콜 5 그대로): 질문을 만들 때 `recent = recentOf(이 기기 lastUsedAt, 상대 version의 lastUsedAt, clock)` = `{local, remote, offset, winner: local|remote|null, reason: missing|close|null}`(이 기기 시계 기준). clock = `{offset: now − (보냄+받음)/2, uncertainty: 왕복/2}`(version 응답의 `now`). 두 값 차이 < `RECENT_MARGIN_MS`(2분, 시험은 `POCKETRISU_SYNC_RECENT_MARGIN_MS`) + uncertainty면 `close`, 한쪽 값·now가 없으면 `missing` → winner null. 답할 때 `resolveRecent`가 merge-local/merge-remote로 바꾸고 `via:'merge-recent'`(sanitize가 보존, 기록 `answer.via`). winner가 없으면 409 `RECENT_UNCERTAIN`, 화면이 본 `recentWinner`와 다르면 409 `RECENT_CHANGED`. flipQuestion은 `recent`도 뒤집는다(상대 시계로 offset만큼 이동, winner 교환). **최근 사용(meta `used` = `{at, version}`)**: DB 행·플러그인 저장소 행의 updated_at 중 최대(저장 대기 중이면 지금), 쓸 때 저장소 쓰기 시각이라 재시작해도 유지. 동기화가 DB를 갈아 끼운 직후의 dataVersion을 meta `syncWrote`에 두고, 그 버전이면 갱신하지 않는다(갈아 끼우기 직전에 한 번 계산해 그 전 사용을 잃지 않음). 공용 모듈에 훅 없음(저장소 쓰기 시각을 그대로 씀). `/api/sync/status`에도 `lastUsedAt`.
- 저장: kv `sync/meta/{index,base/<peer>,tokens,peers,history,epoch,undo,settings,paused,lan}`(JSON — Node와 같은 모양이라 같은 폴더를 Node↔Rust가 번갈아 열어도 이어진다: 대조 `swap` 단계), 되돌리기 `database/dbbackup-sync-undo.bin` + 플러그인 스냅샷 `sync-undo`(회전 목록에 안 잡힘). deviceId = `save/__instance_id`, 이름 = `POCKETRISU_DEVICE_NAME` 또는 hostname.
- 주기 30 s(`POCKETRISU_SYNC_INTERVAL_MS`), 질문 대기 중 답 확인 3 s(`POCKETRISU_SYNC_QUESTION_POLL_MS`), 재탐색 60 s(`POCKETRISU_SYNC_RELOCATE_INTERVAL_MS`), 요청 120 s, 탐침 10 s, 화면 표시 25 s, 삭제 표지 180일. LAN 리스너 `0.0.0.0:16100`(동기화 경로 + `/api/login`만, 그 밖 404 `{"error":"Not available on the sync listener"}`), UDP 탐색 16101(`POCKETRISU_SYNC_DISCOVERY_PORT`), 탐침 `risupost-sync-probe-v1` → JSON 유니캐스트, 1.5 s 수집, 대상 127.0.0.1·255.255.255.255·LAN 지향 브로드캐스트, Tailscale 100.64/10 `kind:'tailscale'`.

| 기능 | 상태 | 비고 |
|---|---|---|
| 엔티티 쪼개기·합치기·해시(`entities.rs`) | 대조 통과 | Node 표본 530 값 + DB 158개(한글·이모지·U+E000·빈 값·-0·NaN·Infinity·Date·Uint8Array·undefined·정수 키·키 순서·중첩·5000 메시지 대화·깨진 모양)의 엔티티 id·해시·Map 순서·compose 결과 **바이트**·rev가 같음(`sync::tests::fixtures`, 생성 `conformance/gen-sync-fixtures.cjs`) |
| 3자 판정·순서 합치기·질문·답 정리·adoptBase(`reconcile.rs`, `decide.rs`) | 대조 통과 | 무작위 300 사례 계획 전체(목록 순서까지)·classify 서명, mergeOrders 60, flip/sanitize 80, 최근 사용 기기 160(recentOf·flipRecent·resolveRecent·recent 든 flipQuestion·via 든 sanitize/flipDecision, `recent_device_matches_node`) |
| store/session/local-data(`store.rs`, `session.rs`, `local_data.rs`) | 대조 통과 | 메모리 기기 전체 pass 5종(`rows-apart` 포함, 보고·질문·결과 DB가 Node와 같음; 0.6.0 `auto-later-wins`: 저장소 쓰기 시각으로 찍은 `m`·`used`·시계 보정·순서 불확실까지), 0.6.0 표본 `order` 200(changeOrder)·`auto` 200(m으로 판정한 reconcile 계획 전체·uncertain), 단위 시험 `dates_only_real_changes_made_here`·`refuses_to_write_when_the_screens_say_no`, local-data 40 사례, sync.test·local-data·setup-bundles·blobs 시험 이식(`sync::tests::scenarios`) |
| 피어 경로 11개 + UI 경로 14개 + `/api/session/release` | 대조 통과 | `conformance/scenarios/50-sync.json` 109단계(0.6.0 후속: 다른 기기 행만 apply → epoch 그대로·devices 전달·DB에 안 씀. 0.6.0: settings mode, presence 400·ready/busy/hidden·화면 둘, inbound standby, apply requireReady 거절·sync 화면에서 적용·m 전달; env 주기 1 h, lastUsedAt을 무시하는 단계는 etag도 무시 — notice가 언제 돌았는지에 따라 값이 null/숫자로 갈림. merge-recent 답 거절·적용, `lastUsedAt`·`now`는 시각이라 ignore, 같은 데이터에서 index rev·해시, apply 거절·적용, blobs, 되돌리기, 재시작, swap 뒤 상대 판이 쓴 meta 읽기) + 두 서버 e2e 네 조합 |
| 파일 동기화(`blobs.rs`) | 대조 통과 | 2번의 `assets::{list, read, write_if_missing}`·`InlayStore::{list_raw, read_raw, write_raw_if_missing}` 사용. 진행률은 Node와 같이 `/api/sync/status`의 `progress`(바이트) — `/api/progress`는 Node도 안 씀 |
| LAN 리스너·UDP 탐색(`lan.rs`) | 대조 통과 | e2e(`opens only the sync routes`, `finds a paired device again`) + 단위 시험(ALLOWED_PATHS, Tailscale 판정) |
| 주기 동기화·질문 대기·재탐색 | 구현 + e2e | 대기 중 깨어나는 것은 30 s 주기 하나(질문이 없으면 답 확인 루프는 알림을 기다림) |
- **e2e(진짜 서버 두 대)**: `node server/rust/conformance/sync-e2e.mjs --bin <risupost-server.exe> --tmp <dir>` — `sync-e2e.test.ts`(0.6.0: Device가 로그인 뒤 presence home을 보내고 TTL 1 h, 묻기 describe는 mode ask 명시, 새 describe "sync on their own on the home screen" 11개)를 (home, phone) = (Node, Node)·(Rust, Rust)·(Node, Rust)·(Rust, Node)로 돌린다. `node-shim.cjs`가 `POCKETRISU_DEVICE_NAME`별로 서버를 고르고(`RISUPOST_TEST_SERVER_MAP=home=rust,phone=node`, 기본 `RISUPOST_TEST_SERVER_DEFAULT`), 탐색 포트를 `RISUPOST_TEST_DISCOVERY_PORT`(16190+n)로 바꾼다. 결과 **각 조합 49/49 통과**(0.6.0 후속 포함, 디버그; 0.5.0 때는 37/37). 바꿔 끼우기 확인: 없는 실행 파일을 주면 Node-Node만 통과.
- 측정: `node server/rust/conformance/bench-sync.mjs --rust-bin <exe>`(합성 데이터 `bench-db-data.mjs` = bench-db.mjs와 같은 생성기). 결과(Windows 11, 캐릭터 200·대화 2,000·메시지 20만 = msgpack 92.9 MB, 같은 기계 루프백 두 서버, Node 24.22 + server-main.cjs vs Rust 릴리스, 2회 실행, 최대 Working Set은 100 ms 표본):

| 단계 | Node 시간 | Rust 시간 | Node 최대 WS home/phone | Rust 최대 WS home/phone |
|---|---|---|---|---|
| 첫 전체 동기화(짝짓기 + adopt-remote) | 15.7 / 17.3 s | 3.9 / 5.1 s | 1025–1064 / 1191–1276 MB | 571–587 / 716–718 MB |
| 변화 없는 pass, 기억 없음(settings로 settled 지움) | 10.5 / 8.9 s | 0.09 / 0.08 s ※ | 1065 / 1137 MB | 464 / 548 MB |
| 변화 없는 pass(settled) | 12 / 11 ms | 4 / 4 ms | — | — |
| 대화 하나 바뀐 pass | **실패**(15–17 s 뒤 offline: home Node가 큰 DB 내려쓰기 중 /version 10 s 탐침 시간 초과) | 2.0 / 2.0 s(pulled 1, diverged 0) | 978 / 1260–1287 MB | 739 / 722 MB |
| 대기(끝난 뒤 2 s / 60 s) | 583·1169 / 577·588 MB | 739·626 / 371·268 MB | | |

※ Rust의 "기억 없음" pass는 직전 pass의 디코드 캐시(45 s)가 살아 있어 디코드 없이 끝난다. 캐시가 식은 뒤에는 양쪽 DB를 한 번씩 디코드·해시한다(대화 하나 바뀐 pass의 2.0 s가 그 경우와 비슷: 받는 쪽 디코드 2회 + 인코딩 1회). Rust 대기 메모리는 캐시가 버려진 뒤 home 371 / phone 268 MB(서버 DB 캐시 자체는 남음).
- **의도적 차이**(전송·저장 결과는 같음): ① 같은 pass 안에서 디코드한 DB를 재사용(키 = `database.bin` 내용 지문: 청크 sha256 목록 또는 바이트 — 시각·크기가 아님), 마지막 사용 45 s 뒤 버림. ② 엔티티 해시 캐시: 이전 값과 구조가 같으면(Arc 공유 → 포인터 비교) 다시 해시하지 않음. ③ 보관 행 디코드 캐시(키·크기·updated_at). ④ 동기화가 DB를 갈아 끼울 때 DB 행과 플러그인 행을 한 트랜잭션으로(Node는 DB 뒤에 따로). ⑤ 파일 배치는 다음 배치를 읽으며 이전 배치를 씀. ⑥ 질문 대기 루프는 질문이 있을 때만 깨어남(Node는 3 s마다). ⑦ 상대 기기의 index에서 `h`가 문자열·null이 아니면 그 pass를 실패(Node는 그대로 비교), apply의 `upserts` 원소가 객체가 아니면 500(Node는 TypeError 500). ⑧ 네트워크 오류 문구는 `fetch failed`/`The operation was aborted due to timeout`만 Node와 같음. ⑨ JSON 본문 파싱 오류 문구(V8 ≠ serde, 상태 500 같음). ⑩ (해소됨) msgpack 본문 뒤에 남는 바이트: 이제 `risusave::unpack`이 Node처럼 거부한다(12절 3번 처리, `server_sync.rs` 수신 두 곳 포함).

### L. 기타·외부 — 2단계 5번 담당 (`routes/misc.rs`)
| 경로 | 위치 | 인증 | 요점 | 상태 |
|---|---|---|---|---|
| GET `/api/public-stats`, `/api/supporters`, `/api/update-check` (3) | 8973-9021, 2043 | 없음 | 업데이트 워커(`RISU_UPDATE_URL`). 꺼져 있으면(`RISU_UPDATE_CHECK=false`, 껍데기 기본) update-check·supporters는 비활성 응답만. public-stats는 Node처럼 항상 워커로 | **대조 통과**(`61-misc` 꺼진 응답 + 가짜 워커로 public-stats, `62-update-enabled` 켠 경우: 쿼리 v/d/os/l/id, supporters `nameUrl`·60초 캐시) |
| POST `/api/self-update` (1) | 9023 | CA | 포터블(`.portable`) 아니면 400 | **부분**: 400 경로 대조 통과. 포터블 판 실제 업데이트는 이식 안 함(501) |
| `/api/tunnel/*` (status/start/stop) (3) | 9452-9558 | CA | | **부분**: status·stop·꺼졌을 때 start 403 대조 통과. 켜진 start(cloudflared)는 이식 안 함(501) |

---

## 4. 백그라운드 작업
| 작업 | 위치 | 주기 | 상태 |
|---|---|---|---|
| WAL `checkpoint(TRUNCATE)` | server.cjs 9772 | 5분 | 구현 |
| DB 내려쓰기 디바운스 | `SAVE_INTERVAL` 5s, 실패 재시도 `POCKETRISU_PERSIST_RETRY_MS` | 이벤트 | 대조 통과(D, flush·재시작 시나리오) |
| 스냅샷 회전 | 내려쓰기 후, 쿨다운 5분 | 이벤트 | 대조 통과(`50-backup` 스냅샷 목록·복원, `bench-backup` 회전) |
| 백업 자가 점검 | maintenance.cjs 719 | 3분 후, 10분마다 | 구현(`maintenance.rs` 부팅 타이머; 실행 자체는 `63-maintenance` `backup-selftest/run` 대조 통과, 타이머 주기는 시험 없음) |
| 동기화 루프·LAN | sync/server-sync.cjs | 30s/60s, 질문 대기 3s | 구현 + e2e 네 조합 통과(K) — `sync::router`가 부팅 때(런타임 안) 시작, 저장된 LAN 설정 복원, 첫 pass |
| proxy-stream-jobs GC | 9757 | 60s | 구현(`routes/proxy.rs` 부팅 작업, 상태를 Weak로 잡아 서버가 내려가면 끝남; 시험 없음) |
| model-jobs 정리 | model-jobs.cjs | 부팅 + 10분 | 구현(부팅 시 running → failed는 대조 통과: 41·45 restart/swap 단계. 보존 규칙 SQL은 Node 그대로, 별도 시험 없음) |
| request-logs 회전 | 20회 삽입마다 + 부팅 | 이벤트 | 구현 + 단위 시험(바이트 한도·최소 행·플러그인 한도). logs.db 회전(100회마다 5000행)도 단위 시험 |
| 부팅 시 `.bin.tmp` 정리 | 1468 | 1회 | 구현(`routes::backup::sweep_stale_tmp`, init_state; 1시간 기준이라 HTTP 대조 불가) |
| 세션 쓰기 한도(`POCKETRISU_SESSION_WRITE_MAX_MS`) | 2155 | 요청별 | 구현 |

## 5. 환경 변수
`PORT`(6001), `POCKETRISU_HOST`(없음=전체, 이중 스택), `POCKETRISU_APP_ROOT`, `POCKETRISU_SHELL_TOKEN`(읽은 뒤 env에서 지움), `RISUPOST_DEFAULT_DATA_DIR`, `RISUPOST_SHELL_PLATFORM`, `SQLITE_TMPDIR`(없으면 save/), `POCKETRISU_CHUNK_THRESHOLD`(16 MiB), `POCKETRISU_ASSET_MANIFEST_CACHE_BYTES`, `POCKETRISU_BACKUP_INTERVAL_MS`(300000), `POCKETRISU_PERSIST_RETRY_MS`(30000), `PREFIX`(Termux), `RISU_BACKUP_IMPORT_MAX_BYTES`(0), `POCKETRISU_BACKUP_UPLOAD_STALL_MS`(120000), `BACKUP_NDJSON_HEARTBEAT_MS`(5000, 최소 100), `RISU_TUNNEL_DISABLED`, `RISU_UPDATE_CHECK`, `RISU_UPDATE_URL`, `POCKETRISU_SESSION_WRITE_MAX_MS`(300000), `POCKETRISU_RISU_ACCOUNT_URL`, `POCKETRISU_RISU_ACCOUNT_GAP_MS`, `POCKETRISU_ARCHIVE_ORPHAN_GRACE_MS`(600000), `POCKETRISU_SYNC_DISCOVERY_PORT`(16101), `POCKETRISU_DEVICE_NAME`, `POCKETRISU_SYNC_RELOCATE_INTERVAL_MS`(60000), `POCKETRISU_SYNC_INTERVAL_MS`(30000), `VITEST`(시험용). Rust 전용: `RISUPOST_EXIT_ON_STDIN_CLOSE=1`(실행 파일이 stdin 닫힘에 종료), `RISUPOST_LOG`(debug|trace|warn), `RISUPOST_APP_ZIP`·`RISUPOST_APP_ZIP_OFFSET`·`RISUPOST_APP_ZIP_LENGTH`·`RISUPOST_APP_ZIP_PREFER_GZIP`(0절 zip 출처). 모두 `Config.env`에 남아 있어 각 묶음이 꺼내 쓴다.

## 6. 디스크 형식 (데이터 폴더 = Node의 cwd)
- `save/risuai.db` (+`-wal`,`-shm`): pragma `journal_mode=WAL, synchronous=NORMAL, cache_size=-64000, temp_store=MEMORY, busy_timeout=5000, mmap_size=268435456, journal_size_limit=268435456`. 테이블 `kv(key TEXT PK, value BLOB NOT NULL, updated_at INTEGER ms)`, `chunks(hash TEXT PK, data BLOB)`, `manifest_chunks(manifest_key, seq, hash, PK(key,seq))`+`idx_manifest_hash`, `asset_manifests`, `asset_manifest_live`, `asset_manifest_migration`(정의는 assetManifestStore.cjs). 옛 판 고아 테이블 `characters/chats/settings/presets/modules` 있을 수 있음. kv 값은 BLOB이 기본이나 **TEXT 행도 있다**(문자열로 쓴 값) — 읽을 때 둘 다 바이트로.
- kv 키 규칙: `database/database.bin`, `database/dbbackup-<n>.bin`, `database/dbbackup-sync-undo.bin`, `assets/<name>`, `remotes/<name>.local.bin`, `inlay/`·`inlay_thumb/`·`inlay_meta/`·`inlay_info/`·`inlay_sidecar/`(옛), `coldstorage/<uuid>`(gzip JSON), `drafts/<chaId>/…`, `archive/<chaId>/<at>`, `archive-meta/<chaId>/<at>`, `plugin-storage/<b64url 무패딩>`(UTF-8 JSON), `plugin-storage/__migrated__`, `plugin-storage-snapshot/<id>`, `plugin-storage-blob/<sha256>`, `config/*`, `sync/meta/*`. 접두어 조회는 마지막 글자가 출력 가능 ASCII면 범위 `[p, p+1)`, 아니면 `LIKE … ESCAPE '\'`(대소문자 무시!).
- 청크: 값 > 문턱(16 MiB)인 `database/database.bin`·`archive/*`만. GEAR[i] = imul(i+1, 2654435761), `h = (h<<1) + GEAR[b]`, `h & 0x3fff == 0`에서 자름, 최소 4096 최대 65536, 청크 키 sha256 hex. 값 자리에 13바이트 표지 `\0RISUCHUNKED\0`.
- `save/` 파일: `__password`, `__jwt_secret`, `__instance_id`, `__sessions`, `__authcode`, `__backup_path`, `__sionyw_client_data.json`, `.migrated_to_sqlite`, `logs.db`, `request-logs.db`, `model-jobs.db`, `model-jobs/<id>.journal`, `inlays/<id>.<ext>` + `<id>.meta.json` + `.thumbs/` + `.migrated_to_fs`, 임시 `inlays_import_staging/`, `inlays_import_backup/`, `account_import_staging/`.
- 데이터 폴더 바로 아래: `backups/`(기본 서버 백업), `bin/`(cloudflared), 껍데기가 쓰는 `logs/server.log`(+previous, Tauri가 5 MiB 회전), `desktop-port`, `data-location.json`, `.risupost-moving`.
- 지금 Rust 판이 부팅 때 만드는 것: `save/`, `save/risuai.db`(kv·chunks·manifest_chunks만), `__jwt_secret`, `__instance_id`, `backups/`, `save/__backup_path`. (Node는 logs.db 등 다른 DB와 `inlays/`도 만든다 — 각 묶음에서 추가.)

## 7. 외부로 나가는 요청
`/proxy*`(임의 대상), `/hub-proxy/*`·계정 가져오기(`sv.risuai.xyz`), Google OAuth 토큰, model-jobs(임의 http/s, `accept-encoding: identity`), 업데이트 워커(`RISU_UPDATE_URL`), GitHub(self-update, cloudflared 다운로드), 동기화 피어(LAN/Tailscale HTTP), UDP 브로드캐스트. 시험은 로컬 가짜 대상만.

## 8. 껍데기와의 약속
- Windows(현재): `node.exe server-main.cjs`, cwd = 데이터 폴더, env `PORT POCKETRISU_HOST=127.0.0.1 POCKETRISU_APP_ROOT POCKETRISU_SHELL_TOKEN RISUPOST_DEFAULT_DATA_DIR RISUPOST_SHELL_PLATFORM=windows RISU_UPDATE_CHECK=false`. 포트는 **껍데기가 고른다**(`desktop-port` 파일 → 16001..16020 → 임의), 준비 확인은 TCP 접속 폴링(150ms, 120s). 종료 = stdin 닫기 → `SIGTERM` 처리(flush + WAL TRUNCATE) → 20s 뒤 강제. 토큰은 창에 `window.__RISUPOST_SHELL__ = {token}` 주입, 페이지가 `/api/shell-login`.
  - Rust 통합 후: `risupost_server::start(Config::from_map(env, data_dir))` → `handle.port`로 바로 창 이동(폴링 불필요), 종료 시 `handle.shutdown(20s)`. 포트 0을 주면 서버가 고른 포트를 돌려준다.
- Android(현재): `libnode.so --preserve-symlinks --use-bundled-ca server-main.cjs`, cwd `filesDir/data`, 포트 6117..6136 중 빈 것, env에 `LD_LIBRARY_PATH HOME TMPDIR NODE_ENV RISU_TUNNEL_DISABLED=true RISU_UPDATE_CHECK=false POCKETRISU_DEVICE_NAME RISUPOST_SHELL_PLATFORM=android`. 종료 = stdin 닫기 → 8s → destroy. 백그라운드·저메모리 때 `ServerFlush`가 쿠키로 `/api/db/flush`.
  - Rust 통합 후: `NativeServer.start(dataDir, appRoot, port, token, deviceName)` → 포트(실패 -1), `NativeServer.stop(8000)`. `crates/android/src/lib.rs` 머리 주석에 Kotlin 선언.

## 9. Node 전용 의존 (동작을 그대로 재현해야 하는 것)
express 4.22(라우팅·본문 파서·`res.send` 의미), compression 1.8(br 우선), express-rate-limit 8, serve-static/send(mime@1.6), node-html-parser(index 재직렬화), msgpackr 1.11(디코드 의미), fflate(헤더 0x08 압축, zip 풀기), fast-json-patch 3.1.1, better-sqlite3(TEXT/BLOB 바인딩, 객체 바인딩 오류 메시지), wasm-vips(썸네일·webp), ws(proxy-stream WebSocket), undici fetch(자동 압축 해제), zlib(gzip 콜드 스토리지, deflateRaw 매니페스트), crypto(md5/sha1/sha256/HMAC/RSA-SHA256/timingSafeEqual/randomUUID), `fs.statfs`(여유 공간 → Rust는 `fs2`/`statvfs`·`GetDiskFreeSpaceExW`), `String.prototype.localeCompare`(백업 정렬), `toLocaleLowerCase`(매니페스트 퍼지), 서버 지역 시간대(request-logs `day`), `child_process`(termux-notification, cloudflared, tar, self-update).

## 10. 측정 (1단계 시점, Rust는 기능 일부뿐 — 인증·저장소 기본·정적 파일만 있는 상태)
같은 빈 데이터, Windows 11, 7회 중앙값, Node 24.22 + `server-main.cjs`, Rust 릴리스 빌드:
| 항목 | Node | Rust |
|---|---|---|
| 프로세스 시작 → 첫 응답 | 419 ms | 36 ms |
| 대기 메모리(Working Set, `/`·JS 에셋 한 번 받은 뒤 3초) | 80.3 MB | 8.7 MB |
| 실행 파일 | node.exe 89.6 MB + node_modules 38 MB + server 0.9 MB | risupost-server.exe 5.3 MB (안드로이드 arm64 `.so` 5.0 MB) |
나머지 묶음이 들어오면 Rust 수치는 늘어난다(특히 이미지 처리·TLS·msgpack). 큰 데이터 처리량(6 GB 저장소, DB 문서 수십 MB 패치·내려쓰기)은 D 묶음 뒤 별도 측정 필요.

**묶음 G 측정 (2단계, 4번 담당)** — `conformance/bench-proxy.mjs`, Windows 11, 같은 기계의 Node 가짜 상류(127.0.0.1), 각 서버 빈 데이터 폴더, Node 24.22 + server-main.cjs vs Rust 릴리스(target-b4, 1번 담당 진행분 포함 12.7 MB). 두 번 실행한 값(각 회차 안에서 중앙값):
| 항목 | Node | Rust |
|---|---|---|
| /proxy2 POST → SSE 첫 바이트(TTFB, 20회 중앙값) | 1.90 / 1.66 ms | 0.55 / 0.62 ms |
| model-job 생성 + /stream 첫 바이트(10회 중앙값) | 31.0 / 4.0 ms | 2.4 / 2.7 ms |
| /proxy2 GET 64 MiB 처리량(5회 중앙값; 가짜 상류 단독 646 / 612 MB/s) | 325 / 300 MB/s | 509 / 404 MB/s |
| 대기 Working Set(위 측정 직후) | 136 / 88 MB | 11.9 / 11.8 MB |
| 동시 SSE 50개(각 60이벤트·50 ms 간격) 동안 최대 Working Set | 157 / 109 MB | 14.6 / 14.5 MB |
| 같은 50개 완료 시간(상류 자체가 3 s) | 3.9 / 4.1 s | 4.0 / 4.1 s |
- 처음 구현(본문을 별도 작업+채널로 옮김)은 처리량이 300 MB/s로 Node보다 낮았다 → hyper가 상류 스트림을 직접 polling하는 `RelayBody`(타이머 하나를 조각마다 reset)로 바꾼 뒤 위 수치. model-jobs 꼬리 읽기는 아직 작업+채널 방식(64 KiB 파일 읽기, 처리량은 안 잼).
- 의존 추가(reqwest+rustls/ring+webpki-roots, zstd C, regex, chrono, axum ws)로 늘어난 실행 파일 크기는 따로 재지 않음(1번 담당 변경과 섞여 있음).

**묶음 D 측정 (2단계, 1번 담당)** — `conformance/bench-db.mjs`(합성 데이터: 캐릭터 200 × 대화 10 × 메시지 100 = 메시지 20만, msgpack 92.9 MB, 클라이언트 뷰 2.5 MB), Windows 11, 각 서버 새 데이터 폴더, 같은 실행 안에서 Node 24.22 + server-main.cjs vs Rust 릴리스:
| 항목 | Node | Rust |
|---|---|---|
| 전체 쓰기 POST /api/write (93 MB) | 2708 ms | 2459 ms (다른 실행 1370 ms) |
| DB 읽기, 재시작 직후(디코드+대화 분리+매니페스트) | 856 ms | 443 ms (316 ms) |
| DB 읽기, 캐시 있음 | 149 ms | 15 ms |
| 패치 1건(해시 검사+적용+etag) | 22–28 ms | 11–13 ms |
| 내려쓰기(패치 뒤 flush, 93 MB 재기록) | 578 ms (첫 회 2539) | 206–308 ms (첫 회 1198) |
| 대화 저장 + flush | 584 ms | 203 ms |
| 메모리, 로드 직후 Working Set / private | 656 / 580 MB | 302 / 271 MB |
| 최대 Working Set(끝까지) | 906 MB | 466 MB |
- Rust 내려쓰기의 대부분은 `kv.set`(CDC 청크 SHA-256 + SQLite): 2회째부터 인코딩 ~75 ms + kv ~110 ms. 첫 회가 느린 것은 청크 표·WAL이 차가울 때. **4단계**: 바뀌지 않은 매니페스트 행·청크 INSERT 건너뛰기(D 절) 뒤 같은 측정에서 내려쓰기 2·3회째 162 / 165 ms(전 206–308), 대화 저장 + flush 163 ms(전 203) — Node 566 / 607, 597 ms. 첫 회 1744 ms(Node 2111). SHA-256은 여전히 전부 계산한다.
- 메모리는 디코드 버퍼를 문자열이 0복사로 공유하는 대신 값 노드(Value 40 B + 키 32 B)가 메시지 필드마다 생긴다. 다음 개선: `Value` 크기 줄이기(Bytes → 얇은 핸들), 대화 본문 지연 디코드(오프셋만 보관). **0.8.0**: SHA-256·CDC 병렬화와 로드 버퍼 한 번 할당은 들어갔고(아래 "0.8.0 W3"), 이 둘은 제안으로 남김.

**유지 관리 측정 (2단계, 5번 담당)** — `conformance/bench-maint.mjs`, Windows 11, 같은 합성 라이브러리를 두 서버에 HTTP로 적재: 캐릭터 300(대화 10 × 메시지 40, 5번째마다 인레이 참조; database.bin 19.0 MB), 에셋 3,000(2 KiB), 인레이 파일 3,000(1 KiB, 오래된 mtime), 보관 캐릭터 40. Node 24.22 + server-main.cjs vs Rust 릴리스(target-b5). 각 3회 중앙값, 2회 실행:
| 항목 | Node | Rust |
|---|---|---|
| `GET /api/maintenance/orphans/preview` (인레이 2,160개 후보 — 두 서버 같은 결과) | 849 / 902 ms | 270 / 264 ms |
| `POST /api/maintenance/trash/preview` (휴지통 6명) | 741 / 792 ms | 230 / 244 ms |
| `POST /api/maintenance/backup-selftest/run` (6,001 항목, 28.3 MB — 두 서버 같은 바이트 수) | 1,415 / 1,483 ms | 842 / 774 ms |
| `GET /api/db/stats` | 267 / 284 ms | 177 / 142 ms |
| `GET /api/db/stats/characters` | 114 / 159 ms | 174 / 153 ms |
- `stats/characters`는 비슷하거나 Rust가 조금 느리다: DB 전체 디코드 + 대화마다 `JSON.stringify` 길이 계산을 그대로 따라 하기 때문(UTF-16 길이 계산 포함). 필요하면 길이만 세는 직렬화기로 줄일 수 있다(제안). **0.8.0에서 넣음**(`jsjson::stringify_utf16_len`, 아래 "0.8.0 W3").

**묶음 F 측정 (3단계, 3번 담당)** — `conformance/bench-backup.mjs`, Windows 11, 합성 데이터: 캐릭터 100 × 대화 5 × 메시지 100(msgpack 22 MB) + 에셋 5,000 × 64 KiB(313 MB), 내보내기 334.6 MB·5,001 프레임. 단계마다 서버를 새로 띄워 최대치가 그 단계 것이 되게 했다. Node 24.22 + server-main.cjs vs Rust 릴리스(target). 메모리는 Working Set 최대 / 전용(private) 최대 — Rust WS에는 SQLite `mmap_size` 256 MB로 매핑된 파일 페이지(공유·회수 가능)가 들어가므로 전용 최대가 실제 힙 사용에 가깝다. 두 번 실행:
| 항목 | Node | Rust |
|---|---|---|
| 내보내기 GET /api/backup/export (334.6 MB 스트림) | 1464 / 1244 ms, WS 529 / 520 MB, 전용 330 MB | 817 / 729 ms, WS 293 MB, 전용 105 MB |
| 서버 백업 저장 POST /api/backup/server/save | 1241 / 1424 ms, 전용 318 MB | 537 / 515 ms, 전용 106 MB |
| 스냅샷(패치 뒤 flush = 내려쓰기 + 스냅샷 회전) | 307 / 256 ms, 전용 308 MB | 136 / 241 ms, 전용 108 MB |
| 가져오기(다른 서버의 .bin, 334.6 MB) | 4934 / 9475 ms, WS 465 / 454 MB, 전용 506 MB | 4674 / 3826 ms, WS 216 MB, 전용 179 MB |
| 대기(재시작 직후) | WS 76–85 MB | WS 11 MB, 전용 3 MB |
- 왕복: Node `.bin` → Rust 가져오기 → Rust 다시 내보내기 = Node 원본과 프레임 집합 동일, 반대 방향도 동일. 같은 데이터에서 두 서버의 내보내기 파일은 **바이트까지 같았다**(이름이 ASCII라 바이트 순 = `localeCompare` 순).
- **4단계 다시 잼**(캐릭터 200 × 대화 10 × 메시지 100 = msgpack 87 MB + 에셋 5,000 × 64 KiB, 내보내기 399.6 MB·5,001 프레임, 2회): 내보내기 Node 1940 / 2082 ms, 전용 최대 783–786 MB ↔ Rust 2382 / 1203 ms, 404 MB · 서버 백업 저장 2906 / 1899 ms, 873 MB ↔ 1986 / 675 ms, 405 MB · 스냅샷(패치+flush) 1016 / 874 ms, 795 MB ↔ 423 / 908 ms, 409 MB · 가져오기 10399 / 7027 ms, 966–1036 MB ↔ 4218 / 3588 ms, 478 MB · 대기 WS 77 ↔ 10 MB. 두 서버의 내보내기 파일이 바이트까지 같았고, 교차 가져오기 뒤 다시 내보낸 것이 상대 원본과 같았다(왕복 양방향 참). Rust 전용 메모리 최대 ≈ 400 MB는 내보낼 DB 값(87 MB)을 풀어 보관 캐릭터를 넣고 다시 인코딩하는 몫이다.
- 내보내기는 blocking 생산자 → 깊이 4 채널(한 번에 값 하나)이라 전용 메모리가 데이터 크기와 무관(≈ DB 값 + 64 KiB). 가져오기는 5,000개/64 MB 묶음마다 커밋하므로 그 묶음 크기만큼 쓴다.

**묶음 E·I 측정 (3단계, 2번 담당)** — `conformance/bench-assets.mjs`(합성 데이터만), Windows 11, 12 논리 코어, Node 24.22 + server-main.cjs vs Rust 릴리스(target-b2, 다른 묶음 포함 19.9 MB). 단계마다 새 폴더에 데이터를 넣고 **재시작한 뒤** 잰다(최대 Working Set = 재시작 뒤 측정 요청들만):
| 항목 (조건) | Node | Rust |
|---|---|---|
| `/api/list` `assets/` (에셋 20,000개 × 16 KiB + 256 MiB 1개, 3회 중앙값) | 12.4 ms | 6.6–7.6 ms |
| `/api/db/stats` (같은 데이터, 5번 경로) | 37.5 ms | 21–25 ms |
| 작은 에셋 `/api/asset` 1,000회 순차 (중앙값 / 합계) | 0.7 ms / 757 ms | 0.7–0.8 ms / 705–820 ms |
| 큰 에셋 256 MiB `/api/asset` (끝까지 받기) | 997 ms (257 MB/s) | 729 ms (351 MB/s) |
| 위 단계 최대 WS | 717 MB | 109 MB |
| 썸네일 40개 생성 (JPEG 2400×1800 ≈ 1 MiB, 동시 6요청) | 2016 ms | 733 ms |
| 썸네일 40개 캐시 적중 | 28 ms | 25 ms |
| 썸네일 단계 최대 WS | 407 MB | 92 MB |
| 검색 첫 요청 (메시지 20만, DB 88.8 MB, 대화 저장소 적재 포함) | 593 ms | 302 ms |
| 검색 첫 쪽(50건, 적재 뒤) | 3.7 ms | 4.0 ms |
| 검색 전체 훑기(20만 개, 결과 5건) / 결과 없음 / 구절 200건 | 126 / 108 / 122 ms | 125 / 104 / 121 ms |
| 검색 단계 최대 WS | 538 MB | 273 MB |
- 큰 에셋: 처음 구현(조각마다 blob을 다시 열기)은 SQLite가 넘침 페이지 사슬을 매번 처음부터 따라가 2 MB/s였다 → 스트림마다 읽기 스레드 하나가 blob 핸들을 유지하고 깊이 4 채널로 넘기도록 고침. 크기 조회도 `CAST(value AS BLOB)`가 값 전체를 읽어 WS가 361 MB까지 올랐다 → `LENGTH(blob)`(레코드 머리) + blob 핸들로 12바이트만.
- 검색 전체 훑기가 Node와 같은 이유: 이 합성 데이터는 문자 대부분이 한글이라 메시지마다 `to_lowercase`(할당)가 비용 대부분이고, 1 세그먼트(4만 메시지) 단위 병렬이 쪽 한도(50건)에 걸리면 일찍 끝나서 이득이 작다. 결과 없는 질의는 5개 세그먼트 병렬인데도 104 ms — 다음 개선: 비ASCII 대소문자 무시 비교를 할당 없이(소문자 변환이 필요 없는 한글·CJK는 바이트 그대로 비교) 하기. **0.8.0에서 넣음**(약 2배, 아래 "0.8.0 W3").
- 이미지 크기 비용(별도 cdylib로 측정, 같은 릴리스 프로필): `image`(png·jpeg·gif·webp 디코더) + libwebp 인코더 = Windows +1.1 MB, Android arm64 +0.94 MB. arm64 전체 `.so`는 14.4 MB(다른 묶음 포함, 외부 의존 liblog/libdl/libm/libc뿐).

**0.8.0 W3 서버 내부 최적화** — 형식·API·백업·동기화 규격 그대로. 같은 벤치로 0.7.4 소스(base)와 비교, Windows 11 Ryzen 5 5600X, Rust 릴리스. 같은 PC에서 다른 작업이 돌아 회차별 흔들림이 컸다(자세한 회차 값은 `.claude/release-check/0.8.0-server-opt.md`).
| 항목 | 0.7.4 | 0.8.0 | 바꾼 곳 |
|---|---|---|---|
| 검색 전체 훑기 / 결과 없음 / 구절 200건 (`bench-assets --only search`) | 99.7·98.7 / 93.2·95.5 / 102.2·99.5 ms | 49.1·37.8 / 51.8·39.1 / 48.5·41.8 ms | `search::lower_into`: 메시지마다 `to_lowercase()` 새 String 대신 재사용 버퍼에 글자별로, 소문자가 자기 자신인 한글·CJK·가나·전각 기호 범위는 바이트 복사, 'Σ'(문맥 규칙)가 있으면 std 그대로 |
| `GET /api/db/stats/characters` (`bench-maint`) | 187·155 ms | 139·130 ms | `jsjson::stringify_utf16_len`(문자열을 만들지 않고 `JSON.stringify(v).length`) |
| 내려쓰기(93 MB, `bench-db` 패치 뒤 flush, 교란 없는 회차) | 193–197 ms | 126–160 ms | `kv::chunk_hashes`(4 MiB 이상 값의 청크 SHA-256을 최대 4 스레드), `kv::cdc_split_parallel`(gear 해시 하위 14비트는 마지막 14바이트에만 의존 → 자를 자리 후보를 스레드로 찾고 청크마다 앞 13자리만 직렬 규칙) — 경계·해시는 직렬과 같다 |
| 내려쓰기 분해(단위 측정) | SHA 45 ms, CDC 39–42 ms | SHA 13 ms, CDC 부하 시 64–72 → 21–27 ms | 위 |
| DB 로드 직후 private / 끝난 뒤 private | 271.5 / 346 MB | 198.5 / 273 MB | `kv::get_value` 청크 값: 총길이(`SUM(LENGTH)`)를 먼저 구해 한 번 할당(늘어나는 Vec의 2배 용량·복사 없앰). WS(302 MB)·최대 WS(467 MB)는 그대로 |
- 시험: `search::tests::lower_into_equals_to_lowercase`(범위표의 모든 코드포인트가 자기 자신으로 소문자화 + 모든 코드포인트를 이은 문자열이 std와 같음), `jsjson::tests::utf16_len_matches_stringify`, `kv::tests::{parallel_cdc_equals_serial, parallel_chunk_hashes_equal_sequential}`. 대조 결과는 12절.
- 하지 않은 것(제안): **바뀌지 않은 청크의 SHA-256 건너뛰기** — 바뀌지 않았음을 해시 없이 알려면 이전 바이트를 들고 있거나(DB 크기만큼 메모리) 약한 해시로 대신해야 해서(충돌 시 다른 청크를 가리킴 = 자료 손상) 병렬 계산으로 대신했다. **값 노드 축소** — `Value` 40 B·항목 72 B의 대부분이 `Bytes`(32 B) 핸들이라 줄이려면 `JsStr`을 얇은 핸들(원본 버퍼 Arc + u32 오프셋·길이)로 바꿔야 하고 `JsStr::bytes() -> &Bytes`를 쓰는 곳까지 공용 API가 바뀐다. **대화 본문 지연 디코드** — `chat_store`(9개 파일 46곳: 동기화·검색·통계·백업·대화 경로)가 디코드된 `Value`를 전제한다. 메시지 20만 기준 노드 몫은 약 80–90 MB로 추정(측정 아님). 둘 다 큰 DB 메모리의 남은 큰 몫이지만 공용 API 변경이라 별도 작업으로.

**0.8.0 W3-2: 첫 /api/read와 "대화 하나 바뀐" 동기화** — 형식·API·백업·동기화 규격 그대로, 디스크 파생 캐시 없음. 기록 `.claude/release-check/0.8.0-server-opt2.md`, 벤치 `conformance/bench-read-cold.mjs`(robocopy /J 사본으로 파일 캐시 콜드/웜 구분), `conformance/bench-sync-onechat.mjs`. 합성 92.9 MB, 같은 실행 안 번갈아, G: = HDD 저장소 공간.
| 항목 | HEAD 238199a8 | 0.8.0 W3-2 | 바꾼 곳 |
|---|---|---|---|
| 재시작 뒤 첫 `/api/read`, 파일 캐시 웜 (중앙, 3회) | 326 ms | 150 ms | 뷰만 디코드: `risusave::decode_view`가 `characters[].chats[]`에서 stub이 쓰는 키(`id name _stub lastDate folderId modules`, 배열 `message`는 빈 배열)만 만들고 나머지는 건너뛴다(`Dec::skip`은 `read`가 거부하는 입력을 모두 거부). `DbCtx::view_only`는 전체 적재가 문서를 바꿀 일이 없을 때만(id 부여·중복·고아 폴더·콜드·플러그인 이전/복구·보관 본문 병합·hybrid stub 없음) 쓰고, 아니면 전체 적재 |
| 같은 것, 파일 캐시 콜드 (중앙, 3회) | 5887 ms | 2602 ms | `read_db`의 별도 크기 확인 삭제 + `kv::read_chunked`: 청크를 rowid(파일 안 순서에 가까움) 순으로 크기→데이터(SAVEPOINT 한 스냅숏). 예전 JOIN은 해시 색인 순서라 HDD에서 무작위 읽기 |
| 적재 뒤 private | 198.5 MB | 201 MB | 채팅 본문은 응답 뒤 큐 밖에서 디코드(`warm_chat_store`, 뷰 적재당 한 번)해 blob 지문이 같을 때만 설치. 먼저 필요하면 `ensure_chat_store`가 남겨 둔 바이트(`deferred_blob`, 지문이 같을 때만)로 디코드 |
| 대화 하나 바뀐 pass, 웜 (2회) | 2480 / 2073 ms | 1714 / 1635 ms | 동기화 replace 뒤 재디코드 삭제(본문은 지연, 화면이 어차피 다시 읽음), refresh 해시를 캐시 밖 것만 4 스레드(`ServerHost::hash_entities`, 값 동일) — 해시 218→60 ms |
| 같은 pass phone 최대 WS / private | 657 / 559 MB | 484–573 / 390–570 MB | 위 |
| sync 뒤 phone 화면 다시 읽기 | 302 ms | 95 ms | 뷰만 디코드 |
| 같은 pass, 콜드 | 4843 / 6344 ms | 5631 / 5191 ms | 판단 불가(디스크 흔들림) |
- 시험: `db::view_only_tests`(같은 뷰 바이트·비켜남·깨진 blob·Node 표본 DB·지연 본문/낡은 백그라운드 디코드/invalidate/persist), `risusave::tests::{skip_agrees_with_read, view_decode_keeps_what_stubs_keep}`. `archive_conflicts`는 본문이 아직 없고 답이 그것에 달릴 때만 적재해 다시 묻는다.
- 제안(남김): 동기화 index 지름길(데이터 지문이 지난 index와 같으면 디코드·해시 생략), pass 안 flush 뒤 스냅샷 회전 비용, apply read-after 디코드 공유, 디코드 병렬화(참조 수 경합 측정 필요), strip(매니페스트 Reconcile) 50–80 ms.

---

## 11. 다음 단계 분할안
파일이 겹치지 않게 **묶음 = Rust 모듈 파일**로 나눈다. 공용 모듈 소유자: `express.rs`·`body.rs`·`state.rs`·`server.rs`·`routes/mod.rs`(경로 등록 한 줄씩만은 누구나) = 에이전트 1. `kv.rs` = 에이전트 1. 새 공용 모듈 `value.rs`(JS 값 트리)·`risusave.rs`(msgpack/RISUSAVE 코덱)·`jshash.rs`(calculateHash, chatFingerprint) = 에이전트 1이 먼저 만들어 공개한다(다른 에이전트가 의존).

| 에이전트 | 묶음 | 새 파일 | 선행 | 규모(대략) |
|---|---|---|---|---|
| 1 | D(DB 문서·패치·대화·plugin-storage·asset-manifests·보관) + 공용 값/코덱/해시 | `value.rs`, `risusave.rs`, `jshash.rs`, `db_doc.rs`, `chats.rs`, `plugin_storage.rs`, `asset_manifest.rs`, `routes/db.rs`, `routes/archive.rs`, `routes/manifests.rs` | 없음(최우선) | 매우 큼 (~4-5k줄) |
| 2 | E(에셋·인레이·썸네일·압축 SSE) + I 일부(검색·progress) | `inlays.rs`, `routes/assets.rs`, `routes/search.rs`, `progress.rs` | 1의 `value.rs`(검색) | 중 (~1.5k) |
| 3 | F(백업 내보내기/가져오기/서버 백업/스냅샷/save-folder 이전/계정 가져오기) | `backup.rs`, `snapshots.rs`, `routes/backup.rs`, `account_import.rs` | 1의 `risusave.rs`·DB 캐시 API | 큼 (~2.5k) |
| 4 | G(proxy, hub-proxy, proxy-stream-jobs WS, model-jobs, google token) + H(logs, request-logs) | `proxy.rs`, `model_jobs.rs`, `routes/proxy.rs`, `logs_db.rs`, `request_logs.rs` | 없음(독립) | 중-큼 (~2k) |
| 5 | I 나머지(maintenance, db/stats, optimize) + J(app-shell) + L(비활성 응답) | `maintenance.rs`, `stats.rs`, `app_shell.rs`, `routes/misc.rs` | 1·2·3의 목록·삭제 API | 중 (~1.5k) |
| 6 | K(동기화) | `sync/*.rs` | 동기화 담당의 프로토콜 5 확정 + 1 | 큼 (~2k) |

순서: 1·4는 바로 병렬 시작. 2는 1의 `value.rs` 공개 직후. 3·5는 1의 DB 캐시 API가 서면. 6은 마지막.

**진행 상태**: 4번 완료(G·H). 1번 완료(D; 0절에 value API·DB 캐시 API 확정, 남은 일은 D 절 끝). 실제 파일 이름은 계획과 다르다: `db.rs`(=db_doc+chats), `archive.rs`, `routes/db.rs`(=db/archive/manifests 경로 전부), `snapshots.rs`(스냅샷 핵심은 1번이 만들었다 — 3번은 경로(`/api/db/snapshots*`)와 백업을 그 위에 얹는다). 지금 SPA는 Rust 서버에서 새로 시작→캐릭터 생성→메시지 저장→새로고침·재시작까지 된다. 남은 404(부팅 중 호출, 화면은 계속 동작): `/api/risu-account/status`(3), `/api/backup/boot-reminder`(3), `/api/update-check`(5), `/api/sync/status`(6), `/api/db/assets/auto-sweep`(5). 따라서 2·3·5는 지금 시작할 수 있다.

**껍데기 통합**
- Windows: D가 대조 통과해 SPA가 "새로 시작" 화면까지 가면, 별도 브랜치에서 `src-tauri`에 경로 의존성을 추가하고 기능 플래그(`rust-server`)로 node.exe 실행과 `risupost_server::start`를 고를 수 있게 한다. 모든 묶음 대조 통과 + 실제 사용자 데이터 사본으로 읽기 시험(별도 폴더) 뒤에 Node 번들(bundle-root/bin/node.exe, app/node_modules, app/server)을 제거.
- Android: 같은 시점에 `NativeServer` Kotlin 객체를 추가하고 `ServerService`를 JNI 호출로 바꾸는 브랜치. `minSdk 24`이므로 `cargo ndk --platform 24`, ABI는 arm64-v8a(+ 필요하면 x86_64 에뮬레이터용). `payload.zip`에서 `node_modules`·`server` 제외, `libnode.so` 제거. 기기 시험은 실제 폰에서 LAN 동기화(K)까지 확인.
- 두 껍데기 모두 전환 기간에는 같은 데이터 폴더를 Node 판과 Rust 판이 번갈아 열 수 있어야 한다(지금 swap 시나리오가 그 시험의 틀).

---

## 12. 공용 모듈 변경 기록·요청 (담당 → 소유자)
- [4번 담당, 2단계] 넣은 줄: `lib.rs`에 `pub mod jscoerce; logs_db; model_jobs; proxy; proxy_stream; request_logs;`, `routes/mod.rs`에 `pub mod proxy;` + `r = r.merge(proxy::router(state));`, `crates/server/Cargo.toml`에 axum `ws` 기능 추가와 `reqwest`·`url`·`regex`·`chrono`·`ring` 5줄 + `[dev-dependencies] tokio-tungstenite`, `.gitignore` `target*/`. `conformance/run.mjs`에 가짜 상류·WS 단계·`until`/`drop`/`pick`/`risu_url`/`risu_header`·끊긴 응답 기록(2절), 새 파일 `conformance/mock-target.mjs`, `conformance/bench-proxy.mjs`. 공용 API는 바꾸지 않음. `jsjson::{parse,to_vec,from_serde,number_to_string,quote}`와 `value::Value`를 읽기 전용으로 사용(1번 담당 API — 바뀌면 `proxy.rs` 컴파일이 깨진다).
- [요청 → 1번(express/server 소유)] 공용 오류 응답(500 `{error}`)을 낼 때 Node의 `expressErrorMiddleware`처럼 logs.db에 한 줄: `if let Ok(l) = crate::logs_db::LogsDb::for_save_dir(&state.cfg.save_dir()) { l.server("error", "express", &format!("{method} {path} — {msg}"), Some(&detail)) }` (데이터 폴더당 인스턴스 하나, 내부 Mutex, blocking 호출이므로 blocking 풀에서). 각 묶음의 `logger.error(...)` 자리도 같은 API(`source` = "server").
- [요청 → 1번(server.rs 소유)] `build_app`/`routes::router`가 런타임 안에서 불린다는 전제로 4번 묶음이 부팅 작업(DB 3개 열기, running→failed, 회전, GC·정리 타이머)을 `router()` 안에서 한다. 라우터를 런타임 밖에서 만들게 바꾸면 타이머가 안 걸린다(지금은 `Handle::try_current()`로 확인) — 바꿀 때 알려 줄 것.
- [1번 담당, 2단계] 공용 변경: `state.rs`의 `storage_queue`가 `Arc<tokio::Mutex<DbState>>`로 바뀜(잡으면 DB 상태를 얻는다, `with_db` 추가), `db: Arc<DbCtx>` 추가, `db_etag` 필드 삭제(→ `DbState.etag`). `kv.rs`에 `Kv::tx`, `Kv::threshold`, `kv::raw::*`(연결 위 조작), `get_with_type`·`set_text`. `body.rs`에 `parse_js`/`JsBody`. `express.rs`에 `json_value`, `error`, `ErrorLog`. `server.rs`에 내려쓰기 타이머(`persist_loop`)와 `error_log_layer`. `Cargo.toml`에 `md-5`, `ryu-js`, serde_json `float_roundtrip`. 4번이 넣은 줄(모듈 선언, `pub mod proxy;`+merge, 의존성, run.mjs 기능)은 그대로 두었다. `jsjson`·`value`의 공개 API는 바꾸지 않고 추가만 했다(`proxy.rs` 그대로 컴파일).
- [1번 → 4번 요청 처리] (1) `next(err)` 성격의 오류 응답은 `express::error(status, msg)`로 내고, `server.rs`의 `error_log_layer`가 logs.db에 `error`/`express`/"METHOD path — msg" 한 줄을 남긴다(대조: `20-storage` 마지막 단계, Node와 같은 행). 본문 파서 오류(413·잘못된 JSON), 저장소·DB 경로의 500이 이 경로를 쓴다. 다른 묶음도 500을 낼 때 `express::error`를 쓰면 된다. (2) 라우터는 지금처럼 `server::build_app`(= `run()` 안, 런타임 안)에서 만든다 — 바꾸지 않았고, 바꿀 때는 초기화 훅을 따로 만들기로 한다.
- [1번 → 3번 안내] 스냅샷 핵심(`snapshots.rs`)과 플러그인 스냅샷(`plugin_storage::snapshot_to/restore_from/drop_snapshot`)은 이미 있다. 내려쓰기 경로가 `create_backup_and_rotate`를 부른다(쿨다운 `POCKETRISU_BACKUP_INTERVAL_MS`). 복원·가져오기 뒤에는 `ctx.invalidate(st)`.
- [요청 → 2번(에셋·인레이·progress), 5번 담당] 유지 관리·통계가 쓸 API 모양(이름은 2번이 정해도 되고, 0절에 올려 주면 그쪽으로 바꾼다). 지금 5번은 `maintenance.rs` 안의 임시 읽기 전용 `inlay_fs` 함수(Node `listInlayFiles` 의미 그대로, **삭제 없음**)로 시작한다.
  - `inlays::list_files(save_dir) -> io::Result<Vec<InlayFile { id, ext, path }>>` (= `listInlayFiles`: `save/inlays` 파일만, `.migrated_to_fs`·`*.meta.json` 제외, `normalizeInlayExt`, `isSafeInlayId`)
  - `inlays::sidecar_path(save_dir, id) -> Result<PathBuf>` (= `getInlaySidecarPath`)
  - `inlays::delete_file(save_dir, id) -> io::Result<()>` (= `deleteInlayFile`: 원본 + 그 판의 썸네일 + 사이드카, 없으면 무시) — 5번은 이걸 받기 전에는 인레이를 지우지 않는다.
  - `progress::start(kind, id: Option<&str>, phase) -> Job` 와 `Job::{phase(name, total), update(done), finish(), fail(msg)}` (= progress.cjs; `GET /api/progress`가 보여 주는 것). 5번은 받기 전에는 진행 상황을 보고하지 않는다(경로 응답은 같음).
- [요청 → 3번(백업), 5번 담당] 백업 자가 점검(`runSelfTest`)이 내보내기와 같은 항목을 걷는다: `backup::build_full_export_db_value(state) -> Result<Option<Bytes>>`(= `buildFullExportDbValue`: 플러그인 행·보관 캐릭터 인라인), `backup::cold_storage_entries(kv) -> Result<Vec<(backup_name, Bytes)>>`(= `listColdStorageBackupEntries`), 그리고 서버 백업 폴더 경로(= `backupsDir`, 통계의 `backupDisk`·`fileBackups`)와 `BACKUP_FILENAME_REGEX`. 받기 전에는 자가 점검 실행이 501.
- [2번 담당, 3단계] 넣은 줄: `lib.rs`에 `pub mod assets; inlays; progress; search; thumbs;`, `routes/mod.rs`에 `pub mod assets;` + `r = r.merge(assets::router(state));`(부팅 때 인레이 이전을 동기로 한 번 — 4번처럼 `router()` 안), `routes/storage.rs`의 inlay 분기 5곳(501 → `super::assets::{read_inlay_key, write_inlay_key, remove_inlay_key, list_inlay_keys, bulk_info_payload}` 호출), `routes/db.rs` 비-DB 키 `/api/patch` 한 줄(→ `assets::patch_other_key`)과 그로 인해 안 쓰게 된 `not_ported` import 제거, `crates/server/Cargo.toml`에 `image`·`webp`(optional)·`icu_normalizer`·`memchr` 4줄 + `[features] default = ["images"]`. `conformance/run.mjs`: ETag `"<ms>"`/`"thumb-<ms>"` 정규화, 캡처 `rawheader.<이름>`(정규화 전 값 — ms ETag를 되돌려 보낼 때), 본문 모드 `image`(wasm-vips로 디코드: 형식 webp-lossy/lossless·png·jpeg·gif, 너비·높이·밴드), `sse`(`data:` 이벤트 JSON 배열, `compare.sse_drop`). 새 파일 `conformance/gen-assets-scenario.cjs`, `gen-search-scenario.cjs`, `bench-assets.mjs`. 공용 API는 바꾸지 않음.
- [요청 → 1번(risusave 소유)] `risusave::decode`가 msgpack 값 뒤에 남은 바이트를 받아들인다: 평문 `"not a risusave"`를 Node `decodeRisuSave`는 거부(msgpackr "Data read, but end of buffer not reached" → 대체 경로 실패 → 500 `invalid block type`)하는데 Rust는 정수 110으로 디코드한다. 비-DB 키 `/api/patch`(`51-search`의 `patch non-risusave value` 단계, 지금은 `no_compare`)와 백업 가져오기의 DB 판정에 영향. 끝까지 읽었는지 검사 요청.
- [요청 → 1번(express 소유)] 스트리밍 응답 압축: `compress()`가 Content-Length 있는 압축 대상(octet-stream 등) 본문을 통째로 모은다. 큰 octet-stream 에셋(확장자·매직 없음)은 메모리에 올라간다(Node도 kvGet으로 통째로 읽으므로 퇴행은 아님).
- [6번 담당, 3단계] 넣은 줄: `lib.rs`에 `pub mod sync;`, `routes/mod.rs`에 `r = r.merge(crate::sync::router(state));`(동기화 경로 25개 + `/api/session/release`; 부팅 작업·타이머는 4번처럼 `router()` 안에서 `Handle::try_current()`일 때), `crates/server/Cargo.toml`에 `indexmap`·`if-addrs` 2줄, `session_lock.rs`에 `release(id)`(Node `release`와 같음, 다른 메서드는 그대로). `conformance/node-shim.cjs` 확장(기기별 서버 선택 `RISUPOST_TEST_SERVER_MAP`/`RISUPOST_TEST_SERVER_DEFAULT`, 탐색 포트 덮어쓰기 `RISUPOST_TEST_DISCOVERY_PORT` — 기존 사용법은 그대로 동작), 새 파일 `conformance/{sync-e2e.mjs, bench-sync.mjs, bench-db-data.mjs, gen-sync-fixtures.cjs}`, `conformance/scenarios/50-sync.json`. 공용 API는 바꾸지 않음. 읽기 전용으로 쓰는 공용 API: `DbCtx::{flush_pending, decode_with_persistent_ids, init_chat_store_from_disk, invalidate, persist_pending}`, `archive::{archived_stubs, find_unmerged, restore_unmerged, decode_payload, store_row, row_key, is_archivable_cha_id, is_valid_archived_at}`, `plugin_storage::{list, entries_raw, set, remove, snapshot_to, restore_from, drop_snapshot, kv_key_for}`, `kv::raw::{set, copy_value, del}`, `snapshots::trim`, `risusave::{pack, unpack, encode_legacy}`, `jsjson::*`, `routes::auth::login`(LAN 리스너), `express::{express_layer, not_found, json_value, bytes, error}`, 2번의 `assets::{list, read, write_if_missing}`·`InlayStore::{list_raw, read_raw, write_raw_if_missing}`. `kv` 표(`kv.value`, `manifest_chunks.hash`)를 **읽기만** 하는 질의 하나(`server_sync.rs::db_fingerprint`: database.bin 내용 지문) — 청크 형식이 바뀌면 알려 줄 것.
- [요청 → 1번(db 소유)] (1) `DbCtx::restore_archived_chats_for_disk`가 비공개라 동기화는 `archive::restore_unmerged`를 직접 부른다(로그 한 줄이 빠질 뿐 결과 같음) — 공개해 주면 그쪽으로 바꾼다. (2) `Kv::content_fingerprint(key) -> Option<Vec<u8>>`(청크면 sha256 목록, 아니면 바이트)가 있으면 위의 표 직접 질의를 없앨 수 있다. (3) dataVersion의 "내려쓰기 진행 중"(Node `dbFlushInFlight`) 신호가 없어 `persist_pending()`만 본다: 내려쓰기 도중 version을 읽으면 이전 값이 나와 그 tick 하나를 건너뛸 수 있다(다음 tick에 맞춰짐, 데이터 위험 없음). `DbCtx::persist_in_flight()`가 생기면 쓴다.
- [2번 → 6번 처리] 0절 에셋·인레이 API로 파일 동기화를 붙였다(`sync/blobs.rs`). 진행률은 Node처럼 `/api/sync/status.progress`(동기화 자체 상태)라 `progress.rs`는 쓰지 않는다(Node도 `/api/progress`에 안 올림).
- [2번 → 3·5·6번 안내] 0절 "progress API"·"에셋·인레이 API" 확정. 5번 요청 모양 `inlays::{list_files, sidecar_path, delete_file}`은 그대로 제공(목록 원소는 `InlayEntry{id, ext, path, size, mtime_ms}`). progress는 요청과 이름이 조금 다르다: `progress::start(kind, id, total, phase)`, `job.phase(name, done, Some(total))`, `job.update(Some(done), None, None)`, `job.finish("done")`, `job.fail(msg)`. 동기화(6번): 에셋 합집합은 `assets::list` + `assets::write_if_missing`, 인레이는 `InlayStore::{list_raw, read_raw, write_raw_if_missing}`(Node `blobs.cjs`와 같은 이름 규칙·부분 파일 rename).
- [5번 담당, 2단계] **사고 기록**: 5번이 이 파일을 고치다 스크립트 실수로 "### L." 표 뒤(4~12절)를 잘라 먹었다(11-22 03:10 KST 무렵). 대화 기록에 남은 판으로 복원했다: 4~11절 = 02:28 KST 판, 12절 = 02:58 판 + 03:07 판의 마지막 4줄. **02:28~03:10 사이에 4~11절(백그라운드 작업 표, 환경 변수, 측정, 분할안 등)을 고친 담당은 자기 줄이 남아 있는지 확인해 달라.** 12절 끝의 2번 담당 줄들(03:07 판까지)은 남아 있다.
- [5번 담당, 2단계] 넣은 줄: `lib.rs`에 `pub mod app_shell; maintenance;`, `routes/mod.rs`에 `pub mod misc; stats;` + `r = r.merge(misc::router())`, `if let Some(a) = crate::app_shell::router(state) { r = r.merge(a); }`, `r = r.merge(crate::maintenance::router(state)).merge(stats::router())`. 새 파일 `app_shell.rs`, `maintenance.rs`, `routes/misc.rs`, `routes/stats.rs`, `tests/g5_app_shell.rs`, `jscoerce.rs`에 `js_number`. `conformance/run.mjs`: 변수 `{{DATA}}`/`{{EXT}}`(+ 기록에서 `<DATA>`/`<EXT>`로 가림), 동작 `{"action":"fs","ops":[mkdir|write|rm|utimes|sql]}`, 단계 `fs_exists`/`fs_read`/`sql_query`(그 쪽 서버의 `save/risuai.db`를 better-sqlite3로 — 쓰기는 WAL이라 서버가 도는 중에도 된다), 가짜 상류에 `/check`·`/api/public-stats`·`/supporters`. 새 파일 `conformance/run-node-test.mjs`(기존 `server/node/*.test.ts`를 고치지 않고 복사본을 Rust 대상으로 실행: Windows에서 셸이 강제 종료된 뒤 Rust가 정상 종료를 마치는 동안 임시 폴더가 잠겨 원래 정리 코드가 EPERM으로 실패하는 것만 재시도로 바꿈), `conformance/bench-maint.mjs`. 공용 API는 바꾸지 않음. 2번 `InlayStore`·`progress`, 3번 `backup::{full_export_db_value, cold_storage_entries, read_entry, encode_entry, uncleanable_set, asset_refs_in_text}`, 1번 `archive::*`·`DbCtx`를 읽기 전용으로 쓴다.
- [5번 → 1번(server.rs 소유) 요청] stdin이 닫혀 종료할 때 keep-alive 연결이 남아 있으면 정상 종료가 최대 5초(drain cap) 걸린다. 그동안 데이터 폴더가 잠겨 기존 Node 시험(`autoSweep.test.ts` 등, SIGTERM = Windows에서 즉시 강제 종료)을 shim으로 돌리면 정리 단계가 EPERM. `run-node-test.mjs`로 우회했지만, 쉬는 keep-alive 연결은 바로 끊어도 된다(hyper `graceful_shutdown`은 쉬는 연결을 즉시 닫으므로 drain cap에 걸리는 것은 진행 중인 요청뿐인지 확인 요망).
- [3번 담당, 3단계] 공용 변경(추가 위주, 바꾼 서명은 호출처까지 고침): `risusave::DecodeOptions`에 `on_block_error: Option<&dyn Fn(&str, i32)>`(풀 수 없는 블록을 알리고 계속 읽음) 추가, **`resolve_remote`의 서명이 `&dyn Fn(&str, i32) -> Option<Bytes>`(이름, 블록 종류)로 바뀜** — `db.rs` 호출처는 고쳤고 다른 호출처 없음(`..Default::default()` 권장). `jsjson::to_number(&Value)`(JS `Number()`), `snapshots::RESTORING`(복원 중 trim 보호 키), `plugin_storage::{UpstreamResolved, resolve_upstream}`(upstream-plugin-storage.cjs), `DbState.{last_cold_failed, last_plugin_cold_failed}`, `db.rs` `decode_with_persistent_ids`가 upstream cold plugin storage 복원 + 새는 플러그인 키 회수를 한다. `state.rs`: `import_in_progress: AtomicBool`, `backups_dir: Mutex<PathBuf>`, `account_import: Arc<AccountImport>` 추가, **`account_import_blocking`이 `Arc<AtomicBool>`로 바뀜**(`.load(..)` 호출은 그대로 컴파일; 값은 `AccountImport`가 바꾼다). `server.rs` init_state에 백업 폴더·`.tmp` 정리·계정 가져오기 생성. `lib.rs`에 `pub mod backup; account_import;`, `routes/mod.rs`에 `pub mod backup;` + `r = r.merge(backup::router())`. `Cargo.toml`에 `fs4`, `zip`(묶음 F 주석). 공개 API: `backup::*`(프레임 `entry_header/encode_entry/FrameParser`, `full_export_db_value`, `cold_storage_entries`, `read_entry`, `export_entries`, `settings_plan`, `Importer`, `after_import`, `uncleanable_set`, `asset_refs_in_text`, `disk_free`), `routes::backup::{restore_snapshot_to_live, backups_dir, is_backup_filename, sweep_stale_tmp, account_apply_fn}`. `conformance/run.mjs`: 본문 `zip_entries`·`bin_var`·`bin_var_other`, 포착 `body.b64`, 비교 `body: "backup"`(프레임 집합)·`"ndjson"`(progress/heartbeat 줄 제외), `content-disposition`의 13자리 ms 가림, 시나리오 `"fake_account": true` + `{{ACCOUNT}}`·`{{ACCOUNT_TOKEN}}`·`{{ACCOUNT_ID}}`, 동작 `{"action":"fake",faults,expire_after,clear_log}`, 단계 `fake_log`. 새 파일 `conformance/bench-backup.mjs`, 시나리오 `32-db-legacy`, `50-backup`, `51-account-import`. 다른 담당이 넣은 줄은 그대로 두었다.
- [3번 담당, 3단계 — 요청 처리] (1) 5번 요청(종료): 종료 신호 뒤 `server.rs`가 **응답 머리를 아직 안 낸 처리기만** 기다린다(`in_flight_layer` 계수, 최대 5초). 쉬는 keep-alive 연결은 hyper가 바로 닫고, 스트리밍 본문(SSE·내려받기)은 기다리지 않는다(Node SIGTERM 처리기는 연결을 전혀 기다리지 않고 flush → checkpoint → exit). 진행 중인 쓰기는 저장 큐를 잡고 있으므로 flush가 그 뒤에 돈다. (2) `/api/remove`의 스냅샷 키(`database/dbbackup-<n>.bin`) 501 → `snapshots::delete_snapshot`(플러그인 저장소 행·blob까지, Node `deleteSnapshot`). (3) 2번 요청: `risusave::unpack`이 값 뒤에 남은 바이트를 거부한다(msgpackr "Data read, but end of buffer not reached") — `51-search`의 "patch non-risusave value" 단계를 다시 비교에 넣음(생성기 `gen-search-scenario.cjs`도). (4) 2번 요청(압축): `express.rs` 압축 계층이 1 MiB 이상이거나 길이를 모르는 본문을 **조각마다 압축해 흘려보낸다**(`encode_stream`: 같은 br q4/lgwin 22·gzip·deflate 설정, blocking 풀에서 인코딩, chunked 전송 — Node `compression`처럼 길이 모르는 본문도 압축하고 Content-Length를 뗀다). 1 MiB 미만은 전처럼 모아서 압축(Content-Length 붙음). Content-Encoding·Vary·ETag 규칙은 그대로. 5번 `open-files/:id`(길이 없이 흘려보냄)는 이제 압축되며 버퍼링하지 않는다 — 주석만 고침.
- [Windows 껍데기 담당 → 1번(logging 소유) 요청] 껍데기(GUI 서브시스템, stdout 없음)가 서버 로그를 `<data>/logs/server.log`에 받도록 `logging::init_with(writer: Box<dyn Write + Send>)`(또는 경로를 받는 판)를 달라. 지금은 `src-tauri/src/server_host.rs`가 `logging::init()` 전에 `SetStdHandle`로 stdout/stderr를 그 파일로 돌리는 임시 방편을 쓴다(Rust stdio가 쓰기마다 핸들을 찾으므로 동작함). `Config`에는 껍데기가 넘기던 값이 모두 필드로 있어(port·host·app_root·data_dir·shell_token·default_data_dir·shell_platform·update_check·tunnel_disabled) 환경 변수 방편은 쓰지 않았다.
- [3번 → Windows 껍데기 담당 요청 처리] `logging::init_with(writer: Box<dyn Write + Send>)` 추가(줄마다 flush, 형식은 `init()`과 같음, 프로세스에서 처음 부른 `init`/`init_with`만 유효). `init()`의 서명·동작은 그대로. `Config` 필드 추가 요청은 없었다.
- [3번 담당, 3단계 — 6번 요청 처리] `DbCtx::restore_archived_chats_for_disk`를 공개(동기화가 그것을 부르도록 `sync/server_sync.rs` 한 줄 바꿈 — 로그 한 줄이 Node처럼 남는다), `Kv::content_fingerprint(key) -> KvResult<Option<Vec<u8>>>`(청크 값 = `C`+청크 해시 목록, 아니면 `R`+바이트; `db_fingerprint`가 이것을 부르도록 바꿈), `DbCtx::persist_in_flight()`(`write_pending` 동안 참; `data_version`이 `persist_pending() || persist_in_flight()`일 때 "pending"). 동기화 수신 경로(`server_sync.rs`의 `risusave::unpack` 두 곳)도 이제 남는 바이트를 거부한다(Node와 같음).
- [5번 → 3번 요청 처리] 자가 점검이 이미 `backup::{full_export_db_value, cold_storage_entries, read_entry}`로 붙어 있어 새 함수는 만들지 않았다. 백업 폴더·파일 이름 규칙은 `routes::backup::{backups_dir, is_backup_filename}`을 공개로 바꿨다(`stats.rs`의 사본은 그대로 둬도 같다).
- [4단계, 이어받은 3번(공용 모듈 소유자)] 이어받을 때 확인: `cargo check`·`cargo test` 통과, 전체 대조 947/960 — 실패 13개는 모두 `50-sync`이고 원인은 동기화 담당이 Node `sync/`에 넣는 중인 "최근 사용 기기 우선"(`/version`의 `lastUsedAt`·`now` 등, Rust 쪽 미반영)이다. 12절의 risusave·압축·`content_fingerprint`·`persist_in_flight`·`restore_archived_chats_for_disk`·`init_with` 요청은 3단계에 이미 처리돼 있었다(코드로 확인).
- [4단계] 종료: 진행 중 요청 계수를 서버마다 따로 두고(전역 static → `Arc<InFlight>`), **바깥을 기다리는 처리기는 세지 않는다**: `/api/app/page-events`·`shell-events`(25초 롱폴 — SPA가 늘 하나 열어 둔다), `/api/app/pick-folder`(대화상자), `/proxy`·`/proxy2`·`/hub-proxy/*`(상류). 전에는 SPA 창이 열린 채 종료하면 page-events 롱폴 때문에 늘 5초 상한까지 기다렸다. 잰 값(롱폴 1개 + 쉬는 keep-alive 1개 열린 채 stdin 닫기 → 프로세스 끝): Rust 25–29 ms, Node 37–42 ms. 공개 API(`build_app`, `run`, `start`, `shutdown`)는 그대로.
- [4단계] `plugin-storage/all` 스트리밍(`plugin_storage::ndjson_stream`), 내려쓰기 청크 기록에서 바뀌지 않은 매니페스트 행·청크 건너뛰기(`kv::put_value_tx`) — D 절. `run.mjs`에 치환 `{{hexvar:VAR}}`(캡처한 값의 hex — 캡처한 키를 `file-path`로 보낼 때).
- [4단계] **compat 시험 묶음을 Rust로 돌려 찾은 실제 결함 2개를 고침**(`body.rs`, 공통 표): ① `Content-Encoding: gzip/deflate` 요청 본문을 풀지 않았다 — SPA의 gzip 대화 저장이 400으로 실패했을 것. ② 선언 길이가 한도를 넘는 본문에 인증보다 먼저 413을 주지 않고 본문을 안 읽은 채 응답해 클라이언트가 ECONNRESET. `server.rs`에 `early_limit_layer` 한 줄. `node-shim.cjs`에 `RISUPOST_SHIM_STDIN_STOP`·`RISUPOST_SHIM_RM_RETRY`(시험 장치 쪽, 2절), `run-node-test.mjs` 보강(2절).
- [4단계, 감독 추가 지시] 정적 파일 zip 출처: `config.rs`에 `app_zip`/`AppZip`(+ env 4개), 새 모듈 `statics_zip.rs`, `statics.rs`(출처 추상화 `Src`, `with_zip`, `read_stream` 공개), `express::compression_choice`(압축 계층의 선택을 미리 계산 — 이미 압축된 바이트를 넘길 때), `server.rs` init 한 줄, `lib.rs`에 `pub mod statics_zip;`·`pub use config::AppZip`. `run.mjs --rust-app-zip`. 사용법은 0절. 1.4절의 `.so` 크기를 고침.
- [4단계 마지막 전체 실행, 릴리스, 11-22 12시 무렵] 대조 24개 파일 991/992(실패 1 = `31-db-archive-delta` 13단계: 비교 제외한 해시 값의 길이가 실행마다 달라 ETag 길이가 어긋난 시나리오 결함 → 그 단계 ETag 비교 제외, 다시 3회 25/25) + `00-static` zip 출처 38/38 · `cargo test` 84+5+2 통과(2 ignored) · 동기화 e2e 네 조합 각 37/37 · `run-node-test` 6개 파일 36/36 · compat 묶음 153 통과/6 건너뜀(Node와 같음). 남은 501: `/api/self-update`(포터블 실제 업데이트), `/api/tunnel/start`(켜진 경우). 404인 Node 경로 없음(주석 처리된 `/api/password` 제외).
- [안드로이드 담당 → statics_zip 소유자 요청] **(처리함, 4단계 후속: `ZipIndex::open`이 항목 수 불일치·빈 색인·index.html 없음·지역 머리 서명 불일치에 Err → `start`가 Err. 0절 zip 항목. 같은 때 zip ETag에 CRC-32를 섞음. 다시 돌림: `00-static` 폴더 38/38·zip 38/38, `cargo test` 88+5+2, `spa-flow` zip 출처 통과, 오프셋 1 어긋난 실행 파일은 "central directory has 0 of 464 entries"로 시작 실패)** APK 안 오프셋 구간으로 zip 출처 실증함(API 30 x86_64 에뮬레이터: 정적 파일 7개 × gzip/identity/br 21건 sha256 일치, Range 3건, 304). 다만 **오프셋이 틀려도 `ZipIndex::open`이 "0 files"로 성공해** 서버가 뜨고 `GET /`만 500이다(오프셋+1로 시험). 껍데기는 `GET /` 확인 후 풀기로 후퇴하므로 지금은 문제없지만, 색인이 비었거나 `index.html`이 없으면(또는 첫 지역 머리 서명이 `PK\3\4`가 아니면) `open`이 Err를 내 주면 `start` 단계에서 바로 알 수 있다.
- [0.6.0 껍데기 안정성 담당] 넣은 줄: `app_shell.rs`에 `set_screen_visible(bool)`·`screen_visible()`(전역 AtomicBool, 기본 true — 부르지 않는 껍데기(Windows)는 늘 보이는 것으로), `maintenance.rs` `scheduled_check` 첫머리에 "화면이 숨겨져 있으면 건너뜀" 3줄(예약 백업 자가 점검은 모든 에셋을 하나씩 통째로 읽고 콜드 스토리지 항목을 **한꺼번에** 메모리에 올리고 DB 전체를 디코드한다 — 폰 백그라운드에서 메모리 급증 → 시스템 메모리 정리를 부를 수 있음. 화면이 돌아오면 다음 10분 점검에서 돈다). `crates/android`에 JNI `NativeServer.trimMemory(level)`(bionic `mallopt(M_PURGE_ALL/M_PURGE)`를 dlsym으로)·`setScreenVisible(visible)`. 공용 API 변경 없음.
- [0.6.0 껍데기 안정성 담당 → 서버 소유자 요청] (1) 메모리 압박 때 부를 공개 함수 `risupost_server::release_memory()`(디코드 캐시·에셋 매니페스트 캐시·정적 파일 색인 등 다시 만들 수 있는 것을 비움)를 달라 — `crates/android` `trim_memory`에 자리를 만들어 두었다. (2) 백업 자가 점검의 `cold_storage_entries`를 한꺼번에 `Src::Buf`로 읽지 말고 하나씩 읽게(최대 상주 메모리).
  - **[처리됨, 0.6.0 메모리 담당]** (1) `release_memory()` 추가(0절 "메모리 압박 API"), `trim_memory`가 부름. 동기화 캐시는 `memory::add_releaser` 훅으로 동기화 담당이 연결함(확인). 합성 데이터에서 캐시를 채운 뒤 호출: 전용 메모리 119 → 44 MB, WS 373 → 302 MB(남은 WS 대부분은 주 연결 mmap 파일 페이지 — 공유·회수 가능), 다시 같은 요청 → 응답 동일. (2) 자가 점검: 콜드 스토리지 항목을 하나씩 디코드해 길이만 남김(`backup::{cold_storage_keys, cold_storage_entry}`), kv 행은 전용 읽기 전용 연결(mmap 없음, 2 MB 캐시)로 256 KiB씩 읽어 길이만(`kv::LengthReader`), 파일도 조각 읽기(`kv::file_len_read`), 내보낼 DB는 먼저 검사해 길이·캐릭터 수·참조 목록만 들고 걷기(Node처럼 "존재·길이" 검사 — 해시 없음 — 라 결과 같음). 내보내기 경로가 플러그인 행·보관 캐릭터를 넣으려고 이미 디코드한 값은 다시 인코딩한 바이트를 또 디코드하지 않고 그 값을 쓴다(`backup::full_export_db_parts`). 측정(에셋 6,000×16 KB + 120 MB×4, 콜드 30×6 MB, 인레이 120 MB×2, DB 12 MB): 최대 WS 687 → 76–89 MB, 최대 전용 506 → 65 MB, 끝난 뒤 WS 255 → 28 MB, 결과 JSON 동일, `63-maintenance` 51/51.
- [0.7.0 앱 안 업데이트 담당] 넣은 줄: `app_shell.rs` `ShellHooks`에 기본 구현 있는 `update_status()`·`update_check(force)`·`update_install()`(→ `Option<serde_json::Value>`, 기본 None = 지원 안 함) + 경로 `GET /api/app/update`, `POST /api/app/update/check`(`{force}`), `POST /api/app/update/install` — 페이지 세션(JWT) + 루프백 + `x-risupost-shell` 토큰이 모두 맞아야 훅을 부르고, 훅이 None이면 404 `{supported:false}`. RisuPost 전용(Node 판·대조 시나리오에 없음; 독립 실행 파일·Android는 훅이 없어 404). 업데이트 주소·서명·사용자 확인은 전부 껍데기(src-tauri/src/updater.rs)가 쥐고 서버는 전달만 한다. `server.rs` `waits_outside`에 `/api/app/update/check`·`/api/app/update/install`(네트워크·대화상자를 기다림). 시험: `tests/g5_app_shell.rs` `update_routes_need_the_shell_token`.
- [0.8.0 W3 서버 내부 최적화] 바꾼 곳: `search.rs`(`lower_into`·`lowercase_is_identity`), `jsjson.rs`(`stringify_utf16_len` 추가 — 공개 API는 추가만), `routes/stats.rs`(`json_len`이 그것을 씀), `kv.rs`(`cdc_split`이 큰 값에서 `cdc_split_parallel`을 부름, 직렬판은 `cdc_split_serial`로 공개; `chunk_hashes`; `get_value` 청크 값 한 번 할당). 디스크 형식·청크 경계·해시·HTTP 응답은 그대로. 변경 전후 같은 결과: `cargo test --workspace` 전 93+5+3+1+1 → 뒤 97(새 시험 4)+5+3+1+1, 실패 0 · 대조 25개 파일 전후 모두 1050/1052(실패 2개는 전과 같은 `50-backup` 47·52단계) · `sync-e2e.mjs` rust-rust·node-rust·rust-node 전후 각 50/50 · `--no-default-features`(images 끔) `cargo test -p risupost-server` 96+5+3+1 통과. 측정은 10절 "0.8.0 W3".
