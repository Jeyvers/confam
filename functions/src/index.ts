// Non-AI backend: Paystack account-name lookup, hashed seller fingerprints, reviews.
// All AI runs in the browser through Firebase AI Logic. Raw account and phone numbers
// are never stored: only HMAC-SHA256 fingerprints keyed with a server-side pepper.
import { onCall, HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2";
import { defineSecret } from "firebase-functions/params";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, Timestamp } from "firebase-admin/firestore";
import { createHmac } from "node:crypto";

initializeApp();
const db = getFirestore();
const PAYSTACK_SECRET_KEY = defineSecret("PAYSTACK_SECRET_KEY");
const HASH_PEPPER = defineSecret("HASH_PEPPER");

setGlobalOptions({ region: "europe-west1", maxInstances: 10 });
const opts = { enforceAppCheck: true, secrets: [PAYSTACK_SECRET_KEY, HASH_PEPPER] };

const FLAG_IDS = new Set([
  "pay_first_pressure", "urgency", "third_party_account", "no_refund",
  "name_contradiction", "account_change", "too_good_price", "extra_fees",
]);
const OUTCOMES = ["received", "not_received", "not_as_described"] as const;
type Outcome = (typeof OUTCOMES)[number];
// Reviews from buyers who checked the account here before paying count three times.
const CHECKED_FIRST_WEIGHT = 3;
// Paystack's test bank. Test keys resolve only this bank (see docs/m0-findings.md).
const TEST_BANK = { name: "Paystack Test Bank (DEMO)", code: "001" };

const hmac = (s: string) => createHmac("sha256", HASH_PEPPER.value()).update(s).digest("hex").slice(0, 32);
const isTestKey = () => PAYSTACK_SECRET_KEY.value().startsWith("sk_test_");

function uid(req: CallableRequest): string {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign-in required.");
  return req.auth.uid;
}

function normalisePhone(p: unknown): string | null {
  if (typeof p !== "string") return null;
  const d = p.replace(/\D/g, "");
  if (/^0[789][01]\d{8}$/.test(d)) return "234" + d.slice(1);
  if (/^234[789][01]\d{8}$/.test(d)) return d;
  return null;
}

async function paystack(path: string) {
  const r = await fetch(`https://api.paystack.co${path}`, {
    headers: { Authorization: `Bearer ${PAYSTACK_SECRET_KEY.value()}` },
  });
  return { status: r.status, body: (await r.json().catch(() => ({}))) as any };
}

let bankCache: { name: string; code: string }[] | null = null;

export const listBanks = onCall(opts, async (req) => {
  uid(req);
  if (!bankCache) {
    const { status, body } = await paystack("/bank?country=nigeria&perPage=500");
    if (status !== 200 || !Array.isArray(body.data)) throw new HttpsError("unavailable", "Bank list unavailable.");
    const seen = new Set<string>();
    bankCache = body.data
      .filter((b: any) => b.active !== false && b.code && !seen.has(b.code) && seen.add(b.code))
      .map((b: any) => ({ name: String(b.name), code: String(b.code) }))
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
  }
  return { banks: isTestKey() ? [TEST_BANK, ...bankCache!] : bankCache, demo: isTestKey() };
});

function historyFrom(doc: FirebaseFirestore.DocumentData | undefined) {
  const d = doc ?? {};
  return {
    checks: d.checks ?? 0,
    firstSeen: d.firstSeen ? (d.firstSeen as Timestamp).toDate().toISOString() : null,
    flagCounts: d.flagCounts ?? {},
    reviews: {
      received: d.reviews?.received ?? 0,
      not_received: d.reviews?.not_received ?? 0,
      not_as_described: d.reviews?.not_as_described ?? 0,
      checkedFirst: d.reviews?.checkedFirst ?? 0,
      // Weighted: checked-first reviews count CHECKED_FIRST_WEIGHT times.
      weightedGood: d.reviews?.weightedGood ?? 0,
      weightedBad: d.reviews?.weightedBad ?? 0,
    },
  };
}

export const lookupAccount = onCall(opts, async (req) => {
  const user = uid(req);
  const { accountNumber, bankCode, phone, flags } = (req.data ?? {}) as Record<string, unknown>;
  if (typeof accountNumber !== "string" || !/^\d{10}$/.test(accountNumber))
    throw new HttpsError("invalid-argument", "Account number must be 10 digits.");
  if (typeof bankCode !== "string" || !/^[\w-]{2,12}$/.test(bankCode))
    throw new HttpsError("invalid-argument", "Choose a bank.");

  // 1. Account name from Paystack. 422 means "couldn't confirm", never a warning about the seller.
  const { status, body } = await paystack(`/bank/resolve?account_number=${accountNumber}&bank_code=${encodeURIComponent(bankCode)}`);
  const accountName: string | null = status === 200 ? body.data?.account_name ?? null : null;

  // 2. Fingerprints. Only hashes are stored.
  const sellerId = hmac(`acct:${bankCode}:${accountNumber}`);
  const phoneNorm = normalisePhone(phone);
  const phoneId = phoneNorm ? hmac(`phone:${phoneNorm}`) : null;
  const cleanFlags = Array.isArray(flags) ? [...new Set(flags.filter((f) => typeof f === "string" && FLAG_IDS.has(f)))] : [];

  const sellerRef = db.doc(`sellers/${sellerId}`);
  const checkRef = db.doc(`checks/${user}_${sellerId}`);
  const phoneRef = phoneId ? db.doc(`phones/${phoneId}`) : null;

  const result = await db.runTransaction(async (tx) => {
    const [seller, prevCheck, phoneDoc] = await Promise.all([
      tx.get(sellerRef), tx.get(checkRef), phoneRef ? tx.get(phoneRef) : Promise.resolve(null),
    ]);
    const before = historyFrom(seller.data());
    const otherAccountsOnPhone = phoneDoc?.exists
      ? ((phoneDoc.data()!.accounts ?? []) as string[]).filter((a) => a !== sellerId).length
      : 0;

    // Count each buyer once per seller, so refreshing doesn't inflate the numbers.
    if (!prevCheck.exists) {
      const update: Record<string, unknown> = { checks: FieldValue.increment(1), lastChecked: FieldValue.serverTimestamp() };
      if (!seller.exists) update.firstSeen = FieldValue.serverTimestamp();
      for (const f of cleanFlags) update[`flagCounts.${f}`] = FieldValue.increment(1);
      tx.set(sellerRef, update, { merge: true });
      tx.set(checkRef, { uid: user, sellerId, at: FieldValue.serverTimestamp() });
    }
    if (phoneRef) tx.set(phoneRef, { accounts: FieldValue.arrayUnion(sellerId) }, { merge: true });
    return { before, otherAccountsOnPhone };
  });

  return {
    status: accountName ? "ok" : "not_confirmed",
    accountName,
    demo: isTestKey(),
    sellerId,
    history: result.before,
    otherAccountsOnPhone: result.otherAccountsOnPhone,
  };
});

export const addReview = onCall(opts, async (req) => {
  const user = uid(req);
  const { sellerId, outcome } = (req.data ?? {}) as { sellerId?: unknown; outcome?: unknown };
  if (typeof sellerId !== "string" || !/^[0-9a-f]{32}$/.test(sellerId)) throw new HttpsError("invalid-argument", "Bad seller.");
  if (!OUTCOMES.includes(outcome as Outcome)) throw new HttpsError("invalid-argument", "Bad outcome.");

  const sellerRef = db.doc(`sellers/${sellerId}`);
  const reviewRef = db.doc(`reviews/${user}_${sellerId}`);
  const checkRef = db.doc(`checks/${user}_${sellerId}`);

  return db.runTransaction(async (tx) => {
    const [seller, prev, check] = await Promise.all([tx.get(sellerRef), tx.get(reviewRef), tx.get(checkRef)]);
    if (!seller.exists) throw new HttpsError("not-found", "Check the account first.");
    const checkedFirst = check.exists;
    const w = checkedFirst ? CHECKED_FIRST_WEIGHT : 1;
    // Net change per counter; one review per buyer per seller, so an earlier one is replaced.
    const delta: Record<string, number> = {};
    const add = (k: string, n: number) => { delta[k] = (delta[k] ?? 0) + n; };
    const bump = (o: Outcome, cf: boolean, sign: 1 | -1) => {
      add(`reviews.${o}`, sign);
      if (cf) add("reviews.checkedFirst", sign);
      add(o === "received" ? "reviews.weightedGood" : "reviews.weightedBad", sign * (cf ? CHECKED_FIRST_WEIGHT : 1));
    };
    if (prev.exists) {
      const p = prev.data()!;
      if (p.outcome === outcome) return { ok: true, checkedFirst, weight: w };
      bump(p.outcome, !!p.checkedFirst, -1);
    }
    bump(outcome as Outcome, checkedFirst, 1);
    const update: Record<string, unknown> = {};
    for (const [k, n] of Object.entries(delta)) if (n) update[k] = FieldValue.increment(n);
    tx.update(sellerRef, update);
    tx.set(reviewRef, { uid: user, sellerId, outcome, checkedFirst, at: FieldValue.serverTimestamp() });
    return { ok: true, checkedFirst, weight: w };
  });
});
