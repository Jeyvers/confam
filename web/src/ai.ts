// All AI goes through Firebase AI Logic. Where each job runs, and why:
//
// | Job                         | Mode                 | Why                                                        |
// |-----------------------------|----------------------|------------------------------------------------------------|
// | Agent 1: read a screenshot | PREFER_ON_DEVICE     | The buyer's screenshot never leaves the device.            |
// | Agent 5: buyer's brief      | PREFER_ON_DEVICE     | What the buyer is checking stays private; free and fast.   |
// | Review text check           | PREFER_ON_DEVICE     | The draft stays on the buyer's device; works offline.      |
// | Proof triage (per image)    | PREFER_ON_DEVICE     | Instant label + "cover your details" warning, private.     |
// | Review summary              | PREFER_ON_DEVICE     | Free and fast on Chrome; phones fall back to the cloud.    |
// | Seller agent (name history) | ONLY_IN_CLOUD        | Needs Google Search grounding, which Nano doesn't have.    |
// | Moderator proof pre-check   | ONLY_IN_CLOUD        | Several images and careful reading: the bigger model.      |
// | Chat check: mask details    | ONLY_ON_DEVICE       | Buyer's names/addresses removed before the cloud sees it.  |
// | Chat check: red flags       | cloud, device if offline | Nano false-alarmed on clean chats in our tests (docs/m0-findings.md). |
//
// Every result carries `source` ("on_device" | "in_cloud") from the SDK, shown as a chip in the UI.
import { getGenerativeModel, InferenceMode, type GenerativeModel, type GroundingMetadata, type Part } from "firebase/ai";
import { ai } from "./firebase";
import models from "../../shared/models.json";
import proofSigns from "../../shared/proof-signs.json";
import agentSchemaRaw from "../../shared/schemas/agent.json";
import reviewCheckSchemaRaw from "../../shared/schemas/review-check.json";
import triageSchemaRaw from "../../shared/schemas/proof-triage.json";
import screenSchemaRaw from "../../shared/schemas/proof-screen.json";
import summarySchemaRaw from "../../shared/schemas/summary.json";
import agentPrompt from "../../shared/prompts/agent.md?raw";
import reviewCheckPrompt from "../../shared/prompts/review-check.md?raw";
import triagePrompt from "../../shared/prompts/proof-triage.md?raw";
import screenPrompt from "../../shared/prompts/proof-screen.md?raw";
import summaryPrompt from "../../shared/prompts/summary.md?raw";
import redFlags from "../../shared/red-flags.json";
import extractionSchemaRaw from "../../shared/schemas/extraction.json";
import maskSchemaRaw from "../../shared/schemas/mask.json";
import extractPrompt from "../../shared/prompts/extract.md?raw";
import maskPrompt from "../../shared/prompts/mask.md?raw";
import readSellerSchemaRaw from "../../shared/schemas/read-seller.json";
import briefSchemaRaw from "../../shared/schemas/brief.json";
import readSellerPrompt from "../../shared/prompts/read-seller.md?raw";
import briefPrompt from "../../shared/prompts/brief.md?raw";
import { maskChat, maskTerms, detectLanguage, phraseFlags, LONG_CHAT_CHARS, type Masked } from "./privacy";

type Mode = (typeof InferenceMode)[keyof typeof InferenceMode];
export type Source = "on_device" | "in_cloud";
export type Ran = { source: Source; ms: number };
const strip = ({ $comment, ...rest }: any) => rest;

// ---------- on-device model status ----------

export type NanoStatus = "available" | "downloadable" | "downloading" | "unavailable";
const EN = [{ type: "text", languages: ["en"] }];

export async function nanoStatus(): Promise<NanoStatus> {
  const LM = (globalThis as any).LanguageModel;
  if (!LM) return "unavailable";
  try {
    return await LM.availability({ expectedInputs: EN, expectedOutputs: EN });
  } catch {
    return "unavailable";
  }
}

let nanoReady: Promise<boolean> | null = null;
/** Download (if needed) and warm Nano. Must be called from a click. */
export function initNano(onProgress?: (p: number) => void): Promise<boolean> {
  nanoReady ??= model(InferenceMode.PREFER_ON_DEVICE, models.cloudModels.fast, strip(summarySchemaRaw))
    .initializeDeviceModel(onProgress)
    .then(() => true)
    .catch((e) => {
      console.warn("On-device model setup failed", e);
      nanoReady = null;
      return false;
    });
  return nanoReady;
}

// ---------- model factory ----------

function model(mode: Mode, cloudModel: string, schema: object, opts: { image?: boolean; tools?: any[] } = {}): GenerativeModel {
  return getGenerativeModel(ai, {
    mode,
    inCloudParams: {
      model: cloudModel,
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema as any },
      ...(opts.tools ? { tools: opts.tools } : {}),
    },
    onDeviceParams: {
      createOptions: { expectedInputs: opts.image ? [...EN, { type: "image" }] : EN, expectedOutputs: EN } as any,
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
    throw new Error("The AI's answer wasn't readable. Try again.");
  }
}

/** Busy or over quota? Retry once on the fast model, so a demand spike doesn't break the flow. */
const retryable = (e: unknown) => /\b(429|500|503)\b|RESOURCE_EXHAUSTED|high demand|overloaded/i.test(String((e as any)?.message ?? e));
async function runCloud(make: (cloudModel: string) => GenerativeModel, primary: string, parts: string | (string | Part)[]) {
  try {
    return await run(make(primary), parts);
  } catch (e) {
    if (primary === models.cloudModels.fast || !retryable(e)) throw e;
    console.warn(`${primary} unavailable, retrying on ${models.cloudModels.fast}`, e);
    return run(make(models.cloudModels.fast), parts);
  }
}

async function run(m: GenerativeModel, parts: string | (string | Part)[]) {
  const t0 = performance.now();
  const r = (await m.generateContent(parts as any)).response;
  return {
    json: parseJson(r.text()),
    source: ((r as any).inferenceSource as Source) ?? "in_cloud",
    ms: Math.round(performance.now() - t0),
    grounding: r.candidates?.[0]?.groundingMetadata as GroundingMetadata | undefined,
  };
}

/** Hybrid: on-device when Chrome's model is ready, cloud otherwise. Offline with no model → clear error. */
async function hybrid(schema: object, parts: string | (string | Part)[], image = false) {
  const nano = await nanoStatus();
  if (!navigator.onLine && nano !== "available") throw new OfflineError();
  if (nano === "available") {
    try {
      return await run(model(InferenceMode.PREFER_ON_DEVICE, models.cloudModels.fast, schema, { image }), parts);
    } catch (e) {
      if (!navigator.onLine) throw e;
      console.warn("On-device run failed, using the cloud", e);
    }
  }
  return run(model(InferenceMode.ONLY_IN_CLOUD, models.cloudModels.fast, schema, { image }), parts);
}

export class OfflineError extends Error {
  constructor() {
    super("You're offline and this browser has no built-in AI model. Connect to the internet and try again.");
  }
}

// ---------- 1. Seller agent: name history + web mentions (cloud, Google Search) ----------

export type AgentResult = {
  displayName: string | null;
  previousNames: { name: string; platform: string; evidence: string }[];
  mentions: { what: string; tone: "complaint" | "positive" | "neutral"; source: string }[];
  summary: string;
  sources: { title: string; uri: string }[];
  searchWidget: string | null; // Google Search suggestions: must be shown wherever grounded results are shown
};

export async function runAgent(handle: string, platform: string): Promise<AgentResult & Ran> {
  if (!navigator.onLine) throw new Error("The seller agent searches the web, so it needs an internet connection.");
  const prompt = agentPrompt
    .replace("{{TODAY}}", new Date().toISOString().slice(0, 10))
    .replace("{{HANDLE}}", `@${handle}`)
    .replace("{{PLATFORM}}", platform);
  let r;
  try {
    r = await runCloud((m) => model(InferenceMode.ONLY_IN_CLOUD, m, strip(agentSchemaRaw), { tools: [{ googleSearch: {} }] }), models.cloudModels.agent, prompt);
  } catch (e) {
    if (retryable(e)) throw new Error("Google Search is over its quota for this project right now. Reviews and the brief still work.");
    throw e;
  }
  const g = r.grounding;
  const sources = (g?.groundingChunks ?? [])
    .map((c) => c.web)
    .filter((w): w is { uri: string; title: string } => !!w?.uri)
    .map((w) => ({ uri: w.uri, title: w.title || "source" }));
  const self = handle.toLowerCase();
  return {
    displayName: r.json.displayName ?? null,
    previousNames: (r.json.previousNames ?? []).filter((p: any) => p?.name && p.name.replace(/^@/, "").toLowerCase() !== self),
    mentions: r.json.mentions ?? [],
    summary: r.json.summary ?? "",
    sources: sources.filter((s, i) => sources.findIndex((t) => t.uri === s.uri) === i).slice(0, 8),
    searchWidget: g?.searchEntryPoint?.renderedContent ?? null,
    source: r.source,
    ms: r.ms,
  };
}

// ---------- 2. Review text check (on-device first) ----------

export type TextIssue = { kind: "name_calling" | "personal_info" | "too_vague" | "insults"; quote: string };
export type TextCheck = { issues: TextIssue[]; suggestion: string } & Ran;
export const ISSUE_LABEL: Record<TextIssue["kind"], string> = {
  name_calling: "Describe what happened instead of labelling the seller",
  personal_info: "Remove personal details",
  too_vague: "Say what you bought and what happened",
  insults: "Keep it calm, no insults or threats",
};

export async function checkReviewText(text: string): Promise<TextCheck> {
  const r = await hybrid(strip(reviewCheckSchemaRaw), reviewCheckPrompt.replace("{{TEXT}}", text.slice(0, 2000)));
  // The model suggests; simple rules on the device confirm. Gemini Nano over-flags (it called
  // "terrible" an insult), and a wrong warning makes honest buyers soften true reviews.
  const issues = (r.json.issues ?? []).filter((i: any) => i.kind in ISSUE_LABEL && confirmIssue(i, text));
  return { issues, suggestion: issues.length ? r.json.suggestion ?? "" : "", source: r.source, ms: r.ms };
}

const LABEL_WORDS = /\b(scam(?:mer)?s?|fraud(?:ster)?s?|thie(?:f|ves)|419|yahoo ?boys?|con ?(?:man|men|artist)|criminals?|ole|barawo|onye ohi)\b/i;
const INSULT_WORDS = /\b(idiots?|stupid|fool(?:ish)?|mumu|ode|ewu|bastards?|useless (?:man|woman|girl|boy|guy)|f+u+c+k\w*|shit\w*|bitch\w*|i(?:'ll| will) (?:find|deal with|kill|beat)|you(?:'ll| will) (?:see|regret))\b/i;
const PERSONAL = /(?:\+?234|0)[789][01]\d(?:[\s-]?\d){7}|(?<!\d)\d{10}(?!\d)|[\w.+-]+@[\w-]+\.[\w.-]+|\b\d+[,\s]+\w+ (?:street|st|road|rd|close|crescent|avenue|ave|estate|way)\b/i;
function confirmIssue(i: TextIssue, text: string): boolean {
  switch (i.kind) {
    case "name_calling": return LABEL_WORDS.test(text);
    case "insults": return INSULT_WORDS.test(text);
    case "personal_info": return PERSONAL.test(text);
    case "too_vague": return text.trim().length < 80;
  }
}

// ---------- 3. Proof triage (on-device first, per image) ----------

export type ProofTriage = {
  kind: "payment_receipt" | "chat" | "item_photo" | "delivery" | "order_or_invoice" | "other";
  caption: string;
  handle: string | null;
  amount: number | null;
  personalInfo: string | null;
  hasPersonalInfo: boolean; // only true when what the model quoted really looks like a number, email or address
} & Ran;
export const KIND_LABEL: Record<ProofTriage["kind"], string> = {
  payment_receipt: "Payment receipt",
  chat: "Chat",
  item_photo: "Item photo",
  delivery: "Delivery",
  order_or_invoice: "Order or invoice",
  other: "Other",
};

export async function triageProof(img: Blob): Promise<ProofTriage> {
  const r = await hybrid(strip(triageSchemaRaw), [triagePrompt, await toPart(img)], true);
  const seen: string | null = typeof r.json.personalInfo === "string" ? r.json.personalInfo : null;
  const digits = (seen ?? "").replace(/\D/g, "").length;
  const hasPersonalInfo = !!seen && (digits >= 7 || /@[\w-]+\./.test(seen) || /\b(street|st|road|rd|close|crescent|avenue|ave|estate|way)\b/i.test(seen));
  return { ...r.json, personalInfo: seen, hasPersonalInfo, kind: r.json.kind in KIND_LABEL ? r.json.kind : "other", source: r.source, ms: r.ms };
}

// ---------- 4. Moderator pre-check of a pending review (cloud) ----------

export type Screen = {
  images: { supports: string; showsSeller: string; signs: { id: string; detail: string }[]; personalInfo: boolean }[];
  overall: "approve" | "look_closer" | "reject";
  reason: string;
} & Ran;
export const SIGN_LABEL = new Map(proofSigns.signs.map((s) => [s.id, s.label]));
const signList = proofSigns.signs
  .filter((s) => !["recipient_mismatch", "amount_mismatch"].includes(s.id))
  .map((s) => `- ${s.id}: ${s.label}`).join("\n");

export async function screenReview(r: {
  handle: string; platform: string; rating: number; outcome: string; item: string; amount: number | null; text: string; images: Blob[];
}): Promise<Screen> {
  const imgs = await Promise.all(r.images.map(toPart));
  const prompt = screenPrompt
    .replace("{{HANDLE}}", r.handle).replace("{{PLATFORM}}", r.platform)
    .replace("{{RATING}}", String(r.rating)).replace("{{OUTCOME}}", r.outcome)
    .replace("{{ITEM}}", r.item || "not given").replace("{{AMOUNT}}", r.amount ? `₦${r.amount.toLocaleString("en-NG")}` : "not given")
    .replace("{{TEXT}}", r.text).replace("{{SIGNS}}", signList);
  const res = await runCloud((m) => model(InferenceMode.ONLY_IN_CLOUD, m, strip(screenSchemaRaw), { image: true }), models.cloudModels.fast, [prompt, ...imgs]);
  return { ...res.json, source: res.source, ms: res.ms };
}

// ---------- 5. Review summary (on-device first) ----------

export async function summarize(reviews: { rating: number; outcome: string; text: string }[]): Promise<{ summary: string } & Ran> {
  const list = reviews.slice(0, 25).map((r, i) => `${i + 1}. ${r.rating}/5, ${r.outcome}: ${r.text.slice(0, 400)}`).join("\n");
  const r = await hybrid(strip(summarySchemaRaw), summaryPrompt.replace("{{REVIEWS}}", list));
  return { summary: r.json.summary ?? "", source: r.source, ms: r.ms };
}

// ---------- 7. Seller agent, first and last steps (on-device first) ----------

export async function readSellerShot(img: Blob): Promise<{ handle: string | null; platform: "instagram" | "tiktok" | "unknown"; businessName: string | null } & Ran> {
  const r = await hybrid(strip(readSellerSchemaRaw), [readSellerPrompt, await toPart(img)], true);
  return { handle: r.json.handle ?? null, platform: r.json.platform ?? "unknown", businessName: r.json.businessName ?? null, source: r.source, ms: r.ms };
}

export type Brief = { verdict: "good_track_record" | "mixed" | "problems_reported" | "no_track_record"; headline: string; points: string[]; nextStep: string } & Ran;

export async function writeBrief(f: {
  verdict: Brief["verdict"]; handle: string; platform: string; reviews: { rating: number; outcome: string; text: string }[];
  names: string[]; web: { summary: string; mentions: { what: string; tone: string }[] } | null;
}): Promise<Brief> {
  const n = f.reviews.length;
  const avg = n ? f.reviews.reduce((a, r) => a + r.rating, 0) / n : 0;
  const web = f.web ? [f.web.summary, ...f.web.mentions.slice(0, 5).map((m) => `(${m.tone}) ${m.what}`)].filter(Boolean).join(" | ") : "not checked";
  const prompt = briefPrompt
    .replace("{{VERDICT}}", f.verdict)
    .replace("{{HANDLE}}", f.handle).replace("{{PLATFORM}}", f.platform)
    .replace("{{COUNT}}", String(n)).replace("{{AVG}}", n ? `, average ${avg.toFixed(1)}/5` : "")
    .replace("{{REVIEWS}}", f.reviews.slice(0, 12).map((r, i) => `${i + 1}. ${r.rating}/5, ${r.outcome}: ${r.text.slice(0, 300)}`).join("\n") || "(none)")
    .replace("{{NAMES}}", f.names.join(", ") || "none")
    .replace("{{WEB}}", web.slice(0, 1500));
  const r = await hybrid(strip(briefSchemaRaw), prompt);
  return { verdict: f.verdict, headline: r.json.headline ?? "", points: (r.json.points ?? []).slice(0, 3), nextStep: r.json.nextStep ?? "", source: r.source, ms: r.ms };
}

// ---------- 6. Check a chat: warning signs before paying ----------

export type Flag = { id: string; evidence: string; label: string; weight: number; local?: boolean };
export type ChatSeller = { handle: string | null; businessName: string | null; item: string | null; amount: number | null };
export type ChatResult = {
  flags: Flag[];
  seller: ChatSeller;
  reason: string;
  fallback: boolean;
  masked: Masked | null; // null for screenshots (sent as they are)
  maskedOnDevice: boolean;
} & Ran;

const flagInfo = new Map(redFlags.flags.map((f) => [f.id, f]));
const flagList = redFlags.flags.map((f) => `- ${f.id}: ${f.label}`).join("\n");

/** Ask Nano for the buyer's names and addresses so they never reach the cloud. */
async function maskWithNano(m: Masked): Promise<boolean> {
  if ((await nanoStatus()) !== "available" || m.text.length > 24000) return false;
  try {
    const r = await Promise.race([
      run(model(InferenceMode.ONLY_ON_DEVICE, models.cloudModels.fast, strip(maskSchemaRaw)), maskPrompt.replace("{{CHAT}}", m.text)),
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

/** Cloud first for accuracy; on-device when offline or the cloud fails. */
async function cloudThenDevice(schema: object, parts: string | (string | Part)[], image: boolean, cloudReason: string) {
  const nano = await nanoStatus();
  const device = () => run(model(InferenceMode.ONLY_ON_DEVICE, models.cloudModels.fast, schema, { image }), parts);
  if (!navigator.onLine) {
    if (nano !== "available") throw new OfflineError();
    return { ...(await device()), reason: "You're offline, so this ran on your device.", fallback: true };
  }
  try {
    return { ...(await run(model(InferenceMode.ONLY_IN_CLOUD, models.cloudModels.fast, schema, { image }), parts)), reason: cloudReason, fallback: false };
  } catch (e) {
    if (nano !== "available") throw e;
    console.warn("Cloud failed, using on-device", e);
    return { ...(await device()), reason: "The cloud couldn't be reached, so this ran on your device.", fallback: true };
  }
}

export async function checkChat(input: { text?: string; images?: Blob[]; myName?: string }): Promise<ChatResult> {
  let masked: Masked | null = null;
  let maskedOnDevice = false;
  let parts: string | (string | Part)[];
  let reason: string;
  const base = extractPrompt.replace("{{FLAGS}}", flagList);

  if (input.text?.trim()) {
    masked = maskChat(input.text, input.myName);
    maskedOnDevice = await maskWithNano(masked);
    parts = base.replace("{{CHAT}}", masked.text);
    const lang = detectLanguage(input.text);
    reason = lang
      ? `${lang} detected, so this went to the cloud model, which reads it better.`
      : input.text.length > LONG_CHAT_CHARS
        ? "Long chat, so this went to the cloud model."
        : "Warning signs are checked in the cloud for accuracy. Your details were hidden first.";
  } else if (input.images?.length) {
    parts = [base.replace("{{CHAT}}", "(The chat is in the attached screenshots, in order.)"), ...(await Promise.all(input.images.slice(0, 4).map(toPart)))];
    reason = "Screenshots go to the cloud model as they are. Paste the chat as text to hide your details first.";
  } else {
    throw new Error("Paste a chat or add a screenshot first.");
  }

  const r = await cloudThenDevice(strip(extractionSchemaRaw), parts, !masked, reason);

  let flags: Flag[] = (r.json.flags ?? [])
    .filter((f: any) => flagInfo.has(f.id))
    .map((f: any) => ({ ...flagInfo.get(f.id)!, id: f.id, evidence: f.evidence ?? "" }));
  // Nano over-reported this one in our tests, and it's the most damaging to a seller.
  if (r.source === "on_device") flags = flags.filter((f) => f.id !== "third_party_account");
  // Phrase checks on the device catch the clearest signals whatever the model said.
  if (input.text) {
    for (const p of phraseFlags(input.text)) {
      if (!flags.some((f) => f.id === p.id)) flags.push({ ...flagInfo.get(p.id)!, id: p.id, evidence: p.evidence, local: true });
    }
  }
  if (masked && masked.sellerAccounts.length > 1 && !flags.some((f) => f.id === "account_change")) {
    flags.push({ ...flagInfo.get("account_change")!, id: "account_change", local: true,
      evidence: `Account numbers ending ${masked.sellerAccounts.map((a) => a.slice(-4)).join(" and ")} both appear in the chat.` });
  }
  flags = flags.filter((f, i) => flags.findIndex((g) => g.id === f.id) === i);

  const s = r.json.seller ?? {};
  const clean = (v: any) => (typeof v === "string" && v.trim() ? v.trim() : null);
  return {
    flags,
    seller: { handle: clean(s.handle)?.replace(/^@/, "") ?? null, businessName: clean(s.businessName), item: clean(s.item), amount: typeof s.amount === "number" ? s.amount : null },
    reason: r.reason, fallback: r.fallback, masked, maskedOnDevice, source: r.source, ms: r.ms,
  };
}

// ---------- helpers ----------

/** Downscale to ≤1600px JPEG (smaller upload; Nano accepts JPEG/PNG only). */
export async function toJpeg(file: Blob, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * scale), Math.round(bmp.height * scale));
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
  return c.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}

async function toPart(blob: Blob): Promise<Part> {
  const jpeg = blob.type === "image/jpeg" ? blob : await toJpeg(blob);
  const b64 = await new Promise<string>((res) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(",")[1]);
    fr.readAsDataURL(jpeg);
  });
  return { type: "inlineData", inlineData: { mimeType: "image/jpeg", data: b64 } } as Part;
}
