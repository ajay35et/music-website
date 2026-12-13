# KZCORD

A private, ad-free music streaming web app powered by YouTube Music (`youtubei.js`) with a dark red and black **Redwave** interface. Designed for small private groups (~10 users), with zero paid APIs, zero ads, and no frontend build step.

## Features

- **Home & Mood Picks**: Greeting, genre/mood chips (*Bollywood hits*, *Punjabi*, *Lo-fi*, *Hip-hop*, *Romantic*, *Workout*, *Devotional*, *English pop*), and local **Recently played** history.
- **Search & Live Suggestions**: Debounced search suggestions plus categorized results for **Songs**, **Albums**, **Artists**, and **Playlists**.
- **Range-Proxied Audio Streaming**: Server-side proxy (`GET /api/stream/:videoId`) with 30-minute in-memory URL caching, client fallback (`IOS` -> `ANDROID` -> `TV` -> `WEB` -> optional `yt-dlp`), and HTTP `Range` support for instant seeking.
- **Playlists & Likes**: Save **Liked Songs** and create, rename, or delete custom playlists locally in `localStorage`.
- **Queue, Shortcuts & Lock-Screen Controls**: Slide-in queue drawer, shuffle, repeat (`off` / `all` / `one`), Media Session API controls, and keyboard shortcuts (`Space`, `Shift+ArrowRight`, `Shift+ArrowLeft`, `M`).
- **Mobile Ready**: Compact mini-player, full-screen expanded player, and bottom navigation under `768px`.

---

## Local Setup

Requires **Node.js 18+** (tested on Node 18, 20, and 22).

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.

### Optional: Install `yt-dlp` as a fallback

If `youtubei.js` fails to resolve a track on certain videos, KZCORD automatically checks whether `yt-dlp` is available on your system `PATH` and uses `yt-dlp -f bestaudio -g <videoId>` as a last fallback.

---

## Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | Port the Express server listens on (`0.0.0.0`). |
| `APP_PASSWORD` | *(empty)* | Optional shared password for private access. When set, visitors must enter it once (saved in `localStorage`). |

Example:

```bash
PORT=3000 APP_PASSWORD=our-group-secret npm start
```

---

## Deployment

### 1. Render (Free Web Service)

1. Push this project to a GitHub repository.
2. In the Render dashboard, click **New +** -> **Web Service** and connect the repository.
3. Configure:
   - **Runtime**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
   - **Instance Type**: `Free`
4. Under **Environment**, add `APP_PASSWORD` with a strong shared password for your group (Render sets `PORT` automatically).
5. Deploy. Note that Render's shared datacenter IPs may occasionally be blocked by YouTube for streaming; see [Troubleshooting](#troubleshooting-stream-fails) below.

### 2. Oracle Cloud Free VM (Always Free Tier)

1. Create an **Ubuntu** Always Free VM (AMD or ARM Ampere) and open ingress port `3000` (or `80`/`443` if placing Caddy/Nginx in front) in the VCN Security List and `ufw`.
2. Install Node.js 20+:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs git
   ```
3. Clone your repo, install dependencies, and run with a process manager (or `systemd`):
   ```bash
   npm install --omit=dev
   PORT=3000 APP_PASSWORD="your-password" node server.js
   ```
   To keep it running across reboots with `systemd`, create `/etc/systemd/system/kzcord.service`:
   ```ini
   [Unit]
   Description=KZCORD Music Server
   After=network.target

   [Service]
   WorkingDirectory=/home/ubuntu/kzcord
   Environment=PORT=3000
   Environment=APP_PASSWORD=your-password
   ExecStart=/usr/bin/node server.js
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```
   Then run:
   ```bash
   sudo systemctl enable --now kzcord
   ```

### 3. Home PC with Cloudflare Tunnel (Best for Reliability)

Running KZCORD on a home PC or Raspberry Pi uses your **residential IP**, which avoids YouTube datacenter IP blocks completely and requires no router port forwarding.

1. Start KZCORD locally:
   ```bash
   npm install
   PORT=3000 APP_PASSWORD="your-password" npm start
   ```
2. Install `cloudflared` ([Cloudflare Tunnel downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)).
3. Start a quick temporary tunnel (no account required):
   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```
   Or create a named persistent tunnel linked to your Cloudflare domain so your friends always have the same URL.
4. Share the `https://...` tunnel URL and `APP_PASSWORD` with your group.

---

## Troubleshooting: Stream Fails

If tracks show a **"Could not play..."** toast or `/api/stream/:videoId` returns HTTP `502`:

1. **Datacenter IP blocking (most common)**:
   YouTube aggressively blocks audio stream extraction from cloud/datacenter IP ranges (Render, AWS, GCP, Oracle Cloud, Azure). Search and browsing may still work while `/api/stream/:videoId` fails with `"Streaming data not available"`.
   - **Fix**: Host on a home PC/Pi with **Cloudflare Tunnel**, or install `yt-dlp` on the host machine.
2. **Update `youtubei.js`**:
   YouTube rotates player signatures and client parameters frequently. Update `youtubei.js` to the latest version and restart:
   ```bash
   npm install youtubei.js@latest
   npm start
   ```
3. **Install or update `yt-dlp`**:
   If `yt-dlp` is installed on the host, KZCORD automatically uses it as a fallback if all InnerTube clients (`IOS`, `ANDROID`, `TV`, `WEB`) fail:
   ```bash
   yt-dlp -U
   ```
4. **Rate limiting (`429`)**:
   Each IP is limited to `120` API requests per minute. Wait a minute and retry if you see a rate-limit error.
