var e=`<p align="center">\r
  <strong>English</strong> | <a href="../ko/remote.md">한국어</a> | <a href="../de/remote.md">Deutsch</a> | <a href="../cn/remote.md">简体中文</a> | <a href="../es/remote.md">Español</a> | <a href="../vi/remote.md">Tiếng Việt</a> | <a href="../zh-Hant/remote.md">繁體中文</a>\r
</p>\r
\r
# Remote Access Guide\r
\r
There are two ways to access PocketRisu running on your PC from another device (smartphone, tablet, another PC).\r
\r
- [1. Quick Tunnel](#1-quick-tunnel) — Built into PocketRisu. No additional app required. URL changes on server restart.\r
- [2. Tailscale](#2-tailscale) — Based on a private network (VPN). Persistent URL.\r
\r
\r
## 1. Quick Tunnel\r
\r
A built-in feature of PocketRisu that issues a temporary remote access URL.\r
\r
1. On your PC, in PocketRisu: Settings > Remote Access > "Open Remote Access"\r
2. Scan the displayed QR code with your smartphone camera, or enter the URL directly in another device's browser.\r
\r
> The URL changes whenever the server restarts. For a persistent URL, use [Tailscale](#2-tailscale).\r
\r
\r
---\r
\r
## 2. Tailscale\r
\r
Builds a private network (VPN) accessible only from devices logged in with the same account. The URL persists across server restarts.\r
\r
### Step 1: Install Tailscale\r
\r
- PC: [tailscale.com](https://tailscale.com/)\r
- Smartphone: Search for "Tailscale" in App Store / Google Play\r
- Other PC: Same — [tailscale.com](https://tailscale.com/)\r
\r
### Step 2: Sign in with the same account\r
\r
Sign into the Tailscale app on the PC and on every device you'll access from, using the same account (Google, Microsoft, etc.).\r
\r
### Step 3: Enable HTTPS sharing on the PC\r
\r
In the terminal on the PC running PocketRisu, run once:\r
\r
\`\`\`bash\r
tailscale serve --bg http://localhost:6001\r
\`\`\`\r
\r
### Step 4: Access from another device\r
\r
Open in a browser using this URL format:\r
\r
\`\`\`\r
https://your-pc-name.tail-something.ts.net\r
\`\`\`\r
\r
Find the exact address from your PC's entry in the Tailscale app's device list. Bookmark it in the browser, and from then on you only need to start the server on the PC to access from any device.\r
\r
\r
---\r
\r
← [Back to README](../../README.md)\r
`;export{e as default};