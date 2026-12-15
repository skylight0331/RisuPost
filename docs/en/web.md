# RisuPost Web

**Run RisuPost on a device you own and open it in a browser.** Your host keeps the conversations, settings and API keys. The model and image providers you connect receive the inputs you send. They may charge for requests.

## Choose a host

| Where your library lives | How to connect |
| --- | --- |
| Android phone | Open **Settings → Device sync → Phone server** on the phone. Start the server and enter the displayed address in your PC browser. No web package needed. |
| Installed Windows or Linux app | Open **Settings → Device sync → Phone server → Host on this PC for iPhone or another browser**. |
| PC or home server with a browser | Use the standalone web package below. A trusted HTTPS address also gives iPhone users an option without IPA signing. |
| An offline copy on each device | Install both apps and choose **Two-device sync**. Remote model requests still need internet access. |

In-app hosting binds only to the private IPv4 address you choose, on port 6137. The QR code contains the address only. Match the SHA-256 certificate fingerprint to the one on the host before entering the separate password. If it differs or you cannot verify it, stop and use a trusted HTTPS address instead.

## Run the standalone package

1. Download the file ending in `web_windows_x64.zip` or `web_linux_x64.tar.gz` from the [official releases](https://github.com/skylight0331/RisuPost/releases/latest). Extract the outer archive. Leave `dist.zip` intact beside the launcher.
2. On Windows run `RisuPost-Web.exe`. On Linux run `./risupost-web` in the extracted directory. If no browser opens, visit the [local address](http://127.0.0.1:6138/) on that computer.
3. Set a unique password of at least 12 characters and keep it safe. There is no email reset. Start fresh or restore a backup, then connect your preferred model.
4. Keep the server running. Wait for saves to finish and use `Ctrl+C` in its terminal to shut down. **Settings → Device sync → Sign out** ends the current browser session.

A session lasts seven days. Anyone signed in can access the entire library, including API keys. Use only private devices and protect downloaded backups.

## On an iPhone

Open a trusted HTTPS address in Safari, tap **Share → Add to Home Screen**, turn on **Open as Web App** if shown and tap Add. The home-screen app may ask you to sign in again. [Apple’s iPhone guide](https://support.apple.com/guide/iphone/iphea86e5236/ios)

This avoids signing and refreshing an IPA. The host needs to stay online and reachable. Safari can suspend background work. The native progress alerts apply to the mobile apps. To run the host on the iPhone itself, use the iOS app and keep it open during access.

<details>
<summary>Use a private Tailscale network away from home</summary>

1. Set the password locally first. With a headless Linux host, run `ssh -N -L 6138:127.0.0.1:6138 user@server` on your PC and visit the local address on that PC.
2. Join your host and personal devices to [Tailscale](https://tailscale.com/docs/how-to/quickstart). Limit access to yourself. Avoid public port forwarding and Funnel.
3. Check `tailscale serve status` for existing routes. If this route is available, run `tailscale serve --bg http://127.0.0.1:6138` on the host. [Serve reference](https://tailscale.com/docs/reference/tailscale-cli/serve)
4. Stop RisuPost Web. Use the displayed HTTPS origin, without a path, as `RISUPOST_WEB_ORIGIN` and restart. Substitute your actual address below.

Windows PowerShell

```powershell
$env:RISUPOST_WEB_ORIGIN = 'https://my-host.my-network.ts.net'
.\RisuPost-Web.exe
```

Linux

```sh
RISUPOST_WEB_ORIGIN=https://my-host.my-network.ts.net ./risupost-web --no-open
```

5. Visit this HTTPS address on your device and sign in. If you see a 403, confirm the exact origin, the original Host header and local password setup. Both devices need to stay connected to your private network.

The web package binds to `127.0.0.1` only. `RISUPOST_WEB_ORIGIN` permits one HTTPS proxy origin. The private network and proxy handle access control and certificates. Do not include credentials or a path.

</details>

<details>
<summary>Storage, updates and launch options</summary>

- The default location is `%LOCALAPPDATA%\RisuPost-Web` on Windows, and `$XDG_DATA_HOME/risupost-web` or `~/.local/share/risupost-web` on Linux.
- Set `RISUPOST_WEB_DATA` to an absolute directory if needed. Keep it separate from native app data. Make backups of both libraries before transferring a backup.
- `RISUPOST_WEB_PORT` accepts ports 1024–65535. Use `--no-open` to skip opening a browser.
- Back up your data, shut down the server, extract the update into a new folder and start with the same data location.
- When using multiple screens, finish saving first, then choose **Set this device as active** on the next screen. Temporary edits on inactive screens are not merged automatically.

</details>
