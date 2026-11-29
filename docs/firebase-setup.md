# Firebase setup

One project (`confam-af7cc`), used by the website.

1. **Create project** at console.firebase.google.com. Spark (free) plan is fine for M0. Blaze is needed for Cloud Functions (M3) and for outbound calls to Paystack.
2. **AI Logic**: Build → AI Logic → Get started → choose **Gemini Developer API** (no billing needed).
3. **Register apps**
   - Web app → copy config into `extension/src/firebase.config.local.ts`.
   - Android app, package `ng.confam.app` → download `google-services.json` into `android/app/` (git-ignored).
4. **App Check** (required by the hackathon; AI Logic enforces it).
   - Web: register the web app with any provider (reCAPTCHA Enterprise) so it is listed, then **Manage debug tokens** and add the token the extension prints in its console (`App Check debug token: …`). Extensions can't run reCAPTCHA (chrome-extension:// origin, no remote scripts), so the extension ships with the debug provider. This is allowed for the submission.
   - Android: Play Integrity for release, debug provider for dev (token appears in logcat).
   - Then **Enforce** App Check for Firebase AI Logic.
5. **Authentication** → enable **Anonymous**.
6. **Firestore** → create database (region `europe-west1` is closest to Lagos with full feature support), production mode. Rules come in M3.
7. **Remote Config** → no params yet (M1 adds routing thresholds).
8. CLI (later): `npx firebase-tools login` then `npx firebase-tools use --add`.

## Paystack test key
- Local: put it in `functions/.secret.local` as `PAYSTACK_SECRET_KEY=sk_test_...` (git-ignored). Used by `pnpm paystack:probe` and the Functions emulator.
- Deployed (M3): `firebase functions:secrets:set PAYSTACK_SECRET_KEY`. Never put it in the extension or Android app.

## Website (M1+)
1. **Blaze plan**: needed for Cloud Functions and outbound calls to Paystack.
2. **App Check for the website**: in Google Cloud console → Security → reCAPTCHA, create a **Website** key for your Hosting domains (`confam-af7cc.web.app`, `confam-af7cc.firebaseapp.com`, `localhost`). In Firebase → App Check → Apps → web app, choose **reCAPTCHA Enterprise** and paste the key. Put the same key in `web/src/firebase.config.local.ts` as `appCheckSiteKey`.
3. **Local dev**: on `localhost` the site uses the debug provider. Copy the token from the browser console (or set `appCheckDebugToken`) and add it under **Manage debug tokens**.
4. **Enforce** App Check for Firebase AI Logic and Cloud Functions (Functions also enforce it in code: `enforceAppCheck: true`).
5. **Secrets** (asked for on first deploy, or set them yourself):
   ```bash
   npx firebase-tools functions:secrets:set PAYSTACK_SECRET_KEY   # sk_test_... from functions/.secret.local
   npx firebase-tools functions:secrets:set HASH_PEPPER           # copy HASH_PEPPER from functions/.secret.local
   ```
   Keep `HASH_PEPPER` the same forever: changing it breaks the link to existing seller history.
6. **Deploy**: `npx firebase-tools login`, then `pnpm release` (Hosting + Functions + Firestore rules).
