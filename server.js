import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import crypto from "crypto";
import express from "express";
import cors from "cors";
import { WebSocketServer, WebSocket } from "ws";
import { Innertube, UniversalCache } from "youtubei.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.PORT || 3000;
const app = express();

app.use(
  cors({
    origin: "*",
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Range", "Authorization"]
  })
);
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// --- Initialize Innertube (YouTube Music / YouTube Client) ---
let ytClientPromise = null;
async function getYtClient() {
  if (!ytClientPromise) {
    ytClientPromise = Innertube.create({
      cache: new UniversalCache(false),
      generate_session_locally: true
    }).catch((err) => {
      ytClientPromise = null;
      throw err;
    });
  }
  return ytClientPromise;
}

function extractBestThumb(thumbnails = []) {
  if (!Array.isArray(thumbnails) || !thumbnails.length) return "";
  const sorted = [...thumbnails].sort((a, b) => (b.width || 0) - (a.width || 0));
  return sorted[0]?.url || "";
}

function parseDurationText(txt) {
  if (!txt) return 0;
  const parts = String(txt)
    .split(":")
    .map((n) => Number.parseInt(n, 10))
    .filter((n) => !Number.isNaN(n));
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

function normalizeMusicSong(item) {
  if (!item) return null;
  const id = item.id || item.video_id || item.endpoint?.payload?.videoId || "";
  if (!id) return null;

  const title =
    item.title?.text ||
    item.title?.toString?.() ||
    item.name ||
    "Unknown Track";

  const rawArtists = Array.isArray(item.artists)
    ? item.artists
    : item.author
    ? [item.author]
    : [];

  const artists = rawArtists
    .map((a) => ({
      name: typeof a === "string" ? a : a?.name || a?.text || ""
    }))
    .filter((a) => a.name);

  const albumName = item.album?.name || item.album?.text || "";
  const durationSeconds =
    typeof item.duration?.seconds === "number"
      ? item.duration.seconds
      : parseDurationText(item.duration?.text || item.length_text?.text || "");

  const thumb =
    extractBestThumb(item.thumbnails || item.thumbnail?.contents || []) ||
    `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

  return {
    id,
    title,
    artists: artists.length ? artists : [{ name: "Unknown artist" }],
    album: albumName ? { name: albumName } : null,
    durationSeconds,
    thumbnail: thumb
  };
}

// --- 1. Health Check Endpoint (Used by Render & Keep-Alive Pings) ---
app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    service: "KZCORD Backend",
    version: "1.1",
    activeParties: partyRooms.size,
    uptimeSec: Math.floor(process.uptime())
  });
});

// --- 2. Search Autocomplete Suggestions ---
app.get("/api/suggest", async (req, res) => {
  const q = String(req.query.q || "").trim();
  if (!q) return res.json({ suggestions: [] });

  try {
    const yt = await getYtClient();
    const list = await yt.music.getSearchSuggestions(q);
    const suggestions = [];
    for (const section of list || []) {
      for (const item of section?.contents || []) {
        const text = item?.suggestion?.text || item?.query || item?.toString?.();
        if (text && typeof text === "string" && !suggestions.includes(text)) {
          suggestions.push(text);
        }
      }
    }
    res.json({ suggestions: suggestions.slice(0, 8) });
  } catch {
    res.json({ suggestions: [] });
  }
});

// --- 3. Search Songs, Albums & Playlists ---
app.get("/api/search", async (req, res) => {
  const q = String(req.query.q || "").trim();
  const type = String(req.query.type || "all").toLowerCase();
  if (!q) return res.json({ songs: [], albums: [], playlists: [] });

  try {
    const yt = await getYtClient();
    const songs = [];
    const albums = [];
    const playlists = [];
    const seenSongIds = new Set();
    const seenAlbIds = new Set();
    const seenPlIds = new Set();

    const extractItems = (searchRes, directKey) => {
      const out = [];
      if (Array.isArray(searchRes?.[directKey])) out.push(...searchRes[directKey]);
      for (const shelf of searchRes?.results || []) {
        if (Array.isArray(shelf?.contents)) out.push(...shelf.contents);
      }
      return out;
    };

    if (type === "all" || type === "song") {
      const musicSearch = await yt.music.search(q, { type: "song" }).catch(() => null);
      for (const item of extractItems(musicSearch, "songs")) {
        const parsed = normalizeMusicSong(item);
        if (parsed && !seenSongIds.has(parsed.id)) {
          seenSongIds.add(parsed.id);
          songs.push(parsed);
        }
      }

      if (songs.length < 5) {
        const webSearch = await yt.search(q, { type: "video" }).catch(() => null);
        for (const v of webSearch?.videos || []) {
          const parsed = normalizeMusicSong(v);
          if (parsed && !seenSongIds.has(parsed.id)) {
            seenSongIds.add(parsed.id);
            songs.push(parsed);
          }
        }
      }
    }

    if (type === "all" || type === "album") {
      const albSearch = await yt.music.search(q, { type: "album" }).catch(() => null);
      for (const item of extractItems(albSearch, "albums")) {
        const id = item?.id || item?.browse_id || item?.endpoint?.payload?.browseId || "";
        if (!id || seenAlbIds.has(id)) continue;
        seenAlbIds.add(id);
        albums.push({
          id,
          title: item?.title?.text || item?.title?.toString?.() || item?.name || "Album",
          artists: Array.isArray(item?.artists)
            ? item.artists.map((a) => ({ name: a?.name || a?.text || "" })).filter((a) => a.name)
            : item?.author?.name
            ? [{ name: item.author.name }]
            : [],
          year: item?.year || item?.subtitle?.text || "",
          thumbnail: extractBestThumb(item?.thumbnails || item?.thumbnail?.contents || [])
        });
      }
    }

    if (type === "all" || type === "playlist") {
      const plSearch = await yt.music.search(q, { type: "playlist" }).catch(() => null);
      for (const item of extractItems(plSearch, "playlists")) {
        const rawId = item?.id || item?.browse_id || item?.endpoint?.payload?.browseId || "";
        const id = String(rawId).replace(/^VL/, "");
        if (!id || seenPlIds.has(id)) continue;
        seenPlIds.add(id);
        playlists.push({
          id,
          title: item?.title?.text || item?.title?.toString?.() || item?.name || "Playlist",
          author: item?.author?.name || item?.subtitle?.text || "YouTube Music",
          thumbnail: extractBestThumb(item?.thumbnails || item?.thumbnail?.contents || [])
        });
      }

      if (playlists.length < 3) {
        const webPlSearch = await yt.search(q, { type: "playlist" }).catch(() => null);
        for (const p of webPlSearch?.playlists || []) {
          const id = String(p?.id || "").replace(/^VL/, "");
          if (!id || seenPlIds.has(id)) continue;
          seenPlIds.add(id);
          playlists.push({
            id,
            title: p?.title?.text || p?.title?.toString?.() || "Playlist",
            author: p?.author?.name || "YouTube",
            thumbnail: extractBestThumb(p?.thumbnails || [])
          });
        }
      }
    }

    res.json({
      songs: songs.slice(0, 25),
      albums: albums.slice(0, 12),
      playlists: playlists.slice(0, 12),
      items: type === "album" ? albums.slice(0, 12) : type === "playlist" ? playlists.slice(0, 12) : songs.slice(0, 25)
    });
  } catch (err) {
    res.status(500).json({ error: err.message || "Search failed", songs: [], albums: [], playlists: [] });
  }
});

// --- 4. Fetch Album Details & Tracklist ---
app.get("/api/album/:id", async (req, res) => {
  const albumId = String(req.params.id || "").trim();
  if (!albumId) return res.status(400).json({ error: "Missing album ID" });

  try {
    const yt = await getYtClient();
    const album = await yt.music.getAlbum(albumId);
    const title = album?.header?.title?.text || "Album";
    const artist = album?.header?.subtitle?.text || "";
    const thumb = extractBestThumb(album?.header?.thumbnails || album?.header?.thumbnail?.contents || []);

    const tracks = (album?.contents || [])
      .map((item) => {
        const parsed = normalizeMusicSong(item);
        if (!parsed) return null;
        if (!parsed.thumbnail && thumb) parsed.thumbnail = thumb;
        if (!parsed.album) parsed.album = { name: title };
        return parsed;
      })
      .filter(Boolean);

    res.json({ id: albumId, title, artist, thumbnail: thumb, tracks });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load album", tracks: [] });
  }
});

// --- 5. Fetch YouTube / YouTube Music Playlist Tracks ---
app.get("/api/playlist/:id", async (req, res) => {
  const rawId = String(req.params.id || "").trim();
  const cleanId = rawId.replace(/^VL/, "");
  if (!cleanId) return res.status(400).json({ error: "Missing playlist ID" });

  try {
    const yt = await getYtClient();
    let title = "Imported Playlist";
    let tracks = [];

    try {
      const musicPl = await yt.music.getPlaylist(cleanId);
      title = musicPl?.header?.title?.text || title;
      tracks = (musicPl?.items || musicPl?.contents || [])
        .map((item) => normalizeMusicSong(item))
        .filter(Boolean);
    } catch {
      const webPl = await yt.getPlaylist(cleanId);
      title = webPl?.info?.title || title;
      tracks = (webPl?.items || [])
        .map((item) => normalizeMusicSong(item))
        .filter(Boolean);
    }

    res.json({ id: cleanId, title, tracks });
  } catch (err) {
    res.status(500).json({ error: err.message || "Failed to load playlist", tracks: [] });
  }
});

// --- 6. Direct HTML5 Audio Stream Proxy ---
app.get("/api/stream/:videoId", async (req, res) => {
  const videoId = String(req.params.videoId || "").trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return res.status(400).json({ error: "Invalid videoId" });
  }

  try {
    const yt = await getYtClient();
    const info = await yt.getBasicInfo(videoId);
    const format = info.chooseFormat({ type: "audio", quality: "best" });

    if (!format) {
      return res.status(404).json({ error: "No direct audio stream available" });
    }

    const streamUrl = format.decipher(yt.session.player);
    if (!streamUrl) {
      return res.status(404).json({ error: "Could not decipher audio URL" });
    }

    const upstreamHeaders = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    };
    if (req.headers.range) {
      upstreamHeaders.Range = req.headers.range;
    }

    const upstream = await fetch(streamUrl, { headers: upstreamHeaders });
    if (!upstream.ok && upstream.status !== 206) {
      return res.status(upstream.status).end();
    }

    res.status(upstream.status);
    res.setHeader("Content-Type", upstream.headers.get("content-type") || "audio/webm");
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Cache-Control", "no-store");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) res.setHeader("Content-Length", contentLength);

    const contentRange = upstream.headers.get("content-range");
    if (contentRange) res.setHeader("Content-Range", contentRange);

    if (!upstream.body) return res.end();

    const reader = upstream.body.getReader();
    req.on("close", () => {
      reader.cancel().catch(() => {});
    });

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.writableEnded) {
        res.write(Buffer.from(value));
      }
    }
    res.end();
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({ error: err.message || "Audio stream unavailable" });
    } else {
      res.end();
    }
  }
});

// --- 7. Real-Time Listen Party WebSocket Server (/ws/party) ---
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws/party" });

const partyRooms = new Map();

function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return partyRooms.has(code) ? generateRoomCode() : code;
}

function safeSend(ws, obj) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

function broadcastPartyState(room, eventType = "party_state") {
  if (!room) return;

  const membersList = Array.from(room.members.values()).map((m) => ({
    id: m.id,
    name: m.name || "Listener",
    photoURL: m.photoURL || "",
    isHost: m.id === room.hostId,
    canControl: m.id === room.hostId ? true : m.canControl !== false
  }));

  for (const member of room.members.values()) {
    safeSend(member.ws, {
      type: eventType,
      clientId: member.id,
      roomId: room.id,
      hostId: room.hostId,
      canControl: member.id === room.hostId ? true : member.canControl !== false,
      members: membersList,
      playback: room.playback || null
    });
  }
}

function removeClientFromRoom(clientId, roomId) {
  if (!roomId) return;
  const room = partyRooms.get(roomId);
  if (!room) return;

  room.members.delete(clientId);

  if (room.members.size === 0) {
    partyRooms.delete(roomId);
    return;
  }

  if (room.hostId === clientId) {
    const nextHost = room.members.values().next().value;
    if (nextHost) {
      room.hostId = nextHost.id;
      nextHost.canControl = true;
    }
  }

  broadcastPartyState(room, "party_state");
}

wss.on("connection", (ws) => {
  const clientId = crypto.randomBytes(6).toString("hex");
  let currentRoomId = null;
  ws.isAlive = true;

  ws.on("pong", () => {
    ws.isAlive = true;
  });

  ws.on("message", (raw) => {
    let msg = null;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;

    if (msg.type === "ping") {
      ws.isAlive = true;
      safeSend(ws, { type: "pong", ts: Date.now() });
      return;
    }

    if (msg.type === "create") {
      if (currentRoomId) removeClientFromRoom(clientId, currentRoomId);

      const roomId = generateRoomCode();
      const room = {
        id: roomId,
        hostId: clientId,
        members: new Map(),
        playback: null
      };

      room.members.set(clientId, {
        id: clientId,
        ws,
        name: String(msg.name || "Host").slice(0, 40),
        photoURL: String(msg.photoURL || "").slice(0, 500),
        canControl: true
      });

      partyRooms.set(roomId, room);
      currentRoomId = roomId;

      broadcastPartyState(room, "created");
      return;
    }

    if (msg.type === "join") {
      const targetCode = String(msg.roomId || "").trim().toUpperCase();
      const room = partyRooms.get(targetCode);

      if (!room) {
        safeSend(ws, { type: "error", message: `Room "${targetCode}" not found or expired.` });
        return;
      }

      if (currentRoomId && currentRoomId !== targetCode) {
        removeClientFromRoom(clientId, currentRoomId);
      }

      room.members.set(clientId, {
        id: clientId,
        ws,
        name: String(msg.name || "Listener").slice(0, 40),
        photoURL: String(msg.photoURL || "").slice(0, 500),
        canControl: true
      });

      currentRoomId = targetCode;
      broadcastPartyState(room, "joined");
      return;
    }

    if (msg.type === "control") {
      const room = partyRooms.get(currentRoomId || msg.roomId);
      if (!room) return;

      const sender = room.members.get(clientId);
      if (!sender) return;

      const isHost = room.hostId === clientId;
      if (!isHost && sender.canControl === false) {
        safeSend(ws, { type: "error", message: "Party Leader has disabled your playback control." });
        return;
      }

      const incoming = msg.data || {};
      const prev = room.playback || {};

      room.playback = {
        ...prev,
        ...incoming,
        track: incoming.track || prev.track || null,
        queue: Array.isArray(incoming.queue) ? incoming.queue : prev.queue || [],
        isPlaying: typeof incoming.isPlaying === "boolean" ? incoming.isPlaying : prev.isPlaying,
        positionMs: typeof incoming.positionMs === "number" ? incoming.positionMs : prev.positionMs || 0,
        updatedAt: Date.now()
      };

      broadcastPartyState(room, "party_state");
      return;
    }

    if (msg.type === "set_member_control") {
      const room = partyRooms.get(currentRoomId || msg.roomId);
      if (!room || room.hostId !== clientId) return;

      const target = room.members.get(msg.targetId);
      if (!target || target.id === room.hostId) return;

      target.canControl = Boolean(msg.canControl);
      safeSend(target.ws, {
        type: "control_permission",
        canControl: target.canControl
      });

      broadcastPartyState(room, "party_state");
      return;
    }

    if (msg.type === "kick_member") {
      const room = partyRooms.get(currentRoomId || msg.roomId);
      if (!room || room.hostId !== clientId) return;

      const target = room.members.get(msg.targetId);
      if (!target || target.id === room.hostId) return;

      safeSend(target.ws, {
        type: "kicked",
        reason: "Party Leader removed you from the party."
      });

      room.members.delete(msg.targetId);
      broadcastPartyState(room, "party_state");
      return;
    }

    if (msg.type === "leave") {
      removeClientFromRoom(clientId, currentRoomId || msg.roomId);
      currentRoomId = null;
    }
  });

  ws.on("close", () => {
    if (currentRoomId) {
      removeClientFromRoom(clientId, currentRoomId);
      currentRoomId = null;
    }
  });
});

setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

app.get("*", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

server.listen(PORT, () => {
  console.log(`KZCORD server running on port ${PORT}`);
});
