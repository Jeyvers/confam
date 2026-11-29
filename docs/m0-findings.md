# M0 findings (2026-11-14)

## Versions and models (verified today)
| Thing | Value |
|---|---|
| Web SDK | `firebase@13.3.0` (hybrid needs ≥12.5.0; Chrome desktop ≥139. Your Chrome is 157) |
| Android | `firebase-ai:18.2.0`, `firebase-ai-ondevice:16.0.0-beta08` (pinned, not in BoM), minSdk 26 |
| Cloud models | `gemini-3.5-flash-lite` (extraction), `gemini-3.8-flash` (Verify seller + grounding). Avoid `gemini-3.6-flash` (shuts down Nov 19). |

All in `shared/models.json`.

## 1. Hybrid inside an MV3 side panel: **works (2026-11-18)**
- The SDK reports `response.inferenceSource` (`on_device` / `in_cloud`), so the On-device/Cloud chip uses a real signal.
- `initializeDeviceModel()` must run after a click. The probe has a button for it.
- On-device (web): single-turn text, text plus image (JPEG/PNG), JSON output. **No grounding, no multi-turn.** Input limit is about 9k tokens.
- Structured output: the SDK does **not** turn `responseSchema` into Nano's `responseConstraint`. We pass one shared JSON Schema (`shared/schemas/extraction.json`) to both.
- **App Check in an extension:** reCAPTCHA can't run on `chrome-extension://`, so the extension uses the debug provider. The rules allow this.
- `LanguageModel` is exposed in the side panel on Chrome 157, `availability()` = `available`, `initializeDeviceModel()` resolves.
- Chrome warns unless `createOptions.expectedInputs/expectedOutputs` declare a language (supported: de, en, es, fr, ja). We declare `en`.
- First on-device call took 13.5s (warm-up); later calls 2.5–4.4s. Cloud: 1.1–2.1s. Warm the model when the panel opens.

## 2. Paystack test mode: **done (2026-11-18)**
- Test key works: `GET /bank` returns 299 Nigerian banks and codes.
- `/bank/resolve` with a test key resolves **only Paystack's test bank** (`001`): `0000000000` → `"TEST ACCOUNT 0000000000"`. A real account returned 422 "Could not resolve account name" (same as an invalid number).
- So test mode gives **mock names only**. Real names need a live key (activated Paystack business).
- Decision: build against test bank `001`. In the demo, show the mock name labeled "DEMO". Same flow and code; switching to live is a key change. The UI must treat 422 as "couldn't confirm the name", not as a warning about the seller.

## 3. Nano on Pidgin: **done (2026-11-18), Nano is not good enough to flag on its own**
8 DEMO chats, same prompt and schema.

| | Precision | Recall | False alarms on the 3 clean chats | Account number found | Language right | Time |
|---|---|---|---|---|---|---|
| On-device (Nano) | 0.67 | 0.56 | **3 of 3** (4 flags) | 2 of 8 | 3 of 8 | 2.5–4.4s (13.5s first) |
| Cloud (`gemini-3.5-flash-lite`) | **1.00** | 0.67 | **0 of 3** | 7 of 8 | 7 of 8 | 1.1–2.1s |

- Nano's false alarms are mostly `third_party_account` (6 times, 3 correct), the flag most likely to wrongly suggest a seller is dodgy.
- Nano's own `language` and `confidence` are unusable for routing: language wrong 5 of 8, confidence always 0.8–0.9 whether it's right or wrong.
- Both models miss `too_good_price` (needs price knowledge, so it belongs in Verify seller with grounding), `name_contradiction` and some `pay_first_pressure`. Prompt work for M1.
- One cloud line in the pasted output read `ird_party_account`. The schema enum rules this out and the totals (fp 0) count it as correct, so it's a copy/paste glitch.
- The eval set is small (8 chats). Treat these as direction, not exact numbers.

**Routing decision (proposed):**
- Red flags: **cloud by default.** On-device Nano flags only as a fallback when the cloud is unavailable, labeled "Quick on-device check, less accurate", with `third_party_account` hidden.
- On-device does the privacy work **before** anything reaches the cloud: find and mask the buyer's personal details, and pull account and phone numbers with regex (NUBAN is 10 digits), then hash them. No model needed for numbers.
- Decide the route with a local check (Pidgin/Yoruba keyword list plus length), not Nano's self-report. Pidgin/mixed or long chat → "Routed to cloud: Pidgin detected".

## 4. Android on-device: **clear, one catch**
- Uses ML Kit Prompt API through AICore. Status/download through `FirebaseAIOnDevice.checkStatus()` / `download()`, which **doesn't download automatically**. Foreground only, about 4k input and 256 output tokens, per-app quota (`BUSY` means back off).
- Asher's Redmi Note 14 isn't on the AICore list, so it will always use the cloud. That's what we want to show for the typical user. We have no Android device to film the on-device path, so the Chrome extension carries that part of the demo.
- No JDK on the PATH. Android Studio's bundled JBR will do for M4.

## 5. Firebase setup: **done (2026-11-18)**
Project created, web config in the extension, App Check debug token registered; cloud calls from the side panel succeed. Steps in `docs/firebase-setup.md`.

## Decision (2026-11-18): website instead of extension
Most buyers don't know what a browser extension is. The extension becomes a website (Firebase Hosting) with the same shared code. To re-check: on-device Nano on a normal web page (proven so far only in the extension side panel). On phones the website uses the cloud.
