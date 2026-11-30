# Confam

> Real buyer reviews of Instagram and TikTok sellers, backed by proof.
> (Working name, set in `shared/app.config.json`. The logo is `shared/brand/logo.svg`.)

Entry for **#BuildHybridAI 2026** (Web / Chrome). Licensed under Apache-2.0.

## Why
Shopping in Instagram and TikTok DMs is now normal all over the world, and most of it is paid by bank transfer or mobile money, which has no buyer protection. A buyer has no way to see whether others got what they paid for, and a seller with bad reviews can simply change their handle and start again. In Nigeria, for example, 83% of consumers have bought directly through social media, and 57% of scam victims say the scam happened there (Visa Stay Secure 2026).

## What it does
1. **Search a seller.** Paste an @handle or profile link, or upload a screenshot of their profile or chat.
2. **Name history.** Reviewers report a seller's earlier handles and business names (and earn points for it). The seller agent pulls reviews filed under **every** one of those names, so a new handle can't hide old reviews. An optional Google Search step can also find old names online (off in the hosted demo).
3. **Read reviews with proof.** Each review shows its receipts, chats or photos of what arrived. An AI moderator checks the proof against the review before it goes live.
4. **No reviews yet? Write the first one.** No sign-up needed. Choose a rating and an outcome, write what happened, and add 1–4 proof screenshots. You can **cover your details** (drag boxes over phone or account numbers) before upload. That redaction happens in the browser.
5. **Check a chat** (`/#/chat`). For buyers who are already talking to a seller: paste the chat (or screenshots) and get plain-language warning signs, like pressure to pay first, paying into someone else's account, surprise fees or "no refund". Works in any language, including mixed ones like Pidgin. If the chat names the seller's handle, it links straight to their reviews.
6. **Points, like Google Maps.** Reviewers earn points for each published review (+10), each proof (+5) and especially each earlier name of the seller they add (+15), which is how the community catches sellers who rename. Levels go from New reviewer to Confam legend. Points are worked out from published reviews, never stored as an editable number. Reviewers can turn their invisible session into a Google account (same ID) to keep their points.
7. **Honest when we know nothing.** If a username has no reviews and nothing online, the app says so plainly and tells the buyer to check the spelling and open the profile, instead of dressing it up as a seller page.
8. **Moderators approve.** `/#/admin` (Google sign-in, allow-listed emails). An AI pre-check reads every proof against the review and flags signs of editing, mismatches or personal details. The moderator approves or rejects. Earlier names that reviewers mention are added to the seller's name history when the review is approved.

## How Firebase AI Logic is used (hybrid)
All AI calls go through the Firebase AI Logic web SDK (`firebase/ai`), with App Check. See `web/src/ai.ts`.

**The seller agent is hybrid.** Every step shows live where it ran:

| Agent step | Where | Why there |
|---|---|---|
| 1. Read the seller from a screenshot (optional) | On device (`PREFER_ON_DEVICE`, image input) | The buyer's screenshot never leaves their phone or laptop |
| 2. Check reviews under this handle | Firestore | |
| 3. *(Optional, off in the hosted demo)* Search the web for earlier names and buyer mentions | Cloud (`ONLY_IN_CLOUD` + Google Search grounding) | Needs live web search and a paid Gemini tier. Turn on with `webSearch: true` in `shared/models.json` |
| 4. Check reviews under every earlier name | Firestore | |
| 5. Write the buyer's brief: verdict, key facts, "before you pay" tip | On device (`PREFER_ON_DEVICE`) | What a buyer is checking stays private; free and instant on Chrome |

On phones and browsers without Gemini Nano, steps 1 and 5 run in the cloud instead, with the same code and schema.

Other AI jobs:

| Job | Inference mode | Why there |
|---|---|---|
| Review text check: name-calling, personal info, vague; suggests calmer wording | `PREFER_ON_DEVICE` | The draft stays on the buyer's device and is checked while they type. Works offline. |
| Proof triage: labels each screenshot ("Payment receipt · ₦45,000") and warns if it shows personal details | `PREFER_ON_DEVICE` (image input) | Instant and private, before anything is uploaded |
| "What buyers say" summary of approved reviews | `PREFER_ON_DEVICE` | Free and fast on Chrome; phones fall back to the cloud |
| **AI moderator**: checks each proof against the review when it's sent; clear cases go live straight away, unclear ones go to a person | `ONLY_IN_CLOUD` | Several images and careful reading need the larger model |
| Chat check, step 1: hide the buyer's names and addresses | `ONLY_ON_DEVICE` (+ regex for phone/account numbers) | Personal details never reach the cloud |
| Chat check, step 2: warning signs | `ONLY_IN_CLOUD`, falls back to `ONLY_ON_DEVICE` offline | In our tests Nano false-alarmed on clean chats (`docs/m0-findings.md`), so the cloud is the default. Offline, Nano still gives a labelled "quick check" |

Every AI result shows a chip saying where it ran ("On your device" / "In the cloud"), taken from the SDK's `inferenceSource`. Desktop Chrome with Gemini Nano runs the on-device jobs locally; phones and other browsers get the same features from the cloud. One schema (`shared/schemas/*.json`) drives both the cloud `responseJsonSchema` and Nano's `responseConstraint`.

Other Firebase products: **Firestore** (sellers, reviews, proof images, moderator list), **Authentication** (invisible anonymous sessions for reviewers, Google sign-in for moderators), **App Check**, **Hosting**.

## Keeping on-device AI honest
Gemini Nano is fast and private but over-flags. In our tests it raised false alarms on every clean chat, called "terrible service" an insult, and said a plain chat screenshot showed an account number. So the model suggests and simple rules on the device confirm: a warning only shows if the matching words or a real number pattern are actually there, and for screenshots the model must quote what it saw. The seller verdict ("Good track record", "Problems reported" …) is computed from the reviews themselves; the AI only explains it.

## Hard rules
- The app never calls anyone a scammer and never says a seller is safe. Prompts enforce this, and the review check steers reviewers to describe what happened.
- Phone numbers, account numbers and emails are removed from review text on the device before it's sent (`web/src/handles.ts`).
- Reviewers stay anonymous. Proofs are unlisted until approved, and rejected proofs are deleted.
- Only moderators can approve reviews or change a seller's rating and confirmed names (`firestore.rules`).

## Repo layout
```
web/          the website (Vite + TypeScript, no framework)
  src/ai.ts       all Firebase AI Logic calls (hybrid routing)
  src/data.ts     Firestore (sellers, reviews, proof images)
  src/main.ts     pages: search, seller, write a review, moderation
  src/redact.ts   on-device "cover details" tool
shared/       prompts, JSON schemas, model names, app name, logo
firestore.rules, firestore.indexes.json, firebase.json
extension/    M0 probe that proved hybrid inference in a Chrome side panel (not part of the submission)
docs/         setup notes, M0 findings, demo script
```

## Run it
```bash
pnpm install
cp web/src/firebase.config.example.ts web/src/firebase.config.local.ts   # fill in
pnpm dev            # http://localhost:5173
```
The browser console prints an App Check debug token on first load. Register it in Firebase → App Check → Manage debug tokens.

Firebase console, once:
1. Authentication → Sign-in method: enable **Anonymous** and **Google**.
2. Firestore: add a document in collection `admins` whose **ID is your Google email** (any field, e.g. `role: admin`). That account can moderate at `/#/admin`.

Deploy: `npx firebase-tools login`, then `pnpm release` (hosting, Firestore rules and indexes). Runs on the free Spark plan..

On-device AI needs desktop Chrome with Gemini Nano. Use **Set up on-device AI** in the header. Everywhere else the app uses the cloud.
