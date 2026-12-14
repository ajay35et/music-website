# KZCORD — Private Cloud-Synced Music Streaming Web App

**KZCORD** is a lightweight, private, ad-free music streaming web application built with a split-stack architecture (Vercel static frontend, Render Node.js/Express backend, and Firebase Authentication + Firestore cloud sync).

---

## Architecture & Tech Stack

| Layer | Technology / Service | Role |
| :--- | :--- | :--- |
| **Frontend** | HTML5, CSS3, Vanilla ES Modules (`public/`) | UI shell, dual-engine audio player, local caching, and playlist manager |
| **Frontend Hosting** | **Vercel** | Serves the `public/` directory globally over HTTPS (`kzcode.vercel.app`) |
| **Backend API** | **Node.js + Express + `youtubei.js`** (`server.js`) | Metadata search, suggestions, album/playlist resolution, and range-forwarding audio proxy |
| **Backend Hosting** | **Render** | Hosts the Express API (`music-website-3qz9.onrender.com`) |
| **Auth & Cloud Sync** | **Firebase Auth & Cloud Firestore** | Google/Email login and real-time sync of Liked Songs and Custom Playlists |
| **Keep-Alive Monitor** | **UptimeRobot** | Pings `/api/health` every 5 minutes to prevent Render free-tier cold starts |

---

## Project File Structure

```text
music-website/
├── server.js                 # Express backend API, CORS rules, InnerTube search & /api/stream proxy
├── package.json              # Node.js dependencies (express, youtubei.js)
├── README.md                 # Setup documentation & legal notices
└── public/                   # Vercel Root Directory (Static Frontend)
    ├── index.html            # App shell, Render URL interceptor, profile menu & reboot banner
    ├── style.css             # Dark theme styling & responsive desktop/mobile layout
    ├── app.js                # Search, caching, dual-engine player (HTML5 + YT IFrame), playlists
    ├── firebase-sync.js      # Firebase Google/Email authentication & Firestore storage sync
    └── yt-audio.js           # Helper script for YouTube audio playback
```

---

## Complete Setup & Deployment Guide

### 1. Local Development Setup
1. Clone the repository and install dependencies:
   ```bash
   git clone https://github.com/ajay35et/music-website.git
   cd music-website
   npm install
   ```
2. Start the Node.js server locally:
   ```bash
   node server.js
   ```
3. Open `http://localhost:3000` in your browser.

---

### 2. Backend Deployment (Render)
1. Create a new **Web Service** on [Render](https://render.com) connected to your GitHub repository.
2. Configure the service:
   - **Environment:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
3. *(Optional)* Add an environment variable `APP_PASSWORD` if you want a shared server lock screen before accessing the app.
4. Ensure CORS is enabled in `server.js` so your Vercel frontend domain can communicate with Render's `/api/*` endpoints.

---

### 3. Frontend Deployment (Vercel)
1. Import the same GitHub repository into [Vercel](https://vercel.com).
2. Open **Project Settings → Build and Deployment**:
   - **Root Directory:** Set to `public`
   - **Framework Preset:** `Other`
   - **Build Command / Output Directory:** Leave overrides **OFF**.
3. Ensure `window.KZCORD_API_BASE` in `public/index.html` points to your live Render URL (`https://music-website-3qz9.onrender.com`).
4. Deploy the project to obtain your live frontend URL (e.g., `https://kzcode.vercel.app`).

---

### 4. Firebase Authentication & Cloud Firestore Setup
1. Go to the [Firebase Console](https://console.firebase.google.com) and open project **`music-site-8cd51`**.
2. **Enable Sign-In Providers:**
   - Navigate to **Authentication → Sign-in method** and enable **Google** and **Email/Password**.
3. **Authorize Your Vercel Domain:**
   - Navigate to **Authentication → Settings → Authorized domains → Add domain**.
   - Add your Vercel domain (e.g., `kzcode.vercel.app`) so Google Sign-In popups work without `auth/unauthorized-domain` errors.
4. **Publish OAuth Consent Screen (Google Cloud Console):**
   - Open [Google Cloud Console](https://console.cloud.google.com) → **APIs & Services → OAuth consent screen / Audience**.
   - Click **Publish App** so any user can sign in with Google without "unverified app" warnings.
5. **Cloud Firestore Security Rules:**
   - Navigate to **Firestore Database → Rules** and restrict user data so each user can only read/write their own document:
     ```javascript
     rules_version = '2';
     service cloud.firestore {
       match /databases/{database}/documents {
         match /users/{userId} {
           allow read, write: if request.auth != null && request.auth.uid == userId;
         }
       }
     }
     ```

---

### 5. Keep Render Awake 24/7 (UptimeRobot)
Render's free tier spins down after 15 minutes of inactivity. To minimize cold starts:
1. Create a free account at [UptimeRobot](https://uptimerobot.com).
2. Click **+ Add New Monitor**:
   - **Monitor Type:** `HTTP(s)`
   - **URL:** `https://music-website-3qz9.onrender.com/api/health`
   - **Monitoring Interval:** `5 minutes`
3. If the server is ever rebooting or waking up, KZCORD automatically displays a live countdown banner (`Server is currently rebooting`) while serving cached home/search results.

---

## Key Features
- **Instant Local Caching:** Home feed and search queries are cached in `localStorage` for zero-latency loading and refreshed silently in the background.
- **Dual-Engine Audio Playback:** Streams audio via the Render `/api/stream/:videoId` proxy with an automatic client-side YouTube IFrame fallback if server IPs are rate-limited.
- **Cloud-Synced Library:** Liked songs (`♥`) and custom playlists automatically sync to Firebase Firestore across desktop and mobile devices.
- **Account & Profile Menu:** Top-right avatar dropdown displays user details, sync status, library counters, manual cache refresh, and logout.

---

## Legal & Copyright Disclaimer

1. **Personal & Educational Use Only:**
   KZCORD is developed strictly for personal, private, and educational purposes. It is not intended for commercial distribution, public broadcasting, or monetization.
2. **Third-Party Content & Trademarks:**
   - KZCORD does not host, store, or distribute any copyrighted audio or video files on its servers. All media metadata and streams are retrieved dynamically from third-party public APIs (YouTube / YouTube Music).
   - All copyrights, trademarks, album artwork, and audio recordings belong exclusively to their respective artists, record labels, and copyright holders.
   - "YouTube", "YouTube Music", "Google", and "Firebase" are registered trademarks of Google LLC.
3. **Terms of Service Compliance:**
   Users deploying or using this software are solely responsible for complying with YouTube's Terms of Service, Google API Services User Data Policy, and local copyright laws in their jurisdiction.
4. **Software License:**
   The original source code of this project is provided **"AS IS"**, without warranty of any kind, express or implied. The authors and contributors assume no liability for misuse or copyright infringement arising from third-party deployments.
