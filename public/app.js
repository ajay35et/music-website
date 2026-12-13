// KZCORD — Redwave Vanilla JS Music Client

const STORAGE_KEYS = {
  PASSWORD: 'kzcord_app_password',
  LIKED: 'kzcord_liked_songs',
  PLAYLISTS: 'kzcord_playlists',
  RECENT: 'kzcord_recently_played',
  PLAYER: 'kzcord_player_state'
};

const MOOD_CHIPS = [
  'Bollywood hits',
  'Punjabi',
  'Lo-fi',
  'Hip-hop',
  'Romantic',
  'Workout',
  'Devotional',
  'English pop'
];

const state = {
  authRequired: false,
  password: localStorage.getItem(STORAGE_KEYS.PASSWORD) || '',
  likedSongs: loadJson(STORAGE_KEYS.LIKED, []),
  playlists: loadJson(STORAGE_KEYS.PLAYLISTS, []),
  recentlyPlayed: loadJson(STORAGE_KEYS.RECENT, []),

  // Navigation
  route: { name: 'home' },
  backStack: [],
  forwardStack: [],

  // Home & Search caches
  activeMood: MOOD_CHIPS[0],
  moodCache: new Map(),
  moodLoading: false,
  moodError: '',
  searchQuery: '',
  searchFilter: 'all',
  searchData: null,
  searchLoading: false,
  searchError: '',
  suggestions: [],
  suggestionIndex: -1,

  // Detail page state
  detailLoading: false,
  detailError: '',
  detailData: null,

  // Player state
  queue: [],
  queueIndex: -1,
  shuffle: false,
  repeat: 'off', // 'off' | 'all' | 'one'
  volume: 0.85,
  muted: false,
  isPlaying: false,
  isSeeking: false,
  queueOpen: false,
  mobileFullOpen: false,
  retryVideoId: null,
  retryCount: 0,
  preloadedId: null
};

// Restore persisted player state
(() => {
  const saved = loadJson(STORAGE_KEYS.PLAYER, null);
  if (saved && typeof saved === 'object') {
    if (Array.isArray(saved.queue)) state.queue = saved.queue;
    if (typeof saved.queueIndex === 'number') state.queueIndex = saved.queueIndex;
    if (typeof saved.shuffle === 'boolean') state.shuffle = saved.shuffle;
    if (['off', 'all', 'one'].includes(saved.repeat)) state.repeat = saved.repeat;
    if (typeof saved.volume === 'number') state.volume = Math.min(1, Math.max(0, saved.volume));
    if (typeof saved.muted === 'boolean') state.muted = saved.muted;
  }
})();

// --- DOM References ---
const dom = {
  authGate: document.getElementById('auth-gate'),
  authForm: document.getElementById('auth-form'),
  authInput: document.getElementById('auth-password-input'),
  authError: document.getElementById('auth-error'),
  appShell: document.getElementById('app-shell'),
  playerBar: document.getElementById('player-bar'),
  mobileNav: document.getElementById('mobile-nav'),

  brandHomeBtn: document.getElementById('brand-home-btn'),
  sidebarPlaylists: document.getElementById('sidebar-playlists'),
  sidebarLikedCount: document.getElementById('sidebar-liked-count'),
  newPlaylistBtn: document.getElementById('new-playlist-btn'),
  sidebarFooter: document.getElementById('sidebar-footer'),
  lockAppBtn: document.getElementById('lock-app-btn'),

  navBackBtn: document.getElementById('nav-back-btn'),
  navForwardBtn: document.getElementById('nav-forward-btn'),
  topbarSearchForm: document.getElementById('topbar-search-form'),
  topbarSearchInput: document.getElementById('topbar-search-input'),
  topbarSearchClear: document.getElementById('topbar-search-clear'),
  topbarSuggestions: document.getElementById('topbar-suggestions'),
  mainScroll: document.getElementById('main-scroll'),
  viewRoot: document.getElementById('view-root'),

  queuePanel: document.getElementById('queue-panel'),
  queueBody: document.getElementById('queue-body'),
  queueClearBtn: document.getElementById('queue-clear-btn'),
  queueCloseBtn: document.getElementById('queue-close-btn'),

  audio: window.KZ_AUDIO,
  playerTrackTrigger: document.getElementById('player-track-trigger'),
  playerArt: document.getElementById('player-art'),
  playerArtFallback: document.getElementById('player-art-fallback'),
  playerTitle: document.getElementById('player-title'),
  playerArtist: document.getElementById('player-artist'),
  playerLikeBtn: document.getElementById('player-like-btn'),
  playerShuffleBtn: document.getElementById('player-shuffle-btn'),
  playerPrevBtn: document.getElementById('player-prev-btn'),
  playerPlayBtn: document.getElementById('player-play-btn'),
  playerPlayIcon: document.getElementById('player-play-icon'),
  playerPauseIcon: document.getElementById('player-pause-icon'),
  playerNextBtn: document.getElementById('player-next-btn'),
  playerRepeatBtn: document.getElementById('player-repeat-btn'),
  playerRepeatOne: document.getElementById('player-repeat-one'),
  playerCurrentTime: document.getElementById('player-current-time'),
  playerSeek: document.getElementById('player-seek'),
  playerDuration: document.getElementById('player-duration'),
  playerQueueBtn: document.getElementById('player-queue-btn'),
  playerMuteBtn: document.getElementById('player-mute-btn'),
  volumeIconHigh: document.getElementById('volume-icon-high'),
  volumeIconMuted: document.getElementById('volume-icon-muted'),
  playerVolume: document.getElementById('player-volume'),

  mobileMiniProgressFill: document.getElementById('mobile-mini-progress-fill'),
  mobileMiniLike: document.getElementById('mobile-mini-like'),
  mobileMiniPlay: document.getElementById('mobile-mini-play'),
  mobileMiniPlayIcon: document.getElementById('mobile-mini-play-icon'),
  mobileMiniPauseIcon: document.getElementById('mobile-mini-pause-icon'),

  mobileFullPlayer: document.getElementById('mobile-full-player'),
  mfpCloseBtn: document.getElementById('mfp-close-btn'),
  mfpQueueBtn: document.getElementById('mfp-queue-btn'),
  mfpArt: document.getElementById('mfp-art'),
  mfpArtFallback: document.getElementById('mfp-art-fallback'),
  mfpTitle: document.getElementById('mfp-title'),
  mfpArtist: document.getElementById('mfp-artist'),
  mfpLikeBtn: document.getElementById('mfp-like-btn'),
  mfpSeek: document.getElementById('mfp-seek'),
  mfpCurrentTime: document.getElementById('mfp-current-time'),
  mfpDuration: document.getElementById('mfp-duration'),
  mfpShuffleBtn: document.getElementById('mfp-shuffle-btn'),
  mfpPrevBtn: document.getElementById('mfp-prev-btn'),
  mfpPlayBtn: document.getElementById('mfp-play-btn'),
  mfpPlayIcon: document.getElementById('mfp-play-icon'),
  mfpPauseIcon: document.getElementById('mfp-pause-icon'),
  mfpNextBtn: document.getElementById('mfp-next-btn'),
  mfpRepeatBtn: document.getElementById('mfp-repeat-btn'),
  mfpRepeatOne: document.getElementById('mfp-repeat-one'),

  modal: document.getElementById('playlist-modal'),
  modalTitle: document.getElementById('modal-title'),
  modalCloseBtn: document.getElementById('modal-close-btn'),
  modalForm: document.getElementById('modal-form'),
  modalDescription: document.getElementById('modal-description'),
  modalInputWrap: document.getElementById('modal-input-wrap'),
  modalInput: document.getElementById('modal-input'),
  modalCancelBtn: document.getElementById('modal-cancel-btn'),
  modalSubmitBtn: document.getElementById('modal-submit-btn'),

  contextMenu: document.getElementById('context-menu'),
  toastContainer: document.getElementById('toast-container')
};

// --- Utilities (Storage, Escaping, Formatting) ---

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues
  }
}

function safeUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return '';
}

function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val === undefined || val === null || val === false) continue;
    if (key === 'className') {
      node.className = val;
    } else if (key === 'textContent') {
      node.textContent = val;
    } else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (key === 'dataset' && typeof val === 'object') {
      for (const [dKey, dVal] of Object.entries(val)) {
        node.dataset[dKey] = String(dVal);
      }
    } else if (val === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(val));
    }
  }
  const items = Array.isArray(children) ? children : [children];
  for (const child of items) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else {
      node.appendChild(child);
    }
  }
  return node;
}

function createSvg(paths, className = 'icon', viewBox = '0 0 24 24') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  for (const p of paths) {
    const child = document.createElementNS('http://www.w3.org/2000/svg', p.tag || 'path');
    for (const [k, v] of Object.entries(p)) {
      if (k !== 'tag') child.setAttribute(k, v);
    }
    svg.appendChild(child);
  }
  return svg;
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function formatArtistsText(track) {
  if (!Array.isArray(track?.artists) || !track.artists.length) return 'Unknown artist';
  return track.artists.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown artist';
}

function showToast(message, isError = false) {
  const toast = el('div', {
    className: `toast${isError ? ' toast-error' : ''}`,
    textContent: message
  });
  dom.toastContainer.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 3600);
}

// --- API Client ---

async function apiFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (state.password) {
    headers.set('X-App-Password', state.password);
  }
  const res = await fetch(url, { ...options, headers });
  if (res.status === 401 && state.authRequired) {
    state.password = '';
    localStorage.removeItem(STORAGE_KEYS.PASSWORD);
    showAuthGate('Session locked. Please enter the password.');
    throw new Error('Authentication required');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function buildStreamUrl(videoId) {
  const base = `/api/stream/${encodeURIComponent(videoId)}`;
  if (state.authRequired && state.password) {
    return `${base}?pw=${encodeURIComponent(state.password)}`;
  }
  return base;
}

// --- Auth Flow ---

function showAuthGate(errorMessage = '') {
  dom.authGate.classList.remove('hidden');
  dom.appShell.classList.add('hidden');
  dom.playerBar.classList.add('hidden');
  dom.mobileNav.classList.add('hidden');
  if (errorMessage) {
    dom.authError.textContent = errorMessage;
    dom.authError.classList.remove('hidden');
  } else {
    dom.authError.classList.add('hidden');
  }
  setTimeout(() => dom.authInput.focus(), 50);
}

function unlockShell() {
  dom.authGate.classList.add('hidden');
  dom.appShell.classList.remove('hidden');
  dom.playerBar.classList.remove('hidden');
  dom.mobileNav.classList.remove('hidden');
  if (state.authRequired) {
    dom.sidebarFooter.classList.remove('hidden');
  } else {
    dom.sidebarFooter.classList.add('hidden');
  }
}

dom.authForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const candidate = dom.authInput.value.trim();
  if (!candidate) return;
  dom.authError.classList.add('hidden');
  try {
    const res = await fetch('/api/auth/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: candidate })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) {
      dom.authError.textContent = data.error || 'Incorrect password';
      dom.authError.classList.remove('hidden');
      return;
    }
    state.password = candidate;
    localStorage.setItem(STORAGE_KEYS.PASSWORD, candidate);
    dom.authInput.value = '';
    unlockShell();
    startApp();
  } catch {
    dom.authError.textContent = 'Could not reach server. Please try again.';
    dom.authError.classList.remove('hidden');
  }
});

dom.lockAppBtn.addEventListener('click', () => {
  state.password = '';
  localStorage.removeItem(STORAGE_KEYS.PASSWORD);
  dom.audio.pause();
  showAuthGate('');
});

// --- Artwork Helper (with Zero-Broken-Image fallback) ---

function createArtElement(url, altText, className = 'card-art', fallbackClass = 'art-fallback') {
  const validUrl = safeUrl(url);
  const wrap = el('div', { className: 'art-inner', style: 'width:100%;height:100%;' });

  const fallback = el('div', { className: fallbackClass }, [
    createSvg([
      { d: 'M9 18V5l12-2v13', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      { tag: 'circle', cx: '6', cy: '18', r: '3', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
      { tag: 'circle', cx: '18', cy: '16', r: '3', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' }
    ], '')
  ]);

  if (!validUrl) {
    wrap.appendChild(fallback);
    return wrap;
  }

  const img = el('img', {
    className,
    src: validUrl,
    alt: altText || '',
    loading: 'lazy',
    referrerpolicy: 'no-referrer'
  });
  img.addEventListener('error', () => {
    img.replaceWith(fallback);
  });
  wrap.appendChild(img);
  return wrap;
}

// --- Library: Liked Songs & Custom Playlists ---

function isTrackLiked(videoId) {
  return state.likedSongs.some((t) => t.id === videoId);
}

function toggleLikeTrack(track) {
  if (!track?.id) return;
  const idx = state.likedSongs.findIndex((t) => t.id === track.id);
  if (idx >= 0) {
    state.likedSongs.splice(idx, 1);
    showToast('Removed from Liked Songs');
  } else {
    state.likedSongs.unshift({
      id: track.id,
      title: track.title,
      artists: track.artists,
      album: track.album || null,
      thumbnail: track.thumbnail || '',
      durationSeconds: track.durationSeconds || 0
    });
    showToast('Added to Liked Songs');
  }
  saveJson(STORAGE_KEYS.LIKED, state.likedSongs);
  syncSidebar();
  syncPlayerLikeState();
  if (state.route.name === 'liked') {
    renderCurrentView();
  }
}

function createPlaylist(name, initialTrack = null) {
  const clean = name.trim();
  if (!clean) return null;
  const playlist = {
    id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: clean,
    tracks: initialTrack ? [initialTrack] : []
  };
  state.playlists.unshift(playlist);
  saveJson(STORAGE_KEYS.PLAYLISTS, state.playlists);
  syncSidebar();
  showToast(initialTrack ? `Added to "${clean}"` : `Created playlist "${clean}"`);
  return playlist;
}

function renamePlaylist(playlistId, newName) {
  const pl = state.playlists.find((p) => p.id === playlistId);
  const clean = newName.trim();
  if (!pl || !clean) return;
  pl.name = clean;
  saveJson(STORAGE_KEYS.PLAYLISTS, state.playlists);
  syncSidebar();
  if (state.route.name === 'playlist' && state.route.id === playlistId) {
    renderCurrentView();
  }
  showToast(`Renamed to "${clean}"`);
}

function deletePlaylist(playlistId) {
  const idx = state.playlists.findIndex((p) => p.id === playlistId);
  if (idx < 0) return;
  const [removed] = state.playlists.splice(idx, 1);
  saveJson(STORAGE_KEYS.PLAYLISTS, state.playlists);
  syncSidebar();
  showToast(`Deleted "${removed.name}"`);
  if (state.route.name === 'playlist' && state.route.id === playlistId) {
    navigateTo({ name: 'home' });
  } else if (state.route.name === 'library') {
    renderCurrentView();
  }
}

function addTrackToPlaylist(playlistId, track) {
  const pl = state.playlists.find((p) => p.id === playlistId);
  if (!pl || !track?.id) return;
  if (pl.tracks.some((t) => t.id === track.id)) {
    showToast(`Already in "${pl.name}"`);
    return;
  }
  pl.tracks.push({
    id: track.id,
    title: track.title,
    artists: track.artists,
    album: track.album || null,
    thumbnail: track.thumbnail || '',
    durationSeconds: track.durationSeconds || 0
  });
  saveJson(STORAGE_KEYS.PLAYLISTS, state.playlists);
  syncSidebar();
  if (state.route.name === 'playlist' && state.route.id === playlistId) {
    renderCurrentView();
  }
  showToast(`Added to "${pl.name}"`);
}

function removeTrackFromPlaylist(playlistId, trackId) {
  const pl = state.playlists.find((p) => p.id === playlistId);
  if (!pl) return;
  pl.tracks = pl.tracks.filter((t) => t.id !== trackId);
  saveJson(STORAGE_KEYS.PLAYLISTS, state.playlists);
  syncSidebar();
  if (state.route.name === 'playlist' && state.route.id === playlistId) {
    renderCurrentView();
  }
  showToast('Removed from playlist');
}

function recordRecentlyPlayed(track) {
  if (!track?.id) return;
  const filtered = state.recentlyPlayed.filter((t) => t.id !== track.id);
  filtered.unshift({
    id: track.id,
    title: track.title,
    artists: track.artists,
    album: track.album || null,
    thumbnail: track.thumbnail || '',
    durationSeconds: track.durationSeconds || 0
  });
  state.recentlyPlayed = filtered.slice(0, 16);
  saveJson(STORAGE_KEYS.RECENT, state.recentlyPlayed);
}

// --- Modal System (Create / Rename / Delete Playlist) ---

let activeModalSubmit = null;

function openModal({ title, description = '', inputValue = '', placeholder = '', submitLabel = 'Save', showInput = true, onSubmit }) {
  dom.modalTitle.textContent = title;
  dom.modalSubmitBtn.textContent = submitLabel;
  if (description) {
    dom.modalDescription.textContent = description;
    dom.modalDescription.classList.remove('hidden');
  } else {
    dom.modalDescription.classList.add('hidden');
  }
  if (showInput) {
    dom.modalInputWrap.classList.remove('hidden');
    dom.modalInput.value = inputValue;
    dom.modalInput.placeholder = placeholder;
    dom.modalInput.required = true;
  } else {
    dom.modalInputWrap.classList.add('hidden');
    dom.modalInput.required = false;
  }
  activeModalSubmit = onSubmit;
  dom.modal.classList.remove('hidden');
  setTimeout(() => {
    if (showInput) {
      dom.modalInput.focus();
      dom.modalInput.select();
    } else {
      dom.modalSubmitBtn.focus();
    }
  }, 20);
}

function closeModal() {
  dom.modal.classList.add('hidden');
  activeModalSubmit = null;
}

dom.modalCloseBtn.addEventListener('click', closeModal);
dom.modalCancelBtn.addEventListener('click', closeModal);
dom.modal.addEventListener('click', (e) => {
  if (e.target === dom.modal) closeModal();
});
dom.modalForm.addEventListener('submit', (e) => {
  e.preventDefault();
  if (typeof activeModalSubmit === 'function') {
    activeModalSubmit(dom.modalInput.value);
  }
  closeModal();
});

dom.newPlaylistBtn.addEventListener('click', () => {
  openModal({
    title: 'New playlist',
    placeholder: 'Late night drives',
    submitLabel: 'Create',
    onSubmit: (val) => {
      const pl = createPlaylist(val);
      if (pl) navigateTo({ name: 'playlist', id: pl.id });
    }
  });
});

// --- Context Menu ("..." on Tracks) ---

function closeContextMenu() {
  dom.contextMenu.classList.add('hidden');
  dom.contextMenu.replaceChildren();
}

function openTrackContextMenu(track, anchorEl, customPlaylistId = null) {
  closeContextMenu();
  const liked = isTrackLiked(track.id);

  const items = [
    el('button', {
      type: 'button',
      className: 'ctx-item',
      textContent: 'Play next',
      onClick: () => {
        playNextInQueue(track);
        closeContextMenu();
      }
    }),
    el('button', {
      type: 'button',
      className: 'ctx-item',
      textContent: 'Add to queue',
      onClick: () => {
        addToQueue(track);
        closeContextMenu();
      }
    }),
    el('button', {
      type: 'button',
      className: 'ctx-item',
      textContent: liked ? 'Remove from Liked Songs' : 'Like song',
      onClick: () => {
        toggleLikeTrack(track);
        closeContextMenu();
      }
    })
  ];

  if (customPlaylistId) {
    items.push(
      el('button', {
        type: 'button',
        className: 'ctx-item ctx-item-danger',
        textContent: 'Remove from this playlist',
        onClick: () => {
          removeTrackFromPlaylist(customPlaylistId, track.id);
          closeContextMenu();
        }
      })
    );
  }

  items.push(el('div', { className: 'ctx-divider' }));
  items.push(el('div', { className: 'ctx-sub-label', textContent: 'Add to playlist' }));

  const plList = el('div', { className: 'ctx-playlist-scroll' });
  plList.appendChild(
    el('button', {
      type: 'button',
      className: 'ctx-item',
      textContent: '+ New playlist',
      onClick: () => {
        closeContextMenu();
        openModal({
          title: 'New playlist',
          placeholder: 'Playlist name',
          submitLabel: 'Create & add',
          onSubmit: (val) => createPlaylist(val, track)
        });
      }
    })
  );

  for (const pl of state.playlists) {
    if (pl.id === customPlaylistId) continue;
    plList.appendChild(
      el('button', {
        type: 'button',
        className: 'ctx-item',
        textContent: pl.name,
        onClick: () => {
          addTrackToPlaylist(pl.id, track);
          closeContextMenu();
        }
      })
    );
  }

  items.push(plList);
  dom.contextMenu.append(...items);
  dom.contextMenu.classList.remove('hidden');

  const rect = anchorEl.getBoundingClientRect();
  const menuRect = dom.contextMenu.getBoundingClientRect();
  let left = rect.right - menuRect.width;
  let top = rect.bottom + 6;
  if (left < 12) left = 12;
  if (top + menuRect.height > window.innerHeight - 16) {
    top = Math.max(12, rect.top - menuRect.height - 6);
  }
  dom.contextMenu.style.left = `${left}px`;
  dom.contextMenu.style.top = `${top}px`;
}

document.addEventListener('click', (e) => {
  if (!dom.contextMenu.classList.contains('hidden') && !dom.contextMenu.contains(e.target) && !e.target.closest('.track-more-btn')) {
    closeContextMenu();
  }
  if (!dom.topbarSuggestions.classList.contains('hidden') && !e.target.closest('.topbar-search-wrap')) {
    dom.topbarSuggestions.classList.add('hidden');
  }
});

// --- Player Engine & Queue Management ---

function persistPlayerState() {
  saveJson(STORAGE_KEYS.PLAYER, {
    queue: state.queue.slice(0, 150),
    queueIndex: state.queueIndex,
    shuffle: state.shuffle,
    repeat: state.repeat,
    volume: state.volume,
    muted: state.muted
  });
}

function getCurrentTrack() {
  if (state.queueIndex < 0 || state.queueIndex >= state.queue.length) return null;
  return state.queue[state.queueIndex] || null;
}

function setSliderProgress(inputEl, ratio) {
  const pct = Math.max(0, Math.min(100, ratio * 100));
  inputEl.style.setProperty('--progress', `${pct}%`);
}

function syncPlayerUI() {
  const track = getCurrentTrack();
  const playing = state.isPlaying;

  // Toggle play/pause icons across desktop, mini-player, and full-screen mobile player
  dom.playerPlayIcon.classList.toggle('hidden', playing);
  dom.playerPauseIcon.classList.toggle('hidden', !playing);
  dom.mobileMiniPlayIcon.classList.toggle('hidden', playing);
  dom.mobileMiniPauseIcon.classList.toggle('hidden', !playing);
  dom.mfpPlayIcon.classList.toggle('hidden', playing);
  dom.mfpPauseIcon.classList.toggle('hidden', !playing);
  dom.playerPlayBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
  dom.mfpPlayBtn.setAttribute('aria-label', playing ? 'Pause' : 'Play');

  // Shuffle & Repeat
  dom.playerShuffleBtn.classList.toggle('is-active', state.shuffle);
  dom.playerShuffleBtn.setAttribute('aria-pressed', String(state.shuffle));
  dom.mfpShuffleBtn.classList.toggle('is-active', state.shuffle);

  const repeatActive = state.repeat !== 'off';
  dom.playerRepeatBtn.classList.toggle('is-active', repeatActive);
  dom.mfpRepeatBtn.classList.toggle('is-active', repeatActive);
  dom.playerRepeatOne.classList.toggle('hidden', state.repeat !== 'one');
  dom.mfpRepeatOne.classList.toggle('hidden', state.repeat !== 'one');
  dom.playerRepeatBtn.setAttribute('aria-label', `Repeat mode: ${state.repeat}`);

  // Volume
  dom.audio.volume = state.volume;
  dom.audio.muted = state.muted;
  dom.playerVolume.value = String(state.muted ? 0 : state.volume);
  setSliderProgress(dom.playerVolume, state.muted ? 0 : state.volume);
  const isSilent = state.muted || state.volume === 0;
  dom.volumeIconHigh.classList.toggle('hidden', isSilent);
  dom.volumeIconMuted.classList.toggle('hidden', !isSilent);
  dom.playerMuteBtn.setAttribute('aria-label', isSilent ? 'Unmute' : 'Mute');

  if (!track) {
    dom.playerTitle.textContent = 'Not playing';
    dom.playerArtist.textContent = 'Pick a song to start listening';
    dom.mfpTitle.textContent = 'Not playing';
    dom.mfpArtist.textContent = 'Pick a song to start listening';
    dom.playerArt.classList.add('hidden');
    dom.playerArtFallback.classList.remove('hidden');
    dom.mfpArt.classList.add('hidden');
    dom.mfpArtFallback.classList.remove('hidden');
    dom.playerLikeBtn.disabled = true;
    dom.mobileMiniLike.disabled = true;
    dom.mfpLikeBtn.disabled = true;
    syncPlayerLikeState();
    return;
  }

  const artistStr = formatArtistsText(track);
  dom.playerTitle.textContent = track.title;
  dom.playerArtist.textContent = artistStr;
  dom.mfpTitle.textContent = track.title;
  dom.mfpArtist.textContent = artistStr;
  dom.playerLikeBtn.disabled = false;
  dom.mobileMiniLike.disabled = false;
  dom.mfpLikeBtn.disabled = false;

  const artUrl = safeUrl(track.thumbnail);
  if (artUrl) {
    dom.playerArt.src = artUrl;
    dom.playerArt.classList.remove('hidden');
    dom.playerArtFallback.classList.add('hidden');
    dom.mfpArt.src = artUrl;
    dom.mfpArt.classList.remove('hidden');
    dom.mfpArtFallback.classList.add('hidden');
  } else {
    dom.playerArt.classList.add('hidden');
    dom.playerArtFallback.classList.remove('hidden');
    dom.mfpArt.classList.add('hidden');
    dom.mfpArtFallback.classList.remove('hidden');
  }

  syncPlayerLikeState();
  updateMediaSessionMetadata(track);
  renderQueue();
  highlightActiveTrackRows();
}

function syncPlayerLikeState() {
  const track = getCurrentTrack();
  const liked = track ? isTrackLiked(track.id) : false;
  for (const btn of [dom.playerLikeBtn, dom.mobileMiniLike, dom.mfpLikeBtn]) {
    btn.classList.toggle('is-active', liked);
    const path = btn.querySelector('path');
    if (path) {
      path.setAttribute('fill', liked ? 'currentColor' : 'none');
    }
  }
}

function highlightActiveTrackRows() {
  const currentId = getCurrentTrack()?.id || '';
  document.querySelectorAll('.track-row').forEach((row) => {
    row.classList.toggle('is-playing', Boolean(currentId && row.dataset.trackId === currentId));
  });
}

function playTrackAt(index, autoplay = true) {
  if (index < 0 || index >= state.queue.length) return;
  state.queueIndex = index;
  const track = state.queue[index];
  state.retryVideoId = track.id;
  state.retryCount = 0;
  state.preloadedId = null;

  persistPlayerState();
  recordRecentlyPlayed(track);

  dom.audio.src = buildStreamUrl(track.id);
  dom.audio.load();
  clearTimeout(window.__kzStall);
  window.__kzStall = setTimeout(() => { if (dom.audio.readyState < 3) dom.audio.dispatchEvent(new Event('error')); }, 25000);

  dom.playerCurrentTime.textContent = '0:00';
  dom.mfpCurrentTime.textContent = '0:00';
  dom.playerDuration.textContent = formatTime(track.durationSeconds || 0);
  dom.mfpDuration.textContent = formatTime(track.durationSeconds || 0);
  dom.playerSeek.value = '0';
  dom.mfpSeek.value = '0';
  setSliderProgress(dom.playerSeek, 0);
  setSliderProgress(dom.mfpSeek, 0);
  dom.mobileMiniProgressFill.style.width = '0%';

  if (autoplay) {
    dom.audio.play().catch((err) => {
      // Autoplay policies or stream errors are handled cleanly
      if (err?.name !== 'AbortError') {
        state.isPlaying = false;
        syncPlayerUI();
      }
    });
  }
  syncPlayerUI();
}

function playTracks(tracks, startIndex = 0, forceShuffle = false) {
  const list = (tracks || []).filter((t) => t && t.id);
  if (!list.length) {
    showToast('No playable tracks found.', true);
    return;
  }
  state.queue = list.map((t) => ({ ...t }));
  if (forceShuffle) {
    state.shuffle = true;
    const pick = Math.floor(Math.random() * state.queue.length);
    playTrackAt(pick, true);
  } else {
    playTrackAt(Math.max(0, Math.min(startIndex, state.queue.length - 1)), true);
  }
}

function playNextInQueue(track) {
  if (!track?.id) return;
  if (!state.queue.length || state.queueIndex < 0) {
    playTracks([track], 0);
    return;
  }
  state.queue.splice(state.queueIndex + 1, 0, { ...track });
  persistPlayerState();
  renderQueue();
  showToast(`Playing "${track.title}" next`);
}

function addToQueue(track) {
  if (!track?.id) return;
  if (!state.queue.length) {
    playTracks([track], 0);
    return;
  }
  state.queue.push({ ...track });
  persistPlayerState();
  renderQueue();
  showToast(`Added "${track.title}" to queue`);
}

function getNextIndex() {
  if (!state.queue.length) return -1;
  if (state.shuffle && state.queue.length > 1) {
    let next = state.queueIndex;
    while (next === state.queueIndex) {
      next = Math.floor(Math.random() * state.queue.length);
    }
    return next;
  }
  if (state.queueIndex + 1 < state.queue.length) {
    return state.queueIndex + 1;
  }
  if (state.repeat === 'all') {
    return 0;
  }
  return -1;
}

function nextTrack(fromEnded = false) {
  if (!state.queue.length) return;
  if (fromEnded && state.repeat === 'one') {
    dom.audio.currentTime = 0;
    dom.audio.play().catch(() => {});
    return;
  }
  const nextIdx = getNextIndex();
  if (nextIdx >= 0) {
    playTrackAt(nextIdx, true);
  } else {
    state.isPlaying = false;
    syncPlayerUI();
  }
}

function prevTrack() {
  if (!state.queue.length) return;
  if (dom.audio.currentTime > 3) {
    dom.audio.currentTime = 0;
    return;
  }
  if (state.shuffle && state.queue.length > 1) {
    const nextIdx = getNextIndex();
    if (nextIdx >= 0) playTrackAt(nextIdx, true);
    return;
  }
  if (state.queueIndex > 0) {
    playTrackAt(state.queueIndex - 1, true);
  } else if (state.repeat === 'all') {
    playTrackAt(state.queue.length - 1, true);
  } else {
    dom.audio.currentTime = 0;
  }
}

function togglePlayPause() {
  const current = getCurrentTrack();
  if (!current) return;
  if (!dom.audio.src) {
    playTrackAt(state.queueIndex, true);
    return;
  }
  if (dom.audio.paused) {
    dom.audio.play().catch((err) => {
      if (err?.name !== 'AbortError') {
        showToast('Could not start playback.', true);
      }
    });
  } else {
    dom.audio.pause();
  }
}

function toggleShuffle() {
  state.shuffle = !state.shuffle;
  persistPlayerState();
  syncPlayerUI();
}

function cycleRepeat() {
  const order = ['off', 'all', 'one'];
  const idx = order.indexOf(state.repeat);
  state.repeat = order[(idx + 1) % order.length];
  persistPlayerState();
  syncPlayerUI();
}

function toggleMute() {
  state.muted = !state.muted;
  persistPlayerState();
  syncPlayerUI();
}

function preloadNextTrack() {
  const nextIdx = getNextIndex();
  if (nextIdx < 0) return;
  const next = state.queue[nextIdx];
  if (!next?.id || state.preloadedId === next.id) return;
  state.preloadedId = next.id;
  // Warm up the server's stream URL cache with a tiny 1KB range request
  // Preloading is not needed with the YouTube IFrame player.
}

// --- Audio Events ---

dom.audio.addEventListener('play', () => {
  state.isPlaying = true;
  syncPlayerUI();
});

dom.audio.addEventListener('playing', () => {
  state.isPlaying = true;
  syncPlayerUI();
  preloadNextTrack();
});

dom.audio.addEventListener('pause', () => {
  state.isPlaying = false;
  syncPlayerUI();
});

dom.audio.addEventListener('ended', () => {
  nextTrack(true);
});

dom.audio.addEventListener('timeupdate', () => {
  if (state.isSeeking) return;
  const current = dom.audio.currentTime || 0;
  const duration = Number.isFinite(dom.audio.duration) && dom.audio.duration > 0
    ? dom.audio.duration
    : (getCurrentTrack()?.durationSeconds || 0);

  dom.playerCurrentTime.textContent = formatTime(current);
  dom.mfpCurrentTime.textContent = formatTime(current);
  if (duration > 0) {
    dom.playerDuration.textContent = formatTime(duration);
    dom.mfpDuration.textContent = formatTime(duration);
    const ratio = Math.min(1, current / duration);
    const pctVal = String(ratio * 100);
    dom.playerSeek.value = pctVal;
    dom.mfpSeek.value = pctVal;
    setSliderProgress(dom.playerSeek, ratio);
    setSliderProgress(dom.mfpSeek, ratio);
    dom.mobileMiniProgressFill.style.width = `${ratio * 100}%`;
    updateMediaSessionPosition(duration, current);
  }
});

dom.audio.addEventListener('error', () => {
  const current = getCurrentTrack();
  if (!current) return;

  // Retry once before skipping to next track
  if (state.retryVideoId === current.id && state.retryCount < 1) {
    state.retryCount += 1;
    setTimeout(() => {
      if (getCurrentTrack()?.id === current.id) {
        dom.audio.src = `${buildStreamUrl(current.id)}${state.authRequired && state.password ? '&' : '?'}retry=1`;
        dom.audio.load();
        dom.audio.play().catch(() => {});
      }
    }, 600);
    return;
  }

  const nextIdx = getNextIndex();
  if (nextIdx >= 0 && nextIdx !== state.queueIndex) {
    showToast(`Could not play "${current.title}" — skipping to next track`, true);
    playTrackAt(nextIdx, true);
  } else {
    showToast(`Could not stream "${current.title}".`, true);
    state.isPlaying = false;
    syncPlayerUI();
  }
});

// --- Seek & Volume Slider Wiring ---

function wireSeekSlider(slider) {
  slider.addEventListener('input', () => {
    state.isSeeking = true;
    const ratio = Number(slider.value) / 100;
    setSliderProgress(slider, ratio);
    const duration = Number.isFinite(dom.audio.duration) && dom.audio.duration > 0
      ? dom.audio.duration
      : (getCurrentTrack()?.durationSeconds || 0);
    if (duration > 0) {
      const preview = formatTime(duration * ratio);
      dom.playerCurrentTime.textContent = preview;
      dom.mfpCurrentTime.textContent = preview;
    }
  });

  slider.addEventListener('change', () => {
    const ratio = Number(slider.value) / 100;
    const duration = Number.isFinite(dom.audio.duration) && dom.audio.duration > 0
      ? dom.audio.duration
      : 0;
    if (duration > 0) {
      dom.audio.currentTime = duration * ratio;
    }
    state.isSeeking = false;
  });
}

wireSeekSlider(dom.playerSeek);
wireSeekSlider(dom.mfpSeek);

dom.playerVolume.addEventListener('input', () => {
  const val = Number(dom.playerVolume.value);
  state.volume = Math.min(1, Math.max(0, val));
  state.muted = state.volume === 0;
  persistPlayerState();
  syncPlayerUI();
});

// --- Player Button Listeners ---
dom.playerPlayBtn.addEventListener('click', togglePlayPause);
dom.mobileMiniPlay.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePlayPause();
});
dom.mfpPlayBtn.addEventListener('click', togglePlayPause);

dom.playerNextBtn.addEventListener('click', () => nextTrack(false));
dom.mfpNextBtn.addEventListener('click', () => nextTrack(false));
dom.playerPrevBtn.addEventListener('click', prevTrack);
dom.mfpPrevBtn.addEventListener('click', prevTrack);

dom.playerShuffleBtn.addEventListener('click', toggleShuffle);
dom.mfpShuffleBtn.addEventListener('click', toggleShuffle);
dom.playerRepeatBtn.addEventListener('click', cycleRepeat);
dom.mfpRepeatBtn.addEventListener('click', cycleRepeat);
dom.playerMuteBtn.addEventListener('click', toggleMute);

const handleLikeCurrent = () => {
  const track = getCurrentTrack();
  if (track) toggleLikeTrack(track);
};
dom.playerLikeBtn.addEventListener('click', handleLikeCurrent);
dom.mobileMiniLike.addEventListener('click', (e) => {
  e.stopPropagation();
  handleLikeCurrent();
});
dom.mfpLikeBtn.addEventListener('click', handleLikeCurrent);

// Mobile mini-player expand / collapse
dom.playerTrackTrigger.addEventListener('click', () => {
  if (window.innerWidth < 768) {
    state.mobileFullOpen = true;
    dom.mobileFullPlayer.classList.remove('hidden');
  }
});

dom.mfpCloseBtn.addEventListener('click', () => {
  state.mobileFullOpen = false;
  dom.mobileFullPlayer.classList.add('hidden');
});

dom.mfpQueueBtn.addEventListener('click', () => {
  state.mobileFullOpen = false;
  dom.mobileFullPlayer.classList.add('hidden');
  setQueueOpen(true);
});

// --- Media Session API ---

function updateMediaSessionMetadata(track) {
  if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
  const artUrl = safeUrl(track.thumbnail);
  navigator.mediaSession.metadata = new MediaMetadata({
    title: track.title,
    artist: formatArtistsText(track),
    album: track.album?.name || 'KZCORD',
    artwork: artUrl ? [{ src: artUrl, sizes: '512x512', type: 'image/jpeg' }] : []
  });
}

function updateMediaSessionPosition(duration, position) {
  if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') return;
  try {
    navigator.mediaSession.setPositionState({
      duration: Math.max(0, duration),
      playbackRate: dom.audio.playbackRate || 1,
      position: Math.min(Math.max(0, position), duration)
    });
  } catch {
    // Ignore unsupported position state updates
  }
}

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => {
    if (dom.audio.paused) togglePlayPause();
  });
  navigator.mediaSession.setActionHandler('pause', () => {
    if (!dom.audio.paused) togglePlayPause();
  });
  navigator.mediaSession.setActionHandler('nexttrack', () => nextTrack(false));
  navigator.mediaSession.setActionHandler('previoustrack', prevTrack);
  navigator.mediaSession.setActionHandler('seekto', (details) => {
    if (typeof details.seekTime === 'number' && Number.isFinite(dom.audio.duration)) {
      dom.audio.currentTime = Math.max(0, Math.min(dom.audio.duration, details.seekTime));
    }
  });
  navigator.mediaSession.setActionHandler('seekbackward', (details) => {
    const offset = details.seekOffset || 10;
    dom.audio.currentTime = Math.max(0, dom.audio.currentTime - offset);
  });
  navigator.mediaSession.setActionHandler('seekforward', (details) => {
    const offset = details.seekOffset || 10;
    if (Number.isFinite(dom.audio.duration)) {
      dom.audio.currentTime = Math.min(dom.audio.duration, dom.audio.currentTime + offset);
    }
  });
}

// --- Keyboard Shortcuts ---

document.addEventListener('keydown', (e) => {
  const tag = document.activeElement?.tagName?.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || document.activeElement?.isContentEditable) {
    return;
  }
  if (!dom.modal.classList.contains('hidden') || !dom.authGate.classList.contains('hidden')) {
    if (e.key === 'Escape' && !dom.modal.classList.contains('hidden')) closeModal();
    return;
  }

  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayPause();
  } else if (e.shiftKey && e.key === 'ArrowRight') {
    e.preventDefault();
    nextTrack(false);
  } else if (e.shiftKey && e.key === 'ArrowLeft') {
    e.preventDefault();
    prevTrack();
  } else if (e.key === 'm' || e.key === 'M') {
    e.preventDefault();
    toggleMute();
  }
});

// --- Queue Drawer ---

function setQueueOpen(open) {
  state.queueOpen = open;
  dom.queuePanel.classList.toggle('open', open);
  dom.queuePanel.setAttribute('aria-hidden', String(!open));
  dom.playerQueueBtn.classList.toggle('is-active', open);
  dom.playerQueueBtn.setAttribute('aria-expanded', String(open));
  if (open) renderQueue();
}

dom.playerQueueBtn.addEventListener('click', () => setQueueOpen(!state.queueOpen));
dom.queueCloseBtn.addEventListener('click', () => setQueueOpen(false));
dom.queueClearBtn.addEventListener('click', () => {
  const current = getCurrentTrack();
  if (current) {
    state.queue = [current];
    state.queueIndex = 0;
  } else {
    state.queue = [];
    state.queueIndex = -1;
  }
  persistPlayerState();
  renderQueue();
});

function renderQueueItem(track, idx, isCurrent) {
  const item = el('div', { className: `queue-item${isCurrent ? ' is-current' : ''}` });
  const mainBtn = el('button', {
    type: 'button',
    className: 'queue-item-main',
    onClick: () => playTrackAt(idx, true)
  }, [
    el('div', { className: 'queue-item-thumb' }, [createArtElement(track.thumbnail, track.title, 'track-thumb', 'art-fallback art-fallback-sm')]),
    el('div', { className: 'queue-item-text' }, [
      el('span', { className: 'queue-item-title', textContent: track.title }),
      el('span', { className: 'queue-item-artist', textContent: formatArtistsText(track) })
    ])
  ]);

  const removeBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    'aria-label': `Remove ${track.title} from queue`,
    onClick: () => {
      if (idx === state.queueIndex) return;
      state.queue.splice(idx, 1);
      if (idx < state.queueIndex) state.queueIndex -= 1;
      persistPlayerState();
      renderQueue();
    }
  }, [
    createSvg([{ d: 'M18 6 6 18M6 6l12 12', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }], 'icon-sm')
  ]);

  item.append(mainBtn, ...(isCurrent ? [] : [removeBtn]));
  return item;
}

function renderQueue() {
  dom.queueBody.replaceChildren();
  const current = getCurrentTrack();

  if (!state.queue.length) {
    dom.queueBody.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'Queue is empty' }),
        el('p', { className: 'state-copy', textContent: 'Play any song or album to fill your queue.' })
      ])
    );
    return;
  }

  if (current) {
    const nowSection = el('div', {}, [
      el('div', { className: 'queue-section-label', textContent: 'Now playing' }),
      renderQueueItem(current, state.queueIndex, true)
    ]);
    dom.queueBody.appendChild(nowSection);
  }

  const upcoming = state.queue
    .map((t, idx) => ({ track: t, idx }))
    .filter(({ idx }) => idx > state.queueIndex);

  const upSection = el('div', {}, [
    el('div', { className: 'queue-section-label', textContent: 'Next up' })
  ]);

  if (!upcoming.length) {
    upSection.appendChild(el('p', { className: 'sidebar-empty-note', textContent: 'No more tracks queued after this one.' }));
  } else {
    for (const { track, idx } of upcoming) {
      upSection.appendChild(renderQueueItem(track, idx, false));
    }
  }
  dom.queueBody.appendChild(upSection);
}

// --- Navigation & Sidebar ---

function syncSidebar() {
  dom.sidebarLikedCount.textContent = String(state.likedSongs.length);

  // Highlight active primary nav
  const navName = state.route.name;
  document.querySelectorAll('.nav-item[data-nav], .mobile-nav-item[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === navName);
  });

  // Render custom playlists in sidebar
  dom.sidebarPlaylists.replaceChildren();
  if (!state.playlists.length) {
    dom.sidebarPlaylists.appendChild(
      el('p', { className: 'sidebar-empty-note', textContent: 'Create a playlist to save your favorite tracks.' })
    );
  } else {
    for (const pl of state.playlists) {
      const isActive = state.route.name === 'playlist' && state.route.id === pl.id;
      const btn = el('button', {
        type: 'button',
        className: `sidebar-playlist-btn${isActive ? ' active' : ''}`,
        onClick: () => navigateTo({ name: 'playlist', id: pl.id })
      }, [
        el('span', { className: 'sidebar-playlist-name', textContent: pl.name }),
        el('span', { className: 'sidebar-playlist-count tabular-nums', textContent: String(pl.tracks.length) })
      ]);
      dom.sidebarPlaylists.appendChild(btn);
    }
  }

  dom.navBackBtn.disabled = state.backStack.length === 0;
  dom.navForwardBtn.disabled = state.forwardStack.length === 0;
}

function navigateTo(route, pushHistory = true) {
  if (pushHistory && state.route) {
    state.backStack.push(state.route);
    state.forwardStack = [];
  }
  state.route = route;
  dom.mainScroll.scrollTop = 0;
  syncSidebar();
  loadAndRenderRoute(route);
}

dom.navBackBtn.addEventListener('click', () => {
  if (!state.backStack.length) return;
  state.forwardStack.push(state.route);
  const prev = state.backStack.pop();
  navigateTo(prev, false);
});

dom.navForwardBtn.addEventListener('click', () => {
  if (!state.forwardStack.length) return;
  state.backStack.push(state.route);
  const next = state.forwardStack.pop();
  navigateTo(next, false);
});

dom.brandHomeBtn.addEventListener('click', () => navigateTo({ name: 'home' }));

document.querySelectorAll('.nav-item[data-nav], .mobile-nav-item[data-nav]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.nav;
    if (target === 'search') {
      navigateTo({ name: 'search', query: state.searchQuery, filter: state.searchFilter });
      setTimeout(() => dom.topbarSearchInput.focus(), 30);
    } else {
      navigateTo({ name: target });
    }
  });
});

// --- Search Bar & Debounced Suggestions (250ms) ---

let suggestTimer = null;

function renderSuggestions() {
  dom.topbarSuggestions.replaceChildren();
  if (!state.suggestions.length || document.activeElement !== dom.topbarSearchInput) {
    dom.topbarSuggestions.classList.add('hidden');
    return;
  }

  state.suggestions.forEach((text, idx) => {
    const btn = el('button', {
      type: 'button',
      role: 'option',
      className: `suggestion-item${idx === state.suggestionIndex ? ' is-selected' : ''}`,
      onClick: () => executeSearch(text)
    }, [
      createSvg([
        { tag: 'circle', cx: '11', cy: '11', r: '7', fill: 'none', stroke: 'currentColor', 'stroke-width': '2' },
        { d: 'm20 20-3.5-3.5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round' }
      ], ''),
      el('span', { textContent: text })
    ]);
    dom.topbarSuggestions.appendChild(btn);
  });
  dom.topbarSuggestions.classList.remove('hidden');
}

function executeSearch(query) {
  const clean = query.trim();
  if (!clean) return;
  state.searchQuery = clean;
  dom.topbarSearchInput.value = clean;
  dom.topbarSearchClear.classList.remove('hidden');
  dom.topbarSuggestions.classList.add('hidden');
  state.suggestions = [];
  state.suggestionIndex = -1;
  navigateTo({ name: 'search', query: clean, filter: state.searchFilter });
}

dom.topbarSearchInput.addEventListener('input', () => {
  const val = dom.topbarSearchInput.value;
  dom.topbarSearchClear.classList.toggle('hidden', !val);
  clearTimeout(suggestTimer);

  const q = val.trim();
  if (!q) {
    state.suggestions = [];
    renderSuggestions();
    return;
  }

  suggestTimer = setTimeout(async () => {
    try {
      const data = await apiFetch(`/api/suggest?q=${encodeURIComponent(q)}`);
      if (dom.topbarSearchInput.value.trim() === q) {
        state.suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
        state.suggestionIndex = -1;
        renderSuggestions();
      }
    } catch {
      // Fail quietly for suggestions
    }
  }, 250);
});

dom.topbarSearchInput.addEventListener('focus', () => {
  if (state.suggestions.length) renderSuggestions();
});

dom.topbarSearchInput.addEventListener('keydown', (e) => {
  if (!state.suggestions.length) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    state.suggestionIndex = (state.suggestionIndex + 1) % state.suggestions.length;
    renderSuggestions();
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    state.suggestionIndex = (state.suggestionIndex - 1 + state.suggestions.length) % state.suggestions.length;
    renderSuggestions();
  } else if (e.key === 'Enter' && state.suggestionIndex >= 0) {
    e.preventDefault();
    executeSearch(state.suggestions[state.suggestionIndex]);
  } else if (e.key === 'Escape') {
    dom.topbarSuggestions.classList.add('hidden');
  }
});

dom.topbarSearchForm.addEventListener('submit', (e) => {
  e.preventDefault();
  executeSearch(dom.topbarSearchInput.value);
});

dom.topbarSearchClear.addEventListener('click', () => {
  dom.topbarSearchInput.value = '';
  dom.topbarSearchClear.classList.add('hidden');
  state.suggestions = [];
  renderSuggestions();
  dom.topbarSearchInput.focus();
});

// --- Route Data Loading ---

async function loadMoodSongs(mood) {
  state.activeMood = mood;
  if (state.moodCache.has(mood)) {
    state.moodLoading = false;
    state.moodError = '';
    renderCurrentView();
    return;
  }
  state.moodLoading = true;
  state.moodError = '';
  renderCurrentView();

  try {
    const data = await apiFetch(`/api/search?q=${encodeURIComponent(mood)}&type=song`);
    const songs = data.songs || data.items || [];
    state.moodCache.set(mood, songs);
    state.moodLoading = false;
    if (state.route.name === 'home' && state.activeMood === mood) {
      renderCurrentView();
    }
  } catch (err) {
    state.moodLoading = false;
    state.moodError = err.message || 'Could not load tracks for this mood.';
    if (state.route.name === 'home' && state.activeMood === mood) {
      renderCurrentView();
    }
  }
}

async function runSearch(query, filter) {
  if (!query) {
    state.searchData = null;
    state.searchLoading = false;
    state.searchError = '';
    renderCurrentView();
    return;
  }

  state.searchLoading = true;
  state.searchError = '';
  renderCurrentView();

  try {
    const data = await apiFetch(`/api/search?q=${encodeURIComponent(query)}&type=${encodeURIComponent(filter)}`);
    state.searchData = data;
    state.searchLoading = false;
    if (state.route.name === 'search') {
      renderCurrentView();
    }
  } catch (err) {
    state.searchLoading = false;
    state.searchError = err.message || 'Search failed.';
    if (state.route.name === 'search') {
      renderCurrentView();
    }
  }
}

async function loadDetail(endpoint, expectedRouteName, expectedId) {
  state.detailLoading = true;
  state.detailError = '';
  state.detailData = null;
  renderCurrentView();

  try {
    const data = await apiFetch(endpoint);
    state.detailLoading = false;
    state.detailData = data;
    if (state.route.name === expectedRouteName && state.route.id === expectedId) {
      renderCurrentView();
    }
  } catch (err) {
    state.detailLoading = false;
    state.detailError = err.message || 'Failed to load page.';
    if (state.route.name === expectedRouteName && state.route.id === expectedId) {
      renderCurrentView();
    }
  }
}

function loadAndRenderRoute(route) {
  if (route.name === 'home') {
    if (!state.moodCache.has(state.activeMood)) {
      loadMoodSongs(state.activeMood);
    } else {
      renderCurrentView();
    }
  } else if (route.name === 'search') {
    const q = route.query ?? state.searchQuery;
    const f = route.filter ?? state.searchFilter;
    state.searchQuery = q;
    state.searchFilter = f;
    runSearch(q, f);
  } else if (route.name === 'yt-album') {
    loadDetail(`/api/album/${encodeURIComponent(route.id)}`, 'yt-album', route.id);
  } else if (route.name === 'yt-playlist') {
    loadDetail(`/api/playlist/${encodeURIComponent(route.id)}`, 'yt-playlist', route.id);
  } else if (route.name === 'yt-artist') {
    loadDetail(`/api/artist/${encodeURIComponent(route.id)}`, 'yt-artist', route.id);
  } else {
    renderCurrentView();
  }
}

// --- Shared UI Builders (Cards, Rows, Skeletons) ---

function createSongCard(track, queueSource) {
  const card = el('div', {
    className: 'music-card',
    tabindex: '0',
    role: 'button',
    'aria-label': `Play ${track.title} by ${formatArtistsText(track)}`,
    onClick: () => {
      const idx = queueSource.findIndex((t) => t.id === track.id);
      playTracks(queueSource, idx >= 0 ? idx : 0);
    },
    onKeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const idx = queueSource.findIndex((t) => t.id === track.id);
        playTracks(queueSource, idx >= 0 ? idx : 0);
      }
    }
  });

  const artWrap = el('div', { className: 'card-art-wrap' }, [
    createArtElement(track.thumbnail, track.title, 'card-art'),
    el('button', {
      type: 'button',
      className: 'card-play-btn',
      'aria-label': `Play ${track.title}`,
      onClick: (e) => {
        e.stopPropagation();
        const idx = queueSource.findIndex((t) => t.id === track.id);
        playTracks(queueSource, idx >= 0 ? idx : 0);
      }
    }, [
      createSvg([{ d: 'M8 5v14l11-7-11-7Z', fill: 'currentColor' }], 'icon-play')
    ])
  ]);

  card.append(
    artWrap,
    el('div', { className: 'card-title', textContent: track.title }),
    el('div', { className: 'card-meta', textContent: formatArtistsText(track) })
  );
  return card;
}

function createCollectionCard(item, kind) {
  const isArtist = kind === 'artist';
  const title = isArtist ? item.name : item.title;
  const meta = isArtist
    ? (item.subscribers || 'Artist')
    : kind === 'album'
      ? [item.artists?.map((a) => a.name).join(', '), item.year].filter(Boolean).join(' · ') || 'Album'
      : item.author || item.itemCount || 'Playlist';

  const openDetail = () => {
    if (kind === 'album') navigateTo({ name: 'yt-album', id: item.id });
    else if (kind === 'artist') navigateTo({ name: 'yt-artist', id: item.id });
    else if (kind === 'playlist') navigateTo({ name: 'yt-playlist', id: item.id });
  };

  const playCollection = async (e) => {
    e.stopPropagation();
    try {
      if (kind === 'album') {
        const data = await apiFetch(`/api/album/${encodeURIComponent(item.id)}`);
        playTracks(data.tracks, 0);
      } else if (kind === 'playlist') {
        const data = await apiFetch(`/api/playlist/${encodeURIComponent(item.id)}`);
        playTracks(data.tracks, 0);
      } else if (kind === 'artist') {
        const data = await apiFetch(`/api/artist/${encodeURIComponent(item.id)}`);
        playTracks(data.topSongs, 0);
      }
    } catch (err) {
      showToast(err.message || 'Unable to play collection', true);
    }
  };

  const card = el('div', {
    className: 'music-card',
    tabindex: '0',
    role: 'button',
    'aria-label': `Open ${title}`,
    onClick: openDetail,
    onKeydown: (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openDetail();
      }
    }
  });

  const artWrap = el('div', { className: `card-art-wrap${isArtist ? ' is-artist' : ''}` }, [
    createArtElement(item.thumbnail, title, 'card-art'),
    el('button', {
      type: 'button',
      className: 'card-play-btn',
      'aria-label': `Play ${title}`,
      onClick: playCollection
    }, [
      createSvg([{ d: 'M8 5v14l11-7-11-7Z', fill: 'currentColor' }], 'icon-play')
    ])
  ]);

  card.append(
    artWrap,
    el('div', { className: 'card-title', textContent: title }),
    el('div', { className: 'card-meta', textContent: meta })
  );
  return card;
}

function createTrackRow(track, idx, queueSource, options = {}) {
  const { showAlbum = true, customPlaylistId = null } = options;
  const currentId = getCurrentTrack()?.id || '';
  const liked = isTrackLiked(track.id);

  const row = el('div', {
    className: `track-row${showAlbum ? '' : ' track-row-compact'}${currentId === track.id ? ' is-playing' : ''}`,
    dataset: { trackId: track.id }
  });

  const playThis = () => playTracks(queueSource, idx);

  const indexCell = el('button', {
    type: 'button',
    className: 'track-index-cell',
    'aria-label': `Play ${track.title}`,
    onClick: playThis
  }, [
    el('span', { className: 'track-num tabular-nums', textContent: String(idx + 1) }),
    el('span', { className: 'track-row-play-icon' }, [
      createSvg([{ d: 'M8 5v14l11-7-11-7Z', fill: 'currentColor' }], 'icon-sm')
    ]),
    el('span', { className: 'track-row-eq', 'aria-hidden': 'true' }, [
      el('span'), el('span'), el('span')
    ])
  ]);

  // Artist clickable spans
  const artistNodes = [];
  const artists = Array.isArray(track.artists) && track.artists.length ? track.artists : [{ name: 'Unknown artist', id: '' }];
  artists.forEach((artist, aIdx) => {
    if (aIdx > 0) artistNodes.push(', ');
    if (artist.id) {
      artistNodes.push(
        el('span', {
          className: 'inline-link',
          role: 'link',
          tabindex: '0',
          textContent: artist.name,
          onClick: (e) => {
            e.stopPropagation();
            navigateTo({ name: 'yt-artist', id: artist.id });
          },
          onKeydown: (e) => {
            if (e.key === 'Enter') {
              e.stopPropagation();
              navigateTo({ name: 'yt-artist', id: artist.id });
            }
          }
        })
      );
    } else {
      artistNodes.push(artist.name);
    }
  });

  const mainCell = el('div', { className: 'track-main', onClick: playThis }, [
    el('div', { className: 'track-thumb-wrap' }, [
      createArtElement(track.thumbnail, track.title, 'track-thumb', 'art-fallback art-fallback-sm')
    ]),
    el('div', { className: 'track-text' }, [
      el('div', { className: 'track-title', textContent: track.title }),
      el('div', { className: 'track-artists' }, artistNodes)
    ])
  ]);

  const likeBtn = el('button', {
    type: 'button',
    className: `icon-btn${liked ? ' is-active' : ''}`,
    'aria-label': liked ? 'Remove from Liked Songs' : 'Like song',
    onClick: (e) => {
      e.stopPropagation();
      toggleLikeTrack(track);
      const nowLiked = isTrackLiked(track.id);
      likeBtn.classList.toggle('is-active', nowLiked);
      const path = likeBtn.querySelector('path');
      if (path) path.setAttribute('fill', nowLiked ? 'currentColor' : 'none');
    }
  }, [
    createSvg([{
      d: 'M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z',
      fill: liked ? 'currentColor' : 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linejoin': 'round'
    }], 'icon-sm')
  ]);

  const moreBtn = el('button', {
    type: 'button',
    className: 'icon-btn track-more-btn',
    'aria-label': `More actions for ${track.title}`,
    onClick: (e) => {
      e.stopPropagation();
      openTrackContextMenu(track, moreBtn, customPlaylistId);
    }
  }, [
    createSvg([
      { tag: 'circle', cx: '5', cy: '12', r: '1.6', fill: 'currentColor' },
      { tag: 'circle', cx: '12', cy: '12', r: '1.6', fill: 'currentColor' },
      { tag: 'circle', cx: '19', cy: '12', r: '1.6', fill: 'currentColor' }
    ], 'icon-sm')
  ]);

  row.append(indexCell, mainCell);

  if (showAlbum) {
    const albumCell = el('div', { className: 'track-album' });
    if (track.album?.name) {
      if (track.album.id) {
        albumCell.appendChild(
          el('span', {
            className: 'inline-link',
            textContent: track.album.name,
            onClick: (e) => {
              e.stopPropagation();
              navigateTo({ name: 'yt-album', id: track.album.id });
            }
          })
        );
      } else {
        albumCell.textContent = track.album.name;
      }
    }
    row.appendChild(albumCell);
  }

  row.append(
    likeBtn,
    el('div', { className: 'track-duration tabular-nums', textContent: track.durationSeconds ? formatTime(track.durationSeconds) : '—' }),
    moreBtn
  );

  return row;
}

function createSkeletonRow(count = 6) {
  const row = el('div', { className: 'skeleton-row' });
  for (let i = 0; i < count; i++) {
    row.appendChild(
      el('div', { className: 'skeleton-card' }, [
        el('div', { className: 'skeleton-box' }),
        el('div', { className: 'skeleton-line' }),
        el('div', { className: 'skeleton-line short' })
      ])
    );
  }
  return row;
}

function createSkeletonList(count = 6) {
  const list = el('div', { className: 'track-list' });
  for (let i = 0; i < count; i++) {
    list.appendChild(el('div', { className: 'skeleton-track' }));
  }
  return list;
}

function createHorizontalSection(title, subtitle, cards) {
  const row = el('div', { className: 'card-row' }, cards);

  const prevBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    'aria-label': `Scroll ${title} left`,
    onClick: () => row.scrollBy({ left: -520, behavior: 'smooth' })
  }, [createSvg([{ d: 'm15 18-6-6 6-6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }], 'icon-sm')]);

  const nextBtn = el('button', {
    type: 'button',
    className: 'icon-btn',
    'aria-label': `Scroll ${title} right`,
    onClick: () => row.scrollBy({ left: 520, behavior: 'smooth' })
  }, [createSvg([{ d: 'm9 18 6-6-6-6', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }], 'icon-sm')]);

  return el('section', { className: 'section-block' }, [
    el('div', { className: 'section-header' }, [
      el('div', {}, [
        el('h2', { className: 'section-title', textContent: title }),
        subtitle ? el('div', { className: 'section-subtitle', textContent: subtitle }) : null
      ]),
      el('div', { className: 'row-scroll-controls' }, [prevBtn, nextBtn])
    ]),
    row
  ]);
}

// --- Views ---

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'Good morning';
  if (hr < 18) return 'Good afternoon';
  return 'Good evening';
}

function createYtLibrarySection() {
  const box = el('section', { className: 'yt-lib' });
  const note = (text) => el('p', { className: 'section-subtitle', textContent: text });
  const paint = async () => {
    let st;
    try { st = await apiFetch('/api/yt/status'); } catch { return; }
    if (!box.isConnected) return;
    box.replaceChildren();
    if (st.status === 'connected') {
      try {
        const data = await apiFetch('/api/yt/library');
        if (data.playlists?.length) {
          box.appendChild(createHorizontalSection('Your YouTube Music playlists', 'From the connected account', data.playlists.map((p) => createCollectionCard(p, 'playlist'))));
        } else {
          box.appendChild(note('Connected, but no playlists were found in this account.'));
        }
      } catch { box.appendChild(note('Could not load your playlists. Try again later.')); }
      if (!st.fromEnv) {
        const out = el('div');
        box.appendChild(el('button', { type: 'button', className: 'mood-chip', textContent: 'Keep me connected after restarts', onClick: async () => {
          try {
            const c = await apiFetch('/api/yt/credentials');
            out.replaceChildren(
              note('Copy this text, add it in Render > Environment as YT_OAUTH, then save. Do not share it with anyone.'),
              el('textarea', { readOnly: true, rows: 4, value: c.credentials, style: 'width:100%' })
            );
          } catch (e) { out.replaceChildren(note(e.message || 'Could not get the token.')); }
        } }));
        box.appendChild(out);
      }
      return;
    }
    if (st.status === 'pending' && st.code) {
      box.appendChild(note(`Open ${st.url || 'google.com/device'} and enter this code: ${st.code}`));
      setTimeout(paint, 3000);
      return;
    }
    if (st.error) box.appendChild(note(`Login problem: ${st.error}`));
    if (!st.passwordSet) { box.appendChild(note('Set APP_PASSWORD on the server to enable YouTube Music login.')); return; }
    box.appendChild(el('button', { type: 'button', className: 'mood-chip', textContent: 'Connect YouTube Music', onClick: async () => {
      try { await apiFetch('/api/yt/login/start', { method: 'POST' }); } catch (e) { showToast(e.message || 'Could not start login.', true); }
      paint();
    } }));
  };
  setTimeout(paint, 0);
  return box;
}

function renderHomeView() {
  const chipsRow = el('div', { className: 'chips-row', role: 'tablist', 'aria-label': 'Mood and genre picks' });
  for (const mood of MOOD_CHIPS) {
    chipsRow.appendChild(
      el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(state.activeMood === mood),
        className: `mood-chip${state.activeMood === mood ? ' active' : ''}`,
        textContent: mood,
        onClick: () => loadMoodSongs(mood)
      })
    );
  }

  dom.viewRoot.appendChild(
    el('section', { className: 'home-hero' }, [
      el('h1', { className: 'page-greeting', textContent: getGreeting() }),
      chipsRow
    ])
  );

  // Mood search row
  if (state.moodLoading) {
    dom.viewRoot.appendChild(
      el('section', { className: 'section-block' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title', textContent: state.activeMood })
        ]),
        createSkeletonRow(6)
      ])
    );
  } else if (state.moodError) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'Could not load picks' }),
        el('p', { className: 'state-copy', textContent: state.moodError }),
        el('button', {
          type: 'button',
          className: 'btn-secondary',
          textContent: 'Try again',
          onClick: () => loadMoodSongs(state.activeMood)
        })
      ])
    );
  } else {
    const moodSongs = state.moodCache.get(state.activeMood) || [];
    if (moodSongs.length) {
      dom.viewRoot.appendChild(
        createHorizontalSection(
          state.activeMood,
          'Click any card to play',
          moodSongs.map((t) => createSongCard(t, moodSongs))
        )
      );
    } else {
      dom.viewRoot.appendChild(
        el('div', { className: 'state-box' }, [
          el('p', { className: 'state-title', textContent: `No results for ${state.activeMood}` }),
          el('p', { className: 'state-copy', textContent: 'Try choosing another mood or search directly above.' })
        ])
      );
    }
  }

  // Recently played from localStorage
  if (state.recentlyPlayed.length) {
    dom.viewRoot.appendChild(
      createHorizontalSection(
        'Recently played',
        'Saved on this device',
        state.recentlyPlayed.map((t) => createSongCard(t, state.recentlyPlayed))
      )
    );
  }

  dom.viewRoot.appendChild(createYtLibrarySection());
}

function renderSearchView() {
  const filters = [
    { id: 'all', label: 'All' },
    { id: 'song', label: 'Songs' },
    { id: 'album', label: 'Albums' },
    { id: 'artist', label: 'Artists' },
    { id: 'playlist', label: 'Playlists' }
  ];

  const tabsRow = el('div', { className: 'filter-tabs', role: 'tablist' });
  for (const f of filters) {
    tabsRow.appendChild(
      el('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(state.searchFilter === f.id),
        className: `filter-tab${state.searchFilter === f.id ? ' active' : ''}`,
        textContent: f.label,
        onClick: () => {
          state.searchFilter = f.id;
          if (state.searchQuery) {
            navigateTo({ name: 'search', query: state.searchQuery, filter: f.id });
          } else {
            renderCurrentView();
          }
        }
      })
    );
  }

  dom.viewRoot.appendChild(
    el('div', { className: 'section-header' }, [
      el('h1', { className: 'page-greeting', textContent: state.searchQuery ? `Results for "${state.searchQuery}"` : 'Search' }),
    ])
  );
  dom.viewRoot.appendChild(tabsRow);

  if (!state.searchQuery) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'Search YouTube Music' }),
        el('p', { className: 'state-copy', textContent: 'Find songs, albums, artists, or playlists using the search bar above.' })
      ])
    );
    return;
  }

  if (state.searchLoading) {
    dom.viewRoot.appendChild(createSkeletonList(6));
    dom.viewRoot.appendChild(createSkeletonRow(5));
    return;
  }

  if (state.searchError) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'Search error' }),
        el('p', { className: 'state-copy', textContent: state.searchError }),
        el('button', {
          type: 'button',
          className: 'btn-secondary',
          textContent: 'Retry',
          onClick: () => runSearch(state.searchQuery, state.searchFilter)
        })
      ])
    );
    return;
  }

  const data = state.searchData || {};
  const songs = data.songs || (state.searchFilter === 'song' ? data.items : []) || [];
  const albums = data.albums || (state.searchFilter === 'album' ? data.items : []) || [];
  const artists = data.artists || (state.searchFilter === 'artist' ? data.items : []) || [];
  const playlists = data.playlists || (state.searchFilter === 'playlist' ? data.items : []) || [];

  if (!songs.length && !albums.length && !artists.length && !playlists.length) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'No matches found' }),
        el('p', { className: 'state-copy', textContent: 'Try different keywords or check your spelling.' })
      ])
    );
    return;
  }

  if (songs.length) {
    dom.viewRoot.appendChild(
      el('section', { className: 'section-block' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title', textContent: 'Songs' })
        ]),
        el('div', { className: 'track-list' }, songs.map((s, idx) => createTrackRow(s, idx, songs)))
      ])
    );
  }

  if (albums.length) {
    dom.viewRoot.appendChild(
      el('section', { className: 'section-block' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title', textContent: 'Albums' })
        ]),
        el('div', { className: 'card-grid' }, albums.map((a) => createCollectionCard(a, 'album')))
      ])
    );
  }

  if (artists.length) {
    dom.viewRoot.appendChild(
      el('section', { className: 'section-block' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title', textContent: 'Artists' })
        ]),
        el('div', { className: 'card-grid' }, artists.map((a) => createCollectionCard(a, 'artist')))
      ])
    );
  }

  if (playlists.length) {
    dom.viewRoot.appendChild(
      el('section', { className: 'section-block' }, [
        el('div', { className: 'section-header' }, [
          el('h2', { className: 'section-title', textContent: 'Playlists' })
        ]),
        el('div', { className: 'card-grid' }, playlists.map((p) => createCollectionCard(p, 'playlist')))
      ])
    );
  }
}

function renderDetailShell({ kicker, title, meta, artNode, isArtist = false, tracks = [], extraActions = [], customPlaylistId = null }) {
  const actions = [];
  if (tracks.length) {
    actions.push(
      el('button', {
        type: 'button',
        className: 'btn-primary',
        onClick: () => playTracks(tracks, 0, false)
      }, [
        createSvg([{ d: 'M8 5v14l11-7-11-7Z', fill: 'currentColor' }], 'icon-sm'),
        el('span', { textContent: 'Play' })
      ]),
      el('button', {
        type: 'button',
        className: 'btn-secondary',
        onClick: () => playTracks(tracks, 0, true)
      }, [
        createSvg([{ d: 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }], 'icon-sm'),
        el('span', { textContent: 'Shuffle' })
      ])
    );
  }
  actions.push(...extraActions);

  dom.viewRoot.appendChild(
    el('section', { className: 'detail-header' }, [
      el('div', { className: `detail-art-wrap${isArtist ? ' is-artist' : ''}` }, [artNode]),
      el('div', { className: 'detail-info' }, [
        el('span', { className: 'detail-kicker', textContent: kicker }),
        el('h1', { className: 'detail-title', textContent: title }),
        meta ? el('div', { className: 'detail-meta', textContent: meta }) : null,
        actions.length ? el('div', { className: 'detail-actions' }, actions) : null
      ])
    ])
  );

  if (tracks.length) {
    dom.viewRoot.appendChild(
      el('div', { className: 'track-list' }, tracks.map((t, idx) => createTrackRow(t, idx, tracks, { customPlaylistId })))
    );
  }
}

function renderLikedView() {
  const count = state.likedSongs.length;
  const heartArt = el('div', { className: 'detail-liked-art' }, [
    createSvg([{
      d: 'M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z',
      fill: 'currentColor'
    }], '')
  ]);

  renderDetailShell({
    kicker: 'Collection',
    title: 'Liked Songs',
    meta: `${count} ${count === 1 ? 'song' : 'songs'} · Saved locally`,
    artNode: heartArt,
    tracks: state.likedSongs
  });

  if (!count) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'No liked songs yet' }),
        el('p', { className: 'state-copy', textContent: 'Click the heart icon on any song or in the player bar to save it here.' }),
        el('button', {
          type: 'button',
          className: 'btn-primary',
          textContent: 'Find music',
          onClick: () => navigateTo({ name: 'search', query: state.searchQuery, filter: 'all' })
        })
      ])
    );
  }
}

function renderCustomPlaylistView(playlistId) {
  const pl = state.playlists.find((p) => p.id === playlistId);
  if (!pl) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'Playlist not found' }),
        el('button', {
          type: 'button',
          className: 'btn-secondary',
          textContent: 'Go Home',
          onClick: () => navigateTo({ name: 'home' })
        })
      ])
    );
    return;
  }

  const thumb = pl.tracks[0]?.thumbnail || '';
  const extraActions = [
    el('button', {
      type: 'button',
      className: 'btn-secondary',
      textContent: 'Rename',
      onClick: () => {
        openModal({
          title: 'Rename playlist',
          inputValue: pl.name,
          placeholder: 'Playlist name',
          submitLabel: 'Save',
          onSubmit: (val) => renamePlaylist(pl.id, val)
        });
      }
    }),
    el('button', {
      type: 'button',
      className: 'btn-secondary',
      textContent: 'Delete',
      onClick: () => {
        openModal({
          title: 'Delete playlist',
          description: `Delete "${pl.name}" from this device?`,
          showInput: false,
          submitLabel: 'Delete',
          onSubmit: () => deletePlaylist(pl.id)
        });
      }
    })
  ];

  renderDetailShell({
    kicker: 'Playlist',
    title: pl.name,
    meta: `${pl.tracks.length} ${pl.tracks.length === 1 ? 'song' : 'songs'} · Local playlist`,
    artNode: createArtElement(thumb, pl.name, 'detail-art'),
    tracks: pl.tracks,
    extraActions,
    customPlaylistId: pl.id
  });

  if (!pl.tracks.length) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'This playlist is empty' }),
        el('p', { className: 'state-copy', textContent: 'Use the "..." menu on any track to add songs here.' })
      ])
    );
  }
}

function renderMobileLibraryView() {
  dom.viewRoot.appendChild(
    el('div', { className: 'section-header' }, [
      el('h1', { className: 'page-greeting', textContent: 'Your Playlists' }),
      el('button', {
        type: 'button',
        className: 'btn-primary',
        textContent: 'New playlist',
        onClick: () => dom.newPlaylistBtn.click()
      })
    ])
  );

  if (!state.playlists.length) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'No playlists yet' }),
        el('p', { className: 'state-copy', textContent: 'Tap New playlist to organize your favorite tracks.' })
      ])
    );
    return;
  }

  const grid = el('div', { className: 'card-grid' });
  for (const pl of state.playlists) {
    const thumb = pl.tracks[0]?.thumbnail || '';
    grid.appendChild(
      el('div', {
        className: 'music-card',
        tabindex: '0',
        role: 'button',
        onClick: () => navigateTo({ name: 'playlist', id: pl.id })
      }, [
        el('div', { className: 'card-art-wrap' }, [
          createArtElement(thumb, pl.name, 'card-art')
        ]),
        el('div', { className: 'card-title', textContent: pl.name }),
        el('div', { className: 'card-meta', textContent: `${pl.tracks.length} songs` })
      ])
    );
  }
  dom.viewRoot.appendChild(grid);
}

function renderRemoteDetailView(kind) {
  if (state.detailLoading) {
    dom.viewRoot.appendChild(createSkeletonList(8));
    return;
  }

  if (state.detailError || !state.detailData) {
    dom.viewRoot.appendChild(
      el('div', { className: 'state-box' }, [
        el('p', { className: 'state-title', textContent: 'Unable to load' }),
        el('p', { className: 'state-copy', textContent: state.detailError || 'Content could not be fetched.' }),
        el('button', {
          type: 'button',
          className: 'btn-secondary',
          textContent: 'Retry',
          onClick: () => loadAndRenderRoute(state.route)
        })
      ])
    );
    return;
  }

  const d = state.detailData;
  if (kind === 'yt-album') {
    renderDetailShell({
      kicker: 'Album',
      title: d.title,
      meta: [d.artist, d.subtitle, `${d.tracks?.length || 0} songs`].filter(Boolean).join(' · '),
      artNode: createArtElement(d.thumbnail, d.title, 'detail-art'),
      tracks: d.tracks || []
    });
  } else if (kind === 'yt-playlist') {
    renderDetailShell({
      kicker: 'Playlist',
      title: d.title,
      meta: [d.author, d.subtitle, `${d.tracks?.length || 0} songs`].filter(Boolean).join(' · '),
      artNode: createArtElement(d.thumbnail, d.title, 'detail-art'),
      tracks: d.tracks || []
    });
  } else if (kind === 'yt-artist') {
    renderDetailShell({
      kicker: 'Artist',
      title: d.name,
      meta: d.description ? d.description.slice(0, 140) : '',
      artNode: createArtElement(d.thumbnail, d.name, 'detail-art'),
      isArtist: true,
      tracks: d.topSongs || []
    });

    if (d.albums?.length) {
      dom.viewRoot.appendChild(
        createHorizontalSection('Albums & Singles', '', d.albums.map((a) => createCollectionCard(a, 'album')))
      );
    }
    if (d.playlists?.length) {
      dom.viewRoot.appendChild(
        createHorizontalSection('Featured Playlists', '', d.playlists.map((p) => createCollectionCard(p, 'playlist')))
      );
    }
    if (d.relatedArtists?.length) {
      dom.viewRoot.appendChild(
        createHorizontalSection('Fans might also like', '', d.relatedArtists.map((a) => createCollectionCard(a, 'artist')))
      );
    }
  }
}

function renderCurrentView() {
  dom.viewRoot.replaceChildren();
  const route = state.route;

  if (route.name === 'home') renderHomeView();
  else if (route.name === 'search') renderSearchView();
  else if (route.name === 'liked') renderLikedView();
  else if (route.name === 'library') renderMobileLibraryView();
  else if (route.name === 'playlist') renderCustomPlaylistView(route.id);
  else if (route.name === 'yt-album' || route.name === 'yt-playlist' || route.name === 'yt-artist') {
    renderRemoteDetailView(route.name);
  }
}

// --- Boot Sequence ---

function startApp() {
  syncSidebar();
  syncPlayerUI();
  renderQueue();
  navigateTo({ name: 'home' }, false);
}

async function boot() {
  try {
    const status = await fetch('/api/auth/status').then((r) => r.json());
    state.authRequired = Boolean(status.authRequired);

    if (state.authRequired) {
      if (state.password) {
        const verify = await fetch('/api/auth/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: state.password })
        }).then((r) => r.json()).catch(() => ({ ok: false }));

        if (verify.ok) {
          unlockShell();
          startApp();
          return;
        }
        state.password = '';
        localStorage.removeItem(STORAGE_KEYS.PASSWORD);
      }
      showAuthGate('');
      return;
    }

    unlockShell();
    startApp();
  } catch {
    unlockShell();
    startApp();
    showToast('Could not verify server status. Check your connection.', true);
  }
}

boot();

dom.audio.addEventListener('playing', () => clearTimeout(window.__kzStall));
