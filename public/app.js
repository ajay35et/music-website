<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>KZCORD — Redwave Music</title>
    <meta name="description" content="Private ad-free music streaming web app powered by YouTube Music with a Redwave dark red and black interface." />
    <meta property="og:title" content="KZCORD — Redwave Music" />
    <meta property="og:description" content="Private ad-free music streaming web app powered by YouTube Music." />
    <meta property="og:type" content="website" />
    <meta name="theme-color" content="#0a0a0a" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%230a0a0a'/%3E%3Cpath d='M5 17c2.5-6 4.5-6 7 0s4.5 6 7 0 4.5-6 7 0' fill='none' stroke='%23e11d2e' stroke-width='3' stroke-linecap='round'/%3E%3C/svg%3E"
    />
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <!-- Optional APP_PASSWORD Lock Screen -->
    <div id="auth-gate" class="auth-gate hidden" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <div class="auth-card">
        <div class="brand-lockup auth-brand">
          <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
            <path d="M4 17c3-7 5-7 8 0s5 7 8 0 5-7 8 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
          </svg>
          <span class="brand-wordmark">Redwave</span>
          <span class="brand-sub">KZCORD</span>
        </div>
        <h1 id="auth-title" class="auth-heading">Private access</h1>
        <p class="auth-copy">Enter the shared password to listen on this KZCORD server.</p>
        <form id="auth-form" class="auth-form">
          <label for="auth-password-input" class="sr-only">Password</label>
          <input
            id="auth-password-input"
            type="password"
            class="text-input"
            placeholder="Enter password"
            autocomplete="current-password"
            required
          />
          <p id="auth-error" class="auth-error hidden" role="alert"></p>
          <button type="submit" id="auth-submit-btn" class="btn-primary btn-full">Unlock</button>
        </form>
      </div>
    </div>

    <!-- Main Desktop & Mobile Shell -->
    <div id="app-shell" class="app-shell hidden">
      <!-- Left Sidebar (Desktop) -->
      <aside class="sidebar" aria-label="Primary navigation">
        <div class="sidebar-header">
          <button type="button" id="brand-home-btn" class="brand-lockup brand-btn" aria-label="Go to Home">
            <svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
              <path d="M4 17c3-7 5-7 8 0s5 7 8 0 5-7 8 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" />
            </svg>
            <span class="brand-wordmark">Redwave</span>
            <span class="brand-sub">KZCORD</span>
          </button>
        </div>

        <nav class="sidebar-nav" aria-label="Sections">
          <button type="button" class="nav-item active" data-nav="home">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
            </svg>
            <span>Home</span>
          </button>
          <button type="button" class="nav-item" data-nav="search">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <span>Search</span>
          </button>
          <button type="button" class="nav-item" data-nav="liked">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
            </svg>
            <span>Liked Songs</span>
            <span id="sidebar-liked-count" class="nav-count tabular-nums">0</span>
          </button>
        </nav>

        <div class="sidebar-divider"></div>

        <div class="sidebar-playlists-header">
          <span class="sidebar-section-title">Playlists</span>
          <button type="button" id="new-playlist-btn" class="btn-ghost-sm" aria-label="New playlist">
            <svg class="icon-sm" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <span>New playlist</span>
          </button>
        </div>

        <div id="sidebar-playlists" class="sidebar-playlists" role="list"></div>

        <div id="sidebar-footer" class="sidebar-footer hidden">
          <button type="button" id="lock-app-btn" class="nav-item nav-item-muted">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
            <span>Lock session</span>
          </button>
        </div>
      </aside>

      <!-- Main Scrollable Content Area -->
      <div class="main-panel">
        <header class="topbar">
          <div class="topbar-nav">
            <button type="button" id="nav-back-btn" class="icon-btn" aria-label="Go back" disabled>
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m15 18-6-6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
            <button type="button" id="nav-forward-btn" class="icon-btn" aria-label="Go forward" disabled>
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="m9 18 6-6-6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </button>
          </div>

          <div class="topbar-search-wrap">
            <form id="topbar-search-form" class="search-box" role="search">
              <svg class="search-box-icon" viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
                <path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
              <input
                id="topbar-search-input"
                type="search"
                class="search-input"
                placeholder="Search songs, albums, artists, playlists"
                autocomplete="off"
                aria-label="Search music"
                aria-autocomplete="list"
                aria-controls="topbar-suggestions"
              />
              <button type="button" id="topbar-search-clear" class="search-clear hidden" aria-label="Clear search">
                <svg class="icon-sm" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
                </svg>
              </button>
            </form>
            <div id="topbar-suggestions" class="suggestions-dropdown hidden" role="listbox" aria-label="Search suggestions"></div>
          </div>

          <div class="topbar-right">
            <span class="mobile-brand-label">Redwave</span>
          </div>
        </header>

        <main id="main-scroll" class="main-scroll" tabindex="-1">
          <div id="view-root" class="view-root"></div>
        </main>
      </div>

      <!-- Right Slide-in Queue Panel -->
      <aside id="queue-panel" class="queue-panel" aria-label="Playback queue" aria-hidden="true">
        <div class="queue-header">
          <h2 class="queue-title">Queue</h2>
          <div class="queue-header-actions">
            <button type="button" id="queue-clear-btn" class="btn-ghost-sm">Clear</button>
            <button type="button" id="queue-close-btn" class="icon-btn" aria-label="Close queue">
              <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>
          </div>
        </div>
        <div id="queue-body" class="queue-body"></div>
      </aside>
    </div>

    <!-- Bottom Player Bar (Desktop) & Mini-Player (Mobile) -->
    <footer id="player-bar" class="player-bar hidden" aria-label="Audio player">
      <div class="mobile-mini-progress" aria-hidden="true">
        <div id="mobile-mini-progress-fill" class="mobile-mini-progress-fill"></div>
      </div>

      <!-- Track Info -->
      <div class="player-left" id="player-track-trigger">
        <div class="player-art-wrap">
          <img id="player-art" class="player-art hidden" alt="" referrerpolicy="no-referrer" />
          <div id="player-art-fallback" class="art-fallback art-fallback-sm">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M9 18V5l12-2v13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              <circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="2" />
              <circle cx="18" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="2" />
            </svg>
          </div>
        </div>
        <div class="player-meta">
          <div id="player-title" class="player-title">Not playing</div>
          <div id="player-artist" class="player-artist">Pick a song to start listening</div>
        </div>
        <button type="button" id="player-like-btn" class="icon-btn player-like-btn" aria-label="Like current track" disabled>
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          </svg>
        </button>
      </div>

      <!-- Playback Controls & Seek Bar -->
      <div class="player-center">
        <div class="player-controls">
          <button type="button" id="player-shuffle-btn" class="icon-btn" aria-label="Toggle shuffle" aria-pressed="false">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <button type="button" id="player-prev-btn" class="icon-btn" aria-label="Previous track">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M19 20 9 12l10-8v16ZM5 19V5" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <button type="button" id="player-play-btn" class="play-main-btn" aria-label="Play">
            <svg id="player-play-icon" class="icon-play" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4v16l13-8-13-8Z" fill="currentColor" />
            </svg>
            <svg id="player-pause-icon" class="icon-play hidden" viewBox="0 0 24 24" aria-hidden="true">
              <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" />
              <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" />
            </svg>
          </button>
          <button type="button" id="player-next-btn" class="icon-btn" aria-label="Next track">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 4l10 8-10 8V4ZM19 5v14" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </button>
          <button type="button" id="player-repeat-btn" class="icon-btn repeat-btn" aria-label="Repeat mode: off">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="m17 2 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M3 11v-1a4 4 0 0 1 4-4h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              <path d="m7 22-4-4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              <path d="M21 13v1a4 4 0 0 1-4 4H3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
            <span id="player-repeat-one" class="repeat-one-badge hidden">1</span>
          </button>
        </div>

        <div class="player-seek-row">
          <span id="player-current-time" class="time-label tabular-nums">0:00</span>
          <input
            id="player-seek"
            type="range"
            min="0"
            max="100"
            value="0"
            step="0.1"
            class="range-slider seek-slider"
            aria-label="Seek track position"
          />
          <span id="player-duration" class="time-label tabular-nums">0:00</span>
        </div>
      </div>

      <!-- Volume & Queue -->
      <div class="player-right">
        <button type="button" id="player-queue-btn" class="icon-btn" aria-label="Toggle queue" aria-expanded="false">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h10M4 18h10M18 13v6l4-3-4-3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button type="button" id="player-mute-btn" class="icon-btn" aria-label="Mute">
          <svg id="volume-icon-high" class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M11 5 6 9H2v6h4l5 4V5ZM15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <svg id="volume-icon-muted" class="icon hidden" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M11 5 6 9H2v6h4l5 4V5ZM22 9l-6 6M16 9l6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <input
          id="player-volume"
          type="range"
          min="0"
          max="1"
          step="0.01"
          value="0.85"
          class="range-slider volume-slider"
          aria-label="Volume"
        />
      </div>

      <!-- Mobile Compact Controls -->
      <div class="mobile-mini-actions">
        <button type="button" id="mobile-mini-like" class="icon-btn" aria-label="Like track" disabled>
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          </svg>
        </button>
        <button type="button" id="mobile-mini-play" class="icon-btn mobile-mini-play-btn" aria-label="Play or pause">
          <svg id="mobile-mini-play-icon" class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 4v16l13-8-13-8Z" fill="currentColor" />
          </svg>
          <svg id="mobile-mini-pause-icon" class="icon hidden" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" />
            <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" />
          </svg>
        </button>
      </div>
    </footer>

    <!-- Mobile Bottom Navigation Bar (< 768px) -->
    <nav id="mobile-nav" class="mobile-nav hidden" aria-label="Mobile navigation">
      <button type="button" class="mobile-nav-item active" data-nav="home">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1v-9.5Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
        </svg>
        <span>Home</span>
      </button>
      <button type="button" class="mobile-nav-item" data-nav="search">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" stroke-width="2" />
          <path d="m20 20-3.5-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <span>Search</span>
      </button>
      <button type="button" class="mobile-nav-item" data-nav="liked">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
        </svg>
        <span>Liked</span>
      </button>
      <button type="button" class="mobile-nav-item" data-nav="library">
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
        <span>Playlists</span>
      </button>
    </nav>

    <!-- Full-Screen Mobile Player Overlay -->
    <div id="mobile-full-player" class="mobile-full-player hidden" role="dialog" aria-modal="true" aria-label="Now playing">
      <div class="mfp-topbar">
        <button type="button" id="mfp-close-btn" class="icon-btn" aria-label="Minimize player">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <span class="mfp-label">Now playing</span>
        <button type="button" id="mfp-queue-btn" class="icon-btn" aria-label="Open queue">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16M4 12h10M4 18h10M18 13v6l4-3-4-3Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </div>

      <div class="mfp-art-container">
        <img id="mfp-art" class="mfp-art hidden" alt="" referrerpolicy="no-referrer" />
        <div id="mfp-art-fallback" class="art-fallback art-fallback-lg">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M9 18V5l12-2v13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="6" cy="18" r="3" fill="none" stroke="currentColor" stroke-width="2" />
            <circle cx="18" cy="16" r="3" fill="none" stroke="currentColor" stroke-width="2" />
          </svg>
        </div>
      </div>

      <div class="mfp-meta-row">
        <div class="mfp-meta">
          <div id="mfp-title" class="mfp-title">Not playing</div>
          <div id="mfp-artist" class="mfp-artist">Pick a song to start listening</div>
        </div>
        <button type="button" id="mfp-like-btn" class="icon-btn" aria-label="Like track">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 21s-7-4.35-9.33-8.36C.8 9.42 2.4 5.5 6.2 5.1c2.1-.22 4.05.78 5.8 2.6 1.75-1.82 3.7-2.82 5.8-2.6 3.8.4 5.4 4.32 3.53 7.54C19 16.65 12 21 12 21Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
          </svg>
        </button>
      </div>

      <div class="mfp-seek-wrap">
        <input id="mfp-seek" type="range" min="0" max="100" value="0" step="0.1" class="range-slider seek-slider" aria-label="Seek track position" />
        <div class="mfp-times">
          <span id="mfp-current-time" class="time-label tabular-nums">0:00</span>
          <span id="mfp-duration" class="time-label tabular-nums">0:00</span>
        </div>
      </div>

      <div class="mfp-controls">
        <button type="button" id="mfp-shuffle-btn" class="icon-btn" aria-label="Toggle shuffle">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button type="button" id="mfp-prev-btn" class="icon-btn" aria-label="Previous track">
          <svg class="icon-lg" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M19 20 9 12l10-8v16ZM5 19V5" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button type="button" id="mfp-play-btn" class="play-main-btn play-main-btn-lg" aria-label="Play">
          <svg id="mfp-play-icon" class="icon-play-lg" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M7 4v16l13-8-13-8Z" fill="currentColor" />
          </svg>
          <svg id="mfp-pause-icon" class="icon-play-lg hidden" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" fill="currentColor" />
            <rect x="14" y="4" width="4" height="16" rx="1" fill="currentColor" />
          </svg>
        </button>
        <button type="button" id="mfp-next-btn" class="icon-btn" aria-label="Next track">
          <svg class="icon-lg" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 4l10 8-10 8V4ZM19 5v14" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button type="button" id="mfp-repeat-btn" class="icon-btn repeat-btn" aria-label="Repeat mode">
          <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d="m17 2 4 4-4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M3 11v-1a4 4 0 0 1 4-4h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <path d="m7 22-4-4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M21 13v1a4 4 0 0 1-4 4H3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span id="mfp-repeat-one" class="repeat-one-badge hidden">1</span>
        </button>
      </div>
    </div>

    <!-- Modal for Creating, Renaming, or Deleting Playlists -->
    <div id="playlist-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-card">
        <div class="modal-header">
          <h2 id="modal-title" class="modal-title">New playlist</h2>
          <button type="button" id="modal-close-btn" class="icon-btn" aria-label="Close modal">
            <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
            </svg>
          </button>
        </div>
        <form id="modal-form" class="modal-form">
          <p id="modal-description" class="modal-description hidden"></p>
          <div id="modal-input-wrap">
            <label for="modal-input" class="sr-only">Playlist name</label>
            <input id="modal-input" type="text" class="text-input" maxlength="80" placeholder="Playlist name" />
          </div>
          <div class="modal-actions">
            <button type="button" id="modal-cancel-btn" class="btn-secondary">Cancel</button>
            <button type="submit" id="modal-submit-btn" class="btn-primary">Save</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Floating Context Menu for Song "..." Actions -->
    <div id="context-menu" class="context-menu hidden" role="menu"></div>

    <!-- Toast Notifications -->
    <div id="toast-container" class="toast-container" aria-live="polite" aria-atomic="true"></div>

    <!-- Single Audio Element -->
    <audio id="audio-player" preload="auto"></audio>

    <script src="/yt-audio.js"></script>
    <script type="module" src="/app.js"></script>
  </body>
</html>
