// All AI goes through Firebase AI Logic. Routing (approved in docs/m0-findings.md):
// - Red flags and proof checks run in the cloud by default (Nano false-alarmed on clean chats).
// - On-device Nano masks the buyer's personal details before the cloud sees the chat,
//   and is the fallback when the cloud can't be reached (labeled "less accurate").
// - Verify seller is cloud only (Google Search grounding).
import {
  getGenerativeModel, InferenceMode, type GenerativeModel, type GroundingMetadata, type Part,
} from "firebase/ai";
import { ai } from "./firebase";
import models from "../../shared/models.json";
import redFlags from "../../shared/red-flags.json";
import proofSigns from "../../shared/proof-signs.json";
import extractionSchemaRaw from "../../shared/schemas/extraction.json";
import maskSchemaRaw from "../../shared/schemas/mask.json";
import proofSchemaRaw from "../../shared/schemas/proof.json";
import verifySchemaRaw from "../../shared/schemas/verify-seller.json";
import extractPrompt from "../../shared/prompts/extract.md?raw";
import maskPrompt from "../../shared/prompts/mask.md?raw";
import proofPrompt from "../../shared/prompts/proof.md?raw";
import verifyPrompt from "../../shared/prompts/verify-seller.md?raw";
import { maskChat, maskTerms, detectLanguage, phraseFlags, LONG_CHAT_CHARS, type Masked } from "./privacy";

type Mode = (typeof InferenceMode)[keyof typeof InferenceMode];
export type Source = "on_device" | "in_cloud";
const strip = ({ $comment, ...rest }: any) => rest;
const extractionSchema = strip(extractionSchemaRaw);
const maskSchema = strip(maskSchemaRaw);
const proofSchema = strip(proofSchemaRaw);
const verifySchema = strip(verifySchemaRaw);

// ---------- On-device model status ----------

export type NanoStatus = "available" | "downloadable" | "downloading" | "unavailable";
const LANG = { expectedInputs: [{ type: "text", languages: ["en"] }], expectedOutputs: [{ type: "text", languages: ["en"] }] };

export async function nanoStatus(): Promise<NanoStatus> {
  const LM = (globalThis as any).LanguageModel;
  if (!LM) return "unavailable";
  try {
    return await LM.availability(LANG);
  } catch {
    return "unavailable";
  }
}

let nanoReady: Promise<boolean> | null = null;
/** Download (if needed) and warm Nano. Must be called from a click. */
export function initNano(onProgress?: (p: number) => void): Promise<boolean> {
  nanoReady ??= hybrid(InferenceMode.PREFER_ON_DEVICE, models.cloudModels.extract, extractionSchema)
    .initializeDeviceModel(onProgress)
    .then(() => true)
    .catch((e) => {
      console.warn("Nano init failed", e);
      nanoReady = null;
      return false;
    });
  return nanoReady;
}

// ---------- Model factory ----------

function hybrid(mode: Mode, cloudModel: string, schema: object, opts: { image?: boolean; tools?: any[] } = {}): GenerativeModel {
  return getGenerativeModel(ai, {
    mode,
    inCloudParams: {
      model: cloudModel,
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema as any },
      ...(opts.tools ? { tools: opts.tools } : {}),
    },
    onDeviceParams: {
      createOptions: {
        expectedInputs: opts.image ? [{ type: "text", languages: ["en"] }, { type: "image" }] : LANG.expectedInputs,
        expectedOutputs: LANG.expectedOutputs,
      } as any,
      promptOptions: { responseConstraint: schema as any },
    },
  });
}

function parseJson(text: string): any {
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error("The model's answer wasn't readable. Try again.");
  }
}

type Run = { json: any; source: Source; ms: number; grounding?: GroundingMetadata };
async function run(model: GenerativeModel, parts: string | (string | Part)[]): Promise<Run> {
  const t0 = performance.now();
  const res = await model.generateContent(parts as any);
  const r = res.response;
  return {
    json: parseJson(r.text()),
    source: (r.inferenceSource as Source) ?? "in_cloud",
    ms: Math.round(performance.now() - t0),
    grounding: r.candidates?.[0]?.groundingMetadata,
  };
}

/**
 * Cloud first. If offline or the cloud call fails, fall back to Nano when it's ready.
 * Returns why it ran where it did, for the "where this ran" chip.
 */
async function cloudThenDevice(model: (m: Mode) => GenerativeModel, parts: string | (string | Part)[], cloudReason: string) {
  const nano = await nanoStatus();
  if (!navigator.onLine) {
    if (nano !== "available") throw new OfflineError();
    return { ...(await run(model(InferenceMode.ONLY_ON_DEVICE), parts)), reason: "You're offline, so this ran on your device.", fallback: true };
  }
  try {
    return { ...(await run(model(InferenceMode.ONLY_IN_CLOUD), parts)), reason: cloudReason, fallback: false };
  } catch (e) {
    if (nano !== "available") throw e;
    console.warn("Cloud failed, using on-device", e);
    const detail = import.meta.env.DEV ? ` (dev: ${String((e as any)?.message ?? e).slice(0, 160)})` : "";
    return { ...(await run(model(InferenceMode.ONLY_ON_DEVICE), parts)), reason: `The cloud couldn't be reached, so this ran on your device.${detail}`, fallback: true };
  }
}

export class OfflineError extends Error {
  constructor() {
    super("You're offline and this browser has no built-in AI model. Connect to the internet and try again.");
  }
}

// ---------- 1. Check a chat ----------

export type Flag = { id: string; evidence: string; label: string; weight: number; local?: boolean };
export type Seller = {
  accountNumber: string | null; bankName: string | null; accountName: string | null; phone: string | null;
  handle: string | null; businessName: string | null; item: string | null; amount: number | null;
};
export type ChatResult = {
  flags: Flag[];
  seller: Seller;
  language: string;
  source: Source;
  ms: number;
  reason: string;
  fallback: boolean;
  masked: Masked | null; // null for screenshots (sent as they are)
  maskedOnDevice: boolean;
};

const flagInfo = new Map(redFlags.flags.map((f) => [f.id, f]));
const flagList = redFlags.flags.map((f) => `- ${f.id}: ${f.label}`).join("\n");

/** Ask Nano for the buyer's names and addresses so they never reach the cloud. */
async function maskWithNano(m: Masked): Promise<boolean> {
  if ((await nanoStatus()) !== "available" || m.text.length > 24000) return false;
  try {
    const model = hybrid(InferenceMode.ONLY_ON_DEVICE, models.cloudModels.extract, maskSchema);
    const r = await Promise.race([
      run(model, maskPrompt.replace("{{CHAT}}", m.text)),
      new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 9000)),
    ]);
    m.text = maskTerms(m.text, r.json.names ?? [], "[NAME]", (n) => (m.counts.names += n));
    m.text = maskTerms(m.text, r.json.addresses ?? [], "[ADDRESS]", (n) => (m.counts.addresses += n));
    return true;
  } catch (e) {
    console.warn("On-device masking skipped", e);
    return false;
  }
}

export async function checkChat(input: { text?: string; images?: File[]; myName?: string }): Promise<ChatResult> {
  let masked: Masked | null = null;
  let maskedOnDevice = false;
  let parts: string | (string | Part)[];
  let reason: string;

  if (input.text?.trim()) {
    masked = maskChat(input.text, input.myName);
    maskedOnDevice = await maskWithNano(masked);
    parts = extractPrompt.replace("{{FLAGS}}", flagList).replace("{{CHAT}}", masked.text);
    const lang = detectLanguage(input.text);
    reason = lang
      ? `${lang} detected, so this went to the cloud model, which reads it better.`
      : input.text.length > LONG_CHAT_CHARS
        ? "Long chat, so this went to the cloud model."
        : "Red flags are checked in the cloud for accuracy. Your details were hidden first.";
  } else if (input.images?.length) {
    const imgs = await Promise.all(input.images.slice(0, 4).map(toInlineData));
    parts = [extractPrompt.replace("{{FLAGS}}", flagList).replace("{{CHAT}}", "(The chat is in the attached screenshots, in order.)"), ...imgs];
    reason = "Screenshots go to the cloud model as they are. Paste the chat as text to hide your details first.";
  } else {
    throw new Error("Paste a chat or add a screenshot first.");
  }

  const r = await cloudThenDevice((m) => hybrid(m, models.cloudModels.extract, extractionSchema, { image: !!input.images?.length && !input.text }), parts, reason);

  let flags: Flag[] = (r.json.flags ?? [])
    .filter((f: any) => flagInfo.has(f.id))
    .map((f: any) => ({ ...flagInfo.get(f.id)!, id: f.id, evidence: f.evidence ?? "" }));
  // Nano over-reports this one (6 times, 3 correct, in M0), and it's the most damaging to a seller,
  // so on-device we only keep it when the phrase check below also finds it.
  if (r.source === "on_device") flags = flags.filter((f) => f.id !== "third_party_account");
  // Phrase checks on the device catch the clearest signals whatever the model said.
  if (input.text) {
    for (const p of phraseFlags(input.text)) {
      if (!flags.some((f) => f.id === p.id)) flags.push({ ...flagInfo.get(p.id)!, id: p.id, evidence: p.evidence, local: true });
    }
  }
  // Deterministic check: two different account numbers from the seller.
  if (masked && masked.sellerAccounts.length > 1 && !flags.some((f) => f.id === "account_change")) {
    flags.push({ ...flagInfo.get("account_change")!, id: "account_change", local: true,
      evidence: `Account numbers ending ${masked.sellerAccounts.map((a) => a.slice(-4)).join(" and ")} both appear in the chat.` });
  }
  // Dedupe by id, keep first evidence.
  flags = flags.filter((f, i) => flags.findIndex((g) => g.id === f.id) === i);

  const seller: Seller = { ...r.json.seller };
  // DEMO labels in test data aren't names.
  for (const k of ["accountName", "businessName", "handle"] as const) {
    const v = seller[k]?.replace(/\bDEMO\b/g, "").trim();
    seller[k] = v ? v : null;
  }
  // Regex is more reliable than either model at pulling 10-digit numbers.
  const nuban = seller.accountNumber?.replace(/\D/g, "");
  if (masked && (!nuban || nuban.length !== 10)) seller.accountNumber = masked.sellerAccounts.at(-1) ?? null;
  if (masked && !seller.phone) seller.phone = masked.sellerPhones[0] ?? null;

  return { flags, seller, language: r.json.language, source: r.source, ms: r.ms, reason: r.reason, fallback: r.fallback, masked, maskedOnDevice };
}

// ---------- 2. Verify seller (cloud + Google Search) ----------

export type VerifyResult = {
  mentions: { what: string; tone: "complaint" | "positive" | "neutral"; source: string }[];
  price: { typicalLow: number | null; typicalHigh: number | null; verdict: string; note: string };
  summary: string;
  sources: { title: string; uri: string }[];
  searchWidget: string | null; // Google Search suggestions; must be shown when grounding is used
  ms: number;
};

export async function verifySeller(s: Partial<Seller>): Promise<VerifyResult> {
  if (!navigator.onLine) throw new Error("Verify seller searches the web, so it needs an internet connection.");
  const seller = [s.handle && `Instagram/handle: ${s.handle}`, s.businessName && `Business name: ${s.businessName}`, s.phone && `Phone: ${s.phone}`]
    .filter(Boolean).join("; ") || "unknown";
  const prompt = verifyPrompt
    .replace("{{TODAY}}", new Date().toISOString().slice(0, 10))
    .replace("{{SELLER}}", seller)
    .replace("{{ITEM}}", s.item || "unknown")
    .replace("{{PRICE}}", s.amount ? `₦${s.amount.toLocaleString("en-NG")}` : "unknown");
  const model = hybrid(InferenceMode.ONLY_IN_CLOUD, models.cloudModels.verifySeller, verifySchema, { tools: [{ googleSearch: {} }] });
  const r = await run(model, prompt);
  const g = r.grounding;
  const sources = (g?.groundingChunks ?? [])
    .map((c) => c.web)
    .filter((w): w is { uri: string; title: string } => !!w?.uri)
    .map((w) => ({ uri: w.uri, title: w.title || new URL(w.uri).hostname }));
  return {
    mentions: r.json.mentions ?? [],
    price: r.json.price ?? { typicalLow: null, typicalHigh: null, verdict: "unknown", note: "" },
    summary: r.json.summary ?? "",
    sources: sources.filter((s, i) => sources.findIndex((t) => t.uri === s.uri) === i),
    searchWidget: g?.searchEntryPoint?.renderedContent ?? null,
    ms: r.ms,
  };
}

// ---------- 3. Proof-of-payment check ----------

export type Sign = { id: string; detail: string; label: string; local?: boolean };
export type ProofResult = {
  readable: boolean;
  details: { amount: number | null; senderName: string | null; recipientName: string | null; recipientAccount: string | null; bank: string | null; reference: string | null; dateTime: string | null };
  signs: Sign[];
  source: Source;
  ms: number;
  reason: string;
  fallback: boolean;
};
const signInfo = new Map(proofSigns.signs.map((s) => [s.id, s]));
const signList = proofSigns.signs.filter((s) => !["recipient_mismatch", "amount_mismatch"].includes(s.id)).map((s) => `- ${s.id}: ${s.label}`).join("\n");

export async function checkProof(file: File, expect: { amount?: number; accountLast4?: string }): Promise<ProofResult> {
  const img = await toInlineData(file);
  const r = await cloudThenDevice(
    (m) => hybrid(m, models.cloudModels.extract, proofSchema, { image: true }),
    [proofPrompt.replace("{{SIGNS}}", signList), img],
    "Receipts are checked in the cloud for accuracy. Nothing is saved.",
  );
  const d = r.json.details ?? {};
  const signs: Sign[] = (r.json.signs ?? [])
    .filter((s: any) => signInfo.has(s.id))
    .map((s: any) => ({ id: s.id, detail: s.detail ?? "", label: signInfo.get(s.id)!.label }));
  // Compared on this device: what the vendor expects never leaves the browser.
  if (expect.amount && typeof d.amount === "number" && Math.abs(d.amount - expect.amount) >= 1) {
    signs.push({ id: "amount_mismatch", local: true, label: signInfo.get("amount_mismatch")!.label,
      detail: `Receipt shows ₦${d.amount.toLocaleString("en-NG")}, you expect ₦${expect.amount.toLocaleString("en-NG")}.` });
  }
  const shown = (d.recipientAccount ?? "").replace(/\D/g, "");
  if (expect.accountLast4 && shown.length >= 4 && !shown.endsWith(expect.accountLast4)) {
    signs.push({ id: "recipient_mismatch", local: true, label: signInfo.get("recipient_mismatch")!.label,
      detail: `Receipt account ends in ${shown.slice(-4)}, yours ends in ${expect.accountLast4}.` });
  }
  return { readable: r.json.readable !== false, details: d, signs, source: r.source, ms: r.ms, reason: r.reason, fallback: r.fallback };
}

// ---------- helpers ----------

/** Downscale to ≤1600px JPEG (smaller upload, and Nano accepts JPEG/PNG only). */
async function toInlineData(file: File | Blob): Promise<Part> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await c.convertToBlob({ type: "image/jpeg", quality: 0.9 });
  const b64 = await new Promise<string>((res) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(",")[1]);
    fr.readAsDataURL(blob);
  });
  return { type: "inlineData", inlineData: { mimeType: "image/jpeg", data: b64 } };
}
