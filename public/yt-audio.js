// Drop-in replacement for the <audio> element, built on the YouTube IFrame Player API.
// Playback happens in the viewer's own browser, so it works from any host (no server-side stream proxy).
(function () {
  const listeners = {};
  let player = null, ready = false, queued = [], vid = '', loaded = false, playing = false, tick = null;
  const emit = (t) => (listeners[t] || []).slice().forEach((f) => { try { f({ type: t }); } catch (e) { console.error(e); } });
  const whenReady = (fn) => (ready ? fn() : queued.push(fn));
  const safe = (fn, d) => { try { const v = fn(); return v == null || Number.isNaN(v) ? d : v; } catch { return d; } };

  const holder = document.createElement('div');
  holder.style.cssText = 'position:fixed;right:0;bottom:0;width:200px;height:200px;opacity:0.01;pointer-events:none;z-index:-1;';
  holder.innerHTML = '<div id="yt-audio-frame"></div>';
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(holder));

  window.onYouTubeIframeAPIReady = () => {
    player = new YT.Player('yt-audio-frame', {
      width: 200, height: 200,
      playerVars: { playsinline: 1, controls: 0, disablekb: 1, fs: 0, rel: 0, origin: location.origin },
      events: {
        onReady: () => { ready = true; queued.splice(0).forEach((f) => f()); },
        onStateChange: (e) => {
          clearInterval(tick);
          if (e.data === 1) {
            playing = true; shim.paused = false; emit('play'); emit('playing');
            tick = setInterval(() => emit('timeupdate'), 250);
          } else if (e.data === 2) { playing = false; shim.paused = true; emit('pause'); }
          else if (e.data === 0) { playing = false; shim.paused = true; emit('ended'); }
        },
        onError: () => { playing = false; shim.paused = true; emit('error'); }
      }
    });
  };
  const s = document.createElement('script');
  s.src = 'https://www.youtube.com/iframe_api';
  document.head.appendChild(s);

  const shim = {
    paused: true,
    playbackRate: 1,
    _vol: 1,
    _muted: false,
    _src: '',
    addEventListener(t, f) { (listeners[t] = listeners[t] || []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter((x) => x !== f); },
    dispatchEvent(e) { emit(e.type); return true; },
    load() {},
    play() {
      whenReady(() => {
        if (!vid) return;
        if (!loaded) { loaded = true; player.loadVideoById(vid); } else player.playVideo();
        player.setVolume(Math.round(shim._vol * 100));
        shim._muted ? player.mute() : player.unMute();
      });
      return Promise.resolve();
    },
    pause() { whenReady(() => player.pauseVideo()); }
  };

  Object.defineProperties(shim, {
    src: {
      get() { return shim._src; },
      set(v) {
        shim._src = v || '';
        const m = /\/api\/stream\/([^/?#]+)/.exec(shim._src);
        vid = m ? decodeURIComponent(m[1]) : '';
        loaded = false; playing = false; shim.paused = true;
        whenReady(() => { try { player.stopVideo(); } catch {} });
      }
    },
    currentTime: {
      get() { return ready ? safe(() => player.getCurrentTime(), 0) : 0; },
      set(t) { whenReady(() => player.seekTo(Number(t) || 0, true)); }
    },
    duration: { get() { return ready ? safe(() => player.getDuration(), 0) : 0; } },
    readyState: { get() { return playing ? 4 : 0; } },
    volume: {
      get() { return shim._vol; },
      set(v) { shim._vol = Math.min(1, Math.max(0, Number(v) || 0)); whenReady(() => player.setVolume(Math.round(shim._vol * 100))); }
    },
    muted: {
      get() { return shim._muted; },
      set(v) { shim._muted = !!v; whenReady(() => (shim._muted ? player.mute() : player.unMute())); }
    }
  });
  const rateDesc = Object.getOwnPropertyDescriptor(shim, 'playbackRate');
  void rateDesc;

  window.KZ_AUDIO = shim;
})();
