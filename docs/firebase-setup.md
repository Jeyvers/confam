# Firebase setup (M0)

One project, used by the extension and the Android app.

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
