import { initializeApp, getApps, getApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  getDoc,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCiEhXfYTzHvzgTzV5cq9yEx3LEL6CoXDs",
  authDomain: "music-site-8cd51.firebaseapp.com",
  projectId: "music-site-8cd51",
  storageBucket: "music-site-8cd51.firebasestorage.app",
  messagingSenderId: "321203211840",
  appId: "1:321203211840:web:7761ba4b2ae0effd6c99a5",
  measurementId: "G-TWYWQ4HK88"
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let currentRoomCode = null;
let isHost = false;
let unsubscribeRoom = null;
let lastAppliedSyncKey = "";

const modal = document.getElementById("party-modal");
const setupView = document.getElementById("party-setup-view");
const activeView = document.getElementById("party-active-view");
const statusDot = document.getElementById("party-status-dot");
const btnLabel = document.getElementById("party-btn-label");

function generateRoomCode() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `KZ-${num}`;
}

function updatePartyUI() {
  if (currentRoomCode) {
    if (statusDot) statusDot.style.background = "#22c55e";
    if (btnLabel) btnLabel.textContent = currentRoomCode;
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
    if (codeDisplay) codeDisplay.textContent = currentRoomCode;
    if (roleBadge) {
      roleBadge.textContent = isHost
        ? "Role: Host (Aap jo play karenge sabko sunai dega)"
        : "Role: Listener (Host ke saath synced)";
    }
  } else {
    if (statusDot) statusDot.style.background = "#71717a";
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

// Broadcast current playback state to Firestore (Host only)
window.kzBroadcastPartyState = async function (payload) {
  if (!currentRoomCode || !isHost) return;
  try {
    await setDoc(
      doc(db, "parties", currentRoomCode),
      {
        ...payload,
        hostName: auth.currentUser?.displayName || "Host",
        updatedAt: serverTimestamp()
      },
      { merge: true }
    );
  } catch (e) {
    console.warn("[KZCORD Party] Sync push failed:", e);
  }
};

async function createParty() {
  const code = generateRoomCode();
  currentRoomCode = code;
  isHost = true;

  const initialTrack = window.__kzGetCurrentTrack ? window.__kzGetCurrentTrack() : null;
  await setDoc(doc(db, "parties", code), {
    code,
    hostUid: auth.currentUser?.uid || "guest",
    hostName: auth.currentUser?.displayName || "Host",
    track: initialTrack,
    isPlaying: Boolean(initialTrack),
    positionSec: 0,
    updatedAt: serverTimestamp()
  });

  startListeningRoom(code);
  updatePartyUI();
}

async function joinParty(rawCode) {
  const code = rawCode.trim().toUpperCase();
  if (!code) return;
  const formatted = code.startsWith("KZ-") ? code : `KZ-${code}`;

  const snap = await getDoc(doc(db, "parties", formatted));
  if (!snap.exists()) {
    alert(`Room "${formatted}" nahi mila. Sahi code check karein.`);
    return;
  }

  currentRoomCode = formatted;
  isHost = false;
  startListeningRoom(formatted);
  updatePartyUI();
}

function startListeningRoom(code) {
  if (unsubscribeRoom) unsubscribeRoom();
  unsubscribeRoom = onSnapshot(doc(db, "parties", code), (snap) => {
    if (!snap.exists() || isHost) return;
    const data = snap.data();
    if (!data?.track?.id) return;

    const syncKey = `${data.track.id}_${data.isPlaying}_${Math.floor(data.positionSec || 0)}`;
    if (syncKey === lastAppliedSyncKey) return;
    lastAppliedSyncKey = syncKey;

    if (typeof window.__kzApplyPartySync === "function") {
      window.__kzApplyPartySync(data);
    }
  });
}

function leaveParty() {
  if (unsubscribeRoom) {
    unsubscribeRoom();
    unsubscribeRoom = null;
  }
  currentRoomCode = null;
  isHost = false;
  lastAppliedSyncKey = "";
  updatePartyUI();
}

// Modal & Button Events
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
  if (!currentRoomCode) return;
  const url = `${window.location.origin}/?party=${encodeURIComponent(currentRoomCode)}`;
  await navigator.clipboard.writeText(url);
  const btn = document.getElementById("party-copy-link-btn");
  if (btn) btn.textContent = "Invite Link Copied!";
  setTimeout(() => {
    if (btn) btn.textContent = "Copy Invite Link (For Mobile / Friends)";
  }, 2000);
});

document.getElementById("party-leave-btn")?.addEventListener("click", leaveParty);

// Auto-join if opened via ?party=KZ-XXXX link on Mobile/PC
const urlPartyCode = new URLSearchParams(window.location.search).get("party");
if (urlPartyCode) {
  joinParty(urlPartyCode);
}
