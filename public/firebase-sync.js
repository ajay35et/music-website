import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc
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

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();

const gate = document.getElementById("firebase-auth-gate");
const errBox = document.getElementById("fb-auth-error");
const signInBtn = document.getElementById("fb-account-btn");
const profileTrigger = document.getElementById("fb-profile-trigger");
const profileAvatar = document.getElementById("fb-profile-avatar");
const profileInitials = document.getElementById("fb-profile-initials");
const profileMenu = document.getElementById("fb-profile-menu");

function revealAppShell() {
  if (gate) gate.classList.add("hidden");
  const shell = document.getElementById("app-shell");
  const player = document.getElementById("player-bar");
  const mobileNav = document.getElementById("mobile-nav");
  if (shell) shell.classList.remove("hidden");
  if (player) player.classList.remove("hidden");
  if (mobileNav) mobileNav.classList.remove("hidden");
}

function showError(msg) {
  if (!errBox) return;
  errBox.textContent = msg;
  errBox.classList.remove("hidden");
}

function clearError() {
  if (!errBox) return;
  errBox.textContent = "";
  errBox.classList.add("hidden");
}

function updateMenuCounts() {
  try {
    const liked = JSON.parse(localStorage.getItem("kzcord_liked_songs_v1") || "[]");
    const pls = JSON.parse(localStorage.getItem("kzcord_playlists_v1") || "[]");
    const lEl = document.getElementById("fb-menu-liked-count");
    const pEl = document.getElementById("fb-menu-pl-count");
    if (lEl) lEl.textContent = String(liked.length);
    if (pEl) pEl.textContent = String(pls.length);
  } catch {}
}

async function pullUserData(uid) {
  try {
    const snap = await getDoc(doc(db, "users", uid));
    if (snap.exists() && snap.data().storageBackup) {
      let changed = false;
      for (const [k, v] of Object.entries(snap.data().storageBackup)) {
        if (typeof v === "string" && localStorage.getItem(k) !== v) {
          origSetItem(k, v);
          changed = true;
        }
      }
      if (changed && !sessionStorage.getItem("kzcord_synced_once")) {
        sessionStorage.setItem("kzcord_synced_once", "true");
        window.location.reload();
      }
    }
  } catch (e) {
    console.warn("[KZCORD] Firestore pull error:", e);
  }
}

async function pushUserData(uid) {
  try {
    const backup = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !k.startsWith("kzcord_cache_")) {
        backup[k] = localStorage.getItem(k);
      }
    }
    await setDoc(doc(db, "users", uid), {
      email: auth.currentUser?.email || "",
      name: auth.currentUser?.displayName || "",
      updatedAt: new Date().toISOString(),
      storageBackup: backup
    }, { merge: true });
  } catch (e) {
    console.warn("[KZCORD] Firestore push error:", e);
  }
}

const origSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = (k, v) => {
  origSetItem(k, v);
  if (auth.currentUser && !k.startsWith("kzcord_cache_")) {
    clearTimeout(window.__kzSyncDebounce);
    window.__kzSyncDebounce = setTimeout(() => pushUserData(auth.currentUser.uid), 1000);
  }
};

// Profile Icon Dropdown Toggle
if (profileTrigger && profileMenu) {
  profileTrigger.onclick = (e) => {
    e.stopPropagation();
    updateMenuCounts();
    const isHidden = profileMenu.classList.contains("hidden");
    profileMenu.classList.toggle("hidden", !isHidden);
  };
  document.addEventListener("click", (e) => {
    if (!profileMenu.contains(e.target) && !profileTrigger.contains(e.target)) {
      profileMenu.classList.add("hidden");
    }
  });
}

document.getElementById("fb-menu-logout-btn")?.addEventListener("click", () => {
  profileMenu?.classList.add("hidden");
  sessionStorage.removeItem("kzcord_synced_once");
  signOut(auth);
});

document.getElementById("fb-menu-liked-btn")?.addEventListener("click", () => {
  profileMenu?.classList.add("hidden");
  document.querySelector('[data-nav="liked"]')?.click();
});

document.getElementById("fb-menu-playlists-btn")?.addEventListener("click", () => {
  profileMenu?.classList.add("hidden");
  document.querySelector('[data-nav="library"]')?.click();
});

document.getElementById("fb-menu-refresh-cache-btn")?.addEventListener("click", () => {
  profileMenu?.classList.add("hidden");
  Object.keys(localStorage).forEach((k) => {
    if (k.startsWith("kzcord_cache_")) localStorage.removeItem(k);
  });
  window.location.reload();
});

onAuthStateChanged(auth, async (user) => {
  if (user) {
    revealAppShell();
    const name = user.displayName || user.email?.split("@")[0] || "User";
    const email = user.email || "";

    if (signInBtn) {
      signInBtn.style.display = "none";
      signInBtn.classList.add("hidden");
    }
    if (profileTrigger) {
      profileTrigger.classList.remove("hidden");
      profileTrigger.style.display = "inline-flex";
    }

    if (user.photoURL && profileAvatar) {
      profileAvatar.src = user.photoURL;
      profileAvatar.style.display = "block";
      if (profileInitials) profileInitials.style.display = "none";
    } else if (profileInitials) {
      profileInitials.textContent = name.charAt(0).toUpperCase();
      profileInitials.style.display = "inline-flex";
      if (profileAvatar) profileAvatar.style.display = "none";
    }

    const menuName = document.getElementById("fb-menu-name");
    const menuEmail = document.getElementById("fb-menu-email");
    if (menuName) menuName.textContent = name;
    if (menuEmail) menuEmail.textContent = email;

    await pullUserData(user.uid);
    await pushUserData(user.uid);
  } else {
    if (profileTrigger) {
      profileTrigger.style.display = "none";
      profileTrigger.classList.add("hidden");
    }
    profileMenu?.classList.add("hidden");
    if (signInBtn) {
      signInBtn.classList.remove("hidden");
      signInBtn.style.display = "inline-flex";
      signInBtn.textContent = "Sign In";
      signInBtn.onclick = () => {
        clearError();
        if (gate) gate.classList.remove("hidden");
      };
    }
    if (!sessionStorage.getItem("kzcord_guest_mode")) {
      if (gate) gate.classList.remove("hidden");
    } else {
      revealAppShell();
    }
  }
});

document.getElementById("fb-yt-google-btn")?.addEventListener("click", async () => {
  try {
    clearError();
    await signInWithPopup(auth, googleProvider);
  } catch (e) {
    showError(e.message);
  }
});

document.getElementById("fb-auth-form")?.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const email = document.getElementById("fb-email-input").value.trim();
  const pass = document.getElementById("fb-password-input").value;
  try {
    clearError();
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    showError(e.message);
  }
});

document.getElementById("fb-signup-btn")?.addEventListener("click", async () => {
  const email = document.getElementById("fb-email-input").value.trim();
  const pass = document.getElementById("fb-password-input").value;
  if (!email || pass.length < 6) {
    return showError("Valid email aur kam se kam 6 characters ka password dalein.");
  }
  try {
    clearError();
    await createUserWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    showError(e.message);
  }
});

document.getElementById("fb-guest-btn")?.addEventListener("click", () => {
  sessionStorage.setItem("kzcord_guest_mode", "true");
  revealAppShell();
});
