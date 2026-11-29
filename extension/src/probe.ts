// M0 probe: checks Firebase AI Logic hybrid inference inside an MV3 side panel,
// and measures Gemini Nano vs cloud on the language eval set. Not product UI.
import { initializeApp } from "firebase/app";
import { initializeAppCheck, CustomProvider } from "firebase/app-check";
import {
  getAI, getGenerativeModel, GoogleAIBackend, InferenceMode,
  type GenerativeModel, type InferenceMode as Mode,
} from "firebase/ai";
import { firebaseConfig } from "./firebase.config.local";
import appConfig from "../../shared/app.config.json";
import models from "../../shared/models.json";
import redFlags from "../../shared/red-flags.json";
import extractionSchema from "../../shared/schemas/extraction.json";
import evalSet from "../../demo-data/eval-chats.json";
import extractPrompt from "../../shared/prompts/extract.md?raw";

document.title = `${appConfig.appName} · M0 probe`;
document.getElementById("title")!.textContent = `${appConfig.appName} · M0 probe`;
const logEl = document.getElementById("log")!;
const log = (...a: unknown[]) => {
  logEl.textContent += a.map((x) => (typeof x === "string" ? x : JSON.stringify(x, null, 2))).join(" ") + "\n";
  logEl.scrollTop = logEl.scrollHeight;
};

// App Check: debug provider. The token is printed in the console; register it in
// Firebase console → App Check → Apps → Manage debug tokens.
// We generate the debug token ourselves (kept in this extension's localStorage) so it
// can be copied from the panel instead of hunting for it in DevTools.
let debugToken = localStorage.getItem("appCheckDebugToken");
if (!debugToken) { debugToken = crypto.randomUUID(); localStorage.setItem("appCheckDebugToken", debugToken); }
(self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = debugToken;
const app = initializeApp(firebaseConfig);
initializeAppCheck(app, {
  provider: new CustomProvider({ getToken: () => Promise.reject(new Error("debug-only in M0")) }),
  isTokenAutoRefreshEnabled: true,
});
const ai = getAI(app, { backend: new GoogleAIBackend() });

// JSON Schema shared with Android; cloud gets it as responseJsonSchema, Nano as responseConstraint.
const responseJsonSchema = (({ $comment, ...rest }) => rest)(extractionSchema as any);

function model(mode: Mode): GenerativeModel {
  return getGenerativeModel(ai, {
    mode,
    inCloudParams: {
      model: models.cloudModels.extract,
      generationConfig: { responseMimeType: "application/json", responseJsonSchema },
    },
    onDeviceParams: {
      // Chrome warns without this. Nano only attests de/en/es/fr/ja; Pidgin/Yoruba-mix
      // chats are declared as "en" input, and our JSON output is English.
      createOptions: {
        expectedInputs: [{ type: "text", languages: ["en"] }],
        expectedOutputs: [{ type: "text", languages: ["en"] }],
      },
      promptOptions: { responseConstraint: responseJsonSchema },
    },
  });
}

const flagList = redFlags.flags.map((f) => `- ${f.id}: ${f.label}`).join("\n");
const buildPrompt = (chat: string) => extractPrompt.replace("{{FLAGS}}", flagList).replace("{{CHAT}}", chat);

async function run(mode: Mode, chat: string) {
  const t0 = performance.now();
  const res = await model(mode).generateContent(buildPrompt(chat));
  const ms = Math.round(performance.now() - t0);
  const text = res.response.text();
  return { ms, source: res.response.inferenceSource ?? "unknown", json: JSON.parse(text) };
}

document.getElementById("status")!.onclick = async () => {
  const LM = (self as any).LanguageModel;
  log(`Chrome: ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]}`);
  log(`LanguageModel global in extension page: ${typeof LM !== "undefined"}`);
  if (LM) log(`LanguageModel.availability(): ${await LM.availability()}`);
};

document.getElementById("init")!.onclick = async () => {
  try {
    await model(InferenceMode.PREFER_ON_DEVICE).initializeDeviceModel((p) => log(`download ${Math.round(p * 100)}%`));
    log("initializeDeviceModel resolved");
  } catch (e) { log("init error:", String(e)); }
};

document.getElementById("one")!.onclick = async () => {
  try { log(await run(InferenceMode.ONLY_ON_DEVICE, evalSet.chats[1].chat)); }
  catch (e) { log("on-device call error:", String(e)); }
};

const summary: string[] = [];

async function evaluate(mode: Mode, label: string) {
  log(`\n== ${label} eval: ${evalSet.chats.length} chats, wait for TOTAL ==`);
  const rows: string[] = [];
  let tp = 0, fp = 0, fn = 0;
  for (const c of evalSet.chats) {
    try {
      const r = await run(mode, c.chat);
      const got = new Set<string>(r.json.flags.map((f: any) => f.id));
      const exp = new Set(c.expectedFlags);
      const hit = [...got].filter((x) => exp.has(x)).length;
      tp += hit; fp += got.size - hit; fn += exp.size - hit;
      const acct = r.json.seller?.accountNumber ?? "—";
      log(`${c.id}: ${r.source}, ${r.ms}ms, flags [${[...got].join(",")}]`);
      summary.push(`${label} | ${c.id} | ${r.source} | ${r.ms}ms | lang ${r.json.language}/${c.language} | conf ${r.json.confidence} | acct ${acct} | got [${[...got].join(",")}] | exp [${c.expectedFlags.join(",")}]`);
      rows.push(`<tr><td>${c.id}</td><td>${r.source}</td><td>${r.ms}ms</td><td>${r.json.language}/${c.language}</td>
        <td>${r.json.confidence}</td><td>${acct}</td><td>${[...got].join(", ") || "none"}</td>
        <td>${c.expectedFlags.join(", ") || "none"}</td></tr>`);
    } catch (e) {
      rows.push(`<tr><td>${c.id}</td><td colspan="7" class="bad">${String(e)}</td></tr>`);
      summary.push(`${label} | ${c.id} | ERROR ${String(e)}`);
      log(`${c.id}: ERROR ${String(e)}`);
    }
  }
  const p = tp / Math.max(tp + fp, 1), r = tp / Math.max(tp + fn, 1);
  summary.push(`${label} TOTAL: precision ${p.toFixed(2)}, recall ${r.toFixed(2)} (tp ${tp}, fp ${fp}, fn ${fn})`);
  log(`${label}: precision ${p.toFixed(2)}, recall ${r.toFixed(2)} (tp ${tp}, fp ${fp}, fn ${fn})`);
  document.getElementById("table")!.innerHTML += `<h3>${label}</h3><table><tr><th>chat</th><th>ran</th><th>time</th>
    <th>lang got/exp</th><th>conf</th><th>acct</th><th>flags got</th><th>flags expected</th></tr>${rows.join("")}</table>`;
}

document.getElementById("eval-device")!.onclick = () => evaluate(InferenceMode.ONLY_ON_DEVICE, "On-device (Nano)");
document.getElementById("eval-cloud")!.onclick = () => evaluate(InferenceMode.ONLY_IN_CLOUD, `Cloud (${models.cloudModels.extract})`);

document.getElementById("copy")!.onclick = async () => {
  await navigator.clipboard.writeText(summary.join("\n") || "No eval results yet. Click 4 and 5 first.");
  log("Copied results to clipboard.");
};

document.getElementById("copy-token")!.onclick = async () => {
  await navigator.clipboard.writeText(debugToken!);
  log("App Check debug token copied. Paste it in Firebase → App Check → Manage debug tokens.");
};
