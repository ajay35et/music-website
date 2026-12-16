// --- BitChord / KZCORD Party Sync Bridge (With Mobile Autoplay Unlock) ---
let isApplyingRemotePartySync = false;
let pendingPartySyncState = null;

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
  try {
    // Unlock HTML5 audio element inside user gesture
    audio.muted = false;
    audio.volume = Number(document.getElementById("player-volume")?.value || 0.85);
    const p = audio.play();
    if (p && typeof p.then === "function") {
      p.then(() => {
        if (!state.queue.length) audio.pause();
      }).catch(() => {});
    }
  } catch {}
  ensureYtPlayer().then((player) => {
    try {
      player.unMute();
      player.setVolume(Math.round(Number(document.getElementById("player-volume")?.value || 0.85) * 100));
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

    if (!current || current.id !== incoming.id) {
      state.queue = [incoming];
      state.currentIndex = 0;
      await playCurrentTrack();
    }

    if (partyData.isPlaying) {
      if (state.engine === "yt" && ytPlayer?.playVideo) {
        ytPlayer.unMute?.();
        ytPlayer.playVideo();
        syncPlayPauseIcons(true);
        // Check after 900ms if mobile Chrome blocked YT iframe autoplay
        setTimeout(() => {
          const st = ytPlayer?.getPlayerState?.();
          if (st !== window.YT?.PlayerState?.PLAYING && st !== window.YT?.PlayerState?.BUFFERING) {
            showMobileUnmuteBar();
          } else {
            hideMobileUnmuteBar();
          }
        }, 900);
      } else {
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
      if (state.engine === "yt" && ytPlayer?.pauseVideo) ytPlayer.pauseVideo();
      else audio.pause();
      syncPlayPauseIcons(false);
      hideMobileUnmuteBar();
    }

    if (typeof partyData.positionSec === "number") {
      const curPos = state.engine === "yt" ? (ytPlayer?.getCurrentTime?.() || 0) : audio.currentTime;
      if (Math.abs(curPos - partyData.positionSec) > 2.5) {
        if (state.engine === "yt" && ytPlayer?.seekTo) ytPlayer.seekTo(partyData.positionSec, true);
        else audio.currentTime = partyData.positionSec;
      }
    }
  } finally {
    setTimeout(() => {
      isApplyingRemotePartySync = false;
    }, 300);
  }
};

const origPlayCurrentTrack = playCurrentTrack;
playCurrentTrack = async function (...args) {
  await origPlayCurrentTrack.apply(this, args);
  if (!isApplyingRemotePartySync && typeof window.kzSendPartyControl === "function") {
    const t = state.queue[state.currentIndex];
    if (t) {
      window.kzSendPartyControl({
        action: "playTrack",
        track: {
          ...t,
          videoId: t.id,
          artist: t.artists?.map((a) => a.name).join(", ") || "Unknown artist",
          thumbnailUrl: t.thumbnail || "",
          durationMs: (t.durationSeconds || 0) * 1000
        },
        isPlaying: true,
        positionMs: 0
      });
    }
  }
};

const origTogglePlay = togglePlay;
togglePlay = function (...args) {
  hideMobileUnmuteBar();
  origTogglePlay.apply(this, args);
  if (!isApplyingRemotePartySync && typeof window.kzSendPartyControl === "function") {
    setTimeout(() => {
      const isPlaying =
        state.engine === "yt"
          ? ytPlayer?.getPlayerState?.() === window.YT?.PlayerState?.PLAYING
          : !audio.paused;
      const posMs = Math.floor(
        (state.engine === "yt" ? ytPlayer?.getCurrentTime?.() || 0 : audio.currentTime || 0) * 1000
      );
      window.kzSendPartyControl({
        action: isPlaying ? "play" : "pause",
        positionMs: posMs
      });
    }, 120);
  }
};

const origHandleSeekInput = handleSeekInput;
handleSeekInput = function (pct) {
  origHandleSeekInput(pct);
  if (!isApplyingRemotePartySync && typeof window.kzSendPartyControl === "function") {
    const dur =
      state.engine === "yt" ? ytPlayer?.getDuration?.() || 0 : audio.duration || 0;
    if (dur > 0) {
      window.kzSendPartyControl({
        action: "seek",
        positionMs: Math.floor((pct / 100) * dur * 1000)
      });
    }
  }
};
