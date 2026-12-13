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

// Google + YouTube Music Read-Only Scope
const ytProvider = new GoogleAuthProvider();
ytProvider.addScope("https://www.googleapis.com/auth/youtube.readonly");

const gate = document.getElementById("firebase-auth-gate");
const errBox = document.getElementById("fb-auth-error");
const accountBtn = document.getElementById("fb-account-btn");

function showError(msg) {
  errBox.textContent = msg;
  errBox.classList.remove("hidden");
}

function clearError() {
  errBox.textContent = "";
  errBox.classList.add("hidden");
}

// Firestore se user ki saved playlists / liked songs restore karein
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

// localStorage ke liked songs aur playlists ko Firestore par save karein
async function pushUserData(uid) {
  try {
    const backup = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== "yt_access_token") {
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

// Intercept localStorage updates to auto-sync to Firestore
const origSetItem = localStorage.setItem.bind(localStorage);
localStorage.setItem = (k, v) => {
  origSetItem(k, v);
  if (auth.currentUser && k !== "yt_access_token") {
    clearTimeout(window.__kzSyncDebounce);
    window.__kzSyncDebounce = setTimeout(() => pushUserData(auth.currentUser.uid), 1500);
  }
};

// Startup Auth State Listener
onAuthStateChanged(auth, async (user) => {
  if (user) {
    gate.classList.add("hidden");
    const label = user.displayName || user.email?.split("@")[0] || "Account";
    accountBtn.textContent = `${label} · Logout`;
    accountBtn.onclick = () => signOut(auth);
    await pullUserData(user.uid);
    await pushUserData(user.uid);
  } else {
    accountBtn.textContent = "Sign In";
    accountBtn.onclick = () => {
      clearError();
      gate.classList.remove("hidden");
    };
    if (!sessionStorage.getItem("kzcord_guest_mode")) {
      gate.classList.remove("hidden");
    }
  }
});

// 1. Continue with YouTube Music (Google OAuth)
document.getElementById("fb-yt-google-btn").onclick = async () => {
  try {
    clearError();
    const result = await signInWithPopup(auth, ytProvider);
    const cred = GoogleAuthProvider.credentialFromResult(result);
    if (cred?.accessToken) {
      origSetItem("yt_access_token", cred.accessToken);
    }
  } catch (e) {
    showError(e.message);
  }
};

// 2. Email Login
document.getElementById("fb-auth-form").onsubmit = async (ev) => {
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

// 3. Email Sign Up
document.getElementById("fb-signup-btn").onclick = async () => {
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

// 4. Guest Skip
document.getElementById("fb-guest-btn").onclick = () => {
  sessionStorage.setItem("kzcord_guest_mode", "true");
  gate.classList.add("hidden");
};
