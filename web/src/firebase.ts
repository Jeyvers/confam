import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider, CustomProvider } from "firebase/app-check";
import { getAuth, signInAnonymously } from "firebase/auth";
import { getFunctions, httpsCallable, connectFunctionsEmulator } from "firebase/functions";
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

const auth = getAuth(app);
const functions = getFunctions(app, "europe-west1");
if (import.meta.env.VITE_USE_EMULATORS === "1") connectFunctionsEmulator(functions, "127.0.0.1", 5001);

async function signedIn() {
  if (!auth.currentUser) await signInAnonymously(auth);
}

function call<Req, Res>(name: string) {
  const fn = httpsCallable<Req, Res>(functions, name);
  return async (data: Req): Promise<Res> => {
    await signedIn();
    return (await fn(data)).data;
  };
}

export type SellerHistory = {
  checks: number;
  firstSeen: string | null;
  flagCounts: Record<string, number>;
  reviews: {
    received: number;
    not_received: number;
    not_as_described: number;
    checkedFirst: number;
    weightedGood: number;
    weightedBad: number;
  };
};
export type Lookup = {
  status: "ok" | "not_confirmed";
  accountName: string | null;
  demo: boolean;
  sellerId: string;
  history: SellerHistory;
  otherAccountsOnPhone: number;
};
export type Outcome = "received" | "not_received" | "not_as_described";

export const listBanks = call<void, { banks: { name: string; code: string }[]; demo: boolean }>("listBanks");
export const lookupAccount = call<
  { accountNumber: string; bankCode: string; phone?: string | null; flags?: string[] },
  Lookup
>("lookupAccount");
export const addReview = call<{ sellerId: string; outcome: Outcome }, { ok: boolean; checkedFirst: boolean; weight: number }>(
  "addReview",
);
