// Firestore and Storage. Security rules (firestore.rules, storage.rules) are the real gatekeepers:
// anyone can read sellers and APPROVED reviews; only moderators can approve.
import {
  collection, doc, getDoc, getDocs, query, where, orderBy, limit, setDoc, updateDoc, writeBatch,
  serverTimestamp, increment, arrayUnion, Timestamp,
} from "firebase/firestore";
import { deleteDoc } from "firebase/firestore";
import { db, ensureSession, auth } from "./firebase";
import { key, type Platform } from "./handles";
import type { AgentResult, ProofTriage, Screen } from "./ai";

export type HistoryEntry = { name: string; platform: string; source: "reviewer" | "agent"; evidence?: string };
export type Seller = {
  id: string;
  platform: Platform;
  handle: string;
  displayName: string | null;
  handles: string[]; // confirmed names (current + moderator-approved earlier ones), searchable
  aka: string[]; // earlier names the agent found, searchable, labelled "found by AI"
  history: HistoryEntry[];
  approvedCount: number;
  ratingSum: number;
  agent?: AgentResult & { checkedAt: Timestamp };
};

export type Outcome = "as_described" | "not_as_described" | "never_delivered" | "late" | "other";
export const OUTCOMES: Record<Outcome, string> = {
  as_described: "Got what I ordered",
  not_as_described: "Not what I ordered",
  never_delivered: "Paid, never delivered",
  late: "Came very late",
  other: "Something else",
};
export type Proof = { path: string; url: string; kind: ProofTriage["kind"] | null; caption: string | null };
export type Review = {
  id: string;
  sellerId: string;
  sellerHandle: string;
  platform: Platform;
  rating: number;
  outcome: Outcome;
  item: string;
  amount: number | null;
  text: string;
  oldNames: string[];
  proofs: Proof[];
  status: "pending" | "approved" | "rejected";
  rejectReason?: string;
  approvedBy?: "ai" | "moderator";
  screen?: Screen;
  createdAt?: Timestamp;
  textCheckedOn?: string;
};

const sellers = collection(db, "sellers");
const reviews = collection(db, "reviews");
const asSeller = (d: any): Seller => ({ id: d.id, ...d.data() });
const asReview = (d: any): Review => ({ id: d.id, ...d.data() });

/** Every seller filed under any of these names, confirmed or agent-found. */
export async function findSellers(names: string[]): Promise<Seller[]> {
  const keys = [...new Set(names.map(key).filter(Boolean))].slice(0, 30);
  if (!keys.length) return [];
  const [a, b] = await Promise.all([
    getDocs(query(sellers, where("handles", "array-contains-any", keys))),
    getDocs(query(sellers, where("aka", "array-contains-any", keys))),
  ]);
  const out = new Map<string, Seller>();
  for (const d of [...a.docs, ...b.docs]) out.set(d.id, asSeller(d));
  return [...out.values()];
}

export async function getSeller(id: string): Promise<Seller | null> {
  const d = await getDoc(doc(sellers, id));
  return d.exists() ? asSeller(d) : null;
}

export async function recentSellers(): Promise<Seller[]> {
  const q = query(sellers, where("approvedCount", ">", 0), orderBy("approvedCount", "desc"), limit(8));
  return (await getDocs(q)).docs.map(asSeller);
}

function agentFields(agent: AgentResult) {
  const names = agent.previousNames.map((p) => ({ ...p, k: key(p.name) })).filter((p) => p.k.length >= 3);
  return {
    agent: { ...agent, checkedAt: serverTimestamp() },
    aka: [...new Set(names.map((p) => p.k))].slice(0, 20),
    history: names.map(({ k, ...p }): HistoryEntry => ({ name: p.name, platform: p.platform, source: "agent", evidence: p.evidence })),
  };
}

export async function createSeller(platform: Platform, handle: string, agent: AgentResult | null): Promise<string> {
  await ensureSession();
  const id = `${platform}_${handle}`;
  const existing = await getSeller(id);
  if (existing) return id;
  await setDoc(doc(sellers, id), {
    platform, handle, displayName: agent?.displayName ?? null,
    handles: [key(handle)], aka: [], history: [], approvedCount: 0, ratingSum: 0,
    createdAt: serverTimestamp(),
    ...(agent ? agentFields(agent) : {}),
  });
  return id;
}

/** Cache what the agent found on the seller, so the next visitor doesn't wait for it. */
export async function saveAgent(sellerId: string, agent: AgentResult) {
  await ensureSession();
  const s = await getSeller(sellerId);
  const keep = (s?.history ?? []).filter((h) => h.source === "reviewer");
  const f = agentFields(agent);
  await updateDoc(doc(sellers, sellerId), { ...f, history: [...keep, ...f.history], updatedAt: serverTimestamp() });
}

export async function approvedReviews(sellerIds: string[]): Promise<Review[]> {
  if (!sellerIds.length) return [];
  const q = query(reviews, where("sellerId", "in", sellerIds.slice(0, 10)), where("status", "==", "approved"));
  const list = (await getDocs(q)).docs.map(asReview);
  return list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

export const newReviewId = () => doc(reviews).id;

// Proof images live in Firestore (compressed JPEG data URLs, one doc each) so the app runs on the
// free Spark plan. Doc IDs are random and can't be listed; they're only linked from approved reviews.
const proofDocs = collection(db, "proofs");
const blobToDataUrl = (b: Blob) => new Promise<string>((res) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.readAsDataURL(b); });

export async function saveProof(reviewId: string, dataUrl: string): Promise<{ path: string; url: string }> {
  const user = await ensureSession();
  const d = doc(proofDocs);
  await setDoc(d, { reviewId, data: dataUrl, authorUid: user.uid, createdAt: serverTimestamp() });
  return { path: d.id, url: "" };
}
export { blobToDataUrl };

const srcCache = new Map<string, Promise<string>>();
/** The image source for a proof (fetched once from Firestore). */
export function proofSrc(p: Proof): Promise<string> {
  if (p.url) return Promise.resolve(p.url);
  if (!srcCache.has(p.path)) srcCache.set(p.path, getDoc(doc(proofDocs, p.path)).then((d) => (d.data()?.data as string) ?? ""));
  return srcCache.get(p.path)!;
}

/** status "approved" only when the AI pre-check said so; anything else waits for a moderator. */
export async function submitReview(r: Omit<Review, "status" | "createdAt">, status: "pending" | "approved") {
  const user = await ensureSession();
  const { id, ...data } = r;
  await setDoc(doc(reviews, id), { ...data, status, ...(status === "approved" ? { approvedBy: "ai" } : {}), authorUid: user.uid, createdAt: serverTimestamp() });
  if (status !== "approved") return;
  // The review is saved. Updating the seller's totals must never turn that into an error for the buyer.
  try { await bumpSeller(r); } catch (e) { console.warn("Couldn't update seller totals", e); }
}

async function bumpSeller(r: Omit<Review, "status" | "createdAt">) {
  const old = r.oldNames.map((n) => ({ name: n, k: key(n) })).filter((n) => n.k.length >= 3);
  await updateDoc(doc(sellers, r.sellerId), {
    approvedCount: increment(1),
    ratingSum: increment(r.rating),
    updatedAt: serverTimestamp(),
    ...(old.length
      ? {
          aka: arrayUnion(...old.map((n) => n.k)),
          history: arrayUnion(...old.map((n): HistoryEntry => ({ name: n.name, platform: r.platform, source: "reviewer" }))),
        }
      : {}),
  });
}

/** Everything this browser's reviewer has sent (any status), for their points page. */
export async function myReviews(): Promise<Review[]> {
  const user = await ensureSession();
  const list = (await getDocs(query(reviews, where("authorUid", "==", user.uid)))).docs.map(asReview);
  return list.sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

// ---------- moderators ----------

export async function isAdmin(): Promise<boolean> {
  const email = auth.currentUser?.email;
  if (!email) return false;
  try {
    return (await getDoc(doc(db, "admins", email))).exists();
  } catch {
    return false;
  }
}

export async function pendingReviews(): Promise<Review[]> {
  const list = (await getDocs(query(reviews, where("status", "==", "pending")))).docs.map(asReview);
  return list.sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));
}

export const saveScreen = (id: string, screen: Screen) => updateDoc(doc(reviews, id), { screen });

export async function approve(r: Review) {
  const b = writeBatch(db);
  b.update(doc(reviews, r.id), { status: "approved", approvedBy: "moderator", approvedAt: serverTimestamp() });
  const old = r.oldNames.map((n) => ({ name: n, k: key(n) })).filter((n) => n.k.length >= 3);
  b.update(doc(sellers, r.sellerId), {
    approvedCount: increment(1),
    ratingSum: increment(r.rating),
    ...(old.length
      ? {
          handles: arrayUnion(...old.map((n) => n.k)),
          history: arrayUnion(...old.map((n): HistoryEntry => ({ name: n.name, platform: r.platform, source: "reviewer" }))),
        }
      : {}),
  });
  await b.commit();
}

export async function reject(r: Review, reason: string) {
  await updateDoc(doc(reviews, r.id), { status: "rejected", rejectReason: reason });
  // Rejected proofs are deleted; the review text stays for the record.
  await Promise.all(r.proofs.map((p) => deleteDoc(doc(proofDocs, p.path)).catch(() => {})));
}
