// Copy to firebase.config.local.ts (git-ignored) and fill in from
// Firebase console → Project settings → Your apps → Web app.
export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: "",
};
// App Check. reCAPTCHA Enterprise site key for the deployed site (Firebase console →
// App Check → Apps → web app). Leave empty to use the debug provider.
export const appCheckSiteKey = "";
// Debug token for localhost (register it in App Check → Manage debug tokens).
// Empty = one is generated and printed in the browser console.
export const appCheckDebugToken = "";
