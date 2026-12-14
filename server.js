import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import express from 'express';
import { Innertube, Log, UniversalCache } from 'youtubei.js';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = Number(process.env.PORT) || 3000;
const APP_PASSWORD = (process.env.APP_PASSWORD || '').trim();

const STREAM_CACHE_TTL_MS = 30 * 60 * 1000;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 120;
const CLIENTS_ORDER = ['IOS', 'ANDROID', 'TV', 'WEB'];

// Suppress noisy InnerTube parser warnings in production logs
Log.setLevel(Log.Level.ERROR);

const app = express();

app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept, Authorization");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

// Shared InnerTube instance initialized once at startup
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

// Kick off initialization at startup without blocking HTTP bind
getInnertube().catch((err) => {
  console.error('[KZCORD] Initial InnerTube startup failed:', err?.message || err);
});

// Check yt-dlp availability once lazily for optional fallback
let ytDlpAvailablePromise = null;
function hasYtDlp() {
  if (!ytDlpAvailablePromise) {
    ytDlpAvailablePromise = execFileAsync('yt-dlp', ['--version'], { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
  }
  return ytDlpAvailablePromise;
}

// In-memory 30-minute stream URL cache and in-flight deduplication
const streamCache = new Map();
const inFlightStreams = new Map();

// Periodically prune expired cache entries
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of streamCache.entries()) {
    if (entry.expiresAt <= now) {
      streamCache.delete(key);
    }
  }
}, 5 * 60 * 1000).unref();

// Basic per-IP rate limiter (120 requests/min, zero external dependencies)
const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of rateBuckets.entries()) {
    if (bucket.resetAt <= now) {
      rateBuckets.delete(ip);
    }
  }
}, RATE_LIMIT_WINDOW_MS).unref();

function rateLimitMiddleware(req, res, next) {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  let bucket = rateBuckets.get(ip);

  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateBuckets.set(ip, bucket);
  }

  bucket.count += 1;
  const remaining = Math.max(0, RATE_LIMIT_MAX_REQUESTS - bucket.count);
  res.setHeader('X-RateLimit-Limit', String(RATE_LIMIT_MAX_REQUESTS));
  res.setHeader('X-RateLimit-Remaining', String(remaining));

  if (bucket.count > RATE_LIMIT_MAX_REQUESTS) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: 'Too many requests. Please slow down and try again shortly.'
    });
  }

  next();
}

// Constant-time password comparison via SHA-256 digest
function verifyAppPassword(candidate) {
  if (!APP_PASSWORD) return true;
  if (typeof candidate !== 'string' || !candidate) return false;
  const expectedHash = crypto.createHash('sha256').update(APP_PASSWORD).digest();
  const actualHash = crypto.createHash('sha256').update(candidate).digest();
  return crypto.timingSafeEqual(expectedHash, actualHash);
}

function extractSuppliedPassword(req) {
  const headerPw = req.get('X-App-Password');
  if (headerPw) return headerPw;

  const authHeader = req.get('Authorization');
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }

  if (typeof req.query.pw === 'string') return req.query.pw;
  if (typeof req.query.password === 'string') return req.query.password;
  return '';
}

function authMiddleware(req, res, next) {
  if (!APP_PASSWORD) return next();
  const supplied = extractSuppliedPassword(req);
  if (!verifyAppPassword(supplied)) {
    return res.status(401).json({
      error: 'Authentication required',
      authRequired: true
    });
  }
  next();
}

// CORS headers for API responses (avoiding wildcard on authenticated endpoints)
function applyCorsHeaders(req, res) {
  const origin = req.get('Origin');
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else if (!APP_PASSWORD) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Authorization, X-App-Password');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
}

app.use('/api', (req, res, next) => {
  applyCorsHeaders(req, res);
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  next();
});

app.use('/api', rateLimitMiddleware);

// Health and auth endpoints (unauthenticated)
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', authRequired: Boolean(APP_PASSWORD) });
});

app.get('/api/auth/status', (req, res) => {
  res.json({ authRequired: Boolean(APP_PASSWORD) });
});

app.post('/api/auth/verify', (req, res) => {
  if (!APP_PASSWORD) {
    return res.json({ ok: true, authRequired: false });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!verifyAppPassword(password)) {
    return res.status(401).json({ ok: false, error: 'Incorrect password' });
  }
  return res.json({ ok: true, authRequired: true });
});

// Protect all remaining /api/* routes if APP_PASSWORD is set
app.use('/api', authMiddleware);

// --- Helpers for defensive InnerTube data normalization ---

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
  if (Array.isArray(source)) {
    list = source;
  } else if (Array.isArray(source?.contents)) {
    list = source.contents;
  } else if (Array.isArray(source?.thumbnails)) {
    list = source.thumbnails;
  } else if (Array.isArray(source?.thumbnail?.contents)) {
    list = source.thumbnail.contents;
  } else if (Array.isArray(source?.thumbnail)) {
    list = source.thumbnail;
  }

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
    title,
    artists: artists.length ? artists : [{ name: 'Unknown artist', id: '' }],
    album: albumName ? { id: albumId, name: albumName } : null,
    thumbnail,
    durationSeconds
  };
}

function normalizeAlbum(item) {
  if (!item) return null;
  const id = item.id || item.endpoint?.payload?.browseId || '';
  if (!id) return null;
  const artists = normalizeArtists(item);
  return {
    id,
    title: getText(item.title) || 'Untitled album',
    artists,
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
  const authorName = getText(item.author?.name || item.author || item.subtitle) || '';
  return {
    id,
    title: getText(item.title) || 'Untitled playlist',
    author: authorName,
    itemCount: getText(item.item_count) || '',
    thumbnail: pickLargestThumbnail(item),
    itemType: 'playlist'
  };
}

function extractShelfItems(searchResult, key) {
  const shelf = searchResult?.[key] || searchResult?.contents?.find((c) => Array.isArray(c?.contents) && c.contents.length);
  return Array.isArray(shelf?.contents) ? shelf.contents : [];
}

// --- Music Browse & Search Routes ---

app.get('/api/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const rawType = typeof req.query.type === 'string' ? req.query.type.trim().toLowerCase() : 'all';
  const validTypes = new Set(['all', 'song', 'album', 'artist', 'playlist']);
  const type = validTypes.has(rawType) ? rawType : 'all';

  if (!q) {
    return res.status(400).json({ error: 'Search query (q) is required' });
  }

  try {
    const yt = await getInnertube();

    if (type !== 'all') {
      const result = await yt.music.search(q, { type });
      const rawItems = extractShelfItems(result, `${type}s`);
      let normalized = [];

      if (type === 'song') {
        normalized = rawItems.map((item) => normalizeSong(item)).filter(Boolean);
      } else if (type === 'album') {
        normalized = rawItems.map(normalizeAlbum).filter(Boolean);
      } else if (type === 'artist') {
        normalized = rawItems.map(normalizeArtist).filter(Boolean);
      } else if (type === 'playlist') {
        normalized = rawItems.map(normalizePlaylist).filter(Boolean);
      }

      return res.json({
        query: q,
        type,
        items: normalized,
        [`${type}s`]: normalized
      });
    }

    // Run filtered searches in parallel for reliable categorized results in youtubei.js v18+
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

    return res.json({
      query: q,
      type: 'all',
      songs,
      albums,
      artists,
      playlists
    });
  } catch (err) {
    console.error('[KZCORD] /api/search error:', err?.message || err);
    return res.status(502).json({
      error: 'Unable to search YouTube Music right now. Please try again.'
    });
  }
});

app.get('/api/suggest', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    return res.json({ suggestions: [] });
  }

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

    // 1. Try built-in YTMusic search suggestions helper
    try {
      const sections = await yt.music.getSearchSuggestions(q);
      if (Array.isArray(sections)) {
        for (const section of sections) {
          for (const item of section?.contents || []) {
            addSuggestion(getText(item?.suggestion || item?.title));
          }
        }
      }
    } catch {
      // Fall through to raw YTMusic suggestions endpoint
    }

    // 2. Fallback: raw YTMusic /music/get_search_suggestions parser
    if (!suggestions.length) {
      try {
        const raw = await yt.actions.execute('/music/get_search_suggestions', {
          input: q,
          client: 'YTMUSIC',
          parse: false
        });
        const walk = (node) => {
          if (!node || typeof node !== 'object' || suggestions.length >= 8) return;
          if (Array.isArray(node.searchSuggestionRenderer?.suggestion?.runs)) {
            addSuggestion(node.searchSuggestionRenderer.suggestion.runs.map((r) => r.text || '').join(''));
          }
          for (const val of Object.values(node)) {
            walk(val);
          }
        };
        walk(raw?.data);
      } catch {
        // Fall through to standard YouTube suggestions
      }
    }

    // 3. Final fallback: standard YouTube search suggestions
    if (!suggestions.length) {
      try {
        const ytSug = await yt.getSearchSuggestions(q);
        for (const s of ytSug || []) {
          addSuggestion(s);
        }
      } catch {
        // Ignore and return empty list
      }
    }

    return res.json({ suggestions: suggestions.slice(0, 8) });
  } catch (err) {
    console.error('[KZCORD] /api/suggest error:', err?.message || err);
    return res.json({ suggestions: [] });
  }
});

app.get('/api/album/:id', async (req, res) => {
  const id = (req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,120}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid album ID' });
  }

  try {
    const yt = await getInnertube();
    const album = await yt.music.getAlbum(id);
    const header = album?.header;
    const title = getText(header?.title) || 'Album';
    const thumbnail = pickLargestThumbnail(header) || pickLargestThumbnail(album?.background);
    const subtitle = getText(header?.subtitle);
    const secondSubtitle = getText(header?.second_subtitle);
    const strapline = getText(header?.strapline_text_one);

    const albumMeta = { id, name: title };
    const tracks = (album?.contents || [])
      .map((item) => normalizeSong(item, albumMeta, thumbnail))
      .filter(Boolean);

    return res.json({
      id,
      title,
      artist: strapline || subtitle || '',
      subtitle: [subtitle, secondSubtitle].filter(Boolean).join(' · '),
      thumbnail,
      tracks
    });
  } catch (err) {
    console.error('[KZCORD] /api/album error:', err?.message || err);
    return res.status(502).json({ error: 'Failed to load album details.' });
  }
});

app.get('/api/playlist/:id', async (req, res) => {
  const id = (req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,120}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid playlist ID' });
  }

  try {
    const yt = await getInnertube();
    let playlist = await yt.music.getPlaylist(id);
    const header = playlist?.header;
    const title = getText(header?.title) || 'Playlist';
    const thumbnail = pickLargestThumbnail(header) || pickLargestThumbnail(playlist?.background);
    const subtitle = getText(header?.subtitle);
    const secondSubtitle = getText(header?.second_subtitle);
    const author = getText(header?.strapline_text_one);

    const rawItems = [...(playlist?.items || [])];
    // Fetch one continuation page if available so larger playlists feel complete
    if (playlist?.has_continuation && rawItems.length < 100) {
      try {
        const nextPage = await playlist.getContinuation();
        rawItems.push(...(nextPage?.items || []));
      } catch {
        // Keep initial items if continuation fails
      }
    }

    const tracks = rawItems
      .filter((item) => item?.type !== 'ContinuationItem')
      .map((item) => normalizeSong(item, null, thumbnail))
      .filter(Boolean);

    return res.json({
      id,
      title,
      author,
      subtitle: [subtitle, secondSubtitle].filter(Boolean).join(' · '),
      thumbnail: thumbnail || tracks[0]?.thumbnail || '',
      tracks
    });
  } catch (err) {
    console.error('[KZCORD] /api/playlist error:', err?.message || err);
    return res.status(502).json({ error: 'Failed to load playlist details.' });
  }
});

app.get('/api/artist/:id', async (req, res) => {
  const id = (req.params.id || '').trim();
  if (!/^[a-zA-Z0-9_-]{2,120}$/.test(id)) {
    return res.status(400).json({ error: 'Invalid artist ID' });
  }

  try {
    const yt = await getInnertube();
    const artist = await yt.music.getArtist(id);
    const header = artist?.header;
    const name = getText(header?.title) || 'Artist';
    const description = getText(header?.description) || '';
    const thumbnail = pickLargestThumbnail(header);

    const topSongs = [];
    const albums = [];
    const playlists = [];
    const relatedArtists = [];

    for (const section of artist?.sections || []) {
      const sectionTitle = getText(section?.title || section?.header?.title).toLowerCase();
      const contents = section?.contents || [];

      if (section?.type === 'MusicShelf') {
        for (const item of contents) {
          const song = normalizeSong(item);
          if (song) topSongs.push(song);
        }
        continue;
      }

      for (const item of contents) {
        const itemType = item?.item_type || '';
        if (itemType === 'album' || sectionTitle.includes('album') || sectionTitle.includes('single')) {
          const alb = normalizeAlbum(item);
          if (alb) albums.push(alb);
        } else if (itemType === 'playlist' || sectionTitle.includes('playlist') || sectionTitle.includes('featured')) {
          const pl = normalizePlaylist(item);
          if (pl) playlists.push(pl);
        } else if (itemType === 'artist' || sectionTitle.includes('fans')) {
          const rel = normalizeArtist(item);
          if (rel) relatedArtists.push(rel);
        } else if (itemType === 'song' || itemType === 'video') {
          const song = normalizeSong(item);
          if (song) topSongs.push(song);
        }
      }
    }

    return res.json({
      id,
      name,
      description,
      thumbnail,
      topSongs,
      albums,
      playlists,
      relatedArtists
    });
  } catch (err) {
    console.error('[KZCORD] /api/artist error:', err?.message || err);
    return res.status(502).json({ error: 'Failed to load artist details.' });
  }
});

// --- Audio Stream Resolution & Range-Forwarding Proxy ---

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

// Fail fast instead of hanging forever when YouTube does not answer
function withTimeout(promise, ms, label) {
  let t;
  const timeout = new Promise((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out after ${ms / 1000}s`)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

async function resolveAudioStream(videoId, forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh) {
    const cached = streamCache.get(videoId);
    if (cached && cached.expiresAt > now) {
      return cached;
    }
  } else {
    streamCache.delete(videoId);
  }

  if (inFlightStreams.has(videoId)) {
    return inFlightStreams.get(videoId);
  }

  const promise = (async () => {
    const yt = await withTimeout(getInnertube(), 20000, 'InnerTube startup');
    const errors = [];

    // 1. Try preferred mp4 audio format across clients in order: IOS, ANDROID, TV, WEB
    for (const client of CLIENTS_ORDER) {
      try {
        const format = await withTimeout(yt.getStreamingData(videoId, {
          type: 'audio',
          quality: 'best',
          format: 'mp4',
          client
        }), 9000, `${client}`);
        if (format?.url && isAllowedMediaUrl(format.url)) {
          const entry = {
            url: format.url,
            mimeType: format.mime_type?.split(';')[0] || 'audio/mp4',
            client,
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS
          };
          streamCache.set(videoId, entry);
          return entry;
        }
      } catch (err) {
        errors.push(`${client}(mp4): ${err?.message || err}`);
      }
    }

    // 2. Secondary attempt: allow any audio codec/container (e.g. webm/opus) across clients
    for (const client of CLIENTS_ORDER) {
      try {
        const format = await withTimeout(yt.getStreamingData(videoId, {
          type: 'audio',
          quality: 'best',
          client
        }), 9000, `${client}`);
        if (format?.url && isAllowedMediaUrl(format.url)) {
          const entry = {
            url: format.url,
            mimeType: format.mime_type?.split(';')[0] || 'audio/mp4',
            client,
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS
          };
          streamCache.set(videoId, entry);
          return entry;
        }
      } catch (err) {
        errors.push(`${client}(any): ${err?.message || err}`);
      }
    }

    // 3. Optional last fallback: yt-dlp binary if installed on the host
    if (await hasYtDlp()) {
      try {
        const { stdout } = await execFileAsync(
          'yt-dlp',
          ['-f', 'bestaudio', '-g', '--no-playlist', videoId],
          { timeout: 15000 }
        );
        const resolvedUrl = stdout.trim().split(/\r?\n/)[0]?.trim();
        if (resolvedUrl && isAllowedMediaUrl(resolvedUrl)) {
          const entry = {
            url: resolvedUrl,
            mimeType: 'audio/mp4',
            client: 'yt-dlp',
            expiresAt: Date.now() + STREAM_CACHE_TTL_MS
          };
          streamCache.set(videoId, entry);
          return entry;
        }
      } catch (err) {
        errors.push(`yt-dlp: ${err?.message || err}`);
      }
    }

    throw new Error(errors.join(' | ') || 'No playable audio format found');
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
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    return res.status(400).json({ error: 'Invalid video ID' });
  }

  const rawRange = req.get('Range');
  const rangeHeader = rawRange && /^bytes=\d*-\d*$/.test(rawRange.trim())
    ? rawRange.trim()
    : 'bytes=0-';

  const controller = new AbortController();
  req.on('close', () => controller.abort());

  try {
    let resolved = await resolveAudioStream(videoId, false);
    let upstream = await fetch(resolved.url, {
      headers: {
        Range: rangeHeader,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
      },
      signal: controller.signal
    });

    // If cached URL expired upstream (403/410), invalidate and re-resolve once
    if (upstream.status === 403 || upstream.status === 410) {
      await upstream.body?.cancel().catch(() => {});
      resolved = await resolveAudioStream(videoId, true);
      upstream = await fetch(resolved.url, {
        headers: {
          Range: rangeHeader,
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        },
        signal: controller.signal
      });
    }

    if (!upstream.ok && upstream.status !== 206) {
      await upstream.body?.cancel().catch(() => {});
      return res.status(502).json({
        error: 'Upstream audio stream returned an error',
        status: upstream.status
      });
    }

    const status = upstream.status === 206 ? 206 : 200;
    const contentType = upstream.headers.get('content-type') || resolved.mimeType || 'audio/mp4';
    const contentLength = upstream.headers.get('content-length');
    const contentRange = upstream.headers.get('content-range');

    res.status(status);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    if (contentLength) res.setHeader('Content-Length', contentLength);
    if (contentRange) res.setHeader('Content-Range', contentRange);

    if (!upstream.body) {
      return res.status(502).json({ error: 'Upstream stream body was empty' });
    }

    const nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', (streamErr) => {
      if (streamErr?.name !== 'AbortError' && !res.headersSent) {
        res.status(502).json({ error: 'Audio stream interrupted' });
      } else {
        res.destroy();
      }
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (err?.name === 'AbortError') return;
    console.error(`[KZCORD] /api/stream/${videoId} failed:`, err?.message || err);
    if (!res.headersSent) {
      return res.status(502).json({
        error: 'Could not resolve or stream this track from YouTube Music.',
        detail: err?.message || 'Unknown stream error'
      });
    }
  }
});

// Serve static frontend from /public
const publicDir = path.join(__dirname, 'public');
app.use(express.static(publicDir, {
  extensions: ['html']
}));

// Fallback to SPA shell for unknown non-API GET routes
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  return res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`KZCORD listening on http://0.0.0.0:${PORT}`);
  if (APP_PASSWORD) {
    console.log('KZCORD private password protection is ENABLED.');
  }
});
