(() => {
  const STORAGE_KEYS = {
    liked: "kzcord_liked_songs_v1",
    playlists: "kzcord_playlists_v1",
    recent: "kzcord_recent_songs_v1",
    homeCache: "kzcord_cache_home_v5",
    searchCachePrefix: "kzcord_cache_search_v5_",
    lastSession: "kzcord_last_session_v1",
    eqSettings: "kzcord_eq_settings_v1",
    theme: "kzcord_theme_v1"
  };

  localStorage.removeItem("kzcord_cache_home_v1");
  localStorage.removeItem("kzcord_cache_home_v3");
  localStorage.removeItem("kzcord_cache_home_v4");

  const API_BASE = window.KZCORD_API_BASE || "https://music-website-3qz9.onrender.com";
  const SILENT_KEEPALIVE_WAV =
    "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

  let savedEq = {};
  try {
    savedEq = JSON.parse(localStorage.getItem(STORAGE_KEYS.eqSettings) || "{}") || {};
  } catch {}

  const state = {
    view: "home",
    likedSongs: JSON.parse(localStorage.getItem(STORAGE_KEYS.liked) || "[]"),
    playlists: JSON.parse(localStorage.getItem(STORAGE_KEYS.playlists) || "[]"),
    recentSongs: JSON.parse(localStorage.getItem(STORAGE_KEYS.recent) || "[]"),
    queue: [],
    currentIndex: -1,
    shuffle: false,
    repeat: "off",
    engine: "yt",
    speed: typeof savedEq.speed === "number" ? savedEq.speed : 1.0,
    bassDb: typeof savedEq.bassDb === "number" ? savedEq.bassDb : 0,
    vocalDb: typeof savedEq.vocalDb === "number" ? savedEq.vocalDb : 0,
    trebleDb: typeof savedEq.trebleDb === "number" ? savedEq.trebleDb : 0,
    crossfadeSec: typeof savedEq.crossfadeSec === "number" ? savedEq.crossfadeSec : 2,
    volumeBoost: typeof savedEq.volumeBoost === "number" ? savedEq.volumeBoost : 1.0,
    quality: savedEq.quality || "high",
    lyricsLines: [],
    lyricsOpen: false,
    prefetchedNextTracks: []
  };

  const audio = document.getElementById("audio-player");
  const viewRoot = document.getElementById("view-root");
  const searchWrap = document.getElementById("topbar-search-wrap");
  const searchInput = document.getElementById("topbar-search-input");
  const searchClearBtn = document.getElementById("topbar-search-clear");
  const suggestionsBox = document.getElementById("topbar-suggestions");

  // --- Dark / Light Mode Switcher ---
  function applyTheme(mode) {
    const isLight = mode === "light";
    document.body.classList.toggle("kz-light-theme", isLight);
    localStorage.setItem(STORAGE_KEYS.theme, isLight ? "light" : "dark");

    const darkBtn = document.getElementById("theme-dark-btn");
    const lightBtn = document.getElementById("theme-light-btn");
    if (darkBtn) {
      darkBtn.style.background = !isLight ? "#e11d2e" : "transparent";
      darkBtn.style.color = !isLight ? "#fff" : "inherit";
    }
    if (lightBtn) {
      lightBtn.style.background = isLight ? "#e11d2e" : "transparent";
      lightBtn.style.color = isLight ? "#fff" : "inherit";
    }
  }

  applyTheme(localStorage.getItem(STORAGE_KEYS.theme) || "dark");
  document.getElementById("theme-dark-btn")?.addEventListener("click", () => applyTheme("dark"));
  document.getElementById("theme-light-btn")?.addEventListener("click", () => applyTheme("light"));

  function setSearchBarVisible(visible) {
    if (!searchWrap) return;
    if (visible) {
      searchWrap.classList.remove("hidden");
      searchWrap.style.display = "block";
    } else {
      searchWrap.style.display = "none";
      searchWrap.classList.add("hidden");
      suggestionsBox?.classList.add("hidden");
    }
  }

  // --- Web Audio API Equalizer + 200% Volume Booster + Anti-Clipping Limiter ---
  let audioCtx = null;
  let bassFilter = null;
  let vocalFilter = null;
  let trebleFilter = null;
  let gainNode = null;
  let limiterNode = null;
  let eqConnected = false;

  function initWebAudioEq() {
    if (eqConnected || !audio) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaElementSource(audio);

      bassFilter = audioCtx.createBiquadFilter();
      bassFilter.type = "lowshelf";
      bassFilter.frequency.value = 140;
      bassFilter.gain.value = state.bassDb;

      vocalFilter = audioCtx.createBiquadFilter();
      vocalFilter.type = "peaking";
      vocalFilter.frequency.value = 1800;
      vocalFilter.Q.value = 1.1;
      vocalFilter.gain.value = state.vocalDb;

      trebleFilter = audioCtx.createBiquadFilter();
      trebleFilter.type = "highshelf";
      trebleFilter.frequency.value = 6500;
      trebleFilter.gain.value = state.trebleDb;

      gainNode = audioCtx.createGain();
      gainNode.gain.value = state.volumeBoost;

      limiterNode = audioCtx.createDynamicsCompressor();
      limiterNode.threshold.value = -3.0;
      limiterNode.knee.value = 6.0;
      limiterNode.ratio.value = 12.0;
      limiterNode.attack.value = 0.003;
      limiterNode.release.value = 0.15;

      source.connect(bassFilter);
      bassFilter.connect(vocalFilter);
      vocalFilter.connect(trebleFilter);
      trebleFilter.connect(gainNode);
      gainNode.connect(limiterNode);
      limiterNode.connect(audioCtx.destination);
      eqConnected = true;
    } catch {}
  }

  function setMasterVolumeBoost(val) {
    const clamped = Math.max(0, Math.min(2, Number(val) || 0));
    state.volumeBoost = clamped;
    initWebAudioEq();
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    if (audio && state.engine === "html5") {
      if (clamped <= 1) {
        audio.volume = clamped;
        if (gainNode) gainNode.gain.value = 1.0;
      } else {
        audio.volume = 1.0;
        if (gainNode) gainNode.gain.value = clamped;
      }
    }

    if (ytPlayer?.setVolume) {
      try {
        ytPlayer.setVolume(Math.min(100, Math.round(clamped * 100)));
      } catch {}
    }

    const pctText = `${Math.round(clamped * 100)}%`;
    const lbl = document.getElementById("eq-vol-boost-val");
    if (lbl) lbl.textContent = pctText;
    const eqSlider = document.getElementById("eq-vol-boost-slider");
    if (eqSlider) eqSlider.value = String(clamped);
    const barSlider = document.getElementById("player-volume");
    if (barSlider) barSlider.value = String(clamped);
  }

  function applyEqAndSpeed() {
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    if (bassFilter) bassFilter.gain.value = state.bassDb;
    if (vocalFilter) vocalFilter.gain.value = state.vocalDb;
    if (trebleFilter) trebleFilter.gain.value = state.trebleDb;

    if (audio) {
      audio.defaultPlaybackRate = state.speed;
      audio.playbackRate = state.speed;
    }
    if (ytPlayer?.setPlaybackRate) {
      try {
        ytPlayer.setPlaybackRate(state.speed);
      } catch {}
    }

    const setTxt = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.textContent = v;
    };
    const setVal = (id, v) => {
      const el = document.getElementById(id);
      if (el) el.value = String(v);
    };

    setTxt("eq-bass-val", `${state.bassDb > 0 ? "+" : ""}${state.bassDb} dB`);
    setTxt("eq-vocal-val", `${state.vocalDb > 0 ? "+" : ""}${state.vocalDb} dB`);
    setTxt("eq-treble-val", `${state.trebleDb > 0 ? "+" : ""}${state.trebleDb} dB`);
    setTxt("eq-crossfade-val", `${state.crossfadeSec}s`);
    setTxt("eq-speed-val", `${state.speed.toFixed(2).replace(/\.00$/, ".0")}x`);
    setVal("eq-bass-slider", state.bassDb);
    setVal("eq-vocal-slider", state.vocalDb);
    setVal("eq-treble-slider", state.trebleDb);
    setVal("eq-crossfade-slider", state.crossfadeSec);
    setVal("eq-speed-slider", state.speed);
    const qSel = document.getElementById("eq-quality-select");
    if (qSel) qSel.value = state.quality;

    setMasterVolumeBoost(state.volumeBoost);
  }

  const eqModal = document.getElementById("eq-modal");
  document.getElementById("eq-open-btn")?.addEventListener("click", () => {
    document.getElementById("fb-profile-menu")?.classList.add("hidden");
    applyEqAndSpeed();
    eqModal?.classList.remove("hidden");
  });
  document.getElementById("party-open-btn")?.addEventListener("click", () => {
    document.getElementById("fb-profile-menu")?.classList.add("hidden");
  });
  document.getElementById("player-eq-btn")?.addEventListener("click", () => {
    applyEqAndSpeed();
    eqModal?.classList.remove("hidden");
  });
  document.getElementById("mfp-eq-btn")?.addEventListener("click", () => {
    applyEqAndSpeed();
    eqModal?.classList.remove("hidden");
  });
  document.getElementById("eq-close-btn")?.addEventListener("click", () => eqModal?.classList.add("hidden"));

  document.getElementById("eq-bass-slider")?.addEventListener("input", (e) => {
    initWebAudioEq();
    state.bassDb = Number(e.target.value);
    applyEqAndSpeed();
  });
  document.getElementById("eq-vocal-slider")?.addEventListener("input", (e) => {
    initWebAudioEq();
    state.vocalDb = Number(e.target.value);
    applyEqAndSpeed();
  });
  document.getElementById("eq-treble-slider")?.addEventListener("input", (e) => {
    initWebAudioEq();
    state.trebleDb = Number(e.target.value);
    applyEqAndSpeed();
  });
  document.getElementById("eq-crossfade-slider")?.addEventListener("input", (e) => {
    state.crossfadeSec = Number(e.target.value);
    applyEqAndSpeed();
  });
  document.getElementById("eq-speed-slider")?.addEventListener("input", (e) => {
    state.speed = Number(e.target.value);
    applyEqAndSpeed();
  });
  document.getElementById("eq-vol-boost-slider")?.addEventListener("input", (e) => {
    setMasterVolumeBoost(e.target.value);
  });
  document.getElementById("eq-quality-select")?.addEventListener("change", (e) => {
    state.quality = e.target.value;
    if (ytPlayer?.setPlaybackQuality) {
      try {
        ytPlayer.setPlaybackQuality(state.quality === "saver" ? "small" : "default");
      } catch {}
    }
  });

  document.querySelectorAll(".eq-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      initWebAudioEq();
      const p = btn.dataset.preset;
      if (p === "default" || p === "flat") {
        state.bassDb = 0;
        state.vocalDb = 0;
        state.trebleDb = 0;
        state.speed = 1.0;
      } else if (p === "bass") {
        state.bassDb = 8;
        state.vocalDb = 0;
        state.trebleDb = 2;
        state.speed = 1.0;
      } else if (p === "vocal") {
        state.bassDb = -2;
        state.vocalDb = 7;
        state.trebleDb = 3;
        state.speed = 1.0;
      } else if (p === "lofi") {
        state.bassDb = 7;
        state.vocalDb = 1;
        state.trebleDb = -3;
        state.speed = 0.88;
      }
      applyEqAndSpeed();
    });
  });

  document.getElementById("eq-reset-default-btn")?.addEventListener("click", () => {
    state.bassDb = 0;
    state.vocalDb = 0;
    state.trebleDb = 0;
    state.crossfadeSec = 2;
    state.speed = 1.0;
    state.volumeBoost = 1.0;
    state.quality = "high";
    applyEqAndSpeed();
    localStorage.removeItem(STORAGE_KEYS.eqSettings);
    showToast("Sound settings reset to Default (100%, 1.0x)");
  });

  document.getElementById("eq-save-btn")?.addEventListener("click", () => {
    localStorage.setItem(
      STORAGE_KEYS.eqSettings,
      JSON.stringify({
        bassDb: state.bassDb,
        vocalDb: state.vocalDb,
        trebleDb: state.trebleDb,
        crossfadeSec: state.crossfadeSec,
        speed: state.speed,
        volumeBoost: state.volumeBoost,
        quality: state.quality
      })
    );
    eqModal?.classList.add("hidden");
    showToast("Sound settings saved!");
  });

  // --- YouTube Playlist Importer Modal ---
  const ytImportModal = document.getElementById("yt-import-modal");
  document.getElementById("import-yt-pl-open-btn")?.addEventListener("click", () => {
    ytImportModal?.classList.remove("hidden");
    document.getElementById("yt-import-url-input")?.focus();
  });
  document.getElementById("yt-import-close-btn")?.addEventListener("click", () => ytImportModal?.classList.add("hidden"));
  document.getElementById("yt-import-cancel-btn")?.addEventListener("click", () => ytImportModal?.classList.add("hidden"));

  document.getElementById("yt-import-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const raw = document.getElementById("yt-import-url-input")?.value.trim() || "";
    const match = raw.match(/[?&]list=([a-zA-Z0-9_-]+)/) || (/^[a-zA-Z0-9_-]{10,120}$/.test(raw) ? [null, raw] : null);
    if (!match || !match[1]) {
      return showToast("Valid YouTube playlist URL ya ID paste karein");
    }
    const submitBtn = document.getElementById("yt-import-submit-btn");
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Importing...";
    }
    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/playlist/${encodeURIComponent(match[1])}`);
      const data = await res.json();
      const tracks = data.tracks || [];
      if (!tracks.length) throw new Error("No tracks found in playlist");
      const pl = {
        id: "pl_" + Date.now(),
        name: data.title || "Imported Playlist",
        sourcePlaylistId: match[1],
        tracks
      };
      state.playlists.unshift(pl);
      saveState();
      ytImportModal?.classList.add("hidden");
      showToast(`Imported "${pl.name}" (${tracks.length} songs)`);
      renderUserPlaylistView(pl.id);
    } catch (err) {
      showToast(`Import failed: ${err.message}`);
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = "Import Playlist";
      }
    }
  });

  // --- Live Synced Lyrics (LRCLIB Free API) ---
  function parseLrcText(lrcRaw) {
    if (!lrcRaw) return [];
    const lines = [];
    for (const row of lrcRaw.split(/\r?\n/)) {
      const match = row.match(/^\[(\d{2}):(\d{2})(?:\.(\d{2,3}))?\](.*)$/);
      if (match) {
        const min = Number(match[1]);
        const sec = Number(match[2]);
        const ms = match[3] ? Number(match[3].padEnd(3, "0")) : 0;
        const text = match[4].trim();
        if (text) lines.push({ timeSec: min * 60 + sec + ms / 1000, text });
      }
    }
    return lines;
  }

  async function fetchSyncedLyricsForTrack(track) {
    const contentEl = document.getElementById("mfp-lyrics-content");
    if (!track || !contentEl) return;
    state.lyricsLines = [];
    contentEl.innerHTML = `<p style="opacity:0.65; font-size:13.5px;">Fetching synced lyrics...</p>`;

    const cleanTitle = String(track.title || "").replace(/\(.*?\)|\[.*?\]/g, "").trim();
    const artist = artistNames(track).split(",")[0].trim();

    try {
      const res = await fetch(
        `https://lrclib.net/api/get?track_name=${encodeURIComponent(cleanTitle)}&artist_name=${encodeURIComponent(artist)}`
      );
      if (!res.ok) throw new Error("Not found");
      const data = await res.json();

      const synced = parseLrcText(data.syncedLyrics);
      if (synced.length) {
        state.lyricsLines = synced;
        contentEl.innerHTML = synced
          .map((l, idx) => `<div class="kz-lyric-line" data-lyric-idx="${idx}" data-time="${l.timeSec}">${escapeHtml(l.text)}</div>`)
          .join("");
        contentEl.querySelectorAll("[data-time]").forEach((el) => {
          el.onclick = () => {
            const dur = state.engine === "yt" ? ytPlayer?.getDuration?.() || 0 : audio?.duration || 0;
            if (dur > 0) handleSeekInput((Number(el.dataset.time) / dur) * 100);
          };
        });
        return;
      }

      if (data.plainLyrics) {
        contentEl.innerHTML = data.plainLyrics
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => `<div style="padding:4px 8px; font-size:14px; opacity:0.85;">${escapeHtml(line)}</div>`)
          .join("");
        return;
      }
      throw new Error("No lyrics");
    } catch {
      contentEl.innerHTML = `<p style="opacity:0.6; font-size:13.5px;">Is track ke liye synced lyrics available nahi hain.</p>`;
    }
  }

  function syncActiveLyricLine(curSec) {
    if (!state.lyricsOpen || !state.lyricsLines.length) return;
    let activeIdx = -1;
    for (let i = 0; i < state.lyricsLines.length; i++) {
      if (curSec >= state.lyricsLines[i].timeSec) activeIdx = i;
      else break;
    }
    const contentEl = document.getElementById("mfp-lyrics-content");
    if (!contentEl) return;
    contentEl.querySelectorAll(".kz-lyric-line").forEach((el, idx) => {
      const isAct = idx === activeIdx;
      if (el.classList.contains("active") !== isAct) {
        el.classList.toggle("active", isAct);
        if (isAct) el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    });
  }

  document.getElementById("mfp-lyrics-toggle-btn")?.addEventListener("click", () => {
    state.lyricsOpen = !state.lyricsOpen;
    const artBox = document.getElementById("mfp-art-container");
    const lyricsBox = document.getElementById("mfp-lyrics-box");
    const btn = document.getElementById("mfp-lyrics-toggle-btn");

    if (state.lyricsOpen) {
      if (artBox) artBox.style.display = "none";
      if (lyricsBox) {
        lyricsBox.classList.remove("hidden");
        lyricsBox.style.display = "block";
      }
      if (btn) btn.style.background = "rgba(225,29,46,0.28)";
      const curTrack = state.queue[state.currentIndex];
      if (curTrack && !state.lyricsLines.length) fetchSyncedLyricsForTrack(curTrack);
    } else {
      if (lyricsBox) {
        lyricsBox.style.display = "none";
        lyricsBox.classList.add("hidden");
      }
      if (artBox) artBox.style.display = "flex";
      if (btn) btn.style.background = "transparent";
    }
  });

  // --- Full-Screen Player Open / Close ---
  const fullPlayer = document.getElementById("mobile-full-player");

  function openFullScreenPlayer() {
    if (!state.queue.length || state.currentIndex < 0) return;
    if (fullPlayer) {
      fullPlayer.classList.remove("hidden");
      fullPlayer.style.display = "flex";
    }
  }

  function closeFullScreenPlayer() {
    if (fullPlayer) {
      fullPlayer.style.display = "none";
      fullPlayer.classList.add("hidden");
    }
  }

  document.getElementById("player-track-trigger")?.addEventListener("click", (e) => {
    if (e.target.closest("#player-like-btn")) return;
    openFullScreenPlayer();
  });

  document.getElementById("player-expand-btn")?.addEventListener("click", openFullScreenPlayer);
  document.getElementById("mfp-close-btn")?.addEventListener("click", closeFullScreenPlayer);
  document.getElementById("mfp-queue-btn")?.addEventListener("click", () => {
    closeFullScreenPlayer();
    document.getElementById("queue-panel")?.classList.add("open");
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && fullPlayer && !fullPlayer.classList.contains("hidden")) {
      closeFullScreenPlayer();
    }
  });

  // --- Render Server Reboot / Wake-up Countdown Manager ---
  let rebootTimer = null;
  let rebootSecondsLeft = 45;

  function showServerRebootBanner() {
    const banner = document.getElementById("server-reboot-banner");
    const counterEl = document.getElementById("server-reboot-countdown");
    if (!banner || banner.style.display === "flex") return;

    rebootSecondsLeft = 45;
    banner.classList.remove("hidden");
    banner.style.display = "flex";
    if (counterEl) counterEl.textContent = `${rebootSecondsLeft}s`;

    clearInterval(rebootTimer);
    rebootTimer = setInterval(() => {
      rebootSecondsLeft = Math.max(1, rebootSecondsLeft - 1);
      if (counterEl) counterEl.textContent = `${rebootSecondsLeft}s`;
    }, 1000);
  }

  function hideServerRebootBanner() {
    const banner = document.getElementById("server-reboot-banner");
    clearInterval(rebootTimer);
    rebootTimer = null;
    if (banner) {
      banner.style.display = "none";
      banner.classList.add("hidden");
    }
  }

  async function fetchWithServerMonitor(url, options = {}) {
    const slowGuard = setTimeout(() => {
      showServerRebootBanner();
    }, 2500);

    try {
      const res = await fetch(url, options);
      clearTimeout(slowGuard);
      if (res.ok) {
        hideServerRebootBanner();
      } else if (res.status === 502 || res.status === 503 || res.status === 504) {
        showServerRebootBanner();
      }
      return res;
    } catch (err) {
      clearTimeout(slowGuard);
      showServerRebootBanner();
      throw err;
    }
  }

  // --- Built-in YouTube IFrame Audio Engine (200x200 off-screen to avoid browser throttle) ---
  let ytPlayer = null;
  let ytReadyPromise = null;
  let ytProgressTimer = null;
  let trackTransitionLock = false;
  let userIntentPlaying = false;

  function hideMobileUnmuteBar() {
    document.getElementById("kz-unmute-bar")?.remove();
  }

  function ensureYtPlayer() {
    if (ytReadyPromise) return ytReadyPromise;
    ytReadyPromise = new Promise((resolve) => {
      let holder = document.getElementById("kzcord-yt-hidden-host");
      if (!holder) {
        holder = document.createElement("div");
        holder.id = "kzcord-yt-hidden-host";
        holder.style.cssText =
          "position:fixed;width:200px;height:200px;left:-9999px;top:-9999px;opacity:1;pointer-events:none;z-index:-1;";
        const inner = document.createElement("div");
        inner.id = "kzcord-yt-iframe-target";
        holder.appendChild(inner);
        document.body.appendChild(holder);
      }

      const createInstance = () => {
        ytPlayer = new window.YT.Player("kzcord-yt-iframe-target", {
          height: "200",
          width: "200",
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0
          },
          events: {
            onReady: () => {
              const vol = Math.min(100, Math.round((state.volumeBoost || 1.0) * 100));
              ytPlayer.setVolume(vol);
              resolve(ytPlayer);
            },
            onStateChange: (ev) => {
              console.log("[YT State]:", ev.data);
              if (state.engine !== "yt") return;
              if (ev.data === window.YT.PlayerState.PLAYING) {
                trackTransitionLock = false;
                syncPlayPauseIcons(true);
                setupMediaSession(state.queue[state.currentIndex]);
                hideMobileUnmuteBar();
                startYtTicker();
              } else if (ev.data === window.YT.PlayerState.PAUSED) {
                syncPlayPauseIcons(false);
                stopYtTicker();
              } else if (ev.data === window.YT.PlayerState.ENDED) {
                stopYtTicker();
                if (!trackTransitionLock) {
                  trackTransitionLock = true;
                  handleTrackEnded();
                }
              }
            },
            onError: (ev) => {
              console.error("[YT Error]:", ev.data);
              showToast(`YouTube Error ${ev.data} — next track`);
              if (state.engine === "yt" && !trackTransitionLock) {
                trackTransitionLock = true;
                handleTrackEnded();
              }
            }
          }
        });
      };

      if (window.YT && window.YT.Player) {
        createInstance();
      } else {
        const prevReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (typeof prevReady === "function") prevReady();
          createInstance();
        };
        if (!document.querySelector('script[src*="youtube.com/iframe_api"]')) {
          const tag = document.createElement("script");
          tag.src = "https://www.youtube.com/iframe_api";
          document.head.appendChild(tag);
        }
      }
    });
    return ytReadyPromise;
  }

  function startYtTicker() {
    stopYtTicker();
    ytProgressTimer = setInterval(() => {
      if (state.engine !== "yt" || !ytPlayer?.getCurrentTime) return;
      const cur = ytPlayer.getCurrentTime() || 0;
      const dur = ytPlayer.getDuration() || 0;
      updateProgressUI(cur, dur);
      if (dur > 10 && dur - cur <= 15) {
        prefetchRecommendedTracks(state.queue[state.currentIndex]);
      }
      if (dur > 8 && dur - cur <= 1.2 && !trackTransitionLock) {
        trackTransitionLock = true;
        stopYtTicker();
        handleTrackEnded();
      }
    }, 250);
  }

  function stopYtTicker() {
    if (ytProgressTimer) {
      clearInterval(ytProgressTimer);
      ytProgressTimer = null;
    }
  }

  async function playViaYtFallback(videoId, startSec = 0) {
    state.engine = "yt";
    userIntentPlaying = true;

    try {
      if (audio) {
        audio.onerror = null;
        audio.onended = null;
        audio.loop = true;
        audio.volume = 0.01;
        audio.src = SILENT_KEEPALIVE_WAV;
        audio.play().catch(() => {});
      }
    } catch {}

    const player = await ensureYtPlayer();
    player.unMute?.();
    player.setVolume?.(Math.min(100, Math.round((state.volumeBoost || 1.0) * 100)));
    if (player.setPlaybackRate) {
      try {
        player.setPlaybackRate(state.speed);
      } catch {}
    }

    player.loadVideoById({
      videoId,
      startSeconds: Math.max(0, startSec),
      suggestedQuality: state.quality === "saver" ? "small" : "default"
    });
    player.playVideo();
    syncPlayPauseIcons(true);
    setupMediaSession(state.queue[state.currentIndex]);

    setTimeout(() => {
      if (state.engine === "yt" && userIntentPlaying && player.getPlayerState) {
        const st = player.getPlayerState();
        if (st !== window.YT?.PlayerState?.PLAYING && st !== window.YT?.PlayerState?.BUFFERING) {
          player.unMute?.();
          player.playVideo();
        }
      }
    }, 650);
  }

  // --- Mobile Notification Bar & Lock-Screen Controls ---
  function setupMediaSession(track) {
    if (!("mediaSession" in navigator) || !track) return;
    const thumb = track.thumbnail || track.thumbnailUrl || "";
    const artwork = thumb
      ? [
          { src: thumb, sizes: "96x96", type: "image/jpeg" },
          { src: thumb, sizes: "256x256", type: "image/jpeg" },
          { src: thumb, sizes: "512x512", type: "image/jpeg" }
        ]
      : [];

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || "KZCORD Track",
        artist: artistNames(track),
        album: track.album?.name || "KZCORD Music",
        artwork
      });

      navigator.mediaSession.playbackState = "playing";

      navigator.mediaSession.setActionHandler("play", () => {
        userIntentPlaying = true;
        if (state.engine === "yt" && ytPlayer?.playVideo) {
          audio?.play().catch(() => {});
          ytPlayer.playVideo();
          syncPlayPauseIcons(true);
          broadcastCurrentPlayPause(true);
        } else if (audio?.paused) {
          audio.play().then(() => {
            syncPlayPauseIcons(true);
            broadcastCurrentPlayPause(true);
          }).catch(() => {});
        }
      });

      navigator.mediaSession.setActionHandler("pause", () => {
        userIntentPlaying = false;
        if (state.engine === "yt" && ytPlayer?.pauseVideo) {
          ytPlayer.pauseVideo();
          audio?.pause();
          syncPlayPauseIcons(false);
          broadcastCurrentPlayPause(false);
        } else if (audio && !audio.paused) {
          audio.pause();
          syncPlayPauseIcons(false);
          broadcastCurrentPlayPause(false);
        }
      });

      navigator.mediaSession.setActionHandler("stop", () => {
        userIntentPlaying = false;
        audio?.pause();
        if (ytPlayer?.pauseVideo) ytPlayer.pauseVideo();
        syncPlayPauseIcons(false);
      });

      try {
        navigator.mediaSession.setActionHandler("seekbackward", null);
        navigator.mediaSession.setActionHandler("seekforward", null);
      } catch {}

      navigator.mediaSession.setActionHandler("previoustrack", () => playPrev());
      navigator.mediaSession.setActionHandler("nexttrack", () => playNext());

      navigator.mediaSession.setActionHandler("seekto", (details) => {
        if (typeof details.seekTime !== "number") return;
        const dur = state.engine === "yt" ? ytPlayer?.getDuration?.() || 0 : audio?.duration || 0;
        if (dur > 0) handleSeekInput((details.seekTime / dur) * 100);
      });
    } catch {}
  }

  function updateMediaSessionPosition(cur, dur) {
    if (!("mediaSession" in navigator) || !navigator.mediaSession.setPositionState) return;
    if (!Number.isFinite(dur) || dur <= 0) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: dur,
        playbackRate: state.speed || 1,
        position: Math.min(Math.max(0, cur || 0), dur)
      });
    } catch {}
  }

  // --- Storage, Taste Memory & Session Persistence ---
  let lastSessionSaveAt = 0;
  function persistCurrentPlaybackSession(curSec = 0) {
    const track = state.queue[state.currentIndex];
    if (!track) return;
    localStorage.setItem(
      STORAGE_KEYS.lastSession,
      JSON.stringify({
        track,
        queue: state.queue.slice(0, 25),
        currentIndex: state.currentIndex,
        positionSec: Math.max(0, Math.floor(curSec)),
        savedAt: Date.now()
      })
    );
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEYS.liked, JSON.stringify(state.likedSongs));
    localStorage.setItem(STORAGE_KEYS.playlists, JSON.stringify(state.playlists));
    localStorage.setItem(STORAGE_KEYS.recent, JSON.stringify(state.recentSongs.slice(0, 40)));
    renderSidebar();
  }

  function showToast(msg) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = "toast kz-anim-in";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "0:00";
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  }

  function artistNames(song) {
    if (!song?.artists?.length) return song?.artist || "Unknown artist";
    return song.artists.map((a) => a.name).join(", ");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function isLiked(id) {
    return state.likedSongs.some((s) => s.id === id);
  }

  function toggleLike(song) {
    if (!song?.id) return;
    const idx = state.likedSongs.findIndex((s) => s.id === song.id);
    if (idx >= 0) {
      state.likedSongs.splice(idx, 1);
      showToast("Removed from Liked Songs");
    } else {
      state.likedSongs.unshift(song);
      showToast("Added to Liked Songs");
    }
    saveState();
    updatePlayerLikeUI();
    if (state.view === "liked") renderLikedView();
  }

  function addToPlaylist(playlistId, song) {
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return;
    if (pl.tracks.some((t) => t.id === song.id)) {
      return showToast("Already in playlist");
    }
    pl.tracks.push(song);
    pl.modified = true;
    saveState();
    showToast(`Added to ${pl.name}`);
  }

  function createPlaylist(name) {
    const clean = name.trim();
    if (!clean) return;
    const pl = { id: "pl_" + Date.now(), name: clean, tracks: [] };
    state.playlists.unshift(pl);
    saveState();
    showToast(`Created "${clean}"`);
    renderUserPlaylistView(pl.id);
  }

  function buildYouTubeShareUrl(pl) {
    if (!pl) return "";
    if (pl.sourcePlaylistId && !pl.modified) {
      return `https://music.youtube.com/playlist?list=${encodeURIComponent(pl.sourcePlaylistId)}`;
    }
    const ids = (pl.tracks || []).map((t) => t.id).filter(Boolean).slice(0, 50);
    if (!ids.length) return "";
    return `https://www.youtube.com/watch_videos?video_ids=${encodeURIComponent(ids.join(","))}`;
  }

  function renderSidebar() {
    const likedCountEl = document.getElementById("sidebar-liked-count");
    if (likedCountEl) likedCountEl.textContent = String(state.likedSongs.length);
    const listEl = document.getElementById("sidebar-playlists-list");
    if (!listEl) return;

    if (!state.playlists.length) {
      listEl.innerHTML = `<div style="padding:8px 10px; font-size:12px; opacity:0.55;">No playlists yet</div>`;
      return;
    }

    listEl.innerHTML = state.playlists
      .map(
        (pl) => `
        <button class="sidebar-pl-item" data-pl-id="${escapeHtml(pl.id)}" style="width:100%; display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 10px; border-radius:8px; background:transparent; color:inherit; border:none; cursor:pointer; text-align:left; font-size:13px;">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(pl.name)}</span>
          <span style="opacity:0.55; font-size:11px;">${pl.tracks.length}</span>
        </button>`
      )
      .join("");

    listEl.querySelectorAll("[data-pl-id]").forEach((btn) => {
      btn.onclick = () => renderUserPlaylistView(btn.dataset.plId);
    });
  }

  function buildTasteRecommendationQuery(seedTrack) {
    if (seedTrack) {
      const artist = artistNames(seedTrack).split(",")[0].trim();
      if (artist && artist !== "Unknown artist") return `${artist} hit songs`;
    }
    return "trending bollywood romantic songs 2026";
  }

  async function prefetchRecommendedTracks(track) {
    if (!track || state.prefetchedNextTracks.length >= 6) return;
    try {
      const q = buildTasteRecommendationQuery(track);
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(q)}&type=song`);
      if (!res.ok) return;
      const data = await res.json();
      const existingIds = new Set(state.queue.map((t) => t.id));
      state.prefetchedNextTracks = (data.songs || data.items || []).filter((t) => t?.id && !existingIds.has(t.id));
    } catch {}
  }

  function serializeTrackForParty(track) {
    if (!track) return null;
    return {
      id: track.id,
      videoId: track.id,
      title: track.title,
      artists: track.artists || [{ name: artistNames(track) }],
      album: track.album || null,
      durationSeconds: track.durationSeconds || 0,
      thumbnail: track.thumbnail || track.thumbnailUrl || "",
      thumbnailUrl: track.thumbnail || track.thumbnailUrl || ""
    };
  }

  let isApplyingRemotePartySync = false;

  function broadcastCurrentPlayPause(isPlaying) {
    if (isApplyingRemotePartySync || typeof window.kzSendPartyControl !== "function") return;
    const curTrack = state.queue[state.currentIndex];
    if (!curTrack) return;
    const curSec = state.engine === "yt" ? ytPlayer?.getCurrentTime?.() || 0 : audio?.currentTime || 0;
    window.kzSendPartyControl({
      action: isPlaying ? "play" : "pause",
      track: serializeTrackForParty(curTrack),
      isPlaying,
      positionMs: Math.floor(curSec * 1000)
    });
  }

  // --- Playback Engine ---
  function startQueueAt(tracks, index = 0) {
    if (!Array.isArray(tracks) || !tracks.length) return;
    state.queue = [...tracks];
    state.currentIndex = Math.max(0, Math.min(index, tracks.length - 1));
    playCurrentTrack(0, true);
  }

  async function playCurrentTrack(startSec = 0, autoStart = true) {
    const track = state.queue[state.currentIndex];
    if (!track) return;

    trackTransitionLock = false;
    userIntentPlaying = autoStart;
    state.recentSongs = [track, ...state.recentSongs.filter((s) => s.id !== track.id)].slice(0, 40);
    saveState();
    persistCurrentPlaybackSession(startSec);
    updateNowPlayingUI(track);
    renderQueue();
    fetchSyncedLyricsForTrack(track);
    prefetchRecommendedTracks(track);

    if (!isApplyingRemotePartySync && autoStart && typeof window.kzSendPartyControl === "function") {
      window.kzSendPartyControl({
        action: "setQueue",
        queue: state.queue.map(serializeTrackForParty),
        queueIndex: state.currentIndex,
        track: serializeTrackForParty(track),
        isPlaying: true,
        positionMs: Math.floor(startSec * 1000)
      });
    }

    initWebAudioEq();
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }

    if (!autoStart) {
      stopYtTicker();
      if (ytPlayer?.pauseVideo) {
        try {
          ytPlayer.pauseVideo();
        } catch {}
      }
      syncPlayPauseIcons(false);
      updateProgressUI(startSec, track.durationSeconds || 0);
      return;
    }

    await playViaYtFallback(track.id, startSec);
  }

  function updateNowPlayingUI(track) {
    const titleEl = document.getElementById("player-title");
    const artistEl = document.getElementById("player-artist");
    const artEl = document.getElementById("player-art");
    const mfpTitle = document.getElementById("mfp-title");
    const mfpArtist = document.getElementById("mfp-artist");
    const mfpArt = document.getElementById("mfp-art");

    const title = track?.title || "Nothing playing";
    const artist = track ? artistNames(track) : "Pick a song to start";
    const thumb = track?.thumbnail || track?.thumbnailUrl || "";

    if (titleEl) titleEl.textContent = title;
    if (artistEl) artistEl.textContent = artist;
    if (artEl) artEl.src = thumb;
    if (mfpTitle) mfpTitle.textContent = title;
    if (mfpArtist) mfpArtist.textContent = artist;
    if (mfpArt) mfpArt.src = thumb;

    updatePlayerLikeUI();
  }

  function updatePlayerLikeUI() {
    const track = state.queue[state.currentIndex];
    const liked = track ? isLiked(track.id) : false;
    ["player-like-btn", "mfp-like-btn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) {
        btn.classList.toggle("is-liked", liked);
        btn.style.color = liked ? "#e11d2e" : "";
      }
    });
  }

  function syncPlayPauseIcons(isPlaying) {
    ["player-play-btn", "mfp-play-btn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.setAttribute("data-playing", isPlaying ? "true" : "false");
      btn.innerHTML = isPlaying
        ? `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`
        : `<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>`;
    });
  }

  function updateProgressUI(cur, dur) {
    const pct = dur > 0 ? Math.min(100, Math.max(0, (cur / dur) * 100)) : 0;
    ["player-progress", "mfp-progress"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = String(pct);
    });
    const curTxt = formatTime(cur);
    const durTxt = formatTime(dur);
    ["player-time-cur", "mfp-time-cur"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = curTxt;
    });
    ["player-time-dur", "mfp-time-dur"].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.textContent = durTxt;
    });

    syncActiveLyricLine(cur);
    updateMediaSessionPosition(cur, dur);

    if (Date.now() - lastSessionSaveAt > 5000) {
      lastSessionSaveAt = Date.now();
      persistCurrentPlaybackSession(cur);
    }
  }

  function handleSeekInput(pct) {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    const dur = state.engine === "yt" ? ytPlayer?.getDuration?.() || 0 : audio?.duration || 0;
    if (dur <= 0) return;
    const targetSec = (clamped / 100) * dur;
    if (state.engine === "yt" && ytPlayer?.seekTo) {
      ytPlayer.seekTo(targetSec, true);
    } else if (audio) {
      audio.currentTime = targetSec;
    }
    updateProgressUI(targetSec, dur);
    if (!isApplyingRemotePartySync && typeof window.kzSendPartyControl === "function") {
      window.kzSendPartyControl({
        action: "seek",
        track: serializeTrackForParty(state.queue[state.currentIndex]),
        isPlaying: userIntentPlaying,
        positionMs: Math.floor(targetSec * 1000)
      });
    }
  }

  function togglePlayPause() {
    if (!state.queue.length || state.currentIndex < 0) return;
    if (userIntentPlaying) {
      userIntentPlaying = false;
      if (state.engine === "yt" && ytPlayer?.pauseVideo) ytPlayer.pauseVideo();
      audio?.pause();
      syncPlayPauseIcons(false);
      broadcastCurrentPlayPause(false);
    } else {
      userIntentPlaying = true;
      if (state.engine === "yt" && ytPlayer?.playVideo) {
        ytPlayer.unMute?.();
        ytPlayer.playVideo();
      } else {
        playCurrentTrack(0, true);
      }
      audio?.play().catch(() => {});
      syncPlayPauseIcons(true);
      broadcastCurrentPlayPause(true);
    }
  }

  function playNext() {
    if (!state.queue.length) return;
    if (state.shuffle && state.queue.length > 1) {
      state.currentIndex = Math.floor(Math.random() * state.queue.length);
      playCurrentTrack(0, true);
      return;
    }
    if (state.currentIndex < state.queue.length - 1) {
      state.currentIndex += 1;
      playCurrentTrack(0, true);
    } else if (state.prefetchedNextTracks.length) {
      const nextTrack = state.prefetchedNextTracks.shift();
      state.queue.push(nextTrack);
      state.currentIndex = state.queue.length - 1;
      playCurrentTrack(0, true);
    } else if (state.repeat === "all") {
      state.currentIndex = 0;
      playCurrentTrack(0, true);
    }
  }

  function playPrev() {
    if (!state.queue.length) return;
    const cur = state.engine === "yt" ? ytPlayer?.getCurrentTime?.() || 0 : audio?.currentTime || 0;
    if (cur > 4) {
      handleSeekInput(0);
      return;
    }
    if (state.currentIndex > 0) {
      state.currentIndex -= 1;
      playCurrentTrack(0, true);
    } else if (state.repeat === "all") {
      state.currentIndex = state.queue.length - 1;
      playCurrentTrack(0, true);
    }
  }

  function handleTrackEnded() {
    if (state.repeat === "one") {
      playCurrentTrack(0, true);
      return;
    }
    playNext();
  }

  function renderQueue() {
    const listEl = document.getElementById("queue-list");
    if (!listEl) return;
    if (!state.queue.length) {
      listEl.innerHTML = `<div style="padding:16px; opacity:0.6; font-size:13px;">Queue is empty</div>`;
      return;
    }
    listEl.innerHTML = state.queue
      .map(
        (t, idx) => `
        <div class="queue-item ${idx === state.currentIndex ? "active" : ""}" data-q-idx="${idx}" style="display:flex; align-items:center; gap:10px; padding:8px; border-radius:8px; cursor:pointer; ${idx === state.currentIndex ? "background:rgba(225,29,46,0.16);" : ""}">
          <img src="${escapeHtml(t.thumbnail || t.thumbnailUrl || "")}" alt="" style="width:40px; height:40px; border-radius:6px; object-fit:cover; flex-shrink:0;" />
          <div style="min-width:0; flex:1;">
            <div style="font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(t.title)}</div>
            <div style="font-size:11.5px; opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(artistNames(t))}</div>
          </div>
        </div>`
      )
      .join("");

    listEl.querySelectorAll("[data-q-idx]").forEach((row) => {
      row.onclick = () => {
        state.currentIndex = Number(row.dataset.qIdx);
        playCurrentTrack(0, true);
      };
    });
  }

  // --- Shared UI Builders ---
  function renderSongCardsGrid(songs = []) {
    return `
      <div class="cards-grid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:14px;">
        ${songs
          .map(
            (s, idx) => `
            <div class="song-card" data-song-idx="${idx}" style="background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); border-radius:12px; padding:10px; cursor:pointer; transition:transform 0.15s;">
              <img src="${escapeHtml(s.thumbnail || s.thumbnailUrl || "")}" alt="" loading="lazy" style="width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:8px; margin-bottom:8px;" />
              <div style="font-size:13.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(s.title)}</div>
              <div style="font-size:12px; opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(artistNames(s))}</div>
            </div>`
          )
          .join("")}
      </div>`;
  }

  function renderAlbumCardsGrid(albums = []) {
    return `
      <div class="cards-grid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:14px;">
        ${albums
          .map(
            (a) => `
            <div class="album-card" data-album-id="${escapeHtml(a.id)}" style="background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); border-radius:12px; padding:10px; cursor:pointer;">
              <img src="${escapeHtml(a.thumbnail || "")}" alt="" loading="lazy" style="width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:8px; margin-bottom:8px;" />
              <div style="font-size:13.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(a.title)}</div>
              <div style="font-size:12px; opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(artistNames(a))} ${a.year ? `· ${escapeHtml(a.year)}` : ""}</div>
            </div>`
          )
          .join("")}
      </div>`;
  }

  function renderPlaylistCardsGrid(playlists = []) {
    return `
      <div class="cards-grid" style="display:grid; grid-template-columns:repeat(auto-fill, minmax(150px, 1fr)); gap:14px;">
        ${playlists
          .map(
            (p) => `
            <div class="pl-card" data-yt-pl-id="${escapeHtml(p.id)}" style="background:rgba(255,255,255,0.04); border:1px solid rgba(255,255,255,0.06); border-radius:12px; padding:10px; cursor:pointer;">
              <img src="${escapeHtml(p.thumbnail || "")}" alt="" loading="lazy" style="width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:8px; margin-bottom:8px;" />
              <div style="font-size:13.5px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(p.title)}</div>
              <div style="font-size:12px; opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(p.author || "Playlist")}</div>
            </div>`
          )
          .join("")}
      </div>`;
  }

  function bindGridEvents(container, songs = []) {
    container.querySelectorAll("[data-song-idx]").forEach((el) => {
      el.onclick = () => startQueueAt(songs, Number(el.dataset.songIdx));
    });
    container.querySelectorAll("[data-album-id]").forEach((el) => {
      el.onclick = () => renderAlbumView(el.dataset.albumId);
    });
    container.querySelectorAll("[data-yt-pl-id]").forEach((el) => {
      el.onclick = () => renderRemotePlaylistView(el.dataset.ytPlId);
    });
  }

  // --- Home View ---
  function paintHomeSongs(songs = [], albums = [], suggested = [], playlists = []) {
    if (!viewRoot) return;
    viewRoot.innerHTML = `
      <div style="padding:18px 20px 100px;">
        ${suggested.length ? `<section style="margin-bottom:26px;"><h2 style="font-size:20px; font-weight:700; margin-bottom:12px;">Picked For You</h2><div id="home-sug-grid">${renderSongCardsGrid(suggested)}</div></section>` : ""}
        ${songs.length ? `<section style="margin-bottom:26px;"><h2 style="font-size:20px; font-weight:700; margin-bottom:12px;">Trending New Songs</h2><div id="home-songs-grid">${renderSongCardsGrid(songs)}</div></section>` : ""}
        ${albums.length ? `<section style="margin-bottom:26px;"><h2 style="font-size:20px; font-weight:700; margin-bottom:12px;">New Albums</h2><div id="home-albums-grid">${renderAlbumCardsGrid(albums)}</div></section>` : ""}
        ${playlists.length ? `<section style="margin-bottom:26px;"><h2 style="font-size:20px; font-weight:700; margin-bottom:12px;">Featured Playlists</h2><div id="home-pl-grid">${renderPlaylistCardsGrid(playlists)}</div></section>` : ""}
      </div>`;

    const sugEl = document.getElementById("home-sug-grid");
    if (sugEl) bindGridEvents(sugEl, suggested);
    const sEl = document.getElementById("home-songs-grid");
    if (sEl) bindGridEvents(sEl, songs);
    const aEl = document.getElementById("home-albums-grid");
    if (aEl) bindGridEvents(aEl, []);
    const pEl = document.getElementById("home-pl-grid");
    if (pEl) bindGridEvents(pEl, []);
  }

  async function renderHomeView() {
    state.view = "home";
    setSearchBarVisible(false);

    let cachedSongs = [];
    let cachedAlbums = [];
    let cachedSuggested = [];
    let cachedPlaylists = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.homeCache);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed.songs) && parsed.songs.length) {
          cachedSongs = parsed.songs;
          cachedAlbums = parsed.albums || [];
          cachedSuggested = parsed.suggested || [];
          cachedPlaylists = parsed.playlists || [];
          paintHomeSongs(cachedSongs, cachedAlbums, cachedSuggested, cachedPlaylists);
        }
      }
    } catch {}

    if (!cachedSongs.length) {
      viewRoot.innerHTML = `<div style="padding:20px;"><h2>Loading new songs & albums...</h2></div>`;
    }

    const tasteQuery = buildTasteRecommendationQuery(state.recentSongs[0] || state.likedSongs[0]);

    try {
      const [allSettled, albSettled, plSettled, sugSettled] = await Promise.allSettled([
        fetchWithServerMonitor(`${API_BASE}/api/search?q=new+hindi+songs+2026`).then((r) => r.json()),
        fetch(`${API_BASE}/api/search?q=new+bollywood+album+2026&type=album`).then((r) => r.json()),
        fetch(`${API_BASE}/api/search?q=top+hindi+hits+playlist+2026&type=playlist`).then((r) => r.json()),
        fetch(`${API_BASE}/api/search?q=${encodeURIComponent(tasteQuery)}&type=song`).then((r) => r.json())
      ]);

      const data = allSettled.status === "fulfilled" ? allSettled.value : {};
      const albData = albSettled.status === "fulfilled" ? albSettled.value : {};
      const plData = plSettled.status === "fulfilled" ? plSettled.value : {};
      const sugData = sugSettled.status === "fulfilled" ? sugSettled.value : {};

      const freshSongs = data.songs || [];
      const freshAlbums = data.albums?.length ? data.albums : albData.albums || albData.items || [];
      const freshPlaylists = data.playlists?.length ? data.playlists : plData.playlists || plData.items || [];
      const freshSuggested = (sugData.songs || sugData.items || []).slice(0, 8);

      const finalSongs = freshSongs.length ? freshSongs : cachedSongs;
      const finalAlbums = freshAlbums.length ? freshAlbums : cachedAlbums;
      const finalPlaylists = freshPlaylists.length ? freshPlaylists : cachedPlaylists;
      const finalSuggested = freshSuggested.length ? freshSuggested : cachedSuggested;

      const errDebug = [allSettled, albSettled, plSettled]
        .filter((s) => s.status === "rejected")
        .map((s) => s.reason?.message || String(s.reason))
        .join(" | ");

      if (finalSongs.length || finalAlbums.length || finalPlaylists.length) {
        localStorage.setItem(
          STORAGE_KEYS.homeCache,
          JSON.stringify({
            ts: Date.now(),
            songs: finalSongs,
            albums: finalAlbums,
            playlists: finalPlaylists,
            suggested: finalSuggested
          })
        );
        paintHomeSongs(finalSongs, finalAlbums, finalSuggested, finalPlaylists);
      } else if (!cachedSongs.length) {
        viewRoot.innerHTML = `<div style="padding:24px;">
          <h2>Songs load nahi hue</h2>
          <p style="opacity:0.75; margin-top:8px; font-size:13px;">Debug: ${escapeHtml(errDebug || "API ne empty response bheja")}</p>
          <button onclick="localStorage.removeItem('kzcord_cache_home_v5'); location.reload();" style="margin-top:14px; padding:10px 16px; border-radius:8px; background:#e11d2e; color:#fff; border:none; cursor:pointer;">Retry</button>
        </div>`;
      }
    } catch (err) {
      if (!cachedSongs.length) {
        viewRoot.innerHTML = `<div style="padding:24px;">
          <h2>Server is waking up...</h2>
          <p style="opacity:0.7; margin-top:8px; font-size:13px;">Debug: ${escapeHtml(err?.message || "Network error")}</p>
          <button onclick="location.reload();" style="margin-top:14px; padding:10px 16px; border-radius:8px; background:#e11d2e; color:#fff; border:none; cursor:pointer;">Retry</button>
        </div>`;
      }
    }
  }

  // --- Search View ---
  function renderSearchLanding() {
    state.view = "search";
    setSearchBarVisible(true);
    viewRoot.innerHTML = `<div style="padding:20px;"><h2 style="font-size:20px; font-weight:700; margin-bottom:8px;">Search Music</h2><p style="opacity:0.65; font-size:13.5px;">Search songs, albums, artists, or playlists using the bar above.</p></div>`;
    searchInput?.focus();
  }

  async function executeSearch(query) {
    const q = String(query || "").trim();
    if (!q) return renderSearchLanding();
    state.view = "search";
    setSearchBarVisible(true);
    suggestionsBox?.classList.add("hidden");
    viewRoot.innerHTML = `<div style="padding:20px;"><h2>Searching "${escapeHtml(q)}"...</h2></div>`;

    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const songs = data.songs || [];
      const albums = data.albums || [];
      const playlists = data.playlists || [];

      viewRoot.innerHTML = `
        <div style="padding:18px 20px 100px;">
          ${songs.length ? `<section style="margin-bottom:24px;"><h2 style="font-size:18px; font-weight:700; margin-bottom:10px;">Songs</h2><div id="sr-songs">${renderSongCardsGrid(songs)}</div></section>` : ""}
          ${albums.length ? `<section style="margin-bottom:24px;"><h2 style="font-size:18px; font-weight:700; margin-bottom:10px;">Albums</h2><div id="sr-albums">${renderAlbumCardsGrid(albums)}</div></section>` : ""}
          ${playlists.length ? `<section style="margin-bottom:24px;"><h2 style="font-size:18px; font-weight:700; margin-bottom:10px;">Playlists</h2><div id="sr-pls">${renderPlaylistCardsGrid(playlists)}</div></section>` : ""}
          ${!songs.length && !albums.length && !playlists.length ? `<p style="opacity:0.7;">No results found for "${escapeHtml(q)}".</p>` : ""}
        </div>`;

      const srSongs = document.getElementById("sr-songs");
      if (srSongs) bindGridEvents(srSongs, songs);
      const srAlbums = document.getElementById("sr-albums");
      if (srAlbums) bindGridEvents(srAlbums, []);
      const srPls = document.getElementById("sr-pls");
      if (srPls) bindGridEvents(srPls, []);
    } catch {
      viewRoot.innerHTML = `<div style="padding:20px;"><h2>Search failed</h2><p style="opacity:0.7;">Server is waking up, try again in a few seconds.</p></div>`;
    }
  }

  // --- Album & Playlist Views ---
  async function renderAlbumView(albumId) {
    state.view = "album";
    viewRoot.innerHTML = `<div style="padding:20px;"><h2>Loading album...</h2></div>`;
    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/album/${encodeURIComponent(albumId)}`);
      const data = await res.json();
      const tracks = data.tracks || [];
      renderTrackListView(data.title || "Album", data.artist || "", data.thumbnail || "", tracks);
    } catch {
      viewRoot.innerHTML = `<div style="padding:20px;"><h2>Failed to load album</h2></div>`;
    }
  }

  async function renderRemotePlaylistView(playlistId) {
    state.view = "playlist";
    viewRoot.innerHTML = `<div style="padding:20px;"><h2>Loading playlist...</h2></div>`;
    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/playlist/${encodeURIComponent(playlistId)}`);
      const data = await res.json();
      const tracks = data.tracks || [];
      renderTrackListView(data.title || "Playlist", "YouTube Music", "", tracks);
    } catch {
      viewRoot.innerHTML = `<div style="padding:20px;"><h2>Failed to load playlist</h2></div>`;
    }
  }

  function renderLikedView() {
    state.view = "liked";
    setSearchBarVisible(false);
    renderTrackListView("Liked Songs", `${state.likedSongs.length} songs`, "", state.likedSongs);
  }

  function renderUserPlaylistView(playlistId) {
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return renderHomeView();
    state.view = "playlist";
    setSearchBarVisible(false);
    renderTrackListView(pl.name, `${pl.tracks.length} songs`, "", pl.tracks, pl);
  }

  function renderTrackListView(title, subtitle, cover, tracks = [], userPl = null) {
    viewRoot.innerHTML = `
      <div style="padding:20px 20px 100px;">
        <div style="display:flex; align-items:center; gap:16px; margin-bottom:20px; flex-wrap:wrap;">
          ${cover ? `<img src="${escapeHtml(cover)}" alt="" style="width:120px; height:120px; border-radius:12px; object-fit:cover;" />` : ""}
          <div>
            <h1 style="font-size:24px; font-weight:800; margin-bottom:4px;">${escapeHtml(title)}</h1>
            <p style="opacity:0.7; font-size:13px; margin-bottom:12px;">${escapeHtml(subtitle)}</p>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              ${tracks.length ? `<button id="tl-play-all-btn" class="btn-primary">Play All</button>` : ""}
              ${userPl ? `<button id="tl-share-btn" class="btn-secondary">Copy YT Link</button>` : ""}
            </div>
          </div>
        </div>
        <div id="tl-rows">
          ${tracks
            .map(
              (t, idx) => `
              <div data-tl-idx="${idx}" style="display:flex; align-items:center; gap:12px; padding:10px; border-radius:10px; cursor:pointer; border-bottom:1px solid rgba(255,255,255,0.05);">
                <img src="${escapeHtml(t.thumbnail || t.thumbnailUrl || "")}" alt="" style="width:44px; height:44px; border-radius:6px; object-fit:cover; flex-shrink:0;" />
                <div style="min-width:0; flex:1;">
                  <div style="font-size:14px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(t.title)}</div>
                  <div style="font-size:12px; opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(artistNames(t))}</div>
                </div>
                <div style="font-size:12px; opacity:0.55;">${formatTime(t.durationSeconds || 0)}</div>
              </div>`
            )
            .join("")}
          ${!tracks.length ? `<p style="opacity:0.6; padding:16px 0;">No tracks here yet.</p>` : ""}
        </div>
      </div>`;

    document.getElementById("tl-play-all-btn")?.addEventListener("click", () => startQueueAt(tracks, 0));
    document.getElementById("tl-share-btn")?.addEventListener("click", async () => {
      const url = buildYouTubeShareUrl(userPl);
      if (url) {
        try {
          await navigator.clipboard.writeText(url);
          showToast("YouTube playlist link copied!");
        } catch {
          showToast(url);
        }
      }
    });

    viewRoot.querySelectorAll("[data-tl-idx]").forEach((el) => {
      el.onclick = () => startQueueAt(tracks, Number(el.dataset.tlIdx));
    });
  }

  // --- Wire Core Navigation & Player Controls ---
  document.getElementById("nav-home")?.addEventListener("click", renderHomeView);
  document.getElementById("nav-search")?.addEventListener("click", renderSearchLanding);
  document.getElementById("nav-liked")?.addEventListener("click", renderLikedView);
  document.getElementById("mob-nav-home")?.addEventListener("click", renderHomeView);
  document.getElementById("mob-nav-search")?.addEventListener("click", renderSearchLanding);
  document.getElementById("mob-nav-liked")?.addEventListener("click", renderLikedView);

  document.getElementById("create-playlist-btn")?.addEventListener("click", () => {
    const name = prompt("Playlist name:");
    if (name) createPlaylist(name);
  });

  ["player-play-btn", "mfp-play-btn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", togglePlayPause);
  });
  ["player-next-btn", "mfp-next-btn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", playNext);
  });
  ["player-prev-btn", "mfp-prev-btn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", playPrev);
  });
  ["player-like-btn", "mfp-like-btn"].forEach((id) => {
    document.getElementById(id)?.addEventListener("click", () => toggleLike(state.queue[state.currentIndex]));
  });
  ["player-progress", "mfp-progress"].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", (e) => handleSeekInput(e.target.value));
  });
  document.getElementById("player-volume")?.addEventListener("input", (e) => setMasterVolumeBoost(e.target.value));
  document.getElementById("player-queue-btn")?.addEventListener("click", () => {
    document.getElementById("queue-panel")?.classList.toggle("open");
  });
  document.getElementById("queue-close-btn")?.addEventListener("click", () => {
    document.getElementById("queue-panel")?.classList.remove("open");
  });

  let suggestTimer = null;
  searchInput?.addEventListener("input", (e) => {
    const q = e.target.value.trim();
    searchClearBtn?.classList.toggle("hidden", !q);
    clearTimeout(suggestTimer);
    if (!q) {
      suggestionsBox?.classList.add("hidden");
      return;
    }
    suggestTimer = setTimeout(async () => {
      try {
        const res = await fetch(`${API_BASE}/api/suggest?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        const items = data.suggestions || [];
        if (!items.length || !suggestionsBox) {
          suggestionsBox?.classList.add("hidden");
          return;
        }
        suggestionsBox.innerHTML = items
          .map((s) => `<div class="suggest-item" data-sug="${escapeHtml(s)}" style="padding:8px 12px; cursor:pointer; font-size:13px;">${escapeHtml(s)}</div>`)
          .join("");
        suggestionsBox.classList.remove("hidden");
        suggestionsBox.querySelectorAll("[data-sug]").forEach((el) => {
          el.onclick = () => {
            searchInput.value = el.dataset.sug;
            executeSearch(el.dataset.sug);
          };
        });
      } catch {}
    }, 250);
  });

  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") executeSearch(searchInput.value);
  });
  searchClearBtn?.addEventListener("click", () => {
    if (searchInput) searchInput.value = "";
    searchClearBtn.classList.add("hidden");
    suggestionsBox?.classList.add("hidden");
  });

  // --- Global Hooks for Party Sync & Audio Unlock ---
  window.__kzUnlockMobileAudio = () => {
    initWebAudioEq();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    ensureYtPlayer().catch(() => {});
  };

  window.__kzGetCurrentTrack = () => state.queue[state.currentIndex] || null;

  window.__kzApplyPartySync = async (playback) => {
    if (!playback || !playback.track) return;
    isApplyingRemotePartySync = true;
    try {
      const targetTrack = playback.track;
      const curTrack = state.queue[state.currentIndex];
      const posSec = Math.max(0, Number(playback.positionSec) || 0);

      if (!curTrack || curTrack.id !== targetTrack.id) {
        if (Array.isArray(playback.queue) && playback.queue.length) {
          state.queue = playback.queue;
          state.currentIndex = Math.max(0, playback.queue.findIndex((t) => t.id === targetTrack.id));
        } else {
          state.queue = [targetTrack];
          state.currentIndex = 0;
        }
        await playCurrentTrack(posSec, Boolean(playback.isPlaying));
      } else {
        const localSec = state.engine === "yt" ? ytPlayer?.getCurrentTime?.() || 0 : audio?.currentTime || 0;
        if (Math.abs(localSec - posSec) > 2.5 && ytPlayer?.seekTo) {
          ytPlayer.seekTo(posSec, true);
        }
        if (playback.isPlaying && !userIntentPlaying) {
          userIntentPlaying = true;
          ytPlayer?.playVideo?.();
          syncPlayPauseIcons(true);
        } else if (!playback.isPlaying && userIntentPlaying) {
          userIntentPlaying = false;
          ytPlayer?.pauseVideo?.();
          syncPlayPauseIcons(false);
        }
      }
    } finally {
      setTimeout(() => {
        isApplyingRemotePartySync = false;
      }, 300);
    }
  };

  // --- Restore Last Session & Boot Home ---
  renderSidebar();
  renderHomeView();
  applyEqAndSpeed();

  try {
    const rawSession = localStorage.getItem(STORAGE_KEYS.lastSession);
    if (rawSession) {
      const sess = JSON.parse(rawSession);
      if (sess?.queue?.length && sess.track) {
        state.queue = sess.queue;
        state.currentIndex = Math.max(0, Math.min(sess.currentIndex || 0, sess.queue.length - 1));
        updateNowPlayingUI(sess.track);
        renderQueue();
      }
    }
  } catch {}
})();
