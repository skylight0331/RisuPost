<h1 align="center">
  <img src="assets/readme/risupost.svg" width="100%" alt="RisuPost" />
</h1>

<p align="center">
  <strong>AI chat and roleplay on PC and phone</strong><br />
  Save on each device. Sync when connected.
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/skylight0331/RisuPost?label=RisuPost&amp;color=c92c52&amp;labelColor=231e20" /></a>
  <a href="https://github.com/skylight0331/RisuPost/releases"><img alt="Total downloads" src="https://img.shields.io/github/downloads/skylight0331/RisuPost/total?label=downloads&amp;color=83415a&amp;labelColor=231e20" /></a>
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-514548?labelColor=231e20" /></a>
</p>

<p align="center">
  <b><a href="https://github.com/skylight0331/RisuPost/releases/latest">Download</a></b> ·
  <a href="https://github.com/skylight0331/RisuPost/releases/tag/v1.0.0">1.0.0 notes</a> ·
  <a href="docs/en/post-tools.md">Guide</a> ·
  <a href="https://github.com/skylight0331/RisuPost/issues">Issues</a><br />
  <a href="README.md">한국어</a> · <strong>English</strong>
</p>

You can close your laptop and keep reading on your phone. Each installation includes a Rust server and keeps its own data. Connect your own models to generate replies and illustrations. Remote providers receive the content you send and may charge for requests.

[Install](#install-and-start-a-chat) · [Sync](#switch-devices) · [Long chats](#long-chats-and-large-characters) · [Backups](#backups-and-updates) · [Build](#building-from-source)

## A conversation in 1.0

> “Meet me outside before sunrise. It is a long climb. All 120 steps!”

Yesterday you made plans with Haram, the lighthouse keeper, on your PC. Today you open the same chat on your phone. Here are three things you can do from the chat menu.

<p align="center">
  <img src="assets/readme/assistant-en.png" width="32%" alt="Assistant proposing to show 20 messages instead of 40" />
  <img src="assets/readme/memory-en.png" width="32%" alt="PostMemory note about meeting at dawn with links to messages 6, 7 and 8" />
  <img src="assets/readme/storyboard-en.png" width="32%" alt="Storyboard with two scenes, a lighthouse and two cups of tea" />
  <br /><sub>Tap an image to enlarge. Screens from the release build with a sample chat and a scripted Echo response.</sub>
</p>

- **[AI assistant](docs/en/post-tools.md)** · Ask “Can I open chats with just the last 20 messages?” Compare the proposal with the current value and apply the changes you want. You can undo them while the panel stays open. **Search app** looks up settings and [CBS syntax](docs/en/bot-writing.md) locally.
- **[PostMemory](docs/en/post-tools.md#postmemory)** · Link the plan to messages 6–8. Ask “What do I bring at dawn?” in **Try recall** to see the note and matching lines. You promised hot tea. Haram is bringing a telescope. If a linked message changes, recall pauses for that note. Add keywords to important clues, as local recall [can miss paraphrases](docs/ko/long-memory.md#같은-단서와-다른-표현으로-물었을-때).
- **[Illustrate](docs/en/post-tools.md#illustrations)** · Add the lighthouse at dawn and the two cups of tea to a storyboard. Set a consistent look, review the prompts, then generate up to six images in order. Show them below the original messages or keep them in the gallery.

## Install and start a chat

Open **Assets** in the [latest release](https://github.com/skylight0331/RisuPost/releases/latest). Pick one file by its ending. The version number changes with each release.

| Device | Download |
| --- | --- |
| Windows x64 | `windows_x64-setup.exe` |
| Android 7.0+, 64-bit ARM phones | `android_arm64.apk` |
| Android x86_64 emulator | `android_x86_64-emulator.apk` |
| iPhone or iPad, iOS 18+ | [Experimental unsigned IPA](ios/README.md). Requires personal signing. Tested in the simulator. |

> [!WARNING]
> Keep a separate backup of the original data when moving from another app. **Group chats are unsupported** and are removed from the imported data.

1. **Start fresh, import from another device, or restore a local `.bin` backup** from RisuAI or PocketRisu. Encrypted backups exported by risuai.xyz cannot be opened directly. If your data is saved to your RisuAI account, use the account import option in the migration settings.
2. **Connect a model.** Open **Settings → Model Preset**, choose a provider and model, and enter the required credentials. Once a chat is open, choose its main model under **Chat panel → This chat → Model binding**. You can use a separate auxiliary model for tasks like scene descriptions. Existing setups can keep using the legacy **Chat Bot** mode.
3. **Create a character or drop in a card** in PNG or `.charx` format. You can also drop in `.risum` modules and `.risup` presets. Windows can open associated files with a double-click.
4. **Send a message.** You can visit another chat or the home screen during generation. The floating card shows progress and a word count. Move it, collapse it, or use it to stop generation.

New installations start with the **New UI**. Each device remembers your choice.

<details>
<summary>See the home and chat screens on PC and phone</summary>

<p align="center">
  <img src="assets/readme/pc-home.png" alt="Desktop home" width="49%" />
  <img src="assets/readme/pc-chat.png" alt="A chat with the floating generation card" width="49%" />
</p>
<p align="center">
  <img src="assets/readme/phone-home.png" alt="Phone home" width="34%" />
  <img src="assets/readme/phone-chat.png" alt="Phone chat" width="34%" />
</p>

These New UI examples are in Korean. To switch to the classic layout, turn off **Settings → Display → Use New RisuPost UI**.

</details>

## Switch devices

| What you want | How to do it |
| --- | --- |
| Keep a copy on each device | Use [Device sync](docs/en/post-tools.md#switching-devices) over trusted Wi-Fi or a private network such as Tailscale. |
| Use a PC without installing the app | Start **Phone server** on the phone and open its address in Chrome on a trusted PC. Both screens use the phone’s data. [Setup in Korean](docs/ko/phone-server.md) |
| Move a chat when the two devices cannot be online together | Use [Transfer by file](docs/en/post-tools.md#transfer-by-file). Import the encrypted `.risuchat` as a new chat on the same character. |

**Pair once.** Back up each device first. Under **Settings → Device sync** on the PC, allow other devices to sync with it and set a password. On your phone, select **Add a device**, then search the network or enter the address and port. Review which data the first sync will keep.

**Move a conversation.** Finish edits and generation, then choose **Hand off to another device**. Once the first screen has saved and gone to rest, open the conversation from the other home screen. Drafts stay local by default. With [Hand off with draft](docs/en/post-tools.md#sharing-an-unsent-draft) a directly paired device has ten minutes to preview and append the text. Attachments stay behind.

**Away from home.** Add a private network address to the same device and select **Check routes**. Sync requires a reachable, running peer. A sleeping PC or a suspended mobile app catches up after reconnecting. For a file transfer, send the key separately. Use sync or a backup for artwork and attachments.

## Long chats and large characters

Jump to a search result and read in either direction. Export a long chat as a ZIP of PNGs. If a chat feels slow, open **AI assistant → Performance** to inspect the size of active modules and plugins, then adjust the initial message count and how often streaming text updates.

| Task on one PC | 0.11.1 | 1.0 candidate |
| --- | ---: | ---: |
| Parse 5,000 messages | 33.0 ms | 7.8 ms |
| Confirm a save after a username change | 98.1 ms | 4.6 ms |
| Sync one changed chat in an already synced 200,000-message library | 1,678 ms | 237 ms |

These tests used synthetic data. Eight plugins still took about 1.24 seconds to initialize. Real devices, plugins, networks and providers vary. The [benchmark report in Korean](docs/ko/performance-1.0.0.md) includes a combined run with 10,000 messages, 60 modules and eight plugins on the 1.0.0 release source.

<details>
<summary>Character creation, customization and storage</summary>

- **Write a world.** Combine personas, lorebooks, alternate greetings, prompt and model presets, and [CBS expressions](docs/en/bot-writing.md).
- **Follow a story.** Keep per-chat notes and bookmarks, branch a conversation, and review the history of a memory.
- **Customize the experience.** Configure modules, regex scripts, triggers, plugins, translation, text-to-speech, inlay images and themes. Only install extensions you trust.
- **Manage storage.** [Deactivate characters](docs/en/deactivate-characters.md) you rarely use, or check [plugin storage](docs/en/plugin-storage.md), backups, request logs and disk usage in **Settings → System**.

</details>

## Backups and updates

> [!IMPORTANT]
> Make a separate backup under **Settings → System → Backup** on each device before updating or pairing. On Windows, selecting **Delete the application data** during uninstall removes local chats. On Android, uninstalling the app or clearing its storage erases local data. Install updates over your existing copy.

On **Windows and Android 0.7.0 or later**, use the home screen update notice or **Settings → App → Check now**. On older versions, download the new installer. On iOS, sign the new IPA with the same account and tool.

<details>
<summary>Installation warnings, signatures and recovery</summary>

- This is an independently maintained build. The Windows installer has no code signing certificate, so SmartScreen may warn you. The in-app updater verifies a separate update signature.
- Android may ask for permission to install an APK from this source. Updates check the file hash and the installed app’s signing identity. If the startup screen stalls, check for Android System WebView and Chrome updates.
- For manual downloads, compare the file with `SHA256SUMS.txt` in the release. The app uses the `.sig` and update JSON files.
- Sync prefers the more recent change. When a chat conflicts, it also keeps a copy. Review both versions and the option to undo the last sync before deleting anything.
- Report problems to [RisuPost Issues](https://github.com/skylight0331/RisuPost/issues). Include your device, app version and steps to reproduce. Remove keys, passwords and private chat text from logs or screenshots.

</details>

## Building from source

<details>
<summary>Build the front end, Windows app and Android APK</summary>

You need Node.js 22.12 or later, pnpm 10 and Rust (stable). The Windows app also needs the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/); the Android app needs the Android SDK and NDK, a JDK, `cargo-ndk` and the Rust Android targets (`rustup target add aarch64-linux-android x86_64-linux-android`).

**Front end**

```sh
pnpm install
pnpm build            # dist/
```

**Windows app**

```sh
node src-tauri/scripts/prepare-bundle.mjs     # packs dist/ for the app
cd src-tauri
pnpm dlx @tauri-apps/cli@2 build --config tauri.bundle.conf.json
```

`tauri.bundle.conf.json` also produces the signed files for in-app updates, so it needs your own signing key in the `TAURI_SIGNING_PRIVATE_KEY` environment variable. The installer lands in `src-tauri/target/release/bundle/nsis/`.

**Android app**

```sh
python android/scripts/stage.py     # builds the Rust server (.so) and stages dist/ for the APK
cd android
./gradlew assembleDebug             # app/build/outputs/apk/debug/
```

An APK you build yourself is signed differently from the released ones, so it will not install over a released copy on the same phone.

Public APKs use the non-debuggable `assembleRelease` variant. Maintainers with the original publishing keystore can run `./gradlew assembleRelease -Prisupost.signUpgrade=true` and pass the previous public APK to `scripts/release/prepare-release.mjs` with `--previous-apk` to verify upgrade compatibility. Keep signing keys outside the repository.

See the [iOS notes](ios/README.md) for builds, signing and simulator tests.

</details>

## Upstream projects and license

RisuPost is an **unofficial fork** of [PocketRisu](https://github.com/PocketRisu/PocketRisu) v1.17.0, itself a fork of [RisuAI](https://github.com/kwaroran/Risuai). Thanks to the contributors to both projects. RisuPost is independent and has no affiliation with or endorsement from either project.

RisuPost follows the upstream [GPL-3.0 license](LICENSE). Third-party plugins are distributed separately. The [original PocketRisu README](docs/upstream/README.pocketrisu.md), translations in `i18n/` and some older guides may describe different menus or behavior.
