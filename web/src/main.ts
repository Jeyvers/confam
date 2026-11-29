import "@fontsource-variable/plus-jakarta-sans";
import "./styles.css";
import appConfig from "../../shared/app.config.json";
import {
  checkChat, checkProof, verifySeller, nanoStatus, initNano, OfflineError,
  type ChatResult, type ProofResult, type Source, type VerifyResult, type Seller,
} from "./ai";
import { listBanks, lookupAccount, addReview, type Lookup, type Outcome } from "./firebase";
import { maskedSummary, safe, last4 } from "./privacy";
import { demoChats, demoReceipt } from "./demo";
import redFlags from "../../shared/red-flags.json";

// ---------- tiny DOM helper (model output is only ever set as text, never HTML) ----------
type Child = Node | string | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids) if (c != null && c !== false) el.append(c);
  return el;
}
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

// ---------- icons (inline, stroke = currentColor) ----------
const ICON: Record<string, string> = {
  chat: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  bank: '<path d="M3 9l9-5 9 5"/><path d="M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  clip: '<path d="M20 12l-7.5 7.5a5 5 0 0 1-7-7L13 5a3.3 3.3 0 0 1 4.7 4.7l-7.4 7.4a1.7 1.7 0 0 1-2.4-2.4L15 8"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
};
function icon(name: string, size = 20) {
  const span = document.createElement("span");
  span.className = "ic";
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;
  return span;
}

// ---------- shell ----------
const app = $("#app");
app.append(
  h("header", { class: "top" },
    h("a", { class: "brand", href: "/" }, h("img", { src: "/logo.svg", alt: "", width: 28, height: 28 }), h("span", {}, appConfig.appName)),
    h("nav", { class: "tabs", role: "tablist", "aria-label": "Who are you?" },
      h("button", { role: "tab", id: "tab-buy", "aria-selected": "true", "aria-controls": "buy", onclick: () => tab("buy") }, "Buying"),
      h("button", { role: "tab", id: "tab-sell", "aria-selected": "false", "aria-controls": "sell", onclick: () => tab("sell") }, "Selling"),
    ),
    h("div", { class: "device", id: "device" }),
  ),
  h("div", { class: "offline", id: "offline", hidden: true },
    "You're offline. Chat and receipt checks run on this device if it supports it. Account lookup and Verify seller need internet."),
  h("main", {},
    h("section", { id: "buy", role: "tabpanel", "aria-labelledby": "tab-buy" }),
    h("section", { id: "sell", role: "tabpanel", "aria-labelledby": "tab-sell", hidden: true }),
  ),
  h("footer", { class: "foot" },
    h("p", {}, `${appConfig.appName} points out warning signs. It can't promise a seller is safe or that a payment arrived. When in doubt, pay on delivery.`),
    h("p", {}, "Chats are never stored. Account and phone numbers are kept only as one-way fingerprints."),
  ),
);

function tab(which: "buy" | "sell") {
  for (const t of ["buy", "sell"] as const) {
    $(`#${t}`).hidden = t !== which;
    $(`#tab-${t}`).setAttribute("aria-selected", String(t === which));
  }
  history.replaceState(null, "", which === "sell" ? "#sell" : "#");
}
if (location.hash === "#sell") tab("sell");

// ---------- on-device model status ----------
async function renderDevice() {
  const el = $("#device");
  el.replaceChildren();
  const s = await nanoStatus();
  if (s === "available") el.append(h("span", { class: "pill ok" }, "Offline check ready"));
  else if (s === "downloading") el.append(h("span", { class: "pill" }, "Setting up offline check…"));
  else if (s === "downloadable") {
    const b = h("button", { class: "pill action", title: "Downloads Chrome's built-in AI model so checks also work without internet" }, "Set up offline check");
    b.onclick = async () => {
      b.disabled = true;
      const ok = await initNano((p) => (b.textContent = `Downloading ${Math.round(p * 100)}%`));
      if (!ok) b.textContent = "Couldn't set up offline check";
      else renderDevice();
    };
    el.append(b);
  }
}
renderDevice();
// Warm Nano on first interaction when it's already downloaded (first call is ~13s cold).
addEventListener("pointerdown", async () => { if ((await nanoStatus()) === "available") initNano(); }, { once: true });
const syncOnline = () => ($("#offline").hidden = navigator.onLine);
addEventListener("online", syncOnline);
addEventListener("offline", syncOnline);
syncOnline();
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js");

// ---------- shared bits ----------
function ranChip(source: Source, ms: number, fallback: boolean) {
  return h("span", { class: `chip ${source === "on_device" ? "device" : "cloud"}` },
    source === "on_device" ? "Ran on your device" : "Ran in the cloud",
    h("span", { class: "ms" }, `${(ms / 1000).toFixed(1)} s`),
    fallback && h("span", { class: "less" }, "quick check, less accurate"));
}
function errorBox(e: unknown) {
  const msg = e instanceof OfflineError ? e.message
    : String((e as any)?.message ?? e).includes("app-check") ? "This site couldn't verify itself with the server (App Check). Reload and try again."
    : `That didn't work: ${(e as any)?.message ?? e}. Try again.`;
  return h("p", { class: "error", role: "alert" }, msg);
}
function busy(btn: HTMLButtonElement, label: string) {
  const prev = btn.textContent!;
  btn.disabled = true;
  btn.textContent = label;
  btn.setAttribute("aria-busy", "true");
  return () => { btn.disabled = false; btn.textContent = prev; btn.removeAttribute("aria-busy"); };
}

// =================== BUYER ===================
const buy = $("#buy");
const chatBox = h("textarea", { id: "chat", rows: 7, "aria-label": "Your chat with the seller", placeholder: "Paste your chat with the seller here", spellcheck: "false" });
const nameBox = h("input", { id: "myname", type: "text", autocomplete: "given-name", placeholder: "Your name, as it appears in the chat" });
const nameRow = h("div", { class: "name-row", hidden: true }, icon("lock", 16), nameBox);
const shots = h("input", { id: "shots", type: "file", accept: "image/*", multiple: true, class: "visually-hidden" });
const shotsLabel = h("span", { class: "files" });
const checkBtn = h("button", { class: "primary", type: "submit" }, "Check chat");
const buyOut = h("div", { id: "buy-out", class: "out", "aria-live": "polite" });

shots.onchange = () => {
  const n = shots.files?.length ?? 0;
  shotsLabel.textContent = n ? `${n} screenshot${n > 1 ? "s" : ""}` : "";
  if (n) chatBox.value = "";
};

buy.append(
  h("div", { class: "hero" },
    h("div", { class: "hero-copy" },
      h("h1", {}, appConfig.tagline),
      h("p", { class: "lede" }, "Paste your chat with an Instagram or WhatsApp vendor before you send money."),
      h("ul", { class: "does" },
        h("li", {}, icon("chat"), h("div", {}, h("strong", {}, "Warning signs"), h("span", {}, "Pressure to pay, someone else's account, surprise fees. English, Pidgin, Yoruba, Igbo, Hausa."))),
        h("li", {}, icon("bank"), h("div", {}, h("strong", {}, "Who owns the account"), h("span", {}, "The name on the account, and what other buyers reported."))),
        h("li", {}, icon("search"), h("div", {}, h("strong", {}, "What the internet says"), h("span", {}, "Posts about the seller and the usual price.")))),
    ),
    h("form", { class: "composer", onsubmit: (e: Event) => { e.preventDefault(); runChat(); } },
      h("div", { class: "examples" }, h("span", {}, "Try an example"),
        ...demoChats.map((d) => h("button", { type: "button", class: "chip-btn", onclick: () => { chatBox.value = d.chat; shots.value = ""; shotsLabel.textContent = ""; runChat(); } }, d.label))),
      chatBox,
      nameRow,
      h("div", { class: "bar-row" },
        h("label", { class: "icon-btn", for: "shots", title: "Add screenshots of the chat" }, icon("clip"), h("span", { class: "sr" }, "Add screenshots")), shots, shotsLabel,
        h("button", { type: "button", class: "text-btn", onclick: (e: Event) => { nameRow.hidden = !nameRow.hidden; (e.currentTarget as HTMLElement).setAttribute("aria-expanded", String(!nameRow.hidden)); if (!nameRow.hidden) nameBox.focus(); }, "aria-expanded": "false" }, icon("lock", 16), "Hide my name"),
        checkBtn),
      h("p", { class: "fine" }, "Your details are hidden on this device before anything is checked."),
    ),
  ),
  buyOut,
);

async function runChat() {
  const text = chatBox.value;
  const images = text.trim() ? [] : [...(shots.files ?? [])];
  const done = busy(checkBtn, "Checking…");
  buyOut.replaceChildren(h("p", { class: "wait" }, "Hiding your details, then checking the chat…"));
  try {
    const r = await checkChat({ text, images, myName: nameBox.value });
    buyOut.replaceChildren(renderChat(r));
    buyOut.querySelector<HTMLElement>(".slip")?.focus();
  } catch (e) {
    buyOut.replaceChildren(errorBox(e));
  } finally {
    done();
  }
}

function level(flags: ChatResult["flags"]) {
  const score = flags.reduce((s, f) => s + f.weight, 0);
  if (score === 0) return { cls: "clear", status: "Looks okay so far", title: "No warning signs in this chat", sub: "That's a good start. Still look up who owns the account before you pay." };
  if (score <= 3) return { cls: "some", status: "Ask before you pay", title: "A few things to check before you pay", sub: "These can be innocent, but ask about them first." };
  return { cls: "many", status: "Hold off paying", title: "Several warning signs in this chat", sub: "Ask for pay on delivery, or buy from a seller you can meet." };
}

function renderChat(r: ChatResult) {
  const lv = level(r.flags);
  const s = r.seller;
  const slip = h("article", { class: `slip ${lv.cls}`, tabindex: "-1" },
    h("div", { class: "slip-head" },
      h("span", { class: "status" }, lv.status),
      h("h2", {}, lv.title),
      h("p", {}, lv.sub),
      h("div", { class: "where" }, ranChip(r.source, r.ms, r.fallback), h("span", { class: "why" }, r.reason)),
    ),
    r.masked && privacyNote(r),
    r.flags.length
      ? h("ul", { class: "flags" }, ...r.flags.map((f) =>
          h("li", { class: `w${f.weight}` },
            h("strong", {}, f.label),
            f.evidence && h("q", {}, safe(f.evidence)),
            f.local && h("span", { class: "tag" }, "found on your device"))))
      : null,
    sellerFacts(s),
  );
  const wrap = h("div", { class: "results" }, slip);
  wrap.append(accountSection(r), verifySection(s));
  return wrap;
}

function privacyNote(r: ChatResult) {
  const m = r.masked!;
  const summary = maskedSummary(m.counts);
  return h("details", { class: "privacy" },
    h("summary", {}, summary ? `Hidden on this device before checking: ${summary}.` : "See exactly what was checked",
      r.maskedOnDevice ? " Names and addresses found by the on-device model." : ""),
    h("p", { class: "small" }, "This is exactly what was sent:"),
    h("pre", {}, m.text));
}

function sellerFacts(s: Seller) {
  const rows: [string, string | null][] = [
    ["Account", s.accountNumber && `${s.accountNumber}${s.bankName ? `, ${s.bankName}` : ""}`],
    ["Account name", s.accountName],
    ["Business", s.businessName],
    ["Handle", s.handle],
    ["Phone", s.phone],
    ["Item", s.item],
    ["Price", s.amount ? naira(s.amount) : null],
  ];
  const shown = rows.filter(([, v]) => v);
  if (!shown.length) return null;
  return h("dl", { class: "facts" }, ...shown.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v!)]));
}

// ---------- Account name lookup ----------
const BANK_ALIASES: Record<string, string> = {
  gtb: "guaranty trust", gtbank: "guaranty trust", uba: "united bank for africa", fcmb: "first city monument",
  "first bank": "first bank of nigeria", firstbank: "first bank of nigeria", opay: "opay", palmpay: "palmpay",
  moniepoint: "moniepoint", kuda: "kuda", "test bank": "paystack test bank", stanbic: "stanbic", zenith: "zenith",
  access: "access bank", wema: "wema", sterling: "sterling", fidelity: "fidelity", ecobank: "ecobank", union: "union bank",
};
function guessBank(name: string | null, banks: { name: string; code: string }[]) {
  if (!name) return "";
  const n = name.toLowerCase();
  const alias = Object.entries(BANK_ALIASES).find(([k]) => n.includes(k))?.[1] ?? n;
  return banks.find((b) => b.name.toLowerCase().includes(alias))?.code ?? "";
}

let banksPromise: ReturnType<typeof listBanks> | null = null;

function accountSection(r: ChatResult) {
  const s = r.seller;
  const acct = h("input", { id: "acct", inputmode: "numeric", maxlength: 10, pattern: "\\d{10}", value: s.accountNumber ?? "", placeholder: "10 digits" });
  const bank = h("select", { id: "bank" }, h("option", { value: "" }, "Loading banks…"));
  const btn = h("button", { class: "primary", type: "submit" }, "Look up account name");
  const out = h("div", { "aria-live": "polite" });
  const sec = h("section", { class: "card step" },
    h("h3", {}, "Who owns this account?"),
    h("p", { class: "small" }, "We ask the bank network for the account holder's name and show what other buyers reported about this account."),
    h("form", { class: "grid2", onsubmit: (e: Event) => { e.preventDefault(); go(); } },
      h("div", {}, h("label", { for: "acct" }, "Account number"), acct),
      h("div", {}, h("label", { for: "bank" }, "Bank"), bank),
      btn),
    out,
  );
  if (!navigator.onLine) { bank.replaceChildren(h("option", { value: "" }, "Needs internet")); return sec; }
  banksPromise ??= listBanks();
  banksPromise.then(({ banks }) => {
    const guess = guessBank(s.bankName, banks);
    bank.replaceChildren(h("option", { value: "" }, "Choose bank"), ...banks.map((b) => h("option", { value: b.code, selected: b.code === guess }, b.name)));
  }).catch((e) => { banksPromise = null; bank.replaceChildren(h("option", { value: "" }, "Couldn't load banks")); out.replaceChildren(errorBox(e)); });

  async function go() {
    if (!/^\d{10}$/.test(acct.value)) return out.replaceChildren(h("p", { class: "error" }, "Account numbers have 10 digits."));
    if (!bank.value) return out.replaceChildren(h("p", { class: "error" }, "Choose the bank."));
    const done = busy(btn, "Looking up…");
    try {
      const l = await lookupAccount({ accountNumber: acct.value, bankCode: bank.value, phone: s.phone, flags: r.flags.filter((f) => !f.local).map((f) => f.id) });
      out.replaceChildren(renderLookup(l, s));
    } catch (e) {
      out.replaceChildren(errorBox(e));
    } finally { done(); }
  }
  return sec;
}

const flagLabel = new Map(redFlags.flags.map((f) => [f.id, f.label]));

function renderLookup(l: Lookup, s: Seller) {
  const hst = l.history;
  const rv = hst.reviews;
  const totalReviews = rv.received + rv.not_received + rv.not_as_described;
  const seenFlags = Object.entries(hst.flagCounts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  const since = hst.firstSeen ? new Date(hst.firstSeen).toLocaleDateString("en-NG", { month: "long", year: "numeric" }) : "";
  return h("div", { class: "lookup" },
    l.status === "ok"
      ? h("p", { class: "holder" }, h("span", { class: "small" }, "Account holder"), h("strong", {}, l.accountName!), l.demo && h("span", { class: "tag demo" }, "DEMO name from Paystack test mode"))
      : h("p", { class: "holder" }, h("span", { class: "small" }, "Account holder"), h("strong", {}, "Couldn't confirm the name"),
          h("span", { class: "small" }, l.demo ? "Test mode only confirms Paystack's test account. This says nothing about the seller." : "The bank didn't return a name. Check the number with the seller. This alone says nothing bad about them.")),
    l.status === "ok" && h("p", { class: "small" },
      s.businessName || s.accountName ? "A business name that differs from the account name is normal. Make sure it's a person or business you'd expect." : "Make sure this is the person or business you expect."),
    h("ul", { class: "history" },
      h("li", {}, hst.checks ? `Checked by ${hst.checks} other buyer${hst.checks > 1 ? "s" : ""}${since ? ` since ${since}` : ""}.` : "You're the first buyer to check this account here."),
      totalReviews > 0 && h("li", {},
        `After paying: ${rv.received} got their item, ${rv.not_received} didn't, ${rv.not_as_described} said not as described. `,
        rv.checkedFirst ? `${rv.checkedFirst} of them checked here before paying, so their reviews count more.` : ""),
      seenFlags.length > 0 && h("li", {}, "Warning signs other buyers saw: ", seenFlags.slice(0, 3).map(([id, n]) => `${(flagLabel.get(id) ?? id).toLowerCase()} (${n})`).join(", "), "."),
      l.otherAccountsOnPhone > 0 && h("li", {}, `This seller's phone number has also been given with ${l.otherAccountsOnPhone} other account${l.otherAccountsOnPhone > 1 ? "s" : ""}.`),
    ),
    reviewBox(l.sellerId),
  );
}

function reviewBox(sellerId: string) {
  const out = h("p", { class: "small", "aria-live": "polite" });
  const send = async (outcome: Outcome, b: HTMLButtonElement) => {
    const done = busy(b, "Saving…");
    try {
      const r = await addReview({ sellerId, outcome });
      out.textContent = r.checkedFirst ? `Thanks. Your review counts ${r.weight} times because you checked before paying.` : "Thanks, saved.";
    } catch (e) { out.replaceChildren(errorBox(e)); } finally { done(); }
  };
  const btn = (o: Outcome, t: string) => { const b = h("button", { type: "button", class: "ghost" }, t); b.onclick = () => send(o, b); return b; };
  return h("div", { class: "review" },
    h("h4", {}, "Already paid? Tell the next buyer how it went."),
    h("div", { class: "row" }, btn("received", "I got my item"), btn("not_received", "I didn't get it"), btn("not_as_described", "Not as described")),
    out);
}

// ---------- Verify seller ----------
function verifySection(s: Seller) {
  const handle = h("input", { id: "v-handle", value: s.handle ?? s.businessName ?? "", placeholder: "@handle or business name" });
  const item = h("input", { id: "v-item", value: s.item ?? "", placeholder: "e.g. PS5 slim" });
  const price = h("input", { id: "v-price", inputmode: "numeric", value: s.amount ?? "", placeholder: "e.g. 150000" });
  const btn = h("button", { class: "primary", type: "submit" }, "Verify seller online");
  const out = h("div", { "aria-live": "polite" });
  return h("section", { class: "card step" },
    h("h3", {}, "What does the internet say?"),
    h("p", { class: "small" }, "Searches Google for posts about this seller and today's usual price for the item."),
    h("form", { class: "grid3", onsubmit: async (e: Event) => {
      e.preventDefault();
      const done = busy(btn, "Searching…");
      out.replaceChildren(h("p", { class: "wait" }, "Searching Nairaland, X, Instagram and Nigerian stores…"));
      try {
        const r = await verifySeller({ ...s, handle: handle.value || null, businessName: null, item: item.value || null, amount: Number(price.value.replace(/\D/g, "")) || null });
        out.replaceChildren(renderVerify(r, Number(price.value.replace(/\D/g, "")) || null));
      } catch (e) { out.replaceChildren(errorBox(e)); } finally { done(); }
    } },
      h("div", {}, h("label", { for: "v-handle" }, "Seller"), handle),
      h("div", {}, h("label", { for: "v-item" }, "Item"), item),
      h("div", {}, h("label", { for: "v-price" }, "Price (₦)"), price),
      btn),
    out,
  );
}

const VERDICT: Record<string, string> = {
  far_below: "Far below the usual price", a_bit_below: "A bit below the usual price", normal: "Within the usual price range",
  above: "Above the usual price", unknown: "Couldn't find a usual price",
};

function renderVerify(r: VerifyResult, asked: number | null) {
  const p = r.price;
  const bar = p.typicalLow && p.typicalHigh && asked ? priceBar(p.typicalLow, p.typicalHigh, asked) : null;
  const widget = h("div", { class: "gsearch" });
  if (r.searchWidget) widget.attachShadow({ mode: "open" }).innerHTML = r.searchWidget; // required by Google Search grounding terms
  return h("div", { class: "verify" },
    h("div", { class: "where" }, ranChip("in_cloud", r.ms, false), h("span", { class: "why" }, "Uses Google Search, so it always runs in the cloud.")),
    r.summary && h("p", { class: "summary" }, safe(r.summary)),
    h("div", { class: `price ${p.verdict}` },
      h("strong", {}, VERDICT[p.verdict] ?? VERDICT.unknown),
      p.typicalLow && p.typicalHigh ? h("span", {}, ` Usually ${naira(p.typicalLow)} to ${naira(p.typicalHigh)}.`) : null,
      bar, p.note && h("p", { class: "small" }, safe(p.note))),
    r.mentions.length
      ? h("ul", { class: "mentions" }, ...r.mentions.map((m) => h("li", { class: m.tone }, h("span", { class: "tone" }, m.tone === "complaint" ? "Complaint" : m.tone === "positive" ? "Positive" : "Mention"), safe(m.what), h("span", { class: "src" }, ` ${m.source}`))))
      : h("p", { class: "small" }, "No public posts about this seller. That's normal for small sellers."),
    r.sources.length > 0 && h("details", { class: "sources" }, h("summary", {}, `Sources (${r.sources.length})`),
      h("ul", {}, ...r.sources.map((s) => h("li", {}, h("a", { href: s.uri, target: "_blank", rel: "noopener" }, s.title))))),
    widget,
  );
}

function priceBar(lo: number, hi: number, asked: number) {
  const min = Math.min(lo, asked) * 0.85, max = Math.max(hi, asked) * 1.1;
  const pct = (v: number) => `${((v - min) / (max - min)) * 100}%`;
  return h("div", { class: "bar", role: "img", "aria-label": `Asked ${naira(asked)}; usual ${naira(lo)} to ${naira(hi)}` },
    h("span", { class: "range", style: `left:${pct(lo)};width:calc(${pct(hi)} - ${pct(lo)})` }),
    h("span", { class: "asked", style: `left:${pct(asked)}` },
      h("span", { class: (asked - min) / (max - min) < 0.2 ? "start" : (asked - min) / (max - min) > 0.8 ? "end" : "" }, `Asked ${naira(asked)}`)));
}

// =================== SELLER ===================
const sell = $("#sell");
const proofFile = h("input", { id: "proof", type: "file", accept: "image/*", class: "visually-hidden" });
const proofPreview = h("img", { class: "preview", alt: "Receipt you added", hidden: true });
const dropHint = h("span", { class: "drop-hint" }, icon("receipt", 28), h("strong", {}, "Add the receipt screenshot"), h("span", {}, "PNG or JPG from WhatsApp or your gallery"));
const amountBox = h("input", { id: "expect", inputmode: "numeric", placeholder: "85,000" });
const mine4 = h("input", { id: "mine4", inputmode: "numeric", maxlength: 4, placeholder: "0303" });
const proofBtn = h("button", { class: "primary", type: "submit" }, "Check receipt");
const sellOut = h("div", { class: "out", "aria-live": "polite" });
let proofBlob: File | null = null;

function setProof(f: File | null) {
  proofBlob = f;
  if (proofPreview.src) URL.revokeObjectURL(proofPreview.src);
  proofPreview.hidden = !f;
  dropHint.hidden = !!f;
  if (f) proofPreview.src = URL.createObjectURL(f);
}
proofFile.onchange = () => setProof(proofFile.files?.[0] ?? null);

sell.append(
  h("div", { class: "hero" },
    h("div", { class: "hero-copy" },
      h("h1", {}, "Got a payment screenshot?"),
      h("p", { class: "lede" }, "Check a transfer receipt for signs of editing before you hand over goods."),
      h("ul", { class: "does" },
        h("li", {}, icon("eye"), h("div", {}, h("strong", {}, "Signs of editing"), h("span", {}, "Mixed fonts, impossible dates, missing reference, \"pending\" status."))),
        h("li", {}, icon("lock"), h("div", {}, h("strong", {}, "Your numbers stay here"), h("span", {}, "The amount you expect and your account digits are compared on this device."))),
        h("li", {}, icon("bank"), h("div", {}, h("strong", {}, "Then check your bank app"), h("span", {}, "A screenshot can't prove money arrived. Your bank app or SMS alert can.")))),
    ),
    h("form", { class: "composer", onsubmit: (e: Event) => { e.preventDefault(); runProof(); } },
      h("div", { class: "examples" }, h("span", {}, "Try an example"),
        h("button", { type: "button", class: "chip-btn", onclick: () => demo(false) }, "Clean receipt"),
        h("button", { type: "button", class: "chip-btn", onclick: () => demo(true) }, "Edited receipt")),
      h("label", { class: "drop", for: "proof" }, dropHint, proofPreview), proofFile,
      h("div", { class: "grid2" },
        h("div", {}, h("label", { for: "expect" }, "Amount you expect (₦)"), amountBox),
        h("div", {}, h("label", { for: "mine4" }, "Last 4 digits of your account"), mine4)),
      h("div", { class: "bar-row" }, h("span", { class: "fine" }, "Both optional. They never leave this device."), proofBtn),
    ),
  ),
  sellOut,
);

async function demo(edited: boolean) {
  setProof(await demoReceipt(edited));
  amountBox.value = "85000";
  mine4.value = "0303";
  runProof();
}

async function runProof() {
  if (!proofBlob) return sellOut.replaceChildren(h("p", { class: "error" }, "Add a receipt screenshot first."));
  const done = busy(proofBtn, "Checking…");
  sellOut.replaceChildren(h("p", { class: "wait" }, "Looking for signs of editing…"));
  try {
    const r = await checkProof(proofBlob, { amount: Number(amountBox.value.replace(/\D/g, "")) || undefined, accountLast4: last4(mine4.value) || undefined });
    sellOut.replaceChildren(renderProof(r));
    sellOut.querySelector<HTMLElement>(".slip")?.focus();
  } catch (e) { sellOut.replaceChildren(errorBox(e)); } finally { done(); }
}

function renderProof(r: ProofResult) {
  const d = r.details;
  const head = !r.readable
    ? { cls: "some", status: "Couldn't read it", title: "This doesn't look like a transfer receipt", sub: "Add a clear screenshot of the transfer receipt or alert." }
    : r.signs.length
      ? { cls: "many", status: "Don't release goods yet", title: "Some things on this receipt don't add up", sub: "Don't release the goods until the money shows in your bank app." }
      : { cls: "clear", status: "No signs of editing", title: "Now check your bank app", sub: "This can't show whether money arrived. Check your bank app or SMS alert before you hand over goods." };
  const rows: [string, string | null][] = [
    ["Amount", d.amount != null ? naira(d.amount) : null], ["From", d.senderName], ["To", d.recipientName],
    ["Account", d.recipientAccount], ["Bank or app", d.bank], ["Reference", d.reference], ["Date", d.dateTime],
  ];
  return h("div", { class: "results" }, h("article", { class: `slip ${head.cls}`, tabindex: "-1" },
    h("div", { class: "slip-head" }, h("span", { class: "status" }, head.status), h("h2", {}, head.title), h("p", {}, head.sub),
      h("div", { class: "where" }, ranChip(r.source, r.ms, r.fallback), h("span", { class: "why" }, r.reason))),
    r.signs.length > 0 && h("ul", { class: "flags" }, ...r.signs.map((s) =>
      h("li", { class: "w2" }, h("strong", {}, s.label), s.detail && h("q", {}, safe(s.detail)), s.local && h("span", { class: "tag" }, "compared on your device")))),
    r.readable && h("dl", { class: "facts" }, ...rows.filter(([, v]) => v).flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v!)])),
  ));
}
