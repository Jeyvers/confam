// All AI goes through Firebase AI Logic. Where each job runs, and why:
//
// | Job                         | Mode                 | Why                                                        |
// |-----------------------------|----------------------|------------------------------------------------------------|
// | Review text check           | PREFER_ON_DEVICE     | The draft stays on the buyer's device; works offline.      |
// | Proof triage (per image)    | PREFER_ON_DEVICE     | Instant label + "cover your details" warning, private.     |
// | Review summary              | PREFER_ON_DEVICE     | Free and fast on Chrome; phones fall back to the cloud.    |
// | Seller agent (name history) | ONLY_IN_CLOUD        | Needs Google Search grounding, which Nano doesn't have.    |
// | Moderator proof pre-check   | ONLY_IN_CLOUD        | Several images and careful reading: the bigger model.      |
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
  const r = await run(model(InferenceMode.ONLY_IN_CLOUD, models.cloudModels.agent, strip(agentSchemaRaw), { tools: [{ googleSearch: {} }] }), prompt);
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
  return { issues: (r.json.issues ?? []).filter((i: any) => i.kind in ISSUE_LABEL), suggestion: r.json.suggestion ?? "", source: r.source, ms: r.ms };
}

// ---------- 3. Proof triage (on-device first, per image) ----------

export type ProofTriage = {
  kind: "payment_receipt" | "chat" | "item_photo" | "delivery" | "order_or_invoice" | "other";
  caption: string;
  handle: string | null;
  amount: number | null;
  hasPersonalInfo: boolean;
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
  return { ...r.json, kind: r.json.kind in KIND_LABEL ? r.json.kind : "other", source: r.source, ms: r.ms };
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
  handle: string; platform: string; rating: number; outcome: string; item: string; amount: number | null; text: string; proofUrls: string[];
}): Promise<Screen> {
  const imgs = await Promise.all(r.proofUrls.map(async (u) => toPart(await (await fetch(u)).blob())));
  const prompt = screenPrompt
    .replace("{{HANDLE}}", r.handle).replace("{{PLATFORM}}", r.platform)
    .replace("{{RATING}}", String(r.rating)).replace("{{OUTCOME}}", r.outcome)
    .replace("{{ITEM}}", r.item || "not given").replace("{{AMOUNT}}", r.amount ? `₦${r.amount.toLocaleString("en-NG")}` : "not given")
    .replace("{{TEXT}}", r.text).replace("{{SIGNS}}", signList);
  const res = await run(model(InferenceMode.ONLY_IN_CLOUD, models.cloudModels.agent, strip(screenSchemaRaw), { image: true }), [prompt, ...imgs]);
  return { ...res.json, source: res.source, ms: res.ms };
}

// ---------- 5. Review summary (on-device first) ----------

export async function summarize(reviews: { rating: number; outcome: string; text: string }[]): Promise<{ summary: string } & Ran> {
  const list = reviews.slice(0, 25).map((r, i) => `${i + 1}. ${r.rating}/5, ${r.outcome}: ${r.text.slice(0, 400)}`).join("\n");
  const r = await hybrid(strip(summarySchemaRaw), summaryPrompt.replace("{{REVIEWS}}", list));
  return { summary: r.json.summary ?? "", source: r.source, ms: r.ms };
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
