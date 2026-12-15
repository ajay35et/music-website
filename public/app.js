// --- BitChord Party Sync Bridge ---
let isApplyingRemotePartySync = false;

window.__kzGetCurrentTrack = () => state.queue[state.currentIndex] || null;

window.__kzApplyPartySync = async (partyData) => {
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
      if (state.engine === "yt" && ytPlayer?.playVideo) ytPlayer.playVideo();
      else if (audio.paused) audio.play().catch(() => {});
      syncPlayPauseIcons(true);
    } else {
      if (state.engine === "yt" && ytPlayer?.pauseVideo) ytPlayer.pauseVideo();
      else audio.pause();
      syncPlayPauseIcons(false);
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

// Emit Web user controls to BitChord Party Server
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
