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
    engine: "html5",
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

    if (audio) {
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

  // --- Built-in YouTube IFrame Audio Engine ---
  let ytPlayer = null;
  let ytReadyPromise = null;
  let ytProgressTimer = null;
  let trackTransitionLock = false;
  let userIntentPlaying = false;

  function ensureYtPlayer() {
    if (ytReadyPromise) return ytReadyPromise;
    ytReadyPromise = new Promise((resolve) => {
      let holder = document.getElementById("kzcord-yt-hidden-host");
      if (!holder) {
        holder = document.createElement("div");
        holder.id = "kzcord-yt-hidden-host";
        holder.style.cssText =
          "position:fixed;width:1px;height:1px;opacity:0.01;pointer-events:none;bottom:0;right:0;z-index:-1;";
        const inner = document.createElement("div");
        inner.id = "kzcord-yt-iframe-target";
        holder.appendChild(inner);
        document.body.appendChild(holder);
      }

      const createInstance = () => {
        ytPlayer = new window.YT.Player("kzcord-yt-iframe-target", {
          height: "1",
          width: "1",
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
            origin: window.location.origin
          },
          events: {
            onReady: () => {
              const vol = Math.min(100, Math.round((state.volumeBoost || 1.0) * 100));
              ytPlayer.setVolume(vol);
              resolve(ytPlayer);
            },
            onStateChange: (ev) => {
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
            onError: () => {
              if (state.engine === "yt" && !trackTransitionLock) {
                trackTransitionLock = true;
                showToast("Track restricted. Auto-playing next...");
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

    // Force-kick playback if YouTube player stays in CUED/PAUSED state on song switch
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
          audio
            .play()
            .then(() => {
              syncPlayPauseIcons(true);
              broadcastCurrentPlayPause(true);
            })
            .catch(() => {});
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
    const ids = (pl.tracks || [])
      .map((t) => t.id)
      .filter(Boolean)
      .slice(0, 50);
    if (!ids.length) return "";
    return `https://www.youtube.com/watch_videos?video_ids=${encodeURIComponent(ids.join(","))}`;
  }

  function renderSidebar() {
    const countEl = document.getElementById("sidebar-liked-count");
    if (countEl) countEl.textContent = String(state.likedSongs.length);

    const listEl = document.getElementById("sidebar-playlists");
    if (!listEl) return;

    if (!state.playlists.length) {
      listEl.innerHTML = `<div style="padding: 10px 12px; font-size: 12.5px; opacity: 0.6;">No playlists yet. Click "+ New" above.</div>`;
      return;
    }

    listEl.innerHTML = state.playlists
      .map(
        (pl) => `
        <button type="button" class="nav-item" data-user-playlist="${pl.id}">
          <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${escapeHtml(pl.name)}</span>
          <span class="nav-count tabular-nums">${pl.tracks.length}</span>
        </button>
      `
      )
      .join("");

    listEl.querySelectorAll("[data-user-playlist]").forEach((btn) => {
      btn.onclick = () => renderUserPlaylistView(btn.dataset.userPlaylist);
    });
  }

  function songRowHtml(song) {
    const liked = isLiked(song.id);
    const albumLabel = song.album?.name ? ` • ${song.album.name}` : "";
    const thumb = song.thumbnail || song.thumbnailUrl || "";
    return `
      <div class="track-row" data-song-id="${escapeHtml(song.id)}" style="display:flex; align-items:center; gap:12px; padding:10px 12px; border-radius:10px; cursor:pointer; border-bottom:1px solid rgba(255,255,255,0.05);">
        <img src="${escapeHtml(thumb)}" alt="" referrerpolicy="no-referrer" style="width:44px; height:44px; border-radius:6px; object-fit:cover; background:#1a1a1a; flex-shrink:0;" />
        <div style="flex:1; min-width:0;">
          <div style="font-weight:600; font-size:14px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(song.title)}</div>
          <div style="font-size:12.5px; opacity:0.65; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(artistNames(song) + albumLabel)}</div>
        </div>
        <span class="tabular-nums" style="font-size:12px; opacity:0.6;">${formatTime(song.durationSeconds)}</span>
        <button type="button" class="icon-btn row-like-btn" data-id="${escapeHtml(song.id)}" title="Like" style="color:${liked ? "#e11d2e" : "inherit"};">
          ${liked ? "♥" : "♡"}
        </button>
        <button type="button" class="icon-btn row-add-pl-btn" data-id="${escapeHtml(song.id)}" title="Add to playlist">+</button>
      </div>
    `;
  }

  function bindSongListEvents(container, songs) {
    if (!container) return;
    container.querySelectorAll(".track-row").forEach((row, idx) => {
      row.onclick = (e) => {
        if (e.target.closest(".row-like-btn") || e.target.closest(".row-add-pl-btn")) return;
        playFromList(songs, idx);
      };
    });

    container.querySelectorAll(".row-like-btn").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const song = songs.find((s) => s.id === btn.dataset.id);
        if (song) {
          toggleLike(song);
          btn.textContent = isLiked(song.id) ? "♥" : "♡";
          btn.style.color = isLiked(song.id) ? "#e11d2e" : "inherit";
        }
      };
    });

    container.querySelectorAll(".row-add-pl-btn").forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const song = songs.find((s) => s.id === btn.dataset.id);
        if (!song) return;
        if (!state.playlists.length) {
          const name = prompt("Enter a name for your first playlist:");
          if (name) {
            createPlaylist(name);
            addToPlaylist(state.playlists[0].id, song);
          }
          return;
        }
        const names = state.playlists.map((p, i) => `${i + 1}. ${p.name}`).join("\n");
        const choice = prompt(`Add "${song.title}" to playlist number:\n${names}`);
        const chosenIdx = Number.parseInt(choice, 10) - 1;
        if (state.playlists[chosenIdx]) {
          addToPlaylist(state.playlists[chosenIdx].id, song);
        }
      };
    });
  }

  let isApplyingRemotePartySync = false;
  let pendingPartySyncState = null;

  function serializeTrackForParty(t) {
    return {
      ...t,
      videoId: t.id,
      artist: artistNames(t),
      thumbnailUrl: t.thumbnail || t.thumbnailUrl || "",
      durationMs: (t.durationSeconds || 0) * 1000
    };
  }

  function buildTasteRecommendationQuery(seedTrack) {
    const artistPool = new Set();
    if (seedTrack?.artists?.[0]?.name) artistPool.add(seedTrack.artists[0].name);
    for (const s of state.likedSongs.slice(0, 5)) {
      if (s?.artists?.[0]?.name) artistPool.add(s.artists[0].name);
    }
    for (const s of state.recentSongs.slice(0, 6)) {
      if (s?.artists?.[0]?.name) artistPool.add(s.artists[0].name);
    }
    const list = Array.from(artistPool).filter((a) => a && a !== "Unknown artist");
    if (list.length) {
      const picked = list[Math.floor(Math.random() * list.length)];
      return `${picked} popular hit songs`;
    }
    return seedTrack ? `${seedTrack.title} similar songs` : "trending bollywood hits 2026";
  }

  let prefetchInFlightForId = null;
  async function prefetchRecommendedTracks(seedTrack) {
    if (!seedTrack || prefetchInFlightForId === seedTrack.id) return;
    if (state.prefetchedNextTracks.length >= 4) return;
    prefetchInFlightForId = seedTrack.id;

    try {
      const query = buildTasteRecommendationQuery(seedTrack);
      const res = await fetch(`${API_BASE}/api/search?q=${encodeURIComponent(query)}&type=song`);
      const data = await res.json();
      const raw = data.songs || data.items || [];
      const existingIds = new Set(state.queue.map((q) => q.id));
      const fresh = raw.filter((s) => s.id && s.id !== seedTrack.id && !existingIds.has(s.id));
      for (let i = fresh.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [fresh[i], fresh[j]] = [fresh[j], fresh[i]];
      }
      if (fresh.length) {
        state.prefetchedNextTracks = fresh.slice(0, 10);
      }
    } catch {}
  }

  async function playFromList(songs, index) {
    state.queue = [...songs];
    state.currentIndex = index;
    state.prefetchedNextTracks = [];
    await playCurrentTrack(0, true);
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

    stopYtTicker();
    if (ytPlayer?.stopVideo) {
      try {
        ytPlayer.stopVideo();
      } catch {}
    }

    state.engine = "html5";
    const streamUrl = `${API_BASE}/api/stream/${encodeURIComponent(track.id)}`;
    let switchedToFallback = false;

    const triggerFallback = () => {
      if (switchedToFallback) return;
      switchedToFallback = true;
      if (autoStart) {
        playViaYtFallback(track.id, startSec);
      }
    };

    const targetVol = Math.min(1, state.volumeBoost || 1.0);
    if (audio) {
      audio.loop = false;
      audio.onerror = triggerFallback;
      audio.onended = () => {
        if (state.engine === "html5" && !trackTransitionLock) {
          trackTransitionLock = true;
          handleTrackEnded();
        }
      };
      audio.pause();
      audio.defaultPlaybackRate = state.speed;
      audio.playbackRate = state.speed;
      audio.src = streamUrl;
      audio.load();
      if (startSec > 0) {
        audio.currentTime = startSec;
      }
    }

    if (!autoStart || !audio) {
      syncPlayPauseIcons(false);
      updateProgressUI(startSec, track.durationSeconds || 0);
      return;
    }

    audio.volume = state.crossfadeSec > 0 ? 0.08 : targetVol;

    // 1.5s fast fallback so switching songs never waits 10 seconds
    const fastStartGuard = setTimeout(() => {
      if (state.engine === "html5" && audio.paused && !switchedToFallback) {
        triggerFallback();
      }
    }, 1500);

    try {
      await audio.play();
      clearTimeout(fastStartGuard);
      syncPlayPauseIcons(true);
      setupMediaSession(track);
      hideMobileUnmuteBar();
      if (state.crossfadeSec > 0) {
        const steps = 10;
        const stepMs = Math.min(2000, state.crossfadeSec * 500) / steps;
        let curStep = 0;
        const fadeTimer = setInterval(() => {
          curStep += 1;
          audio.volume = Math.min(targetVol, (targetVol * curStep) / steps);
          if (curStep >= steps) clearInterval(fadeTimer);
        }, stepMs);
      }
    } catch {
      clearTimeout(fastStartGuard);
      audio.volume = targetVol;
      triggerFallback();
    }
  }

  function updateNowPlayingUI(track) {
    // Bottom player bar aur mobile navigation ko unhide karein
    const playerBar = document.getElementById("player-bar");
    if (playerBar) {
      playerBar.classList.remove("hidden");
      playerBar.style.display = "";
    }
    const mobileNav = document.getElementById("mobile-nav");
    if (mobileNav && window.innerWidth <= 900) {
      mobileNav.classList.remove("hidden");
    }

    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const artists = artistNames(track);
    const albumName = track.album?.name ? `Album: ${track.album.name}` : "";
    const thumb = track.thumbnail || track.thumbnailUrl || "";

    setTxt("player-title", track.title);
    setTxt("player-artist", artists);
    setTxt("mfp-title", track.title);
    setTxt("mfp-artist", artists);
    setTxt("mfp-album", albumName);

    ["player-art", "mfp-art"].forEach((id) => {
      const img = document.getElementById(id);
      if (img && thumb) {
        img.src = thumb;
        img.classList.remove("hidden");
      }
    });
    ["player-art-fallback", "mfp-art-fallback"].forEach((id) => {
      const fb = document.getElementById(id);
      if (fb && thumb) fb.classList.add("hidden");
    });

    const bgUrl = thumb
      ? `url("${thumb.replace(/"/g, '\\"')}")`
      : "radial-gradient(circle, #e11d2e 0%, #3b0764 60%, transparent 100%)";
    ["mfp-ambient-blob-1", "mfp-ambient-blob-2"].forEach((id) => {
      const blob = document.getElementById(id);
      if (blob) blob.style.backgroundImage = bgUrl;
    });

    const likeBtn = document.getElementById("player-like-btn");
    const mLikeBtn = document.getElementById("mobile-mini-like");
    if (likeBtn) likeBtn.disabled = false;
    if (mLikeBtn) mLikeBtn.disabled = false;
    updatePlayerLikeUI();
    setupMediaSession(track);
  }

  function updatePlayerLikeUI() {
    const track = state.queue[state.currentIndex];
    const liked = track ? isLiked(track.id) : false;
    ["player-like-btn", "mobile-mini-like", "mfp-like-btn"].forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.style.color = liked ? "#e11d2e" : "inherit";
    });
  }

  function syncPlayPauseIcons(isPlaying) {
    const pairs = [
      ["player-play-icon", "player-pause-icon"],
      ["mobile-mini-play-icon", "mobile-mini-pause-icon"],
      ["mfp-play-icon", "mfp-pause-icon"]
    ];
    pairs.forEach(([playId, pauseId]) => {
      const p1 = document.getElementById(playId);
      const p2 = document.getElementById(pauseId);
      if (p1) p1.classList.toggle("hidden", isPlaying);
      if (p2) p2.classList.toggle("hidden", !isPlaying);
    });

    const viz = document.getElementById("mfp-visualizer-bars");
    if (viz) viz.classList.toggle("paused", !isPlaying);

    ["mfp-ambient-blob-1", "mfp-ambient-blob-2"].forEach((id) => {
      const blob = document.getElementById(id);
      if (blob) blob.classList.toggle("paused", !isPlaying);
    });

    if ("mediaSession" in navigator) {
      navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    }
  }

  function updateProgressUI(cur, dur) {
    const pct = dur ? (cur / dur) * 100 : 0;
    const setTxt = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = String(val);
    };

    setTxt("player-current-time", formatTime(cur));
    setTxt("player-duration", formatTime(dur));
    setVal("player-seek", pct);
    setTxt("mfp-current-time", formatTime(cur));
    setTxt("mfp-duration", formatTime(dur));
    setVal("mfp-seek", pct);

    const miniFill = document.getElementById("mobile-mini-progress-fill");
    if (miniFill) miniFill.style.width = `${pct}%`;

    updateMediaSessionPosition(cur, dur);
    syncActiveLyricLine(cur);

    if (Date.now() - lastSessionSaveAt > 3000 && cur > 0) {
      lastSessionSaveAt = Date.now();
      persistCurrentPlaybackSession(cur);
    }
  }

  function renderQueue() {
    const body = document.getElementById("queue-body");
    if (!body) return;
    if (!state.queue.length) {
      body.innerHTML = `<div style="padding:16px; opacity:0.6; font-size:13px;">Queue is empty.</div>`;
      return;
    }
    body.innerHTML = state.queue
      .map(
        (t, i) => `
        <div class="queue-item" data-q-idx="${i}" style="padding:8px 12px; cursor:pointer; border-radius:8px; background:${i === state.currentIndex ? "rgba(225,29,46,0.18)" : "transparent"};">
          <div style="font-size:13px; font-weight:600; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(t.title)}</div>
          <div style="font-size:11.5px; opacity:0.65;">${escapeHtml(artistNames(t))}</div>
        </div>
      `
      )
      .join("");
    body.querySelectorAll("[data-q-idx]").forEach((el) => {
      el.onclick = () => {
        state.currentIndex = Number(el.dataset.qIdx);
        playCurrentTrack(0, true);
      };
    });
  }

  function albumCardHtml(alb) {
    return `
      <div class="yt-album-card" data-yt-alb="${escapeHtml(alb.id)}" style="background:#141414; padding:10px; border-radius:10px; cursor:pointer;">
        <img src="${escapeHtml(alb.thumbnail)}" alt="" referrerpolicy="no-referrer" style="width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:8px; margin-bottom:8px; background:#1f1f23;" />
        <div style="font-weight:600; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(alb.title)}</div>
        <div style="font-size:11.5px; opacity:0.6; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(artistNames(alb) || alb.year || "Album")}</div>
      </div>
    `;
  }

  function paintHomeSongs(newSongs, albums = [], suggestedSongs = [], featuredPlaylists = []) {
    if (state.view !== "home") return;
    let html = `<div class="kz-anim-in" style="padding: 16px 20px;">`;

    if (albums.length) {
      html += `<h2 style="margin-bottom:12px;">New & Featured Albums</h2>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(155px, 1fr)); gap:14px; margin-bottom:24px;">
          ${albums.map((alb) => albumCardHtml(alb)).join("")}
        </div>`;
    }

    if (featuredPlaylists.length) {
      html += `<h2 style="margin-bottom:12px;">Featured Playlists</h2>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(155px, 1fr)); gap:14px; margin-bottom:24px;">
          ${featuredPlaylists
            .map(
              (pl) => `
            <div class="yt-playlist-card" data-yt-pl="${escapeHtml(pl.id)}" style="background:#141414; padding:10px; border-radius:10px; cursor:pointer;">
              <img src="${escapeHtml(pl.thumbnail)}" alt="" referrerpolicy="no-referrer" style="width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:8px; margin-bottom:8px; background:#1f1f23;" />
              <div style="font-weight:600; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(pl.title)}</div>
              <div style="font-size:11.5px; opacity:0.6; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(pl.author || "Playlist")}</div>
            </div>
          `
            )
            .join("")}
        </div>`;
    }

    html += `<h2 style="margin-bottom:12px;">New Songs</h2>
      <div id="home-new-list" style="margin-bottom:26px;">${newSongs
        .slice(0, 8)
        .map((s) => songRowHtml(s))
        .join("")}</div>`;

    if (state.recentSongs.length) {
      html += `<h2 style="margin-bottom:12px;">Recently Played</h2>
        <div id="home-recent-list" style="margin-bottom:26px;">${state.recentSongs
          .slice(0, 6)
          .map((s) => songRowHtml(s))
          .join("")}</div>`;
    }

    const finalSuggestions = suggestedSongs.length ? suggestedSongs : newSongs.slice(8);
    if (finalSuggestions.length) {
      html += `<h2 style="margin-bottom:12px;">Suggested For Your Taste</h2>
        <div id="home-suggested-list">${finalSuggestions
          .map((s) => songRowHtml(s))
          .join("")}</div>`;
    }

    html += `</div>`;
    viewRoot.innerHTML = html;

    bindSongListEvents(document.getElementById("home-new-list"), newSongs.slice(0, 8));
    if (state.recentSongs.length) {
      bindSongListEvents(document.getElementById("home-recent-list"), state.recentSongs.slice(0, 6));
    }
    if (finalSuggestions.length) {
      bindSongListEvents(document.getElementById("home-suggested-list"), finalSuggestions);
    }
    viewRoot.querySelectorAll("[data-yt-alb]").forEach((card) => {
      card.onclick = () => loadRemoteAlbum(card.dataset.ytAlb);
    });
    viewRoot.querySelectorAll("[data-yt-pl]").forEach((card) => {
      card.onclick = () => loadRemotePlaylist(card.dataset.ytPl);
    });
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
      const [allRes, albRes, plRes, sugRes] = await Promise.all([
        fetchWithServerMonitor(`${API_BASE}/api/search?q=new+hindi+songs+2026`),
        fetch(`${API_BASE}/api/search?q=new+bollywood+album+2026&type=album`).catch(() => null),
        fetch(`${API_BASE}/api/search?q=top+hindi+hits+playlist+2026&type=playlist`).catch(() => null),
        fetch(`${API_BASE}/api/search?q=${encodeURIComponent(tasteQuery)}&type=song`).catch(() => null)
      ]);
      const data = await allRes.json();
      const freshSongs = data.songs || [];
      let freshAlbums = data.albums || [];
      let freshPlaylists = data.playlists || [];
      let freshSuggested = [];

      if (!freshAlbums.length && albRes && albRes.ok) {
        const albData = await albRes.json();
        freshAlbums = albData.albums || albData.items || [];
      }
      if (!freshPlaylists.length && plRes && plRes.ok) {
        const plData = await plRes.json();
        freshPlaylists = plData.playlists || plData.items || [];
      }
      if (sugRes && sugRes.ok) {
        const sugData = await sugRes.json();
        freshSuggested = (sugData.songs || sugData.items || []).slice(0, 8);
      }

      if (freshSongs.length || freshAlbums.length || freshPlaylists.length) {
        localStorage.setItem(
          STORAGE_KEYS.homeCache,
          JSON.stringify({
            ts: Date.now(),
            songs: freshSongs,
            albums: freshAlbums,
            playlists: freshPlaylists,
            suggested: freshSuggested
          })
        );
        paintHomeSongs(freshSongs, freshAlbums, freshSuggested, freshPlaylists);
      }
    } catch {
      if (!cachedSongs.length) {
        viewRoot.innerHTML = `<div style="padding:24px;"><h2>Server is waking up...</h2><p style="opacity:0.7; margin-top:8px;">Please wait for the reboot countdown above to finish, or play from Liked Songs / Playlists.</p></div>`;
      }
    }
  }

  function renderSearchLanding() {
    state.view = "search";
    setSearchBarVisible(true);
    setTimeout(() => searchInput?.focus(), 60);

    if (searchInput?.value.trim()) {
      executeSearch(searchInput.value);
      return;
    }

    viewRoot.innerHTML = `
      <div class="kz-anim-in" style="padding: 24px 20px;">
        <h2 style="margin-bottom:8px;">Search Music</h2>
        <p style="opacity:0.65; font-size:13.5px; margin-bottom:18px;">Upar search bar mein gaana, artist, album ya YouTube playlist link likhein.</p>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          ${["Trending Hindi 2026", "Arijit Singh Hits", "Lo-fi Chill Beats", "Punjabi Top 50", "Atif Aslam"]
            .map(
              (chip) => `<button type="button" class="btn-secondary search-quick-chip" data-q="${chip}" style="border-radius:999px; font-size:12.5px;">${chip}</button>`
            )
            .join("")}
        </div>
      </div>
    `;
    viewRoot.querySelectorAll(".search-quick-chip").forEach((btn) => {
      btn.onclick = () => {
        if (searchInput) searchInput.value = btn.dataset.q;
        executeSearch(btn.dataset.q);
      };
    });
  }

  function paintSearchResults(q, songs, albums, playlists) {
    if (state.view !== "search") return;
    if (!songs.length && !albums.length && !playlists.length) {
      viewRoot.innerHTML = `<div style="padding:24px;"><h2>No results found for "${escapeHtml(q)}"</h2></div>`;
      return;
    }

    let html = `<div class="kz-anim-in" style="padding:16px 20px;">
      <h2 style="margin-bottom:12px;">Songs for "${escapeHtml(q)}"</h2>
      <div id="search-songs-list">${songs.map((s) => songRowHtml(s)).join("")}</div>`;

    if (albums.length) {
      html += `<h2 style="margin:24px 0 12px;">Albums</h2>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(155px, 1fr)); gap:14px;">
          ${albums.map((alb) => albumCardHtml(alb)).join("")}
        </div>`;
    }

    if (playlists.length) {
      html += `<h2 style="margin:24px 0 12px;">Playlists</h2>
        <div style="display:grid; grid-template-columns:repeat(auto-fill, minmax(155px, 1fr)); gap:14px;">
          ${playlists
            .map(
              (pl) => `
            <div class="yt-playlist-card" data-yt-pl="${escapeHtml(pl.id)}" style="background:#141414; padding:10px; border-radius:10px; cursor:pointer;">
              <img src="${escapeHtml(pl.thumbnail)}" alt="" referrerpolicy="no-referrer" style="width:100%; aspect-ratio:1/1; object-fit:cover; border-radius:8px; margin-bottom:8px;" />
              <div style="font-weight:600; font-size:13px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(pl.title)}</div>
              <div style="font-size:11.5px; opacity:0.6; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(pl.author || "Playlist")}</div>
            </div>
          `
            )
            .join("")}
        </div>`;
    }
    html += `</div>`;
    viewRoot.innerHTML = html;

    bindSongListEvents(document.getElementById("search-songs-list"), songs);
    viewRoot.querySelectorAll("[data-yt-alb]").forEach((card) => {
      card.onclick = () => loadRemoteAlbum(card.dataset.ytAlb);
    });
    viewRoot.querySelectorAll("[data-yt-pl]").forEach((card) => {
      card.onclick = () => loadRemotePlaylist(card.dataset.ytPl);
    });
  }

  async function executeSearch(query) {
    const q = query.trim();
    if (!q) return;
    state.view = "search";
    setSearchBarVisible(true);
    suggestionsBox?.classList.add("hidden");

    const plMatch = q.match(/[?&]list=([a-zA-Z0-9_-]+)/) || (q.startsWith("PL") && q.length > 10 ? [null, q] : null);
    if (plMatch && plMatch[1]) {
      return loadRemotePlaylist(plMatch[1]);
    }

    const cacheKey = STORAGE_KEYS.searchCachePrefix + q.toLowerCase();
    let hadCache = false;
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
      if (cached && (cached.songs?.length || cached.albums?.length || cached.playlists?.length)) {
        hadCache = true;
        paintSearchResults(q, cached.songs || [], cached.albums || [], cached.playlists || []);
      }
    } catch {}

    if (!hadCache) {
      viewRoot.innerHTML = `<div style="padding:20px;"><h2>Searching "${escapeHtml(q)}"...</h2></div>`;
    }

    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const songs = data.songs || [];
      const albums = data.albums || [];
      const playlists = data.playlists || [];
      localStorage.setItem(cacheKey, JSON.stringify({ ts: Date.now(), songs, albums, playlists }));
      paintSearchResults(q, songs, albums, playlists);
    } catch (err) {
      if (!hadCache) {
        viewRoot.innerHTML = `<div style="padding:24px;"><h2>Search waiting for server...</h2><p style="opacity:0.7;">${escapeHtml(err.message)}</p></div>`;
      }
    }
  }

  async function loadRemoteAlbum(id) {
    setSearchBarVisible(false);
    viewRoot.innerHTML = `<div style="padding:20px;"><h2>Loading album...</h2></div>`;
    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/album/${encodeURIComponent(id)}`);
      const data = await res.json();
      const tracks = data.tracks || [];
      viewRoot.innerHTML = `
        <div class="kz-anim-in" style="padding:16px 20px;">
          <div style="display:flex; align-items:center; gap:16px; margin-bottom:18px;">
            <img src="${escapeHtml(data.thumbnail)}" alt="" referrerpolicy="no-referrer" style="width:96px; height:96px; border-radius:12px; object-fit:cover; background:#1a1a1a;" />
            <div>
              <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.08em; color:#ff5c6c; font-weight:700;">Album</div>
              <h2 style="margin:4px 0;">${escapeHtml(data.title || "Album")}</h2>
              <p style="opacity:0.7; font-size:13px;">${escapeHtml(data.artist || "")} · ${tracks.length} tracks</p>
            </div>
          </div>
          <div id="remote-alb-tracks">${tracks.map((s) => songRowHtml(s)).join("")}</div>
        </div>
      `;
      bindSongListEvents(document.getElementById("remote-alb-tracks"), tracks);
    } catch {
      viewRoot.innerHTML = `<div style="padding:24px;"><h2>Failed to load album</h2></div>`;
    }
  }

  async function loadRemotePlaylist(id) {
    setSearchBarVisible(false);
    viewRoot.innerHTML = `<div style="padding:20px;"><h2>Loading playlist...</h2></div>`;
    try {
      const res = await fetchWithServerMonitor(`${API_BASE}/api/playlist/${encodeURIComponent(id)}`);
      const data = await res.json();
      const tracks = data.tracks || [];
      viewRoot.innerHTML = `
        <div class="kz-anim-in" style="padding:16px 20px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px;">
            <div>
              <h2 style="margin-bottom:4px;">${escapeHtml(data.title || "Playlist")}</h2>
              <p style="opacity:0.65; font-size:13px;">${tracks.length} tracks</p>
            </div>
            <button type="button" id="import-remote-pl-btn" class="btn-primary">Save to My Playlists</button>
          </div>
          <div id="remote-pl-tracks">${tracks.map((s) => songRowHtml(s)).join("")}</div>
        </div>
      `;
      document.getElementById("import-remote-pl-btn")?.addEventListener("click", () => {
        if (!tracks.length) return;
        const pl = {
          id: "pl_" + Date.now(),
          name: data.title || "Imported Playlist",
          sourcePlaylistId: id,
          tracks: [...tracks]
        };
        state.playlists.unshift(pl);
        saveState();
        showToast(`Saved "${pl.name}" (${tracks.length} songs)`);
      });
      bindSongListEvents(document.getElementById("remote-pl-tracks"), tracks);
    } catch {
      viewRoot.innerHTML = `<div style="padding:24px;"><h2>Failed to load playlist</h2></div>`;
    }
  }

  function renderLikedView() {
    state.view = "liked";
    setSearchBarVisible(false);
    viewRoot.innerHTML = `
      <div class="kz-anim-in" style="padding:16px 20px;">
        <h2 style="margin-bottom:14px;">Liked Songs (${state.likedSongs.length})</h2>
        <div id="liked-songs-list">
          ${
            state.likedSongs.length
              ? state.likedSongs.map((s) => songRowHtml(s)).join("")
              : `<p style="opacity:0.65;">No liked songs yet. Click the ♡ button on any song to save it here.</p>`
          }
        </div>
      </div>
    `;
    if (state.likedSongs.length) {
      bindSongListEvents(document.getElementById("liked-songs-list"), state.likedSongs);
    }
  }

  // --- Playlist View with 3-Line Menu + Delete Confirmation Modal ---
  function renderUserPlaylistView(playlistId) {
    state.view = "playlist";
    setSearchBarVisible(false);
    const pl = state.playlists.find((p) => p.id === playlistId);
    if (!pl) return renderHomeView();

    viewRoot.innerHTML = `
      <div class="kz-anim-in" style="padding:16px 20px;">
        <div style="display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:16px; position:relative;">
          <div>
            <h2 style="margin-bottom:3px;">${escapeHtml(pl.name)}</h2>
            <p style="font-size:12.5px; opacity:0.65;">${pl.tracks.length} songs</p>
          </div>

          <div style="position:relative;">
            <button
              type="button"
              id="pl-3line-menu-btn"
              class="btn-secondary"
              aria-label="Playlist options"
              title="Playlist Settings"
              style="padding:8px 11px; border-radius:10px; display:inline-flex; align-items:center; justify-content:center;"
            >
              <svg viewBox="0 0 24 24" style="width:18px; height:18px;" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              </svg>
            </button>

            <div
              id="pl-3line-dropdown"
              class="hidden kz-anim-in"
              style="position:absolute; right:0; top:42px; width:205px; background:#141417; border:1px solid rgba(255,255,255,0.12); border-radius:12px; padding:6px; box-shadow:0 14px 34px rgba(0,0,0,0.68); z-index:90;"
            >
              <button
                type="button"
                id="share-yt-pl-btn"
                style="width:100%; text-align:left; background:transparent; border:none; color:#fff; padding:9px 11px; border-radius:8px; font-size:13px; cursor:pointer; display:flex; align-items:center; gap:9px;"
              >
                <span>Share on YouTube</span>
              </button>

              <button
                type="button"
                id="open-yt-pl-btn"
                style="width:100%; text-align:left; background:transparent; border:none; color:#fff; padding:9px 11px; border-radius:8px; font-size:13px; cursor:pointer; display:flex; align-items:center; gap:9px;"
              >
                <span>Open in YouTube</span>
              </button>

              <div style="height:1px; background:rgba(255,255,255,0.08); margin:5px 0;"></div>

              <button
                type="button"
                id="delete-pl-btn"
                style="width:100%; text-align:left; background:rgba(225,29,46,0.12); border:none; color:#ff4d5e; font-weight:600; padding:9px 11px; border-radius:8px; font-size:13px; cursor:pointer; display:flex; align-items:center; gap:9px;"
              >
                <span>Delete Playlist</span>
              </button>
            </div>
          </div>
        </div>

        <div id="user-pl-tracks">
          ${
            pl.tracks.length
              ? pl.tracks.map((s) => songRowHtml(s)).join("")
              : `<p style="opacity:0.65;">This playlist is empty. Search for songs and click "+" to add them here.</p>`
          }
        </div>
      </div>

      <div id="pl-delete-confirm-modal" class="modal-backdrop hidden" role="dialog" aria-modal="true" style="z-index:9997;">
        <div class="modal-card kz-anim-in" style="max-width:360px;">
          <div class="modal-header">
            <h2 class="modal-title">Delete Playlist?</h2>
          </div>
          <p style="font-size:13.5px; opacity:0.8; margin:12px 0 18px 0; line-height:1.45;">
            Kya aap sach mein <strong>"${escapeHtml(pl.name)}"</strong> ko delete karna chahte hain? Ye wapas nahi aayegi.
          </p>
          <div style="display:flex; justify-content:flex-end; gap:8px;">
            <button type="button" id="pl-del-cancel-btn" class="btn-secondary">Cancel</button>
            <button type="button" id="pl-del-confirm-btn" class="btn-primary">Yes, Delete</button>
          </div>
        </div>
      </div>
    `;

    const menuBtn = document.getElementById("pl-3line-menu-btn");
    const dropdown = document.getElementById("pl-3line-dropdown");

    menuBtn.onclick = (e) => {
      e.stopPropagation();
      dropdown.classList.toggle("hidden");
    };

    document.addEventListener("click", (e) => {
      if (!e.target.closest("#pl-3line-dropdown") && !e.target.closest("#pl-3line-menu-btn")) {
        dropdown?.classList.add("hidden");
      }
    });

    document.getElementById("share-yt-pl-btn").onclick = async () => {
      dropdown.classList.add("hidden");
      const ytUrl = buildYouTubeShareUrl(pl);
      if (!ytUrl) return showToast("Playlist khali hai, pehle gaane add karein");

      if (navigator.share) {
        try {
          await navigator.share({
            title: `${pl.name} - KZCORD Playlist`,
            text: `Listen to my playlist "${pl.name}" on YouTube:`,
            url: ytUrl
          });
          return;
        } catch {}
      }

      await navigator.clipboard.writeText(ytUrl);
      showToast("YouTube Playlist link copied! Ab kahin bhi share karein.");
    };

    document.getElementById("open-yt-pl-btn").onclick = () => {
      dropdown.classList.add("hidden");
      const ytUrl = buildYouTubeShareUrl(pl);
      if (!ytUrl) return showToast("Playlist khali hai");
      window.open(ytUrl, "_blank", "noopener,noreferrer");
    };

    const delModal = document.getElementById("pl-delete-confirm-modal");
    document.getElementById("delete-pl-btn").onclick = () => {
      dropdown.classList.add("hidden");
      delModal.classList.remove("hidden");
    };

    document.getElementById("pl-del-cancel-btn").onclick = () => {
      delModal.classList.add("hidden");
    };

    document.getElementById("pl-del-confirm-btn").onclick = () => {
      delModal.classList.add("hidden");
      state.playlists = state.playlists.filter((p) => p.id !== pl.id);
      saveState();
      showToast(`Deleted "${pl.name}"`);
      renderHomeView();
    };

    if (pl.tracks.length) {
      bindSongListEvents(document.getElementById("user-pl-tracks"), pl.tracks);
    }
  }

  const searchForm = document.getElementById("topbar-search-form");
  if (searchForm) {
    searchForm.onsubmit = (e) => {
      e.preventDefault();
      executeSearch(searchInput?.value || "");
    };
  }

  let sugTimer = null;
  if (searchInput) {
    searchInput.oninput = () => {
      const q = searchInput.value.trim();
      searchClearBtn?.classList.toggle("hidden", !q);
      clearTimeout(sugTimer);
      if (!q) {
        suggestionsBox?.classList.add("hidden");
        return;
      }
      sugTimer = setTimeout(async () => {
        try {
          const res = await fetch(`${API_BASE}/api/suggest?q=${encodeURIComponent(q)}`);
          const data = await res.json();
          if (!data.suggestions?.length) return suggestionsBox?.classList.add("hidden");
          if (suggestionsBox) {
            suggestionsBox.innerHTML = data.suggestions
              .map((s) => `<div class="suggestion-item" style="padding:8px 12px; cursor:pointer;">${escapeHtml(s)}</div>`)
              .join("");
            suggestionsBox.classList.remove("hidden");
            suggestionsBox.querySelectorAll(".suggestion-item").forEach((el) => {
              el.onclick = () => {
                searchInput.value = el.textContent;
                executeSearch(el.textContent);
              };
            });
          }
        } catch {}
      }, 250);
    };
  }

  if (searchClearBtn) {
    searchClearBtn.onclick = () => {
      if (searchInput) searchInput.value = "";
      searchClearBtn.classList.add("hidden");
      suggestionsBox?.classList.add("hidden");
    };
  }

  document.querySelectorAll("[data-nav]").forEach((btn) => {
    btn.onclick = () => {
      const nav = btn.dataset.nav;
      document.querySelectorAll("[data-nav]").forEach((b) => b.classList.toggle("active", b.dataset.nav === nav));
      if (nav === "home") renderHomeView();
      else if (nav === "search") renderSearchLanding();
      else if (nav === "liked") renderLikedView();
      else if (nav === "library") {
        if (state.playlists.length) renderUserPlaylistView(state.playlists[0].id);
        else {
          const name = prompt("Enter new playlist name:");
          if (name) createPlaylist(name);
        }
      }
    };
  });

  document.getElementById("brand-home-btn")?.addEventListener("click", renderHomeView);

  const modal = document.getElementById("playlist-modal");
  const modalInput = document.getElementById("modal-input");
  document.getElementById("new-playlist-btn")?.addEventListener("click", () => {
    if (modalInput) modalInput.value = "";
    modal?.classList.remove("hidden");
    modalInput?.focus();
  });
  document.getElementById("modal-close-btn")?.addEventListener("click", () => modal?.classList.add("hidden"));
  document.getElementById("modal-cancel-btn")?.addEventListener("click", () => modal?.classList.add("hidden"));
  document.getElementById("modal-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    if (modalInput) createPlaylist(modalInput.value);
    modal?.classList.add("hidden");
  });

  function togglePlay() {
    hideMobileUnmuteBar();
    if (state.engine === "yt" && ytPlayer?.getPlayerState) {
      const st = ytPlayer.getPlayerState();
      if (st === window.YT.PlayerState.PLAYING) {
        userIntentPlaying = false;
        ytPlayer.pauseVideo();
        audio?.pause();
        syncPlayPauseIcons(false);
        broadcastCurrentPlayPause(false);
      } else {
        userIntentPlaying = true;
        audio?.play().catch(() => {});
        ytPlayer.playVideo();
        syncPlayPauseIcons(true);
        broadcastCurrentPlayPause(true);
      }
      return;
    }
    if (!audio?.src && state.queue[state.currentIndex]) {
      playCurrentTrack(0, true);
      return;
    }
    if (!audio?.src) return;
    if (audio.paused) {
      userIntentPlaying = true;
      audio
        .play()
        .then(() => {
          syncPlayPauseIcons(true);
          broadcastCurrentPlayPause(true);
        })
        .catch(() => {});
    } else {
      userIntentPlaying = false;
      audio.pause();
      syncPlayPauseIcons(false);
      broadcastCurrentPlayPause(false);
    }
  }

  function broadcastCurrentPlayPause(isPlaying) {
    if (isApplyingRemotePartySync || typeof window.kzSendPartyControl !== "function") return;
    const posMs = Math.floor((state.engine === "yt" ? ytPlayer?.getCurrentTime?.() || 0 : audio?.currentTime || 0) * 1000);
    window.kzSendPartyControl({
      action: isPlaying ? "play" : "pause",
      positionMs: posMs
    });
  }

  document.getElementById("player-play-btn")?.addEventListener("click", togglePlay);
  document.getElementById("mobile-mini-play")?.addEventListener("click", togglePlay);
  document.getElementById("mfp-play-btn")?.addEventListener("click", togglePlay);

  // --- Endless Taste-Based Recommendation Radio ---
  async function playRecommendedNextTrack(lastTrack) {
    if (state.prefetchedNextTracks.length) {
      const nextTrack = state.prefetchedNextTracks.shift();
      state.queue.push(nextTrack);
      state.currentIndex = state.queue.length - 1;
      showToast(`Radio: ${nextTrack.title}`);
      await playCurrentTrack(0, true);
      return;
    }

    const localPool = [...state.likedSongs, ...state.recentSongs].filter(
      (s) => s && s.id && s.id !== lastTrack?.id
    );
    if (localPool.length) {
      const randomLocal = localPool[Math.floor(Math.random() * localPool.length)];
      state.queue.push(randomLocal);
      state.currentIndex = state.queue.length - 1;
      showToast(`Up Next: ${randomLocal.title}`);
      await playCurrentTrack(0, true);
      prefetchRecommendedTracks(randomLocal);
      return;
    }

    if (!lastTrack) return;
    await prefetchRecommendedTracks(lastTrack);
    if (state.prefetchedNextTracks.length) {
      const nextTrack = state.prefetchedNextTracks.shift();
      state.queue.push(nextTrack);
      state.currentIndex = state.queue.length - 1;
      await playCurrentTrack(0, true);
    }
  }

  function playNext() {
    if (!state.queue.length) return;
    if (state.shuffle && state.queue.length > 1) {
      state.currentIndex = Math.floor(Math.random() * state.queue.length);
      playCurrentTrack(0, true);
      return;
    }
    if (state.currentIndex + 1 < state.queue.length) {
      state.currentIndex += 1;
      playCurrentTrack(0, true);
    } else if (state.repeat === "all") {
      state.currentIndex = 0;
      playCurrentTrack(0, true);
    } else {
      playRecommendedNextTrack(state.queue[state.currentIndex]);
    }
  }

  function playPrev() {
    if (!state.queue.length) return;
    state.currentIndex = (state.currentIndex - 1 + state.queue.length) % state.queue.length;
    playCurrentTrack(0, true);
  }

  function handleTrackEnded() {
    if (state.repeat === "one") {
      if (state.engine === "yt" && ytPlayer?.seekTo) {
        ytPlayer.seekTo(0, true);
        ytPlayer.playVideo();
      } else if (audio) {
        audio.currentTime = 0;
        audio.play();
      }
    } else {
      playNext();
    }
  }

  document.getElementById("player-next-btn")?.addEventListener("click", playNext);
  document.getElementById("mfp-next-btn")?.addEventListener("click", playNext);
  document.getElementById("player-prev-btn")?.addEventListener("click", playPrev);
  document.getElementById("mfp-prev-btn")?.addEventListener("click", playPrev);

  document.getElementById("player-shuffle-btn")?.addEventListener("click", (e) => {
    state.shuffle = !state.shuffle;
    e.currentTarget.style.color = state.shuffle ? "#e11d2e" : "inherit";
    const mShuf = document.getElementById("mfp-shuffle-btn");
    if (mShuf) mShuf.style.color = state.shuffle ? "#e11d2e" : "inherit";
  });

  document.getElementById("mfp-shuffle-btn")?.addEventListener("click", () => {
    document.getElementById("player-shuffle-btn")?.click();
  });

  document.getElementById("player-repeat-btn")?.addEventListener("click", (e) => {
    state.repeat = state.repeat === "off" ? "all" : state.repeat === "all" ? "one" : "off";
    const active = state.repeat !== "off";
    e.currentTarget.style.color = active ? "#e11d2e" : "inherit";
    const mRep = document.getElementById("mfp-repeat-btn");
    if (mRep) mRep.style.color = active ? "#e11d2e" : "inherit";
    document.getElementById("player-repeat-one")?.classList.toggle("hidden", state.repeat !== "one");
    document.getElementById("mfp-repeat-one")?.classList.toggle("hidden", state.repeat !== "one");
  });

  document.getElementById("mfp-repeat-btn")?.addEventListener("click", () => {
    document.getElementById("player-repeat-btn")?.click();
  });

  if (audio) {
    audio.ontimeupdate = () => {
      if (state.engine !== "html5") return;
      const cur = audio.currentTime || 0;
      const dur = audio.duration || 0;
      updateProgressUI(cur, dur);
      if (dur > 10 && dur - cur <= 15) {
        prefetchRecommendedTracks(state.queue[state.currentIndex]);
      }
      if (dur > 8 && dur - cur <= 1.2 && !trackTransitionLock) {
        trackTransitionLock = true;
        handleTrackEnded();
      }
    };
  }

  function handleSeekInput(pct) {
    let dur = 0;
    if (state.engine === "yt" && ytPlayer?.getDuration) {
      dur = ytPlayer.getDuration() || 0;
      if (dur) ytPlayer.seekTo((pct / 100) * dur, true);
    } else if (audio?.duration) {
      dur = audio.duration;
      audio.currentTime = (pct / 100) * dur;
    }
    if (!isApplyingRemotePartySync && dur > 0 && typeof window.kzSendPartyControl === "function") {
      window.kzSendPartyControl({
        action: "seek",
        positionMs: Math.floor((pct / 100) * dur * 1000)
      });
    }
  }

  document.getElementById("player-seek")?.addEventListener("input", (e) => handleSeekInput(Number(e.target.value)));
  document.getElementById("mfp-seek")?.addEventListener("input", (e) => handleSeekInput(Number(e.target.value)));

  const volSlider = document.getElementById("player-volume");
  if (volSlider) {
    volSlider.oninput = () => setMasterVolumeBoost(volSlider.value);
  }

  ["player-like-btn", "mobile-mini-like", "mfp-like-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.onclick = () => toggleLike(state.queue[state.currentIndex]);
  });

  const queuePanel = document.getElementById("queue-panel");
  document.getElementById("player-queue-btn")?.addEventListener("click", () => queuePanel?.classList.toggle("open"));
  document.getElementById("queue-close-btn")?.addEventListener("click", () => queuePanel?.classList.remove("open"));
  document.getElementById("queue-clear-btn")?.addEventListener("click", () => {
    state.queue = [];
    state.currentIndex = -1;
    renderQueue();
    showToast("Queue cleared");
  });

  // --- Mobile Audio Unlock & Party Sync Bridge ---
  function showMobileUnmuteBar() {
    let bar = document.getElementById("kz-mobile-unmute-bar");
    if (!bar) {
      bar = document.createElement("button");
      bar.id = "kz-mobile-unmute-bar";
      bar.type = "button";
      bar.textContent = "🔊 Tap here to start Party Audio";
      bar.style.cssText =
        "position:fixed;bottom:76px;left:50%;transform:translateX(-50%);z-index:9997;background:#e11d2e;color:#fff;border:none;border-radius:999px;padding:10px 20px;font-size:13.5px;font-weight:700;box-shadow:0 8px 24px rgba(0,0,0,0.65);cursor:pointer;";
      bar.onclick = () => {
        window.__kzUnlockMobileAudio();
        bar.remove();
        if (pendingPartySyncState) {
          window.__kzApplyPartySync(pendingPartySyncState);
        } else {
          togglePlay();
        }
      };
      document.body.appendChild(bar);
    }
  }

  function hideMobileUnmuteBar() {
    document.getElementById("kz-mobile-unmute-bar")?.remove();
  }

  window.__kzUnlockMobileAudio = function () {
    initWebAudioEq();
    try {
      if (audio) {
        audio.muted = false;
        setMasterVolumeBoost(state.volumeBoost);
        const p = audio.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            if (!state.queue.length) audio.pause();
          }).catch(() => {});
        }
      }
    } catch {}
    ensureYtPlayer().then((player) => {
      try {
        player.unMute();
        player.setVolume(Math.min(100, Math.round(state.volumeBoost * 100)));
      } catch {}
    });
  };

  window.__kzGetCurrentTrack = () => state.queue[state.currentIndex] || null;

  window.__kzApplyPartySync = async (partyData) => {
    pendingPartySyncState = partyData;
    isApplyingRemotePartySync = true;
    try {
      const incoming = partyData.track;
      const current = state.queue[state.currentIndex];

      if (Array.isArray(partyData.queue) && partyData.queue.length) {
        state.queue = partyData.queue;
      }

      if (!current || current.id !== incoming.id) {
        const idx = state.queue.findIndex((t) => t.id === incoming.id);
        if (idx >= 0) {
          state.currentIndex = idx;
        } else {
          state.queue = [incoming];
          state.currentIndex = 0;
        }
        await playCurrentTrack(partyData.positionSec || 0, Boolean(partyData.isPlaying));
      }

      if (partyData.isPlaying) {
        userIntentPlaying = true;
        if (state.engine === "yt" && ytPlayer?.playVideo) {
          ytPlayer.unMute?.();
          ytPlayer.playVideo();
          syncPlayPauseIcons(true);
          setTimeout(() => {
            const st = ytPlayer?.getPlayerState?.();
            if (st !== window.YT?.PlayerState?.PLAYING && st !== window.YT?.PlayerState?.BUFFERING) {
              showMobileUnmuteBar();
            } else {
              hideMobileUnmuteBar();
            }
          }, 900);
        } else if (audio) {
          audio.muted = false;
          audio
            .play()
            .then(() => {
              syncPlayPauseIcons(true);
              hideMobileUnmuteBar();
            })
            .catch(() => {
              showMobileUnmuteBar();
            });
        }
      } else {
        userIntentPlaying = false;
        if (state.engine === "yt" && ytPlayer?.pauseVideo) ytPlayer.pauseVideo();
        else audio?.pause();
        syncPlayPauseIcons(false);
        hideMobileUnmuteBar();
      }

      if (typeof partyData.positionSec === "number") {
        const curPos = state.engine === "yt" ? ytPlayer?.getCurrentTime?.() || 0 : audio?.currentTime || 0;
        if (Math.abs(curPos - partyData.positionSec) > 2.5) {
          if (state.engine === "yt" && ytPlayer?.seekTo) ytPlayer.seekTo(partyData.positionSec, true);
          else if (audio) audio.currentTime = partyData.positionSec;
        }
      }
    } finally {
      setTimeout(() => {
        isApplyingRemotePartySync = false;
      }, 300);
    }
  };

  // --- Keep Mobile Background Audio Playing When Minimized / Locked ---
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && userIntentPlaying) {
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      if (state.engine === "html5" && audio?.paused) {
        audio.play().catch(() => {});
      } else if (state.engine === "yt" && ytPlayer?.playVideo) {
        try {
          audio?.play().catch(() => {});
          ytPlayer.playVideo();
        } catch {}
      }
    }
  });

  // --- Restore Last Played Song on Revisit ---
  function restoreLastSessionOnLoad() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.lastSession) || "null");
      if (saved && saved.track) {
        state.queue = Array.isArray(saved.queue) && saved.queue.length ? saved.queue : [saved.track];
        state.currentIndex =
          typeof saved.currentIndex === "number" && saved.currentIndex >= 0 && saved.currentIndex < state.queue.length
            ? saved.currentIndex
            : 0;
        const resumeSec = Number(saved.positionSec) || 0;
        updateNowPlayingUI(state.queue[state.currentIndex]);
        renderQueue();
        updateProgressUI(resumeSec, state.queue[state.currentIndex].durationSeconds || 0);
        playCurrentTrack(resumeSec, true).catch(() => {});
      }
    } catch {}
  }

  // Keep Render backend awake every 10 minutes while site is open
  fetchWithServerMonitor(`${API_BASE}/api/health`).catch(() => {});
  setInterval(() => {
    fetch(`${API_BASE}/api/health`).catch(() => {});
  }, 10 * 60 * 1000);

  applyEqAndSpeed();
  ensureYtPlayer();
  renderSidebar();
  renderHomeView();
  restoreLastSessionOnLoad();
})();
