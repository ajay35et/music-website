import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Replace with your Firebase project config if not already injected on window.KZCORD_FIREBASE_CONFIG
const firebaseConfig = window.KZCORD_FIREBASE_CONFIG || {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

let auth = null;
let db = null;
const provider = new GoogleAuthProvider();

try {
  if (firebaseConfig.apiKey && firebaseConfig.apiKey !== "YOUR_FIREBASE_API_KEY") {
    const app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
  }
} catch {}

const profileBtn = document.getElementById("fb-profile-btn");
const profileMenu = document.getElementById("fb-profile-menu");
const avatarImg = document.getElementById("fb-avatar-img");
const avatarInitials = document.getElementById("fb-avatar-initials");
const menuNameEl = document.getElementById("fb-menu-name");
const menuEmailEl = document.getElementById("fb-menu-email");
const logoutBtn = document.getElementById("fb-menu-logout-btn");

function updateMenuCounts() {
  try {
    const liked = JSON.parse(localStorage.getItem("kzcord_liked_songs_v1") || "[]");
    const pls = JSON.parse(localStorage.getItem("kzcord_playlists_v1") || "[]");
    const likedEl = document.getElementById("fb-menu-liked-count");
    const plEl = document.getElementById("fb-menu-pl-count");
    if (likedEl) likedEl.textContent = String(liked.length);
    if (plEl) plEl.textContent = String(pls.length);
  } catch {}
}

function applyUserProfileUI(user) {
  if (user) {
    const displayName = user.displayName || user.email?.split("@")[0] || "KZCORD User";
    const email = user.email || "Signed in";
    const photoURL = user.photoURL || "";

    localStorage.setItem("kzcord_user_name", displayName);
    localStorage.setItem("kzcord_user_photo", photoURL);

    if (menuNameEl) menuNameEl.textContent = displayName;
    if (menuEmailEl) menuEmailEl.textContent = email;

    if (photoURL && avatarImg) {
      avatarImg.src = photoURL;
      avatarImg.classList.remove("hidden");
      avatarInitials?.classList.add("hidden");
    } else if (avatarInitials) {
      avatarInitials.textContent = displayName.charAt(0).toUpperCase() || "U";
      avatarInitials.classList.remove("hidden");
      avatarImg?.classList.add("hidden");
    }

    if (logoutBtn) logoutBtn.textContent = "Logout";
  } else {
    const savedName = localStorage.getItem("kzcord_user_name") || "Guest User";
    const savedPhoto = localStorage.getItem("kzcord_user_photo") || "";

    if (menuNameEl) menuNameEl.textContent = savedName;
    if (menuEmailEl) menuEmailEl.textContent = auth ? "Tap below to Sign In with Google" : "Local Sync Mode";

    if (savedPhoto && avatarImg) {
      avatarImg.src = savedPhoto;
      avatarImg.classList.remove("hidden");
      avatarInitials?.classList.add("hidden");
    } else if (avatarInitials) {
      avatarInitials.textContent = savedName.charAt(0).toUpperCase() || "U";
      avatarInitials.classList.remove("hidden");
      avatarImg?.classList.add("hidden");
    }

    if (logoutBtn) logoutBtn.textContent = auth ? "Sign In with Google" : "Set Display Name";
  }
  updateMenuCounts();
}

// Toggle Profile Dropdown
profileBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  updateMenuCounts();
  profileMenu?.classList.toggle("hidden");
});

document.addEventListener("click", (e) => {
  if (!e.target.closest("#fb-profile-menu") && !e.target.closest("#fb-profile-btn")) {
    profileMenu?.classList.add("hidden");
  }
});

// Profile Menu Quick Actions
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
  Object.keys(localStorage)
    .filter((k) => k.startsWith("kzcord_cache_"))
    .forEach((k) => localStorage.removeItem(k));
  window.location.reload();
});

// Login / Logout / Custom Display Name Handler
logoutBtn?.addEventListener("click", async () => {
  profileMenu?.classList.add("hidden");
  if (auth) {
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
      localStorage.removeItem("kzcord_user_name");
      localStorage.removeItem("kzcord_user_photo");
      applyUserProfileUI(null);
    } else {
      try {
        await signInWithPopup(auth, provider);
      } catch {}
    }
  } else {
    const newName = prompt("Enter your Display Name for KZCORD & Listen Party:", menuNameEl?.textContent || "");
    if (newName && newName.trim()) {
      localStorage.setItem("kzcord_user_name", newName.trim());
      applyUserProfileUI(null);
    }
  }
});

// Cloud Firestore Sync on Auth State Change
if (auth) {
  onAuthStateChanged(auth, async (user) => {
    applyUserProfileUI(user);
    if (!user || !db) return;

    try {
      const userDocRef = doc(db, "kzcord_users", user.uid);
      const snap = await getDoc(userDocRef);
      const localLiked = JSON.parse(localStorage.getItem("kzcord_liked_songs_v1") || "[]");
      const localPlaylists = JSON.parse(localStorage.getItem("kzcord_playlists_v1") || "[]");

      if (snap.exists()) {
        const remote = snap.data();
        if (Array.isArray(remote.likedSongs) && remote.likedSongs.length > localLiked.length) {
          localStorage.setItem("kzcord_liked_songs_v1", JSON.stringify(remote.likedSongs));
        }
        if (Array.isArray(remote.playlists) && remote.playlists.length > localPlaylists.length) {
          localStorage.setItem("kzcord_playlists_v1", JSON.stringify(remote.playlists));
        }
        updateMenuCounts();
      } else {
        await setDoc(
          userDocRef,
          {
            displayName: user.displayName || "",
            photoURL: user.photoURL || "",
            likedSongs: localLiked,
            playlists: localPlaylists,
            updatedAt: Date.now()
          },
          { merge: true }
        );
      }
    } catch {}
  });
} else {
  applyUserProfileUI(null);
}
