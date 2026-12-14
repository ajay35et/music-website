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

// Standard Google Login (no sensitive scopes = no unsafe warning screen)
const googleProvider = new GoogleAuthProvider();

const gate = document.getElementById("firebase-auth-gate");
const errBox = document.getElementById("fb-auth-error");
const accountBtn = document.getElementById("fb-account-btn");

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

// Restore user playlists & liked songs from Firestore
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

// Save user playlists & liked songs to Firestore
async function pushUserData(uid) {
  try {
    const backup = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) {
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

// Auto-sync localStorage updates to Firestore
const origSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = (k, v) => {
  origSetItem(k, v);
  if (auth.currentUser) {
    clearTimeout(window.__kzSyncDebounce);
    window.__kzSyncDebounce = setTimeout(() => pushUserData(auth.currentUser.uid), 1000);
  }
};

// Startup Auth State Listener
onAuthStateChanged(auth, async (user) => {
  if (user) {
    revealAppShell();
    if (accountBtn) {
      const label = user.displayName || user.email?.split("@")[0] || "Account";
      accountBtn.textContent = `${label} · Logout`;
      accountBtn.onclick = () => {
        sessionStorage.removeItem("kzcord_synced_once");
        signOut(auth);
      };
    }
    await pullUserData(user.uid);
    await pushUserData(user.uid);
  } else {
    if (accountBtn) {
      accountBtn.textContent = "Sign In";
      accountBtn.onclick = () => {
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

// 1. Google Login Button
const ytBtn = document.getElementById("fb-yt-google-btn");
if (ytBtn) {
  ytBtn.onclick = async () => {
    try {
      clearError();
      await signInWithPopup(auth, googleProvider);
    } catch (e) {
      showError(e.message);
    }
  };
}

// 2. Email Login Form
const authForm = document.getElementById("fb-auth-form");
if (authForm) {
  authForm.onsubmit = async (ev) => {
    ev.preventDefault();
    const email = document.getElementById("fb-email-input").value.trim();
    const pass = document.getElementById("fb-password-input").value;
    try {
      clearError();
      await signInWithEmailAndPassword(auth, email, pass);
    } catch (e) {
      showError(e.message);
    }
  };
}

// 3. Email Sign Up Button
const signupBtn = document.getElementById("fb-signup-btn");
if (signupBtn) {
  signupBtn.onclick = async () => {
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
  };
}

// 4. Continue as Guest
const guestBtn = document.getElementById("fb-guest-btn");
if (guestBtn) {
  guestBtn.onclick = () => {
    sessionStorage.setItem("kzcord_guest_mode", "true");
    revealAppShell();
  };
}
