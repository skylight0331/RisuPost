<p align="center">
  <img src="assets/readme/logo.png" alt="RisuPost logo" width="112" />
</p>

<h1 align="center">RisuPost</h1>

<p align="center">
  <b>An AI chat and roleplay app you install on your PC and on your phone</b><br />
  Each device carries its own server inside the app, and devices on the same network keep their data in sync.
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/skylight0331/RisuPost?label=release&color=c92c52" /></a>
  <a href="https://github.com/skylight0331/RisuPost/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/skylight0331/RisuPost/total?label=downloads&color=555" /></a>
  <a href="LICENSE"><img alt="License: GPL-3.0" src="https://img.shields.io/badge/license-GPL--3.0-blue" /></a>
  <img alt="Platforms: Windows, Android" src="https://img.shields.io/badge/platform-Windows%20%7C%20Android-lightgrey" />
</p>

<p align="center">
  <a href="https://github.com/skylight0331/RisuPost/releases/latest"><img alt="Download the latest version" src="https://img.shields.io/badge/Download-Windows%20%C2%B7%20Android-c92c52?style=for-the-badge" /></a>
</p>

<p align="center">
  <a href="README.md">한국어</a> | <b>English</b>
</p>

---

RisuPost is an **unofficial fork** of [PocketRisu](https://github.com/PocketRisu/PocketRisu) v1.17.0, which is itself a fork of [RisuAI](https://github.com/kwaroran/Risuai). It is not affiliated with either project.

PocketRisu runs one server on a PC and other devices open it in a web browser. RisuPost instead **installs the app on each device**: every device keeps its own data and **syncs with the others**. Your phone keeps working while the PC is off.

<p align="center">
  <img src="assets/readme/pc-home.png" alt="PC: New UI home" width="49%" />
  <img src="assets/readme/pc-chat.png" alt="PC: a chat receiving a reply, with the generation card at the top" width="49%" />
</p>
<p align="center">
  <img src="assets/readme/phone-home.png" alt="Phone: home" width="30%" />
  &nbsp;&nbsp;
  <img src="assets/readme/phone-chat.png" alt="Phone: chat" width="30%" />
</p>
<p align="center"><sub>Screenshots show the New UI (in Korean). The bots and conversations are examples made for this page.</sub></p>

## What is different

| | |
|---|---|
| **A server in every app** | The server was rewritten in Rust and ships inside the app. There is no separate server to start and no Node.js to install. |
| **Device sync** | Pair your PC and phone over Wi-Fi or a private network. Hand off an open chat and wait for the latest saved changes before resuming. |
| **[PostMemory](docs/en/post-tools.md#postmemory)** | Keep source-linked notes, aliases and a history of changed facts. Rehearse a lookup locally and check the most recent recall. |
| **[Assistant](docs/en/post-tools.md)** | Search settings and guides, inspect startup and library size locally, or ask a configured model to propose changes for review. |
| **[Writing characters](docs/en/bot-writing.md)** | Look up CBS functions, aliases and usage in the Assistant. |
| **[Illustrations](docs/en/post-tools.md#illustrations)** | Create a single image or plan a storyboard using your configured image provider. Keep images in a gallery or attach them below messages. |
| **Long conversations** | Jump straight to a search result and page in either direction. Large captures are split into PNGs in a ZIP. |
| **Windows and Android apps** | Shipped as a Windows installer and Android APKs. |
| **In-app updates** | A new version shows up on the home screen and in notifications; one tap updates the app without reinstalling. (0.7.0 and later) |
| **New UI** | A redesigned home, character list and chat panel. Turn it on or off in Settings > Display; the default is the familiar Classic UI. |
| **Generation card** | While a reply comes in, a card at the top shows the words received so far and the state (waiting / thinking / writing). Drag it anywhere or fold it; each device remembers where you put it. |
| **Move around during a reply** | While a reply is being generated you can open settings, the home screen, another bot or another chat. Come back and it keeps streaming; you can stop it from the card on any screen. |
| **Drop files to import** | Drop character cards (.charx, card PNG, ...), modules (.risum) or presets (.risup) onto the window to import them. On Windows you can also open these files by double-clicking them. |

Features inherited from RisuAI and PocketRisu (many AI providers, lorebooks, regex scripts, plugins and so on) still work. On first start you can load a `.bin` backup from RisuAI or PocketRisu. (Encrypted backups exported from the risuai.xyz web version cannot be read.)

## Download and install

Open the [latest release](https://github.com/skylight0331/RisuPost/releases/latest) and pick one file under **Assets**.

| Device | File |
|---|---|
| Windows (64-bit) | `RisuPost_<version>_windows_x64-setup.exe` |
| Android phone (Android 7.0 or later) | `RisuPost_<version>_android_arm64.apk` |
| Android emulator (a virtual device on a PC) | `RisuPost_<version>_android_x86_64-emulator.apk` |

Real phones use the `arm64` file. The `x86_64-emulator` file is for emulators only.

The experimental iPhone and iPad IPA is unsigned and requires personal signing. See the [iOS notes](ios/README.md).

### Windows

1. Run `...windows_x64-setup.exe`.
2. If "Windows protected your PC" appears, click **More info → Run anyway**. The installer is a personal build without a code-signing certificate, which is why Windows warns.

### Android

1. Download `...android_arm64.apk` on the phone and open it.
2. When asked, allow the app you opened it from (browser or file manager) to install unknown apps.
3. Play Protect may warn about it, because it is a personal build.

## Updating

- **0.7.0 and later:** update inside the app. Tap "update available" on the home screen, or check now in Settings > App.
  - Windows: downloads, installs and restarts the app by itself.
  - Android: the first time, allow RisuPost to install apps from this source; the system may then ask you to confirm the install.
- **0.6.3 and earlier:** download the new file and install it **over the existing install**. Your data stays.

## Keep your data safe

> [!WARNING]
> - **Do not clear the app's data** when updating or reinstalling. Installing over the existing app keeps everything.
> - On **Windows**, the uninstaller has a **"Delete the application data"** checkbox. Ticking it erases all chats and characters.
> - On **Android**, uninstalling the app or clearing its data in system settings removes your data too. To update, install over the app instead of removing it.
> - Making a backup with the app's backup feature before updating is recommended.

## Device sync

Each device stores its data itself and works on its own. Registered devices merge their changes whenever they connect, so a device that was off catches up later.

1. On the device that should be the hub (for example your PC), open **Device Sync** and turn on **"Let other devices sync with this one"**. You set this device's password here.
2. On another device (for example your phone), choose **Add a device → Find devices on this network**, or type the address, and enter that password. A fresh install can also start with **"Bring from another device"** on its first screen.
3. The first time, choose how to combine the two devices' data (take the other device's data, keep both, and so on).

After that it merges automatically. If an item changed on both sides, the more recent change wins; for chats, the other side's version is kept as a "conflict copy". If you do not like a result, use "Restore to before the last sync".

<details>
<summary>Syncing away from home</summary>

Connect both devices to the same private network such as Tailscale. Add an alternate address to the existing pairing and check the route. Sync resumes when both servers can reach each other. If the PC is asleep or a mobile OS suspends the app, the latest edits will need to wait. For a previously synced bot you can also [transfer one chat and optional draft text by file](docs/en/post-tools.md#transfer-by-file). See [Switching devices](docs/en/post-tools.md#switching-devices).

</details>

Back up both devices before syncing them for the first time.

## Project status

- **Experimental.** Maintained by one person. Keep backups of anything you care about.
- **Personal builds.** The Windows installer has no code-signing certificate and the Android APKs do not come from a store, so you may see warnings while installing.
- In-app updates check the downloaded file before installing it (Windows: the update signature; Android: the file hash and that it is signed like the installed app).
- Please report problems in [Issues](https://github.com/skylight0331/RisuPost/issues). Do not send RisuPost problems to the upstream projects (PocketRisu, RisuAI).

## Building from source

<details>
<summary>Show</summary>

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

</details>

## Upstream projects and license

RisuPost is built on these projects. Thank you to everyone who made them.

- [**RisuAI**](https://github.com/kwaroran/Risuai) — the original app
- [**PocketRisu**](https://github.com/PocketRisu/PocketRisu) — a self-hosted refinement of RisuAI; RisuPost forked from its v1.17.0

RisuPost is an **unofficial fork** and is not affiliated with, supported or endorsed by either project.

- License: [GPL-3.0](LICENSE), the same as upstream
- Third-party plugins are not part of this repository.
- PocketRisu's original README is kept in [docs/upstream/README.pocketrisu.md](docs/upstream/README.pocketrisu.md). The translated READMEs in `i18n/` and the guides under `docs/` also come from PocketRisu and do not always match RisuPost.
