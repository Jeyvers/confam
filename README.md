# Confam

> Check before you pay. Safety checks for social media purchases in Nigeria.
> (Working name, set in `shared/app.config.json`. The logo is `shared/brand/logo.svg`.)

Entry for **#BuildHybridAI 2026**. Licensed under Apache-2.0.

## Why
In Nigeria, 83% of consumers have bought directly through social media, and 57% of scam victims say the scam happened on social media (Visa Stay Secure 2026). Most social commerce runs on bank transfers, which have no buyer protection.

## What it does
A website that works on a laptop or in a phone browser, with no install.

**For buyers ("I'm buying")**
1. **Check a chat.** Paste the chat (or add screenshots). The buyer's own name, phone, email, account number and address are hidden **on the device** first. The cloud model then finds red flags (pressure to pay first, someone else's account, surprise "clearing" fees, and more) in English, Pidgin, Yoruba, Igbo or Hausa, quoting the line that triggered each one.
2. **Who owns this account?** Account-name lookup through Paystack, plus what other buyers saw and reported for that account.
3. **What does the internet say?** Gemini with Google Search grounding looks for public posts about the seller and today's usual price for the item, with sources.
4. **How did it go?** Buyers report the outcome after paying. Reviews from buyers who checked here *before* paying count 3×.

**For vendors ("I'm selling")**
- **Proof-of-payment check.** Upload a transfer screenshot to look for signs of editing (mixed fonts, missing reference, impossible dates, "pending"). The expected amount and the last 4 digits of the vendor's account are compared on the device and never sent. It never says a payment is real: the result always ends with "check your bank app".

## What's new
1. **Seller fingerprint.** History follows the bank account and phone number, not the changeable Instagram handle. Both are stored only as HMAC fingerprints. The app also notices when one phone number has been used with several accounts.
2. **Reviews weighted by proof.** "Checked before buying" reviews count most.
3. **Proof-of-payment check** for vendors.

## How Firebase AI Logic is used (hybrid)
Every result shows where it ran ("Ran on your device" or "Ran in the cloud"), using the SDK's real `inferenceSource`, plus the reason it went there.

| Task | Where | Why |
|---|---|---|
| Hide the buyer's personal details | **On device**: regex for phones/emails/NUBANs, plus Gemini Nano for names and addresses | The raw chat never leaves the device |
| Pull the seller's account and phone numbers | **On device** (regex) | Deterministic; better than either model (Nano found 2 of 8 numbers) |
| Choose the route | **On device** (keyword check) | Nano's own language guess was wrong 5 of 8 times |
| Red flags in a chat | **Cloud** `gemini-3.5-flash-lite` (structured JSON) | Nano false-alarmed on 3 of 3 clean chats; cloud on 0 of 3 |
| Proof-of-payment check | **Cloud** (multimodal, structured JSON) | Accuracy |
| Offline / cloud unreachable | **On device** fallback (`ONLY_ON_DEVICE`), labeled "quick check, less accurate", with the most damaging flag (`third_party_account`) suppressed | Works in airplane mode |
| Verify seller | **Cloud** `gemini-3.8-flash` + Google Search grounding | Needs the live web |

One JSON Schema per task (`shared/schemas/`) is used both as `responseJsonSchema` (cloud) and as Nano's `responseConstraint`. Measurements behind these choices: `docs/m0-findings.md`.

Also used: **App Check** (reCAPTCHA Enterprise, enforced on AI Logic and Functions), **Anonymous Auth**, **Cloud Functions** (Paystack lookup, fingerprints, reviews), **Firestore** (no client access; hashed data only), **Hosting** (with a service worker for offline use).

## Hard rules (enforced in prompts and in `web/src/privacy.ts`)
- Never say "this payment is real". Never call anyone a scammer.
- A business name that differs from the account name is not a flag on its own.
- Account and phone numbers are stored only hashed. Chats are never stored.

## Repo layout
| Path | What |
|---|---|
| `web/` | The website (TypeScript + Vite, no framework) |
| `functions/` | Cloud Functions: Paystack lookup, fingerprints, reviews |
| `shared/` | App name, logo, model names, prompts, JSON Schemas, red-flag and receipt-sign lists |
| `demo-data/` | Fictional, DEMO-labeled test chats |
| `docs/` | Setup notes and M0 findings |
| `extension/` | M0 probe: proved hybrid inference in Chrome and measured Nano vs cloud |

## Run it
```bash
pnpm install
cp web/src/firebase.config.example.ts web/src/firebase.config.local.ts   # fill in
pnpm dev            # http://localhost:5173
```
The browser console prints an App Check debug token on first load. Register it in Firebase → App Check → Manage debug tokens.
Deploying: see `docs/firebase-setup.md`, then `pnpm release`.

On-device AI needs desktop Chrome with Gemini Nano. Use the **Set up offline check** button in the header. Everywhere else the app uses the cloud.

## Demo data
All demo chats, names, account numbers and receipts are fictional and labeled DEMO. Paystack runs in test mode, so the only account that resolves to a name is the test account (`0000000000`, Paystack Test Bank). Its name is shown with a DEMO label.
