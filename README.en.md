<h1 align="center">
  <img src="assets/readme/risupost.svg" width="100%" alt="RisuPost" />
</h1>

<p align="center">
  <strong>AI chat and roleplay on PC and phone</strong><br />
  Connect a model once. Pick up the same conversation on another screen.
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/skylight0331/RisuPost?label=RisuPost&amp;color=c92c52&amp;labelColor=231e20" /></a>
  <a href="https://github.com/skylight0331/RisuPost/releases"><img alt="Total downloads" src="https://img.shields.io/github/downloads/skylight0331/RisuPost/total?label=downloads&amp;color=83415a&amp;labelColor=231e20" /></a>
  <a href="LICENSE"><img alt="GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-514548?labelColor=231e20" /></a>
</p>

<p align="center">
  <b><a href="https://skylight0331.github.io/RisuPost/app/">Open in browser</a></b> ·
  <b><a href="https://github.com/skylight0331/RisuPost/releases/latest">Download</a></b> ·
  <a href="https://github.com/skylight0331/RisuPost/releases/tag/v1.2.0">1.2.0 notes</a> ·
  <a href="docs/en/post-tools.md">Guide</a> ·
  <a href="https://github.com/skylight0331/RisuPost/issues">Issues</a><br />
  <a href="README.md">한국어</a> · <strong>English</strong>
</p>

**Open a character card, connect a model and start chatting.** Find settings with the assistant, keep important details in PostMemory, and turn a favorite scene into an illustration.

Installed apps store your library on their built-in server. The browser edition saves it in your browser on this device. You choose the models for replies and images. External providers process what you send them and may charge for requests.

[Install](#install-and-start-a-chat) · [Sync](#switch-devices) · [Long chats](#long-chats-and-large-characters) · [Backups](#backups-and-updates) · [Build](#building-from-source)

## Continue your story in 1.2.0

- **Decide what still applies.** Choose [PostMemory](docs/en/post-tools.md#postmemory) → **Use Balanced**. Review older promises and mark them as historical, open or closed. Other sentences in the same reply stay searchable.
- **Check the source before saving.** Compare reworded suggestions with the original dialogue. Turning off long-term memory stops new suggestions and keeps your existing notes and review queue.
- **Open your phone in the desktop app.** Enter the [phone server](docs/en/web.md) address and choose **Open in app**. The dedicated window on Windows or Linux saves changes directly on the phone.

## Everyday features

- **Take your chat with you.** Start the phone server and open its address in the desktop app or a browser. A green indicator shows which screen is active. A warning helps you avoid editing an inactive copy.
- **Reply from anywhere in the conversation.** The composer stays at the bottom as you scroll. The mobile app can show progress and play a completion sound in the background, subject to notification permissions and OS limits.
- **Find settings as you go.** Open the [assistant](docs/en/post-tools.md) from Home, a chat or settings. Search locally for free, or review model suggestions before applying them. Find the Prompt shortcut between Home and Persona.
- **Give recurring characters a consistent look.** Save cast and outfits, choose lighting and framing, and use reference images on supported providers. Compare up to four variants or queue up to six scenes in the [illustration workspace](docs/en/post-tools.md#cast-looks-and-references).
- **Choose your screen.** Install the Mac or Linux desktop app or run [RisuPost Web](docs/en/web.md) on Windows or Linux. On iPhone you can use Safari without signing an IPA.

<details>
<summary>See the assistant, PostMemory and illustrations</summary>

<p align="center">
  <img src="assets/readme/assistant-en.png" width="32%" alt="Assistant proposing to show 20 messages instead of 40" />
  <img src="assets/readme/memory-en.png" width="32%" alt="PostMemory note about meeting at dawn with links to messages 6, 7 and 8" />
  <img src="assets/readme/storyboard-en.png" width="32%" alt="Storyboard with two scenes, a lighthouse and two cups of tea" />
  <br /><sub>Tap to enlarge. Screens from 1.0 with a sample conversation and a scripted Echo response.</sub>
</p>

- **[AI assistant](docs/en/post-tools.md)** searches settings and [CBS syntax](docs/en/bot-writing.md) locally. Choose the data a model can see. Review suggested changes and undo them before closing the panel.
- **[PostMemory](docs/en/post-tools.md#postmemory)** links facts to the messages behind them. Pin details and preview recall before sending a reply. If a linked source changes, the memory is held for review.
- **[Illustrations](docs/en/post-tools.md#illustrations)** start from a prompt or a conversation excerpt. Attach an image below a message while keeping the original text intact.

</details>

## Install and start a chat

**Just an iPhone?** [Open the web app](https://skylight0331.github.io/RisuPost/app/) in Safari, tap **Share → Add to Home Screen** and launch the new icon. No PC or signing required. Once you see **Ready to open offline**, you can reopen saved chats without a connection. See [model access and encrypted backups](docs/en/web.md). This browser edition launched separately after 1.1.0.

Open **Assets** in the [latest release](https://github.com/skylight0331/RisuPost/releases/latest). Pick one file by its ending. The version number changes with each release.

| Device | Download |
| --- | --- |
| Windows x64 | `windows_x64-setup.exe` |
| Mac, macOS 15 or later | `macos_universal.dmg` for both Apple silicon and Intel |
| Android 7.0+, 64-bit ARM phones with up-to-date System WebView | `android_arm64.apk` |
| Android x86_64 emulator | `android_x86_64-emulator.apk` |
| iPhone or iPad, iOS 18+ | [Experimental unsigned IPA](ios/README.md). Requires personal signing. Tested in the simulator. |
| Linux x86_64 | `linux_amd64.deb` for installation, or `linux_x86_64.AppImage` |
| Personal web server | [Windows `web_windows_x64.zip` or Linux `web_linux_x64.tar.gz`](docs/en/web.md) |

**On Mac**, open the DMG, drag **RisuPost** to **Applications**, eject the disk image and open RisuPost from Applications. You do not need AltStore or periodic re-signing.

The Mac app uses an ad hoc signature. It has no Developer ID signature or Apple notarization. If macOS cannot verify the developer at first launch, check the file against `SHA256SUMS.txt` in the official release. Only if you trust the source and file, choose **System Settings → Privacy & Security → Open Anyway**. [Apple’s guide to opening apps safely](https://support.apple.com/en-us/102445)

> [!WARNING]
> Keep a separate backup of the original data when moving from another app. **Group chats are unsupported** and are removed from the imported data.

1. **Start fresh, import from another device, or restore a local `.bin` backup** from RisuAI or PocketRisu. Encrypted backups exported by risuai.xyz cannot be opened directly. If your data is saved to your RisuAI account, use the account import option in the migration settings.
2. **Connect a model.** Open **Settings → Model Preset**, choose a provider and model, and enter the required credentials. Once a chat is open, choose its main model under **Chat panel → This chat → Model binding**. You can use a separate auxiliary model for tasks like scene descriptions. Existing setups can keep using the legacy **Chat Bot** mode.
3. **Create a character or drop in a card** in PNG or `.charx` format. You can also drop in `.risum` modules and `.risup` presets. Windows can open associated files with a double-click.
4. **Send a message.** You can visit another chat or the home screen during generation. The floating card shows progress and a word count. Move it, collapse it, or use it to stop generation.

New installations start with the **New UI**. Each device remembers your choice. On Linux, run `sudo apt install ./RisuPost_1.2.0_linux_amd64.deb` in your downloads folder or allow the AppImage to run as a program in its file properties.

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
| Use one library on your phone (default) | Start **Phone server** and choose **Open in app** or **Open in browser** on a trusted PC. Both screens use the phone’s data. [Setup](docs/en/post-tools.md#switching-devices) |
| Keep a copy on each device | Use [Two-device sync](docs/en/post-tools.md#switching-devices) over trusted Wi-Fi or a private network such as Tailscale. |
| Read your desktop library on an iPhone | [Share your desktop library or run a personal web server](docs/en/web.md), open it in Safari and add it to the Home Screen. |
| Move a chat when the two devices cannot be online together | Use [Transfer by file](docs/en/post-tools.md#transfer-by-file). Import the encrypted `.risuchat` as a new chat on the same character. |

**One library.** On the phone, open **Settings → Device sync → Phone server**, choose an address and start the server. Open its HTTPS address on your computer, check the certificate fingerprint and enter the password. Edit on the active screen. Changes on an inactive screen may be lost.

<details>
<summary>Keep separate copies and sync devices</summary>

**Pair once.** Back up each device first. Under **Settings → Device sync → Two-device sync** on the PC, allow other devices to sync with it and set a password. On your phone, select **Add a device**, then search the network or enter the address and port. Review which data the first sync will keep.

**Move a conversation.** Finish edits and generation, then choose **Hand off to another device**. Once the first screen has saved and gone to rest, open the conversation from the other home screen. Drafts stay local by default. With [Hand off with draft](docs/en/post-tools.md#sharing-an-unsent-draft) a directly paired device has ten minutes to preview and append the text. Attachments stay behind.

**Away from home.** Add a private network address to the same device and select **Check routes**. Sync requires a reachable, running peer. A sleeping PC or a suspended mobile app catches up after reconnecting. For a file transfer, send the key separately. Use sync or a backup for artwork and attachments.

</details>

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

On **Mac**, quit RisuPost and replace the app in Applications with the one from the new DMG. Your library is stored separately in `~/Library/Application Support/app.risupost.desktop/` by default.

On **Windows and Android 0.7.0 or later**, use the home screen update notice or **Settings → App → Check now**. On older versions, download the new installer. On iOS, sign the new IPA with the same account and tool. For Linux and the personal web server, back up your library and install the new package. In the browser edition, download a `.risuweb` backup under **Local storage & backup**, then choose **Save and update**.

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
<summary>Front end · Windows · macOS · Linux · web · Android · iOS</summary>

You need Node.js 22.12 or later, pnpm 10 and Rust (stable). The Windows app also needs the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/); the Android app needs the Android SDK and NDK, a JDK, `cargo-ndk` and the Rust Android targets (`rustup target add aarch64-linux-android x86_64-linux-android`).

**Front end**

```sh
pnpm install
pnpm build            # dist/
pnpm build:web        # dist-web/ · static browser app at /RisuPost/app/
```

**Windows app**

```sh
node src-tauri/scripts/prepare-bundle.mjs     # packs dist/ for the app
cd src-tauri
pnpm dlx @tauri-apps/cli@2 build --config tauri.bundle.conf.json
```

`tauri.bundle.conf.json` also produces the signed files for in-app updates, so it needs your own signing key in the `TAURI_SIGNING_PRIVATE_KEY` environment variable. The installer lands in `src-tauri/target/release/bundle/nsis/`.

**Mac app and universal DMG**

On a Mac with the Xcode Command Line Tools, build the front end and run these commands from the repository root.

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
node src-tauri/scripts/prepare-bundle.mjs
pnpm dlx @tauri-apps/cli@2.13.1 build --ci --target universal-apple-darwin --bundles app,dmg -- --locked
```

The DMG is in `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`. The [macOS workflow](.github/workflows/macos.yml) installs and launches the same image on Apple silicon and Intel. Once both checks pass, extract the `RisuPost-macos-universal` artifact and pass its directory to `prepare-release.mjs` with `--macos`.

**Linux desktop and personal web server**

Install the [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/) and run these commands from the repository root. See the [Linux build and launch checks](.github/workflows/linux.yml).

```sh
node src-tauri/scripts/prepare-bundle.mjs
pnpm dlx @tauri-apps/cli@2.13.1 build --ci --bundles deb,appimage -- --locked
cargo build --locked --release --manifest-path server/rust/Cargo.toml -p risupost-server-bin --features personal-web --bin risupost-web
python3 scripts/release/package_web.py --exe server/rust/target/release/risupost-web --out release/web
```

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
