# M0 findings (2026-11-14)

## Versions and models (verified today)
| Thing | Value |
|---|---|
| Web SDK | `firebase@13.3.0` (hybrid needs ≥12.5.0; Chrome desktop ≥139. Your Chrome is 157) |
| Android | `firebase-ai:18.2.0`, `firebase-ai-ondevice:16.0.0-beta08` (pinned, not in BoM), minSdk 26 |
| Cloud models | `gemini-3.5-flash-lite` (extraction), `gemini-3.8-flash` (Verify seller + grounding). Avoid `gemini-3.6-flash` (shuts down Nov 19). |

All in `shared/models.json`.

## 1. Hybrid inside an MV3 side panel: **built, needs your run**
- The SDK reports `response.inferenceSource` (`on_device` / `in_cloud`), so the On-device/Cloud chip uses a real signal.
- `initializeDeviceModel()` must run after a click. The probe has a button for it.
- On-device (web): single-turn text, text plus image (JPEG/PNG), JSON output. **No grounding, no multi-turn.** Input limit is about 9k tokens.
- Structured output: the SDK does **not** turn `responseSchema` into Nano's `responseConstraint`. We pass one shared JSON Schema (`shared/schemas/extraction.json`) to both.
- **App Check in an extension:** reCAPTCHA can't run on `chrome-extension://`, so the extension uses the debug provider. The rules allow this.
- Open: whether `LanguageModel` is exposed in the side panel on your Chrome. The probe's step 1 answers this.

## 2. Paystack test mode: **script ready, needs a test key**
- `GET /bank/resolve?account_number&bank_code` is free and covers Nigeria.
- Docs don't say how test mode behaves. One third-party guide says test keys return mock names, and test mode is limited to 100 requests per minute. `scripts/paystack-probe.mjs` will show what actually happens.
- Fallback if test mode returns mock names: in the demo, show the mock name labeled "DEMO". The flow and code stay the same.

## 3. Nano on Pidgin: **eval ready, needs your run**
- Google validates Android on-device output only for English and Korean, and the web docs don't list Pidgin. Expect weaker results.
- The probe runs 8 DEMO chats (English, Pidgin, Yoruba mix) on-device and in the cloud and shows precision, recall and timing. The routing thresholds come from that.
- Planned rule (pending data): if Nano reports a language other than `en`, **or** confidence is below the threshold, rerun in the cloud and show "Routed to cloud: Pidgin detected".

## 4. Android on-device: **clear, one catch**
- Uses ML Kit Prompt API through AICore. Status/download through `FirebaseAIOnDevice.checkStatus()` / `download()`, which **doesn't download automatically**. Foreground only, about 4k input and 256 output tokens, per-app quota (`BUSY` means back off).
- Asher's Redmi Note 14 isn't on the AICore list, so it will always use the cloud. That's what we want to show for the typical user. We have no Android device to film the on-device path, so the Chrome extension carries that part of the demo.
- No JDK on the PATH. Android Studio's bundled JBR will do for M4.

## 5. Firebase setup: **needs you**
Steps in `docs/firebase-setup.md`. Creating the project and logging in need your Google account.
