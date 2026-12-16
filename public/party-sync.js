(() => {
  const API_BASE = window.KZCORD_API_BASE || "https://music-website-3qz9.onrender.com";
  const WS_BASE = API_BASE.replace(/^http/i, "ws");

  const VIP_SPECIAL_NAMES = new Set(["AJAY", "KZAJAY", "BHUPENDRA", "DIPU", "BONA"]);

  const partyState = {
    ws: null,
    roomId: null,
    hostId: null,
    myClientId: null,
    myCanControl: true,
    members: [],
    lastPlayback: null,
    reconnectTimer: null,
    manualLeave: false
  };

  let topbarPillHideTimer = null;

  function isVipListenerName(rawName) {
    const clean = String(rawName || "").trim().toUpperCase();
    if (!clean) return false;
    if (VIP_SPECIAL_NAMES.has(clean)) return true;
    const firstWord = clean.split(/\s+/)[0];
    return VIP_SPECIAL_NAMES.has(firstWord);
  }

  function escapePartyHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getCurrentUserIdentity() {
    const name =
      document.getElementById("fb-menu-name")?.textContent?.trim() ||
      localStorage.getItem("kzcord_user_name") ||
      "Listener";
    const imgEl = document.getElementById("fb-avatar-img");
    const photoURL =
      imgEl && !imgEl.classList.contains("hidden") && imgEl.src
        ? imgEl.src
        : localStorage.getItem("kzcord_user_photo") || "";
    return { name, photoURL };
  }

  function showPartyToast(msg) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = "toast kz-anim-in";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  // --- Dynamic Browser Tab Title ("KZCORD" vs "KZCORD - Owner Listening") ---
  function updateBrowserTabTitle(membersList = []) {
    const inParty = Boolean(partyState.roomId);
    if (!inParty || !Array.isArray(membersList) || !membersList.length) {
      document.title = "KZCORD";
      return;
    }

    const hasVipOwner = membersList.some((m) => {
      const memberName = typeof m === "string" ? m : m?.name || m?.displayName || "";
      return isVipListenerName(memberName);
    });

    document.title = hasVipOwner ? "KZCORD - Owner Listening" : "KZCORD";
  }

  // --- Topbar Animated Party Pill (Shows only when Party has > 2 users) ---
  function syncTopbarPartyPill(membersCount) {
    const pillBtn = document.getElementById("topbar-party-pill-btn");
    const pillCount = document.getElementById("topbar-party-pill-count");
    if (!pillBtn) return;

    const inParty = Boolean(partyState.roomId);
    const shouldShow = inParty && Number(membersCount) > 2;

    if (shouldShow) {
      clearTimeout(topbarPillHideTimer);
      if (pillCount) pillCount.textContent = String(membersCount);
      pillBtn.classList.remove("is-hiding");
      if (!pillBtn.classList.contains("is-visible")) {
        pillBtn.classList.add("is-visible");
      }
    } else if (pillBtn.classList.contains("is-visible")) {
      pillBtn.classList.remove("is-visible");
      pillBtn.classList.add("is-hiding");
      clearTimeout(topbarPillHideTimer);
      topbarPillHideTimer = setTimeout(() => {
        pillBtn.classList.remove("is-hiding");
      }, 260);
    }
  }

  // --- Update Profile Menu Dot/Label & Modal Views ---
  function updatePartyUIState() {
    const inParty = Boolean(partyState.roomId);
    const setupView = document.getElementById("party-setup-view");
    const activeView = document.getElementById("party-active-view");
    const codeDisplay = document.getElementById("party-room-code-display");
    const roleBadge = document.getElementById("party-role-badge");
    const statusDot = document.getElementById("party-status-dot");
    const btnLabel = document.getElementById("party-btn-label");

    if (setupView) {
      setupView.classList.toggle("hidden", inParty);
      setupView.style.display = inParty ? "none" : "flex";
    }
    if (activeView) {
      activeView.classList.toggle("hidden", !inParty);
      activeView.style.display = inParty ? "flex" : "none";
    }
    if (codeDisplay) {
      codeDisplay.textContent = partyState.roomId || "------";
    }

    const amIHost = Boolean(partyState.hostId) && partyState.hostId === partyState.myClientId;
    if (roleBadge) {
      roleBadge.textContent = amIHost
        ? "You are the Party Leader (Click a name to manage)"
        : partyState.myCanControl
        ? "Connected · Playback Synced"
        : "Connected · Listen-Only Mode";
      roleBadge.style.color = amIHost ? "#facc15" : partyState.myCanControl ? "#22c55e" : "#f59e0b";
    }

    if (statusDot) {
      statusDot.style.background = inParty ? "#22c55e" : "#71717a";
      statusDot.classList.toggle("kz-live-dot", inParty);
    }
    if (btnLabel) {
      btnLabel.textContent = inParty ? `Party (${partyState.roomId})` : "Listen Party";
    }
  }

  // --- Host Action Modal: Remove Control / Kick from Party / Cancel ---
  function openHostMemberActionMenu(member) {
    document.getElementById("kz-host-member-modal")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "kz-host-member-modal";
    overlay.className = "modal-backdrop kz-anim-in";
    overlay.style.cssText = "z-index: 9999;";

    const hasControl = member.canControl !== false;
    const toggleBtnLabel = hasControl ? "Remove Control" : "Allow Control";
    const toggleBtnColor = hasControl ? "#f59e0b" : "#22c55e";

    overlay.innerHTML = `
      <div class="modal-card" style="max-width: 340px; text-align: center;">
        <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #facc15; font-weight: 700; margin-bottom: 4px;">
          Party Leader Action
        </div>
        <h3 style="font-size: 17px; font-weight: 700; margin-bottom: 4px;">${escapePartyHtml(member.name)}</h3>
        <p style="font-size: 12.5px; opacity: 0.68; margin-bottom: 16px;">
          ${hasControl ? "Ye member abhi gaana change ya pause kar sakta hai." : "Is member ka playback control abhi band hai."}
        </p>

        <div style="display: flex; flex-direction: column; gap: 8px;">
          <button
            type="button"
            id="kz-host-toggle-ctrl-btn"
            class="btn-secondary btn-full"
            style="color: ${toggleBtnColor}; border-color: rgba(255,255,255,0.14); justify-content: center;"
          >
            ${toggleBtnLabel}
          </button>

          <button
            type="button"
            id="kz-host-kick-btn"
            class="btn-primary btn-full"
            style="background: #dc2626; justify-content: center;"
          >
            Kick from Party
          </button>

          <button
            type="button"
            id="kz-host-cancel-btn"
            class="btn-ghost-sm btn-full"
            style="justify-content: center; padding: 9px;"
          >
            Cancel
          </button>
        </div>
      </div>
    `;

    document.body.appendChild(overlay);

    document.getElementById("kz-host-cancel-btn").onclick = () => overlay.remove();
    overlay.onclick = (e) => {
      if (e.target === overlay) overlay.remove();
    };

    document.getElementById("kz-host-toggle-ctrl-btn").onclick = () => {
      if (partyState.ws && partyState.ws.readyState === WebSocket.OPEN) {
        partyState.ws.send(
          JSON.stringify({
            type: "set_member_control",
            roomId: partyState.roomId,
            targetId: member.id,
            canControl: !hasControl
          })
        );
      }
      overlay.remove();
    };

    document.getElementById("kz-host-kick-btn").onclick = () => {
      if (partyState.ws && partyState.ws.readyState === WebSocket.OPEN) {
        partyState.ws.send(
          JSON.stringify({
            type: "kick_member",
            roomId: partyState.roomId,
            targetId: member.id
          })
        );
      }
      overlay.remove();
    };
  }

  // --- Render Party Members (VIP Red + Crown + Moving Light, Host Golden, Normal Others) ---
  function renderPartyMembers(membersInput) {
    const listEl = document.getElementById("party-members-list");
    const countEl = document.getElementById("party-members-count");
    if (!listEl) return;

    const selfUser = getCurrentUserIdentity();
    const hostId = partyState.hostId || "";
    const myId = partyState.myClientId || "";
    const amIHost = Boolean(hostId) && hostId === myId;

    const rawMembers =
      Array.isArray(membersInput) && membersInput.length
        ? membersInput
        : [
            {
              id: myId,
              name: selfUser.name,
              photoURL: selfUser.photoURL,
              isHost: amIHost,
              canControl: partyState.myCanControl,
              isSelf: true
            }
          ];

    partyState.members = rawMembers;
    if (countEl) countEl.textContent = String(rawMembers.length);

    listEl.innerHTML = rawMembers
      .map((m, idx) => {
        const name = typeof m === "string" ? m : m.name || m.displayName || "Listener";
        const photoURL = typeof m === "object" ? m.photoURL || m.avatar || m.picture || "" : "";
        const isHost = typeof m === "object" && (Boolean(m.isHost) || (hostId && m.id === hostId));
        const isSelf =
          (typeof m === "object" && (Boolean(m.isSelf) || (myId && m.id === myId))) || name === selfUser.name;
        const canControl = typeof m === "object" ? m.canControl !== false : true;
        const isVip = isVipListenerName(name);

        // Priority: VIP -> Glowing Red | Party Host -> Golden | Remaining -> Normal
        const nameColor = isVip ? "#ff3b4e" : isHost ? "#facc15" : "#f4f4f5";
        const cardClass = isVip ? "kz-vip-member-card" : "";
        const cardBg = isVip
          ? ""
          : isHost
          ? "background: rgba(250, 204, 21, 0.11); border: 1px solid rgba(250, 204, 21, 0.3);"
          : "background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.07);";

        const initial = name.charAt(0).toUpperCase() || "U";
        const avatarRingClass = isVip ? "kz-vip-avatar-ring" : "";
        const avatarBorder = isVip
          ? ""
          : isHost
          ? "border: 1.5px solid #facc15;"
          : "border: 1.5px solid rgba(255,255,255,0.18);";

        const avatarHtml = photoURL
          ? `<img src="${escapePartyHtml(photoURL)}" alt="" referrerpolicy="no-referrer" style="width:100%; height:100%; object-fit:cover; border-radius:50%;" />`
          : `<span style="font-size:12px; font-weight:700; color:#fff;">${initial}</span>`;

        const clickableAttr =
          amIHost && !isSelf ? `data-member-idx="${idx}" title="Click to Kick or Remove Control"` : "";
        const cursorStyle = amIHost && !isSelf ? "cursor: pointer;" : "cursor: default;";

        return `
          <div class="kz-party-member-row ${cardClass}" ${clickableAttr} style="display:flex; align-items:center; justify-content:space-between; padding:7px 10px; border-radius:10px; margin-bottom:3px; ${cursorStyle} ${cardBg}">
            <div style="display:flex; align-items:center; gap:10px; min-width:0; position:relative; z-index:2;">
              <div class="${avatarRingClass}" style="position:relative; width:30px; height:30px; border-radius:50%; background:#27272a; display:flex; align-items:center; justify-content:center; flex-shrink:0; ${avatarBorder}">
                ${isVip ? `<span class="kz-vip-crown" aria-hidden="true">👑</span>` : ""}
                ${avatarHtml}
              </div>
              <div style="min-width:0;">
                <div style="font-weight:700; font-size:13.5px; color:${nameColor}; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; ${isVip ? "text-shadow: 0 0 10px rgba(255, 59, 78, 0.55);" : ""}">
                  ${escapePartyHtml(name)}${isSelf ? " (You)" : ""}
                </div>
                ${!canControl ? `<div style="font-size:10.5px; color:#f59e0b;">Control Disabled</div>` : ""}
              </div>
            </div>

            <div style="display:flex; align-items:center; gap:5px; position:relative; z-index:2; flex-shrink:0;">
              ${isVip ? `<span style="font-size:10px; background:rgba(239,68,68,0.25); color:#ff6b7a; border:1px solid rgba(248,113,113,0.4); padding:2px 6px; border-radius:999px; font-weight:800;">VIP</span>` : ""}
              ${isHost ? `<span style="font-size:10px; background:rgba(250,204,21,0.2); color:#facc15; border:1px solid rgba(250,204,21,0.38); padding:2px 6px; border-radius:999px; font-weight:800;">HOST</span>` : ""}
              ${amIHost && !isSelf ? `<span style="font-size:13px; opacity:0.65; padding-left:2px;">⋮</span>` : ""}
            </div>
          </div>
        `;
      })
      .join("");

    if (amIHost) {
      listEl.querySelectorAll("[data-member-idx]").forEach((row) => {
        row.onclick = () => {
          const target = rawMembers[Number(row.dataset.memberIdx)];
          if (target) openHostMemberActionMenu(target);
        };
      });
    }

    updateBrowserTabTitle(rawMembers);
    syncTopbarPartyPill(rawMembers.length);
  }

   // --- Connect / Create / Join Party via WebSocket (With Render Wake-Up & Auto-Retry) ---
  let connectAttempt = 0;

  function setPartyButtonsBusy(busy, labelText = "") {
    const createBtn = document.getElementById("party-create-btn");
    const joinBtn = document.querySelector("#party-join-form button[type='submit']");
    if (createBtn) {
      createBtn.disabled = busy;
      createBtn.textContent = busy ? labelText || "Waking server & creating..." : "+ Create New Party";
    }
    if (joinBtn) {
      joinBtn.disabled = busy;
      joinBtn.textContent = busy ? "Joining..." : "Join";
    }
  }

  async function wakeBackendBeforeSocket() {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 6000);
      await fetch(`${API_BASE}/api/health`, { signal: controller.signal });
      clearTimeout(t);
    } catch {}
  }

  async function connectPartySocket(mode, requestedRoomCode = "", isRetry = false) {
    if (!isRetry) connectAttempt = 0;
    connectAttempt += 1;

    if (partyState.ws) {
      try {
        partyState.ws.onclose = null;
        partyState.ws.close();
      } catch {}
      partyState.ws = null;
    }

    partyState.manualLeave = false;
    setPartyButtonsBusy(
      true,
      connectAttempt > 1 ? `Server waking up (Retry ${connectAttempt}/3)...` : "Connecting to Party server..."
    );

    // Wake Render backend first if cold-starting
    await wakeBackendBeforeSocket();

    const { name, photoURL } = getCurrentUserIdentity();
    let opened = false;
    let ws;

    try {
      ws = new WebSocket(`${WS_BASE}/ws/party`);
    } catch {
      setPartyButtonsBusy(false);
      showPartyToast("Could not open Party WebSocket connection.");
      return;
    }

    partyState.ws = ws;
    window.kzPartyWs = ws;

    const connectTimeout = setTimeout(() => {
      if (!opened) {
        try {
          ws.close();
        } catch {}
      }
    }, 12000);

    ws.onopen = () => {
      opened = true;
      clearTimeout(connectTimeout);
      setPartyButtonsBusy(false);

      if (mode === "create") {
        ws.send(JSON.stringify({ type: "create", name, photoURL }));
      } else {
        ws.send(
          JSON.stringify({
            type: "join",
            roomId: requestedRoomCode.trim().toUpperCase(),
            name,
            photoURL
          })
        );
      }
    };

    ws.onmessage = (event) => {
      let msg = null;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;

      if (msg.clientId) {
        partyState.myClientId = msg.clientId;
      }

      if (msg.type === "party_state" || msg.type === "joined" || msg.type === "created") {
        setPartyButtonsBusy(false);
        partyState.roomId = msg.roomId || partyState.roomId;
        partyState.hostId = msg.hostId || partyState.hostId;
        if (typeof msg.canControl === "boolean") {
          partyState.myCanControl = msg.canControl;
        } else if (Array.isArray(msg.members) && partyState.myClientId) {
          const me = msg.members.find((m) => m.id === partyState.myClientId);
          if (me) partyState.myCanControl = me.canControl !== false;
        }

        if (msg.type === "created") {
          showPartyToast(`Party Created! Code: ${partyState.roomId}`);
          if (typeof window.__kzGetCurrentTrack === "function") {
            const curTrack = window.__kzGetCurrentTrack();
            if (curTrack) {
              window.kzSendPartyControl({
                action: "setQueue",
                track: {
                  ...curTrack,
                  videoId: curTrack.id,
                  thumbnailUrl: curTrack.thumbnail || curTrack.thumbnailUrl || ""
                },
                isPlaying: true,
                positionMs: 0
              });
            }
          }
        }

        updatePartyUIState();
        renderPartyMembers(msg.members);

        const syncToggle = document.getElementById("party-sync-toggle");
        const shouldSync = !syncToggle || syncToggle.checked;
        if (shouldSync && msg.playback && msg.playback.track && typeof window.__kzApplyPartySync === "function") {
          partyState.lastPlayback = msg.playback;
          const elapsedSec =
            msg.playback.isPlaying && msg.playback.updatedAt
              ? (Date.now() - msg.playback.updatedAt) / 1000
              : 0;
          const basePosSec = (msg.playback.positionMs || 0) / 1000;
          window.__kzApplyPartySync({
            ...msg.playback,
            positionSec: basePosSec + Math.max(0, elapsedSec)
          });
        }
      } else if (msg.type === "control_permission") {
        partyState.myCanControl = Boolean(msg.canControl);
        updatePartyUIState();
        showPartyToast(
          partyState.myCanControl
            ? "Party Leader enabled your playback control"
            : "Party Leader disabled your playback control"
        );
      } else if (msg.type === "kicked") {
        showPartyToast(msg.reason || "Party Leader removed you from the party");
        leavePartyRoom(true);
      } else if (msg.type === "error") {
        setPartyButtonsBusy(false);
        showPartyToast(msg.message || "Party sync error");
      }
    };

    ws.onerror = () => {
      clearTimeout(connectTimeout);
    };

    ws.onclose = () => {
      clearTimeout(connectTimeout);
      if (partyState.manualLeave) {
        setPartyButtonsBusy(false);
        return;
      }

      // Retry up to 3 times if Render backend was still waking up
      if (!opened && connectAttempt < 3) {
        setTimeout(() => {
          connectPartySocket(mode, requestedRoomCode, true);
        }, 2500);
        return;
      }

      setPartyButtonsBusy(false);

      if (partyState.roomId) {
        clearTimeout(partyState.reconnectTimer);
        partyState.reconnectTimer = setTimeout(() => {
          connectPartySocket("join", partyState.roomId);
        }, 3000);
      } else if (!opened) {
        showPartyToast("Party server is waking up. Please click Create Party again in 10s.");
      }
    };
  }

  function leavePartyRoom(skipSocketClose = false) {
    partyState.manualLeave = true;
    clearTimeout(partyState.reconnectTimer);
    setPartyButtonsBusy(false);
    if (!skipSocketClose && partyState.ws) {
      try {
        partyState.ws.send(JSON.stringify({ type: "leave", roomId: partyState.roomId }));
        partyState.ws.close();
      } catch {}
    }
    partyState.ws = null;
    window.kzPartyWs = null;
    partyState.roomId = null;
    partyState.hostId = null;
    partyState.myCanControl = true;
    partyState.members = [];
    partyState.lastPlayback = null;

    updatePartyUIState();
    updateBrowserTabTitle([]);
    syncTopbarPartyPill(0);
  }

  // --- Global Hook Used by app.js to Broadcast Play / Pause / Seek / Track Changes ---
  window.kzSendPartyControl = function (controlPayload) {
    if (!partyState.roomId || !partyState.ws || partyState.ws.readyState !== WebSocket.OPEN) {
      return;
    }
    if (partyState.myCanControl === false) {
      return;
    }
    partyState.ws.send(
      JSON.stringify({
        type: "control",
        roomId: partyState.roomId,
        data: controlPayload
      })
    );
  };

  // --- Keep WebSocket Alive Every 20s While in a Party ---
  setInterval(() => {
    if (partyState.roomId && partyState.ws && partyState.ws.readyState === WebSocket.OPEN) {
      partyState.ws.send(JSON.stringify({ type: "ping", roomId: partyState.roomId }));
    }
  }, 20000);

  // --- UI Event Listeners ---
  const partyModal = document.getElementById("party-modal");

  document.getElementById("party-open-btn")?.addEventListener("click", () => {
    document.getElementById("fb-profile-menu")?.classList.add("hidden");
    updatePartyUIState();
    partyModal?.classList.remove("hidden");
  });

  document.getElementById("topbar-party-pill-btn")?.addEventListener("click", () => {
    document.getElementById("fb-profile-menu")?.classList.add("hidden");
    updatePartyUIState();
    partyModal?.classList.remove("hidden");
  });

  document.getElementById("party-close-btn")?.addEventListener("click", () => {
    partyModal?.classList.add("hidden");
  });

  document.getElementById("party-create-btn")?.addEventListener("click", () => {
    if (typeof window.__kzUnlockMobileAudio === "function") window.__kzUnlockMobileAudio();
    connectPartySocket("create");
  });

  document.getElementById("party-join-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const code = document.getElementById("party-code-input")?.value.trim() || "";
    if (!code) return;
    if (typeof window.__kzUnlockMobileAudio === "function") window.__kzUnlockMobileAudio();
    connectPartySocket("join", code);
  });

  document.getElementById("party-copy-link-btn")?.addEventListener("click", async () => {
    if (!partyState.roomId) return;
    const url = `${window.location.origin}/?party=${encodeURIComponent(partyState.roomId)}`;
    try {
      await navigator.clipboard.writeText(url);
      showPartyToast(`Invite link copied! Room: ${partyState.roomId}`);
    } catch {
      showPartyToast(`Room Code: ${partyState.roomId}`);
    }
  });

  document.getElementById("party-leave-btn")?.addEventListener("click", () => {
    leavePartyRoom(false);
    showPartyToast("Left Listen Party");
  });

  // Auto-join if URL contains ?party=ROOMCODE
  const urlParams = new URLSearchParams(window.location.search);
  const inviteCode = urlParams.get("party");
  if (inviteCode) {
    setTimeout(() => {
      partyModal?.classList.remove("hidden");
      connectPartySocket("join", inviteCode);
    }, 600);
  }
})();
