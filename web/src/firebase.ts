import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider } from "firebase/app-check";
import { getAuth, signInAnonymously, signInWithPopup, signOut, GoogleAuthProvider, onAuthStateChanged, linkWithPopup, type User } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getAI, GoogleAIBackend } from "firebase/ai";
import { firebaseConfig, appCheckSiteKey, appCheckDebugToken } from "./firebase.config.local";

export const app = initializeApp(firebaseConfig);

// App Check: reCAPTCHA Enterprise on the deployed site, debug provider on localhost
// (or when no site key is configured yet).
const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
if (!appCheckSiteKey || isLocal) {
  let token = appCheckDebugToken || localStorage.getItem("appCheckDebugToken");
  if (!token) {
    token = crypto.randomUUID();
    localStorage.setItem("appCheckDebugToken", token);
  }
  (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = token;
  console.info(`App Check debug token (register in Firebase → App Check → Manage debug tokens): ${token}`);
}
initializeAppCheck(app, {
  provider:
    appCheckSiteKey && !isLocal
      ? new ReCaptchaEnterpriseProvider(appCheckSiteKey)
      : new CustomProvider({ getToken: () => Promise.reject(new Error("debug provider only")) }),
  isTokenAutoRefreshEnabled: true,
});

export const ai = getAI(app, { backend: new GoogleAIBackend() });
export const db = getFirestore(app);
export const auth = getAuth(app);

/** Reviewers don't log in: an invisible anonymous session lets the security rules tie a review to its author. */
export async function ensureSession(): Promise<User> {
  await auth.authStateReady();
  return auth.currentUser ?? (await signInAnonymously(auth)).user;
}

/** Turn the invisible session into a Google account. Same user ID, so reviews and points carry over. */
export async function saveAccount(): Promise<User> {
  const user = await ensureSession();
  if (!user.isAnonymous) return user;
  try {
    return (await linkWithPopup(user, new GoogleAuthProvider())).user;
  } catch (e: any) {
    if (e?.code === "auth/credential-already-in-use") throw new Error("That Google account already has points on Confam. Sign in with it from another browser to see them.");
    throw e;
  }
}
export const isSaved = () => !!auth.currentUser && !auth.currentUser.isAnonymous;

/** Moderators sign in with Google. Who counts as a moderator is decided by the admins collection (see firestore.rules). */
export const adminSignIn = () => signInWithPopup(auth, new GoogleAuthProvider());
export const adminSignOut = () => signOut(auth);
export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(auth, cb);
