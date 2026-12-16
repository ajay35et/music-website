(() => {
  const PARTY_API_BASE = window.KZCORD_API_BASE || "https://music-website-3qz9.onrender.com";
  const PARTY_WS_BASE = PARTY_API_BASE.replace(/^http/i, "ws");

  const DEVICE_ID_KEY = "kzcord_party_device_id_v1";
  let deviceId = localStorage.getItem(DEVICE_ID_KEY);
  if (!deviceId) {
    deviceId = "kz_web_" + Math.random().toString(36).slice(2, 12);
    localStorage.setItem(DEVICE_ID_KEY, deviceId);
  }

  let currentCode = null;
  let memberToken = null;
  let myMemberId = null;
  let hostMemberId = null;
  let hostDisplayName = "Host";
  let currentMembers = [];
  let syncWithPartyEnabled = true;
  let ws = null;
  let clockOffsetMs = 0;
  let lastAppliedPlaybackSeq = 0;
  let lastAppliedQueueSeq = 0;
  let lastLocalActionAt = 0;
  let cachedQueue = [];
  let pingTimer = null;

  const modal = document.getElementById("party-modal");
  const setupView = document.getElementById("party-setup-view");
  const activeView = document.getElementById("party-active-view");
  const statusDot = document.getElementById("party-status-dot");
  const btnLabel = document.getElementById("party-btn-label");
  const syncToggle = document.getElementById("party-sync-toggle");

  function normalizeCode(raw) {
    return String(raw || "")
      .trim()
      .toUpperCase()
      .replace(/^KZ-?/, "")
      .replace(/\s+/g, "")
      .replace(/[^A-Z0-9]/g, "");
  }

  function getUserDisplayName() {
    const menuName = document.getElementById("fb-menu-name")?.textContent?.trim();
    if (menuName && menuName !== "User") return menuName;
    return "KZCORD User";
  }

  function resolveHostNameFromMembers(members, hostId) {
    if (!Array.isArray(members)) return;
    currentMembers = members;
    const hostObj = members.find((m) => m.id === hostId || m.isHost);
    if (hostObj) {
      hostDisplayName = (hostObj.displayName || hostObj.name || "Host").replace(/\s*\(Web\)$/i, "");
    }
  }

  function renderMembersList() {
    const listEl = document.getElementById("party-members-list");
    const countEl = document.getElementById("party-members-count");
    if (countEl) countEl.textContent = String(currentMembers.length || 1);
    if (!listEl) return;

    if (!currentMembers.length) {
      listEl.innerHTML = `<div style="opacity:0.7;">● ${hostDisplayName} (Host)</div>`;
      return;
    }

    listEl.innerHTML = currentMembers
      .map((m) => {
        const cleanName = String(m.displayName || m.name || "Listener").replace(/</g, "&lt;");
        const isHost = m.id === hostMemberId || m.isHost;
        const isMe = m.id === myMemberId;
        const dotColor = m.connected === false ? "#71717a" : "#22c55e";
        return `
          <div style="display:flex; align-items:center; justify-content:space-between; padding:4px 0;">
            <div style="display:flex; align-items:center; gap:8px;">
              <span style="width:7px; height:7px; border-radius:50%; background:${dotColor};"></span>
              <span>${cleanName}${isMe ? " (You)" : ""}</span>
            </div>
            <span style="font-size:11px; opacity:0.65;">${isHost ? "Host" : "Listener"}</span>
          </div>
        `;
      })
      .join("");
  }

  function updatePartyUI() {
    if (currentCode) {
      if (statusDot) {
        statusDot.style.background = syncWithPartyEnabled ? "#22c55e" : "#f59e0b";
        statusDot.classList.add("kz-live-dot");
      }
      if (btnLabel) {
        btnLabel.textContent = `${hostDisplayName}'s Party`;
      }
      if (setupView) {
        setupView.style.display = "none";
        setupView.classList.add("hidden");
      }
      if (activeView) {
        activeView.classList.remove("hidden");
        activeView.style.display = "flex";
      }
      const codeDisplay = document.getElementById("party-room-code-display");
      const roleBadge = document.getElementById("party-role-badge");
      if (codeDisplay) codeDisplay.textContent = currentCode;
      if (roleBadge) {
        const isHost = myMemberId && myMemberId === hostMemberId;
        roleBadge.textContent = isHost
          ? `Host: ${hostDisplayName} · You control the room`
          : syncWithPartyEnabled
            ? `Joined ${hostDisplayName}'s Party · Live Synced`
            : `In ${hostDisplayName}'s Party · Solo Listening`;
      }
      renderMembersList();
    } else {
      if (statusDot) {
        statusDot.style.background = "#71717a";
        statusDot.classList.remove("kz-live-dot");
      }
      if (btnLabel) btnLabel.textContent = "Party";
      if (activeView) {
        activeView.style.display = "none";
        activeView.classList.add("hidden");
      }
      if (setupView) {
        setupView.classList.remove("hidden");
        setupView.style.display = "flex";
      }
    }
  }

  function estimateServerNow() {
    return Date.now() + clockOffsetMs;
  }

  function computeExpectedPositionSec(pb) {
    if (!pb) return 0;
    const baseMs = Number(pb.positionMs) || 0;
    if (!pb.isPlaying) return Math.max(0, baseMs / 1000);
    const nowServer = estimateServerNow();
    const anchor = Number(pb.anchorServerMs) || nowServer;
    if (nowServer <= anchor) return Math.max(0, baseMs / 1000);
    return Math.max(0, (baseMs + (nowServer - anchor)) / 1000);
  }

  function normalizeIncomingTrack(rawTrack) {
    if (!rawTrack) return null;
    const videoId = rawTrack.id || rawTrack.videoId;
    if (!videoId) return null;
    return {
      id: videoId,
      title: rawTrack.title || "Track",
      artists: Array.isArray(rawTrack.artists)
        ? rawTrack.artists
        : [{ name: rawTrack.artist || "Unknown artist", id: "" }],
      album: rawTrack.album || null,
      thumbnail: rawTrack.thumbnail || rawTrack.thumbnailUrl || "",
      durationSeconds: rawTrack.durationSeconds || Math.floor((rawTrack.durationMs || 0) / 1000)
    };
  }

  function applyIncomingPlayback(pb, forceApply = false) {
    if (!pb || !syncWithPartyEnabled) return;
    if (!forceApply && (pb.seq || 0) <= lastAppliedPlaybackSeq) return;
    lastAppliedPlaybackSeq = pb.seq || 0;

    if (!forceApply && Date.now() - lastLocalActionAt < 1800) {
      return;
    }

    const rawTrack = pb.track || cachedQueue[pb.queueIndex || 0];
    const normalizedTrack = normalizeIncomingTrack(rawTrack);
    if (!normalizedTrack) return;

    const normalizedQueue = cachedQueue.map(normalizeIncomingTrack).filter(Boolean);
    const positionSec = computeExpectedPositionSec(pb);

    if (typeof window.__kzApplyPartySync === "function") {
      window.__kzApplyPartySync({
        track: normalizedTrack,
        queue: normalizedQueue.length ? normalizedQueue : [normalizedTrack],
        queueIndex: typeof pb.queueIndex === "number" ? pb.queueIndex : 0,
        isPlaying: Boolean(pb.isPlaying),
        positionSec
      });
    }
  }

  function connectWebSocket(code, token) {
    if (ws) {
      try { ws.close(); } catch {}
      ws = null;
    }

    ws = new WebSocket(`${PARTY_WS_BASE}/ws/parties/${encodeURIComponent(code)}`, ["bitchord.v1"]);

    ws.onopen = () => {
      ws.send(JSON.stringify({ type: "auth", token }));
      ws.send(JSON.stringify({ type: "ping", clientMs: Date.now() }));
      clearInterval(pingTimer);
      pingTimer = setInterval(() => {
        if (ws && ws.readyState === 1) {
          ws.send(JSON.stringify({ type: "ping", clientMs: Date.now() }));
        }
      }, 8000);
    };

    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }

      if (msg.type === "pong" && typeof msg.clientMs === "number" && typeof msg.serverMs === "number") {
        const rtt = Date.now() - msg.clientMs;
        clockOffsetMs = msg.serverMs - (msg.clientMs + rtt / 2);
        return;
      }

      if (msg.type === "welcome" && msg.party) {
        hostMemberId = msg.party.hostId;
        resolveHostNameFromMembers(msg.party.members, hostMemberId);
        if (Array.isArray(msg.party.queue)) {
          cachedQueue = msg.party.queue;
          lastAppliedQueueSeq = msg.party.queueSeq || 0;
        }
        if (msg.party.playback && myMemberId !== hostMemberId) {
          applyIncomingPlayback(msg.party.playback, true);
        } else if (msg.party.playback) {
          lastAppliedPlaybackSeq = msg.party.playback.seq || 0;
        }
        updatePartyUI();
        return;
      }

      if (msg.type === "members") {
        hostMemberId = msg.hostId || hostMemberId;
        resolveHostNameFromMembers(msg.members, hostMemberId);
        updatePartyUI();
        return;
      }

      if (msg.type === "queue") {
        if ((msg.queueSeq || 0) >= lastAppliedQueueSeq) {
          lastAppliedQueueSeq = msg.queueSeq || 0;
          cachedQueue = Array.isArray(msg.queue) ? msg.queue : [];
        }
        return;
      }

      if (msg.type === "state" && msg.playback) {
        if (msg.hostId) hostMemberId = msg.hostId;
        if (msg.actorId && myMemberId && msg.actorId === myMemberId) {
          lastAppliedPlaybackSeq = Math.max(lastAppliedPlaybackSeq, msg.playback.seq || 0);
          return;
        }
        if ((msg.playback.queueSeq || 0) > lastAppliedQueueSeq && ws?.readyState === 1) {
          ws.send(JSON.stringify({ type: "syncQueue" }));
        }
        applyIncomingPlayback(msg.playback, false);
      }
    };

    ws.onclose = () => {
      clearInterval(pingTimer);
    };
  }

  window.kzSendPartyControl = function (payload) {
    if (!syncWithPartyEnabled) return;
    lastLocalActionAt = Date.now();
    if (!ws || ws.readyState !== 1 || !currentCode) return;
    ws.send(JSON.stringify(payload));
  };

  async function createParty() {
    if (typeof window.__kzUnlockMobileAudio === "function") {
      window.__kzUnlockMobileAudio();
    }
    const createBtn = document.getElementById("party-create-btn");
    if (createBtn) {
      createBtn.disabled = true;
      createBtn.textContent = "Creating Party...";
    }

    try {
      const myName = getUserDisplayName();
      const initialTrack = window.__kzGetCurrentTrack ? window.__kzGetCurrentTrack() : null;
      const queue = initialTrack
        ? [
            {
              ...initialTrack,
              videoId: initialTrack.id,
              artist: initialTrack.artists?.map((a) => a.name).join(", ") || "Unknown artist",
              thumbnailUrl: initialTrack.thumbnail || "",
              durationMs: (initialTrack.durationSeconds || 0) * 1000
            }
          ]
        : [];

      const res = await fetch(`${PARTY_API_BASE}/api/parties`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId,
          name: myName,
          displayName: myName,
          queue,
          queueIndex: 0
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create party");

      currentCode = data.code;
      memberToken = data.token;
      myMemberId = data.memberId || data.you?.id;
      hostMemberId = data.party?.hostId || myMemberId;
      hostDisplayName = myName;
      currentMembers = data.party?.members || [];
      syncWithPartyEnabled = true;
      if (syncToggle) syncToggle.checked = true;
      lastAppliedPlaybackSeq = 0;

      connectWebSocket(currentCode, memberToken);
      updatePartyUI();
    } catch (err) {
      alert(`Party create error: ${err.message}`);
    } finally {
      if (createBtn) {
        createBtn.disabled = false;
        createBtn.textContent = "+ Create New Party";
      }
    }
  }

  async function joinParty(rawCode) {
    if (typeof window.__kzUnlockMobileAudio === "function") {
      window.__kzUnlockMobileAudio();
    }

    const code = normalizeCode(rawCode);
    if (!code) return;

    try {
      const myName = getUserDisplayName();
      const res = await fetch(`${PARTY_API_BASE}/api/parties/${encodeURIComponent(code)}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deviceId,
          name: myName,
          displayName: myName
        })
      });

      const data = await res.json();
      if (!res.ok) {
        alert(`Room "${code}" nahi mila (${data.error || "Invalid code"}).`);
        return;
      }

      currentCode = data.code;
      memberToken = data.token;
      myMemberId = data.memberId || data.you?.id;
      hostMemberId = data.party?.hostId || "";
      resolveHostNameFromMembers(data.party?.members, hostMemberId);
      syncWithPartyEnabled = true;
      if (syncToggle) syncToggle.checked = true;
      lastAppliedPlaybackSeq = 0;

      connectWebSocket(currentCode, memberToken);
      updatePartyUI();
      modal?.classList.add("hidden");
    } catch (err) {
      alert(`Party join error: ${err.message}`);
    }
  }

  async function leaveParty() {
    if (currentCode && memberToken) {
      fetch(`${PARTY_API_BASE}/api/parties/${encodeURIComponent(currentCode)}/leave`, {
        method: "POST",
        headers: { Authorization: `Bearer ${memberToken}` }
      }).catch(() => {});
    }
    if (ws) {
      try { ws.close(); } catch {}
      ws = null;
    }
    clearInterval(pingTimer);
    currentCode = null;
    memberToken = null;
    myMemberId = null;
    hostMemberId = null;
    hostDisplayName = "Host";
    currentMembers = [];
    lastAppliedPlaybackSeq = 0;
    updatePartyUI();
  }

  syncToggle?.addEventListener("change", () => {
    syncWithPartyEnabled = syncToggle.checked;
    updatePartyUI();
    if (syncWithPartyEnabled && ws && ws.readyState === 1) {
      lastAppliedPlaybackSeq = 0;
      ws.send(JSON.stringify({ type: "syncQueue" }));
      ws.send(JSON.stringify({ type: "ping", clientMs: Date.now() }));
    }
  });

  document.getElementById("party-open-btn")?.addEventListener("click", () => {
    updatePartyUI();
    modal?.classList.remove("hidden");
  });

  document.getElementById("party-close-btn")?.addEventListener("click", () => {
    modal?.classList.add("hidden");
  });

  document.getElementById("party-create-btn")?.addEventListener("click", createParty);

  document.getElementById("party-join-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = document.getElementById("party-code-input")?.value || "";
    joinParty(val);
  });

  document.getElementById("party-copy-link-btn")?.addEventListener("click", async () => {
    if (!currentCode) return;
    const url = `${window.location.origin}/?party=${encodeURIComponent(currentCode)}`;
    await navigator.clipboard.writeText(url);
    const btn = document.getElementById("party-copy-link-btn");
    if (btn) btn.textContent = `Copied Code: ${currentCode}`;
    setTimeout(() => {
      if (btn) btn.textContent = "Copy Invite Link (For Mobile / Friends)";
    }, 2000);
  });

  document.getElementById("party-leave-btn")?.addEventListener("click", leaveParty);

  const urlPartyCode = new URLSearchParams(window.location.search).get("party");
  if (urlPartyCode) {
    joinParty(urlPartyCode);
  }
})();
