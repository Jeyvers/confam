# Devpost submission text

**Tagline:** Check the seller before you send money. Real buyer reviews of Instagram and TikTok sellers, backed by proof, with an AI agent that tracks a seller's name changes.

## Inspiration
In Nigeria, 83% of consumers have bought directly through social media, and 57% of scam victims say the scam happened on social media (Visa Stay Secure 2026). In Nigeria, a huge share of shopping happens in Instagram and TikTok DMs and is paid by bank transfer, with no buyer protection. When a buyer gets burnt, they post a warning, and the seller changes their handle and starts again. The next buyer has no way of knowing. We wanted one place where a buyer can type a handle and see what real buyers experienced, under every name that seller has used.

## What it does
- **Search a seller.** Paste an @handle or profile link, or upload a screenshot. AI on the device reads who the seller is.
- **Hybrid seller agent.** It reads the seller from a screenshot on the device, finds reviews under the handle and under every earlier name reviewers have reported, so a new handle can't hide old reviews, then on-device Gemini Nano writes the buyer a short brief: the verdict, the key facts and a "before you pay" tip. (An optional cloud step with Google Search grounding also looks for old names online; it needs a paid Gemini tier, so it's off in the hosted demo.)
- **Reviews with proof.** Every review carries receipts, chats or photos of what arrived, and an AI moderator checks that proof against the review before it goes live; anything unclear waits for a person. If there are no reviews yet, the buyer is invited to write the first one. No sign-up needed.
- **Privacy-first reviewing.** While the buyer writes, on-device AI flags name-calling ("scammer") and personal details and suggests calm, factual wording. It labels each proof screenshot and warns when it shows an account or phone number. The buyer can then black those out in the browser before upload.
- **Check a chat.** For buyers already talking to a seller: paste the chat in English, Pidgin, Yoruba, Igbo or Hausa and get plain-language warning signs (pay-first pressure, someone else's account, surprise fees). Personal details are hidden on the device first.
- **Points, like Google Maps.** Reviewers earn points and levels for published reviews, proof, and especially for adding a seller's earlier names (+15 each), which is how the community catches sellers who rename. Points can be saved to a Google account.
- **Honest when we know nothing.** An unknown username gets a plain "We don't know anything about this account yet" with safety tips, not a made-up verdict.
- **Moderation.** An admin page where a cloud AI pre-check reads each proof against the review and flags signs of editing or mismatches. The human moderator decides.

## How we used Firebase AI Logic (hybrid inference)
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

Each job runs where it makes most sense, and every result shows a chip saying where it ran (from the SDK's `inferenceSource`):

| Job | Mode | Why |
|---|---|---|
| Review text check | PREFER_ON_DEVICE | The draft stays on the buyer's device and is checked while they type. Works offline. |
| Proof screenshot triage (image input) | PREFER_ON_DEVICE | Instant and private, before anything is uploaded |
| "What buyers say" summary | PREFER_ON_DEVICE | Free and fast on Chrome; phones use the cloud |
| Hiding the buyer's details in a chat | ONLY_ON_DEVICE (+ regex) | Personal details never reach the cloud |
| Chat warning signs | Cloud, on-device when offline | We measured Gemini Nano against the cloud on 8 test chats. Nano false-alarmed on every clean chat, so the cloud is the default and Nano is the offline fallback, clearly labelled. |
| **AI moderator**: checks each proof against the review when it's sent; clear cases go live straight away, unclear ones go to a person | ONLY_IN_CLOUD | Several images and careful reading |

One JSON schema per job drives both the cloud `responseJsonSchema` and Nano's `responseConstraint`. Also used: App Check, Firestore, Authentication (invisible anonymous sessions for reviewers, Google sign-in for moderators) and Hosting.

## Challenges
- Keeping on-device AI honest: Gemini Nano called "terrible service" an insult and saw account numbers in screenshots that had none. We now let the model suggest and confirm on the device with simple rules before showing any warning, and the seller verdict is computed from the reviews; the AI only explains it.
- Gemini Nano was fast but over-flagged clean Pidgin chats. We measured it (precision 0.67 vs 1.00 for the cloud) and redesigned the routing around that, instead of trusting the model's own confidence.
- Building trust without accounts: anonymous reviewers, but every review needs proof that AI (or a person, when unclear) checks against the review, and security rules stop anyone from changing a seller's rating by more than one review at a time.
- Staying fair to sellers: the app never calls anyone a scammer or says a seller is safe. It shows what buyers report, with proof.

## What's next
- Seller-side protection: vendors flag fake payment alerts and no-show buyers, visible only to verified sellers.
- Android share-sheet: share a chat or profile straight into the app.
- Community moderators and reviewer reputation.

## Built with
Firebase AI Logic (hybrid inference, Gemini Nano + Gemini cloud models), App Check, Firestore, Firebase Authentication, Firebase Hosting, TypeScript, Vite.
