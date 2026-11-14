# Confam

> Check before you pay. Safety checks for social media purchases in Nigeria.
> (Working name, set in `shared/app.config.json`.)

Entry for **#BuildHybridAI 2026**. Licensed under Apache-2.0.

## Why
In Nigeria, 83% of consumers have bought directly through social media, and 57% of scam victims say the scam happened on social media (Visa Stay Secure 2026). Most social commerce runs on bank transfers, which have no buyer protection.

## What's new
1. **Seller fingerprint**: history follows the bank account, phone and product photos, not the changeable Instagram handle.
2. **Reviews weighted by proof**: "Checked before buying" reviews count most.
3. **Proof-of-payment check** for vendors.

## How Firebase AI Logic is used
_Filled in as we build: hybrid routing, on-device masking, grounding._

## Repo layout
| Path | What |
|---|---|
| `shared/` | App config, model names, prompts, JSON Schemas, red-flag taxonomy |
| `extension/` | Chrome MV3 side panel (TypeScript + Vite) |
| `android/` | Kotlin + Compose app |
| `functions/` | Cloud Functions (non-AI) |
| `demo-data/` | Fictional, DEMO-labeled test data |
| `docs/` | Setup notes and findings |

## Run the extension
```bash
pnpm install
cp extension/src/firebase.config.example.ts extension/src/firebase.config.local.ts  # fill in
pnpm ext:build
```
Chrome → `chrome://extensions` → Developer mode → Load unpacked → `extension/dist`.
See `docs/firebase-setup.md` for Firebase setup.
