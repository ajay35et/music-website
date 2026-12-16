import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import { WebSocketServer } from 'ws';
import { Innertube, Log, UniversalCache } from 'youtubei.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 3000;
const APP_PASSWORD = (process.env.APP_PASSWORD || '').trim();

const STREAM_CACHE_TTL_MS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 180;
const CLIENTS_ORDER = ['IOS', 'ANDROID', 'TV', 'WEB'];

// BitChord Listen Together Protocol Constants
const JAM_MAX_MEMBERS = 5;
const JAM_PLAY_LEAD_MS = 350;
const JAM_STATE_HEARTBEAT_MS = 5000;
const JAM_EMPTY_PARTY_TTL_MS = 10 * 60 * 1000;
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

Log.setLevel(Log.Level.ERROR);

const app = express();
app.use(express.json({ limit: '1mb' }));

// Unified CORS middleware for KZCORD Web + BitChord Clients
app.use((req, res, next) => {
  const origin = req.get('Origin');
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  if (origin) res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'Origin, X-Requested-With, Range, Content-Type, Accept, Authorization, X-App-Password'
  );
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

const wallStart = Date.now();
const hrStart = process.hrtime.bigint();
function serverNowMs() {
  const elapsedMs = Number(process.hrtime.bigint() - hrStart) / 1e6;
  return Math.floor(wallStart + elapsedMs);
}

// --- BitChord Listen Together (bitchord.v1) Party Engine ---
const parties = new Map();
const tokenToSession = new Map();

function normalizePartyCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/^KZ-?/, '')
    .replace(/\s+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^A-Z0-9]/g, '');
}

function generateSixCharCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(6);
    for (let i = 0; i < 6; i++) {
      code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    }
    if (!parties.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

function mintMemberToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function computePositionAt(playback, atMs) {
  if (!playback) return 0;
  const basePos = Number(playback.positionMs) || 0;
  if (!playback.isPlaying) return Math.max(0, Math.floor(basePos));
  const anchor = Number(playback.anchorServerMs) || atMs;
  if (atMs <= anchor) return Math.max(0, Math.floor(basePos));
  return Math.max(0, Math.floor(basePos + (atMs - anchor)));
}

function serializeMember(m, hostMemberId) {
  return {
    id: m.id,
    userId: m.userId,
    deviceId: m.deviceId,
    displayName: m.displayName,
    name: m.displayName,
    avatarUrl: m.avatarUrl || '',
    photoUrl: m.avatarUrl || '',
    isHost: m.id === hostMemberId,
    connected: m.sockets.size > 0
  };
}

function serializePartySnapshot(party) {
  const members = Array.from(party.members.values()).map((m) => serializeMember(m, party.hostMemberId));

  return {
    code: party.code,
    hostId: party.hostMemberId,
    hostOnlyControl: Boolean(party.hostOnlyControl),
    maxMembers: JAM_MAX_MEMBERS,
    members,
    playback: {
      seq: party.playback.seq,
      isPlaying: party.playback.isPlaying,
      positionMs: party.playback.positionMs,
      anchorServerMs: party.playback.anchorServerMs,
      queueSeq: party.queueSeq,
      queueIndex: party.queueIndex,
      queueLength: party.queue.length,
      track: party.queue[party.queueIndex] || party.playback.track || null
    },
    queueSeq: party.queueSeq,
    queueIndex: party.queueIndex,
    queue: party.queue,
    serverMs: serverNowMs()
  };
}

function broadcastToParty(party, payloadObj) {
  const raw = JSON.stringify(payloadObj);
  for (const member of party.members.values()) {
    for (const ws of member.sockets) {
      if (ws.readyState === 1) {
        ws.send(raw);
      }
    }
  }
}

function broadcastPlaybackState(party, actorId = '') {
  const snap = serializePartySnapshot(party);
  broadcastToParty(party, {
    type: 'state',
    actorId,
    serverMs: snap.serverMs,
    playback: snap.playback,
    hostId: party.hostMemberId,
    hostOnlyControl: party.hostOnlyControl
  });
}

function broadcastQueueState(party) {
  broadcastToParty(party, {
    type: 'queue',
    serverMs: serverNowMs(),
    queueSeq: party.queueSeq,
    queueIndex: party.queueIndex,
    queue: party.queue
  });
}

function broadcastMembers(party) {
  const snap = serializePartySnapshot(party);
  broadcastToParty(party, {
    type: 'members',
    serverMs: snap.serverMs,
    hostId: party.hostMemberId,
    maxMembers: JAM_MAX_MEMBERS,
    members: snap.members
  });
}

setInterval(() => {
  const now = serverNowMs();
  for (const [code, party] of parties.entries()) {
    let activeSockets = 0;
    for (const m of party.members.values()) activeSockets += m.sockets.size;

    if (activeSockets === 0 && now - party.lastActiveMs > JAM_EMPTY_PARTY_TTL_MS) {
      for (const m of party.members.values()) tokenToSession.delete(m.token);
      parties.delete(code);
      continue;
    }

    if (activeSockets > 0) {
      broadcastPlaybackState(party);
    }
  }
}, JAM_STATE_HEARTBEAT_MS).unref();

function extractBearerToken(req) {
  const auth = req.get('Authorization') || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  if (typeof req.query.token === 'string') return req.query.token.trim();
  return '';
}

function parseMemberIdentity(body) {
  const deviceId = String(body?.deviceId || body?.device_id || '').trim() || `dev_${crypto.randomBytes(6).toString('hex')}`;
  const userId = String(body?.userId || body?.user_id || deviceId).trim();
  const displayName = String(body?.displayName || body?.name || 'Listener').trim() || 'Listener';
  const avatarUrl = String(body?.avatarUrl || body?.photoUrl || body?.photo_url || '').trim();
  return { userId, deviceId, displayName, avatarUrl };
}

// BitChord Health & Clock Sync Endpoints
app.get('/healthz', (req, res) => {
  res.json({ ok: true, status: 'ok', serverMs: serverNowMs(), parties: parties.size });
});

app.get('/api/time', (req, res) => {
  res.json({ serverMs: serverNowMs() });
});

// Create Party (Host) — Matches BitChord { code, token, you, party }
app.post('/api/parties', (req, res) => {
  const { userId, deviceId, displayName, avatarUrl } = parseMemberIdentity(req.body);

  const code = generateSixCharCode();
  const token = mintMemberToken();
  const memberId = crypto.randomUUID();
  const now = serverNowMs();

  const initialQueue = Array.isArray(req.body?.queue) ? req.body.queue : [];
  const initialIndex = Number.isInteger(req.body?.queueIndex) ? req.body.queueIndex : 0;

  const member = {
    id: memberId,
    userId,
    deviceId,
    displayName,
    avatarUrl,
    token,
    sockets: new Set()
  };

  const party = {
    code,
    hostMemberId: memberId,
    hostOnlyControl: Boolean(req.body?.hostOnlyControl),
    members: new Map([[memberId, member]]),
    queueSeq: 1,
    queueIndex: initialIndex,
    queue: initialQueue,
    playback: {
      seq: 1,
      isPlaying: false,
      positionMs: 0,
      anchorServerMs: now,
      track: initialQueue[initialIndex] || null
    },
    lastActiveMs: now
  };

  parties.set(code, party);
  tokenToSession.set(token, { code, memberId });

  const youObj = serializeMember(member, party.hostMemberId);

  return res.status(201).json({
    code,
    token,
    memberId,
    you: youObj,
    serverMs: now,
    party: serializePartySnapshot(party)
  });
});

// Join Existing Party — Matches BitChord { code, token, you, party }
app.post('/api/parties/:code/join', (req, res) => {
  const code = normalizePartyCode(req.params.code);
  const party = parties.get(code);
  if (!party) {
    return res.status(404).json({ error: 'Party not found' });
  }

  const { userId, deviceId, displayName, avatarUrl } = parseMemberIdentity(req.body);
  const now = serverNowMs();
  party.lastActiveMs = now;

  let existingMember = null;
  for (const m of party.members.values()) {
    if (m.deviceId === deviceId) {
      existingMember = m;
      break;
    }
  }

  if (existingMember) {
    tokenToSession.delete(existingMember.token);
    const newToken = mintMemberToken();
    existingMember.token = newToken;
    existingMember.userId = userId || existingMember.userId;
    existingMember.displayName = displayName || existingMember.displayName;
    existingMember.avatarUrl = avatarUrl || existingMember.avatarUrl;
    tokenToSession.set(newToken, { code, memberId: existingMember.id });

    return res.json({
      code,
      token: newToken,
      memberId: existingMember.id,
      you: serializeMember(existingMember, party.hostMemberId),
      serverMs: now,
      party: serializePartySnapshot(party)
    });
  }

  if (party.members.size >= JAM_MAX_MEMBERS) {
    return res.status(409).json({ error: 'Party is full (max 5 devices)' });
  }

  const token = mintMemberToken();
  const memberId = crypto.randomUUID();
  const member = {
    id: memberId,
    userId,
    deviceId,
    displayName,
    avatarUrl,
    token,
    sockets: new Set()
  };

  party.members.set(memberId, member);
  tokenToSession.set(token, { code, memberId });
  broadcastMembers(party);

  return res.json({
    code,
    token,
    memberId,
    you: serializeMember(member, party.hostMemberId),
    serverMs: now,
    party: serializePartySnapshot(party)
  });
});

// Get Party Snapshot
app.get('/api/parties/:code', (req, res) => {
  const code = normalizePartyCode(req.params.code);
  const party = parties.get(code);
  if (!party) return res.status(404).json({ error: 'Party not found' });

  const token = extractBearerToken(req);
  const session = tokenToSession.get(token);
  if (!session || session.code !== code) {
    return res.status(401).json({ error: 'Invalid or missing party token' });
  }

  const member = party.members.get(session.memberId);

  return res.json({
    serverMs: serverNowMs(),
    you: member ? serializeMember(member, party.hostMemberId) : null,
    party: serializePartySnapshot(party)
  });
});

// Leave Party
app.post('/api/parties/:code/leave', (req, res) => {
  const code = normalizePartyCode(req.params.code);
  const party = parties.get(code);
  if (!party) return res.status(404).json({ error: 'Party not found' });

  const token = extractBearerToken(req);
  const session = tokenToSession.get(token);
  if (!session || session.code !== code) {
    return res.status(401).json({ error: 'Invalid or missing party token' });
  }

  const member = party.members.get(session.memberId);
  if (member) {
    for (const ws of member.sockets) {
      try {
        ws.send(JSON.stringify({ type: 'bye', reason: 'left' }));
        ws.close(1000, 'Left party');
      } catch {}
    }
    party.members.delete(session.memberId);
  }
  tokenToSession.delete(token);

  if (party.members.size === 0) {
    parties.delete(code);
  } else {
    if (party.hostMemberId === session.memberId) {
      const nextHost = party.members.keys().next().value;
      party.hostMemberId = nextHost;
    }
    broadcastMembers(party);
  }

  return res.json({ ok: true });
});

// --- InnerTube & Audio Stream Proxy ---
let innertubePromise = null;
function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      cache: new UniversalCache(false)
    }).catch((err) => {
      innertubePromise = null;
      throw err;
    });
  }
  return innertubePromise;
}

getInnertube().catch((err) => {
  console.error('[KZCORD] Initial InnerTube startup failed:', err?.message || err);
});

let ytDlpAvailablePromise = null;
function hasYtDlp() {
  if (!ytDlpAvailablePromise) {
    ytDlpAvailablePromise = execFileAsync('yt-dlp', ['--version'], { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
  }
  return ytDlpAvailablePromise;
}

const streamCache = new Map();
const inFlightStreams = new Map();

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of streamCache.entries()) {
    if (entry.expiresAt <= now) streamCache.delete(key);
  }
}, 5 * 60 * 1000).unref();

const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) rateBuckets.delete(ip);
  }
}, RATE_LIMIT_WINDOW_MS).unref();

function rateLimitMiddleware(req, res, next) {
  if (req.path.startsWith('/parties') || req.path === '/time') return next();
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  let bucket = rateBuckets.get(ip);

  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateBuckets.set(ip, bucket);
  }

  bucket.count += 1;
  if (bucket.count > RATE_LIMIT_MAX_REQUESTS) {
    return res.status(429).json({ error: 'Too many requests.' });
  }
  next();
}

app.use('/api', rateLimitMiddleware);

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', authRequired: Boolean(APP_PASSWORD), serverMs: serverNowMs() });
});

app.get('/api/auth/status', (req, res) => {
  res.json({ authRequired: Boolean(APP_PASSWORD) });
});

function upgradeThumbnailUrl(url) {
  if (typeof url !== 'string') return '';
  if (!url.startsWith('https://') && !url.startsWith('http://')) return '';
  if (url.includes('googleusercontent.com') && /=w\d+-h\d+/.test(url)) {
    return url.replace(/=w\d+-h\d+/, '=w544-h544');
  }
  return url;
}

function pickLargestThumbnail(source) {
  let list = [];
  if (Array.isArray(source)) list = source;
  else if (Array.isArray(source?.contents)) list = source.contents;
  else if (Array.isArray(source?.thumbnails)) list = source.thumbnails;
  else if (Array.isArray(source?.thumbnail?.contents)) list = source.thumbnail.contents;
  else if (Array.isArray(source?.thumbnail)) list = source.thumbnail;

  if (!list.length) return '';
  const sorted = [...list]
    .filter((t) => typeof t?.url === 'string' && (t.url.startsWith('https://') || t.url.startsWith('http://')))
    .sort((a, b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
  return sorted.length ? upgradeThumbnailUrl(sorted[0].url) : '';
}

function getText(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val.text === 'string') return val.text.trim();
  if (typeof val.toString === 'function') {
    const s = val.toString();
    return s === '[object Object]' ? '' : s.trim();
  }
  return '';
}

function parseDurationSeconds(durationObj) {
  if (!durationObj) return 0;
  if (typeof durationObj.seconds === 'number' && Number.isFinite(durationObj.seconds)) {
    return Math.max(0, Math.floor(durationObj.seconds));
  }
  const text = getText(durationObj);
  if (!text) return 0;
  const parts = text.split(':').map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function normalizeArtists(item) {
  const list = Array.isArray(item?.artists)
    ? item.artists
    : Array.isArray(item?.authors)
      ? item.authors
      : item?.author
        ? [item.author]
        : [];
  return list
    .map((a) => ({
      name: getText(a?.name || a),
      id: a?.channel_id || a?.endpoint?.payload?.browseId || ''
    }))
    .filter((a) => a.name);
}

function normalizeSong(item, fallbackAlbum = null, fallbackThumb = '') {
  if (!item) return null;
  const id = item.id || item.video_id || item.endpoint?.payload?.videoId || '';
  if (!id || typeof id !== 'string') return null;

  const title = getText(item.title) || 'Untitled track';
  const artists = normalizeArtists(item);
  const albumName = getText(item.album?.name || item.album) || fallbackAlbum?.name || '';
  const albumId = item.album?.id || item.album?.endpoint?.payload?.browseId || fallbackAlbum?.id || '';
  const durationSeconds = parseDurationSeconds(item.duration);
  const thumbnail = pickLargestThumbnail(item) || fallbackThumb;

  return {
    id,
    videoId: id,
    title,
    artist: artists.map((a) => a.name).join(', ') || 'Unknown artist',
    artists: artists.length ? artists : [{ name: 'Unknown artist', id: '' }],
    album: albumName ? { id: albumId, name: albumName } : null,
    thumbnail,
    thumbnailUrl: thumbnail,
    durationSeconds,
    durationMs: durationSeconds * 1000
  };
}

function normalizeAlbum(item) {
  if (!item) return null;
  const id = item.id || item.endpoint?.payload?.browseId || '';
  if (!id) return null;
  return {
    id,
    title: getText(item.title) || 'Untitled album',
    artists: normalizeArtists(item),
    year: getText(item.year) || '',
    subtitle: getText(item.subtitle) || '',
    thumbnail: pickLargestThumbnail(item),
    itemType: 'album'
  };
}

function normalizeArtist(item) {
  if (!item) return null;
  const id = item.id || item.endpoint?.payload?.browseId || '';
  if (!id) return null;
  return {
    id,
    name: getText(item.name || item.title) || 'Unknown artist',
    subscribers: getText(item.subscribers || item.subtitle) || '',
    thumbnail: pickLargestThumbnail(item),
    itemType: 'artist'
  };
}

function normalizePlaylist(item) {
  if (!item) return null;
  const id = item.id || item.endpoint?.payload?.browseId || '';
  if (!id) return null;
  return {
    id,
    title: getText(item.title) || 'Untitled playlist',
    author: getText(item.author?.name || item.author || item.subtitle) || '',
    itemCount: getText(item.item_count) || '',
    thumbnail: pickLargestThumbnail(item),
    itemType: 'playlist'
  };
}

function extractShelfItems(searchResult, key) {
  const shelf = searchResult?.[key] || searchResult?.contents?.find((c) => Array.isArray(c?.contents) && c.contents.length);
  return Array.isArray(shelf?.contents) ? shelf.contents : [];
}

app.get('/api/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'all';
  const validTypes = new Set(['all', 'song', 'album', 'artist', 'playlist']);
  const type = validTypes.has(rawType) ? rawType : 'all';

  if (!q) return res.status(400).json({ error: 'Search query (q) is required' });

  try {
    const yt = await getInnertube();
    if (type !== 'all') {
      const result = await yt.music.search(q, { type });
      const rawItems = extractShelfItems(result, `${type}s`);
      let normalized = [];
      if (type === 'song') normalized = rawItems.map((item) => normalizeSong(item)).filter(Boolean);
      else if (type === 'album') normalized = rawItems.map(normalizeAlbum).filter(Boolean);
      else if (type === 'artist') normalized = rawItems.map(normalizeArtist).filter(Boolean);
      else if (type === 'playlist') normalized = rawItems.map(normalizePlaylist).filter(Boolean);
      return res.json({ query: q, type, items: normalized, [`${type}s`]: normalized });
    }

    const [songRes, albumRes, artistRes, playlistRes] = await Promise.allSettled([
      yt.music.search(q, { type: 'song' }),
      yt.music.search(q, { type: 'album' }),
      yt.music.search(q, { type: 'artist' }),
      yt.music.search(q, { type: 'playlist' })
    ]);

    const songs = songRes.status === 'fulfilled'
      ? extractShelfItems(songRes.value, 'songs').map((item) => normalizeSong(item)).filter(Boolean).slice(0, 12)
      : [];
    const albums = albumRes.status === 'fulfilled'
      ? extractShelfItems(albumRes.value, 'albums').map(normalizeAlbum).filter(Boolean).slice(0, 10)
      : [];
    const artists = artistRes.status === 'fulfilled'
      ? extractShelfItems(artistRes.value, 'artists').map(normalizeArtist).filter(Boolean).slice(0, 8)
      : [];
    const playlists = playlistRes.status === 'fulfilled'
      ? extractShelfItems(playlistRes.value, 'playlists').map(normalizePlaylist).filter(Boolean).slice(0, 10)
      : [];

    return res.json({ query: q, type: 'all', songs, albums, artists, playlists });
  } catch (err) {
    console.error('[KZCORD] /api/search error:', err?.message || err);
    return res.status(502).json({ error: 'Unable to search YouTube Music right now.' });
  }
});

app.get('/api/suggest', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) return res.json({ suggestions: [] });

  try {
    const yt = await getInnertube();
    const suggestions = [];
    const seen = new Set();
    const addSuggestion = (text) => {
      const clean = typeof text === 'string' ? text.trim() : '';
      if (clean && !seen.has(clean.toLowerCase())) {
        seen.add(clean.toLowerCase());
        suggestions.push(clean);
      }
    };

    try {
      const sections = await yt.music.getSearchSuggestions(q);
      if (Array.isArray(sections)) {
        for (const section of sections) {
          for (const item of section?.contents || []) {
            addSuggestion(getText(item?.suggestion || item?.title));
          }
        }
      }
    } catch {}

    if (!suggestions.length) {
      try {
        const ytSug = await yt.getSearchSuggestions(q);
        for (const s of ytSug || []) addSuggestion(s);
      } catch {}
    }

    return res.json({ suggestions: suggestions.slice(0, 8) });
  } catch {
    return res.json({ suggestions: [] });
  }
});

app.get('/api/album/:id', async (req, res) => {
  const id = (req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,120}$/.test(id)) return res.status(400).json({ error: 'Invalid album ID' });

  try {
    const yt = await getInnertube();
    const album = await yt.music.getAlbum(id);
    const header = album?.header;
    const title = getText(header?.title) || 'Album';
    const thumbnail = pickLargestThumbnail(header) || pickLargestThumbnail(album?.background);
    const subtitle = getText(header?.subtitle);
    const strapline = getText(header?.strapline_text_one);

    const albumMeta = { id, name: title };
    const tracks = (album?.contents || [])
      .map((item) => normalizeSong(item, albumMeta, thumbnail))
      .filter(Boolean);

    return res.json({
      id,
      title,
      artist: strapline || subtitle || '',
      thumbnail: thumbnail || tracks[0]?.thumbnail || '',
      tracks
    });
  } catch {
    return res.status(502).json({ error: 'Failed to load album details.' });
  }
});

app.get('/api/playlist/:id', async (req, res) => {
  const id = (req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,120}$/.test(id)) return res.status(400).json({ error: 'Invalid playlist ID' });

  try {
    const yt = await getInnertube();
    const playlist = await yt.music.getPlaylist(id);
    const header = playlist?.header;
    const title = getText(header?.title) || 'Playlist';
    const thumbnail = pickLargestThumbnail(header) || pickLargestThumbnail(playlist?.background);
    const tracks = (playlist?.items || [])
      .filter((item) => item?.type !== 'ContinuationItem')
      .map((item) => normalizeSong(item, null, thumbnail))
      .filter(Boolean);

    return res.json({ id, title, thumbnail: thumbnail || tracks[0]?.thumbnail || '', tracks });
  } catch {
    return res.status(502).json({ error: 'Failed to load playlist details.' });
  }
});

function isAllowedMediaUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'googlevideo.com' ||
      host.endsWith('.googlevideo.com') ||
      host.endsWith('.youtube.com') ||
      host.endsWith('.ytimg.com')
    );
  } catch {
    return false;
  }
}

function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, rej) => {
    t = setTimeout(() => rej(new Error(`${label} timed out`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

async function resolveAudioStream(videoId, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh) {
    const cached = streamCache.get(videoId);
    if (cached && cached.expiresAt > now) return cached;
  } else {
    streamCache.delete(videoId);
  }

  if (inFlightStreams.has(videoId)) return inFlightStreams.get(videoId);

  const promise = (async () => {
    const yt = await withTimeout(getInnertube(), 20000, 'InnerTube');
    const errors = [];
    for (const client of CLIENTS_ORDER) {
      try {
        const format = await withTimeout(
          yt.getStreamingData(videoId, { type: 'audio', quality: 'best', format: 'mp4', client }),
          9000,
          client
        );
        if (format?.url && isAllowedMediaUrl(format.url)) {
          const entry = {
            url: format.url,
            mimeType: format.mime_type?.split(';')[0] || 'audio/mp4',
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS
          };
          streamCache.set(videoId, entry);
          return entry;
        }
      } catch (err) {
        errors.push(`${client}: ${err?.message || err}`);
      }
    }

    if (await hasYtDlp()) {
      const { stdout } = await execFileAsync('yt-dlp', ['-f', 'bestaudio', '-g', '--no-playlist', videoId], {
        timeout: 15000
      });
      const resolvedUrl = stdout.trim().split(/\r?\n/)[0]?.trim();
      if (resolvedUrl && isAllowedMediaUrl(resolvedUrl)) {
        const entry = { url: resolvedUrl, mimeType: 'audio/mp4', expiresAt: Date.now() + STREAM_CACHE_TTL_MS };
        streamCache.set(videoId, entry);
        return entry;
      }
    }

    throw new Error(errors.join(' | ') || 'No stream found');
  })();

  inFlightStreams.set(videoId, promise);
  try {
    return await promise;
  } finally {
    inFlightStreams.delete(videoId);
  }
}

app.get('/api/stream/:videoId', async (req, res) => {
  const videoId = (req.params.videoId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) return res.status(400).json({ error: 'Invalid video ID' });

  const rawRange = req.get('Range');
  const rangeHeader = rawRange && /^bytes=\d*-\d*$/.test(rawRange.trim()) ? rawRange.trim() : 'bytes=0-';
  const controller = new AbortController();
  req.on('close', () => controller.abort());

  try {
    let resolved = await resolveAudioStream(videoId, false);
    let upstream = await fetch(resolved.url, {
      headers: {
        Range: rangeHeader,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      },
      signal: controller.signal
    });

    if (upstream.status === 403 || upstream.status === 410) {
      await upstream.body?.cancel().catch(() => {});
      resolved = await resolveAudioStream(videoId, true);
      upstream = await fetch(resolved.url, {
        headers: {
          Range: rangeHeader,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        },
        signal: controller.signal
      });
    }

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(502).json({ error: 'Upstream stream error', status: upstream.status });
    }

    res.status(upstream.status === 206 ? 206 : 200);
    res.setHeader('Content-Type', upstream.headers.get('content-type') || resolved.mimeType || 'audio/mp4');
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    if (upstream.headers.get('content-length')) res.setHeader('Content-Length', upstream.headers.get('content-length'));
    if (upstream.headers.get('content-range')) res.setHeader('Content-Range', upstream.headers.get('content-range'));

    const nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502).end();
      else res.destroy();
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (err?.name === 'AbortError') return;
    if (!res.headersSent) res.status(502).json({ error: 'Stream unavailable' });
  }
});

const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir, { extensions: ['html'] }));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'API endpoint not found' });
  return res.sendFile(path.join(publicDir, 'index.html'));
});

// --- HTTP + WebSocket Server (/ws/parties/:code, subprotocol: bitchord.v1) ---
const server = http.createServer(app);
const wss = new WebSocketServer({
  noServer: true,
  handleProtocols(protocols) {
    if (protocols.has('bitchord.v1')) return 'bitchord.v1';
    return protocols.values().next().value || false;
  }
});

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const match = url.pathname.match(/^\/ws\/parties\/([a-zA-Z0-9-]+)$/);
  if (!match) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  const code = normalizePartyCode(match[1]);
  const party = parties.get(code);
  if (!party) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    wss.emit('connection', ws, request, party);
  });
});

wss.on('connection', (ws, request, party) => {
  let authedMember = null;

  const url = new URL(request.url, `http://${request.headers.host}`);
  const queryToken = url.searchParams.get('token');
  if (queryToken) {
    const session = tokenToSession.get(queryToken);
    if (session && session.code === party.code) {
      authedMember = party.members.get(session.memberId) || null;
      if (authedMember) {
        authedMember.sockets.add(ws);
        party.lastActiveMs = serverNowMs();
        ws.send(
          JSON.stringify({
            type: 'welcome',
            you: serializeMember(authedMember, party.hostMemberId),
            serverMs: serverNowMs(),
            party: serializePartySnapshot(party)
          })
        );
        broadcastMembers(party);
      }
    }
  }

  ws.on('message', (rawBuf) => {
    let msg;
    try {
      msg = JSON.parse(rawBuf.toString());
    } catch {
      return;
    }

    const now = serverNowMs();
    party.lastActiveMs = now;

    if (msg.type === 'auth') {
      const token = String(msg.token || '').trim();
      const session = tokenToSession.get(token);
      if (!session || session.code !== party.code) {
        ws.send(JSON.stringify({ type: 'error', message: 'Unauthorized' }));
        ws.close(4001, 'Unauthorized');
        return;
      }
      authedMember = party.members.get(session.memberId) || null;
      if (!authedMember) {
        ws.close(4001, 'Member not found');
        return;
      }
      authedMember.sockets.add(ws);
      ws.send(
        JSON.stringify({
          type: 'welcome',
          you: serializeMember(authedMember, party.hostMemberId),
          serverMs: now,
          party: serializePartySnapshot(party)
        })
      );
      broadcastMembers(party);
      return;
    }

    if (msg.type === 'ping') {
      ws.send(
        JSON.stringify({
          type: 'pong',
          clientMs: msg.clientMs,
          serverMs: now
        })
      );
      return;
    }

    if (!authedMember) return;

    if (msg.type === 'syncQueue') {
      ws.send(
        JSON.stringify({
          type: 'queue',
          serverMs: now,
          queueSeq: party.queueSeq,
          queueIndex: party.queueIndex,
          queue: party.queue
        })
      );
      return;
    }

    if (party.hostOnlyControl && authedMember.id !== party.hostMemberId) {
      return;
    }

    const action = msg.action || msg.type;
    if (action === 'play') {
      const pos = typeof msg.positionMs === 'number' ? msg.positionMs : computePositionAt(party.playback, now);
      party.playback.seq += 1;
      party.playback.isPlaying = true;
      party.playback.positionMs = pos;
      party.playback.anchorServerMs = now + JAM_PLAY_LEAD_MS;
      broadcastPlaybackState(party);
    } else if (action === 'pause') {
      const pos = typeof msg.positionMs === 'number' ? msg.positionMs : computePositionAt(party.playback, now);
      party.playback.seq += 1;
      party.playback.isPlaying = false;
      party.playback.positionMs = pos;
      party.playback.anchorServerMs = now;
      broadcastPlaybackState(party);
    } else if (action === 'seek') {
      const pos = Math.max(0, Number(msg.positionMs) || 0);
      party.playback.seq += 1;
      party.playback.positionMs = pos;
      party.playback.anchorServerMs = party.playback.isPlaying ? now + JAM_PLAY_LEAD_MS : now;
      broadcastPlaybackState(party);
    } else if (action === 'setQueue' || action === 'playTrack') {
      if (Array.isArray(msg.queue) && msg.queue.length) {
        party.queue = msg.queue;
        party.queueSeq += 1;
      } else if (msg.track) {
        party.queue = [msg.track];
        party.queueSeq += 1;
      }
      party.queueIndex = Math.max(0, Math.min(Number(msg.queueIndex) || 0, Math.max(0, party.queue.length - 1)));
      party.playback.seq += 1;
      party.playback.isPlaying = msg.isPlaying !== false;
      party.playback.positionMs = Number(msg.positionMs) || 0;
      party.playback.anchorServerMs = party.playback.isPlaying ? now + JAM_PLAY_LEAD_MS : now;
      party.playback.track = party.queue[party.queueIndex] || msg.track || null;
      broadcastQueueState(party);
      broadcastPlaybackState(party);
    } else if (action === 'skip' || action === 'setIndex') {
      const idx = Math.max(0, Math.min(Number(msg.queueIndex) || 0, Math.max(0, party.queue.length - 1)));
      party.queueIndex = idx;
      party.playback.seq += 1;
      party.playback.isPlaying = true;
      party.playback.positionMs = 0;
      party.playback.anchorServerMs = now + JAM_PLAY_LEAD_MS;
      party.playback.track = party.queue[idx] || null;
      broadcastPlaybackState(party);
    } else if (action === 'setHostOnlyControl') {
      if (authedMember.id === party.hostMemberId) {
        party.hostOnlyControl = Boolean(msg.hostOnlyControl);
        broadcastPlaybackState(party);
      }
    }
  });

  ws.on('close', () => {
    if (authedMember) {
      authedMember.sockets.delete(ws);
      broadcastMembers(party);
    }
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`KZCORD + BitChord Party Server listening on http://0.0.0.0:${PORT}`);
});
