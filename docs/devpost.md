# Devpost submission

Live on Devpost: https://devpost.com/software/confam · App: https://confam-af7cc.web.app

**Tagline:** Check the seller before you send money. Real buyer reviews of Instagram and TikTok sellers, backed by proof.

## Inspiration
A lot of people buy from vendors on Instagram and TikTok every day, usually by bank transfer or mobile money, with no buyer protection. There's no way to check if a seller is legit before you pay. I've been in this situation many times: I end up with a bad experience with a seller, but there's no way to save the next person from falling into the same pit. And when a seller collects bad reviews, they simply change their handle and start again.

Confam is one place where a buyer can type a seller's username and see what real buyers experienced, with proof, under every name that seller has used.

## What it does
- **Check a seller.** Type an @username or link, or upload a screenshot of their page. AI on your device reads who the seller is.
- **Reviews with proof.** Every review carries a receipt, chat or photo of what arrived. An AI moderator checks the proof against the review before it goes live; anything unclear waits for a person.
- **A new name can't hide old reviews.** Buyers report a seller's earlier names, and the seller agent pulls reviews from every one of them.
- **A short, honest summary.** On-device Gemini Nano explains what buyers report and gives a "before you pay" tip. If we know nothing about an account, we say so plainly instead of guessing.
- **Private reviewing.** While you write, on-device AI checks your review and reads your proof screenshots, and you can black out personal details in the browser. Nothing leaves your device until you press send.
- **Check a chat.** Already talking to a seller? Paste the chat, in any language, and get plain warning signs (pressure to pay first, someone else's bank account, surprise fees). Your details are hidden on your device first.
- **Points, like Google Maps.** Reviewers earn points and levels for reviews, proof and especially for reporting a seller's old name. Points can be saved to a Google account.

## How we built it: hybrid AI with Firebase AI Logic
The rule is simple: **private jobs run on your device, bigger jobs go to a more powerful AI in the cloud, and if your device can't run AI, Firebase sends it to the cloud automatically.** Every AI result shows a label saying where it ran, taken from the SDK's `inferenceSource`.

| Job | Where it runs | Why |
|---|---|---|
| Read the seller from a screenshot | On device (`PREFER_ON_DEVICE`) | Your screenshot never leaves your device |
| Check your review while you type | On device (`PREFER_ON_DEVICE`) | Your draft stays private, works offline |
| Read and label your proof photos | On device (`PREFER_ON_DEVICE`) | Instant and private, before upload |
| Write the seller summary | On device (`PREFER_ON_DEVICE`) | What you're checking stays private |
| Hide your details in a chat | On device (`ONLY_ON_DEVICE` + simple rules) | Personal details never reach the cloud |
| Spot warning signs in a chat | Cloud, on device when offline | We tested Nano and it raised too many false alarms, so the cloud leads and Nano is the offline backup |
| AI moderator: does the proof match the review? | Cloud (`ONLY_IN_CLOUD`) | Several images and careful reading need the bigger model |

On a laptop with Chrome's Gemini Nano, the private jobs run locally. On a phone without it, the same code runs them in the cloud. One JSON schema per job drives both the cloud `responseJsonSchema` and Nano's `responseConstraint`.

Also used: **App Check**, **Firestore** (sellers, reviews, proof images), **Firebase Authentication** (invisible sessions for reviewers, Google sign-in to save points and for moderators) and **Firebase Hosting**.

## Challenges
- **Keeping on-device AI honest.** Gemini Nano is fast and private but over-flags. In our tests it raised false alarms on every clean chat, called "terrible service" an insult, and saw account numbers in screenshots that had none. So the model suggests and simple rules on the device confirm before any warning is shown. The seller's verdict is calculated from the reviews themselves; the AI only explains it.
- **Trust without accounts.** Anyone can review without signing up, but every review needs proof that AI (or a person) checks, and security rules stop anyone changing a seller's rating by more than one review at a time.
- **Fair to sellers.** Confam itself never calls anyone a scammer or promises a seller is safe. It shows what buyers report, with proof.

## What we learned
Hybrid isn't "on-device when possible". It's deciding job by job: privacy-sensitive work belongs on the device, high-stakes judgement belongs on the bigger model, and you measure before you trust either one.

## What's next
- Optional Google Search step so the agent can also find a seller's old names online (built, switched off for the demo).
- Seller-side protection: vendors flag fake payment alerts.
- Share a chat or profile straight from Instagram or TikTok into the app.

## Built with
firebase-ai-logic · gemini-nano · gemini · firebase · firebase-app-check · cloud-firestore · firebase-authentication · firebase-hosting · chrome · typescript · vite
