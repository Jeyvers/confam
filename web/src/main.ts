import "@fontsource-variable/plus-jakarta-sans";
import "./styles.css";
import appConfig from "../../shared/app.config.json";
import {
  runAgent, checkReviewText, checkChat, readSellerShot, writeBrief, type ChatResult, type Brief, triageProof, screenReview, nanoStatus, initNano, toJpeg, OfflineError,
  ISSUE_LABEL, KIND_LABEL, SIGN_LABEL, type AgentResult, type ProofTriage, type TextCheck, type Ran,
} from "./ai";
import {
  findSellers, recentSellers, createSeller, saveAgent, approvedReviews, newReviewId, saveProof, blobToDataUrl, proofSrc, submitReview,
  isAdmin, myReviews, pendingReviews, saveScreen, approve, reject, OUTCOMES, type Seller, type Review, type Outcome, type Proof,
} from "./data";
import { parseHandle, key, profileUrl, sellerId, scrubNumbers, PLATFORMS, type Platform } from "./handles";
import { coverDetails } from "./redact";
import models from "../../shared/models.json";
import { POINTS, MAX_OLD_NAMES, DETAILED_CHARS, pointsFor, level } from "./points";
import { maskedSummary, safe } from "./privacy";
import { demoChats } from "./demo";
import { adminSignIn, adminSignOut, onUser, saveAccount, isSaved } from "./firebase";

// ---------- tiny DOM helper (user and model text is only ever set as text, never HTML) ----------
type Child = Node | string | number | null | undefined | false;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "value") (el as any).value = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids) if (c != null && c !== false && c !== "" && c !== 0) el.append(typeof c === "number" ? String(c) : c);
  return el;
}
/** replaceChildren that skips empty values. */
function fill(el: Element | null | undefined, ...kids: Child[]) {
  el?.replaceChildren(...(kids.filter((c) => c != null && c !== false && c !== "" && c !== 0).map((c) => (typeof c === "number" ? String(c) : c)) as (Node | string)[]));
}
const $ = <T extends HTMLElement>(sel: string) => document.querySelector(sel) as T;
const naira = (n: number) => Math.round(n).toLocaleString(); // currency-neutral: buyers can be anywhere
const day = (r: Review) => r.createdAt?.toDate().toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) ?? "";
const at = (s: string) => `@${s}`;

const ICON: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  agent: '<rect x="4" y="7" width="16" height="12" rx="3"/><path d="M12 3v4M9 13h.01M15 13h.01"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  proof: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  check: '<path d="M5 12l5 5 9-10"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  out: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chat: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  clip: '<path d="M20 12l-7.5 7.5a5 5 0 0 1-7-7L13 5a3.3 3.3 0 0 1 4.7 4.7l-7.4 7.4a1.7 1.7 0 0 1-2.4-2.4L15 8"/>',
  eyeoff: '<path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/>',
};
function icon(name: string, size = 20) {
  const s = document.createElement("span");
  s.className = "ic";
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[name]}</svg>`;
  return s;
}
function stars(n: number, size = "") {
  const r = Math.round(n * 2) / 2;
  const el = h("span", { class: `stars ${size}`, role: "img", "aria-label": `${n.toFixed(1)} out of 5 stars` });
  for (let i = 1; i <= 5; i++) el.append(h("span", { class: i <= r ? "on" : i - 0.5 === r ? "half" : "" }, "★"));
  return el;
}
function ranChip(r: Ran, label?: string) {
  return h("span", { class: `chip ${r.source === "on_device" ? "device" : "cloud"}`, title: r.source === "on_device" ? "Gemini Nano, built into Chrome. Nothing left your device." : "Gemini in the cloud, through Firebase AI Logic." },
    label ?? (r.source === "on_device" ? "On your device" : "In the cloud"),
    h("span", { class: "ms" }, `${(r.ms / 1000).toFixed(1)} s`));
}
function errorText(e: unknown) {
  if (e instanceof OfflineError) return e.message;
  const m = String((e as any)?.message ?? e);
  if (m.includes("app-check") || m.includes("App Check")) return "This site couldn't verify itself with the server (App Check). Reload and try again.";
  if (m.includes("permission")) return "The server refused that request. Reload and try again.";
  return `That didn't work: ${m}`;
}
const errorBox = (e: unknown) => h("p", { class: "error", role: "alert" }, errorText(e));
function busy(btn: HTMLButtonElement, label: string) {
  const prev = [...btn.childNodes];
  btn.disabled = true;
  btn.textContent = label;
  btn.setAttribute("aria-busy", "true");
  return () => { btn.disabled = false; fill(btn, ...prev); btn.removeAttribute("aria-busy"); };
}
/** A pattern generated from the username: the same every time, and clearly not a photo of the seller. */
function avatar(handle: string) {
  let hash = 2166136261;
  for (const c of handle) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  const hue = hash % 360, hue2 = (hue + 40 + ((hash >>> 9) % 80)) % 360;
  let cells = "";
  for (let y = 0; y < 5; y++) for (let x = 0; x < 3; x++) {
    if ((hash >>> (y * 3 + x)) & 1) {
      const fill = (hash >>> (y + x + 15)) & 1 ? `hsl(${hue} 70% 52%)` : `hsl(${hue2} 75% 60%)`;
      cells += `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`;
      if (x < 2) cells += `<rect x="${4 - x}" y="${y}" width="1" height="1" fill="${fill}"/>`;
    }
  }
  const el = h("span", { class: "avatar pattern", "aria-hidden": "true" });
  el.innerHTML = `<svg viewBox="-0.5 -0.5 6 6" width="100%" height="100%"><rect x="-0.5" y="-0.5" width="6" height="6" fill="hsl(${hue} 60% 94%)"/>${cells}</svg>`;
  return el;
}

// ---------- shell ----------
const view = h("main", { id: "view" });
document.title = `${appConfig.appName}: ${appConfig.tagline}`;
$("#app").append(
  h("header", { class: "top" },
    h("a", { class: "brand", href: "#/" }, h("img", { src: "/logo.svg", alt: "", width: 30, height: 30 }), h("span", {}, appConfig.appName)),
    h("div", { class: "top-right" },
      h("span", { id: "device" }),
      h("a", { class: "pill points-pill", id: "points-pill", href: "#/me", hidden: true }),
      h("a", { class: "btn small ghost hide-sm", href: "#/chat" }, icon("chat", 16), "Check a chat"),
      h("a", { class: "btn small ghost", href: "#/write" }, icon("pen", 16), "Write a review"),
    ),
  ),
  h("div", { class: "offline", id: "offline", hidden: true }, "You're offline. You can still draft a review, and Chrome's on-device AI can check it. Searching and posting need internet."),
  view,
  h("footer", { class: "foot" },
    h("p", {}, `Reviews on ${appConfig.appName} are written by buyers. AI checks every proof before a review appears, and a person looks at anything unclear. They describe one person's experience. ${appConfig.appName} can't promise that any seller is safe.`),
    h("p", {}, "Phone and account numbers are removed from reviews. Reviewers stay anonymous."),
  ),
);

async function renderDevice() {
  const el = $("#device");
  fill(el);
  const s = await nanoStatus();
  if (s === "available") el.append(h("span", { class: "pill ok", title: "Gemini Nano is ready in this browser. Review checks run on your device." }, "On-device AI ready"));
  else if (s === "downloading") el.append(h("span", { class: "pill" }, "Setting up on-device AI…"));
  else if (s === "downloadable") {
    const b = h("button", { class: "pill action", title: "Download Chrome's built-in AI so review checks run privately on your device" }, "Set up on-device AI");
    b.onclick = async () => {
      b.disabled = true;
      const ok = await initNano((p) => (b.textContent = `Downloading ${Math.round(p * 100)}%`));
      if (!ok) b.textContent = "Couldn't set up on-device AI";
      else renderDevice();
    };
    el.append(b);
  }
}
renderDevice();
addEventListener("pointerdown", async () => { if ((await nanoStatus()) === "available") initNano(); }, { once: true });
const syncOnline = () => ($("#offline").hidden = navigator.onLine);
addEventListener("online", syncOnline);
addEventListener("offline", syncOnline);
syncOnline();
if ("serviceWorker" in navigator && import.meta.env.PROD) navigator.serviceWorker.register("/sw.js");

// ---------- router ----------
function route() {
  const [, page, a, b] = location.hash.replace(/^#/, "").split("/").map(decodeURIComponent);
  scrollTo(0, 0);
  const plat = (p: string): Platform => (p === "tiktok" ? "tiktok" : "instagram");
  if (page === "s" && b) return sellerPage(plat(a), b);
  if (page === "write") return b ? writePage(plat(a), b) : writeStart();
  if (page === "admin") return adminPage();
  if (page === "chat") return chatPage();
  if (page === "me") return mePage();
  return home();
}
addEventListener("hashchange", route);
route();

// =================== HOME ===================
function searchForm(initial = "", platform: Platform = "instagram") {
  let plat = platform;
  const input = h("input", { type: "text", value: initial, placeholder: "@handle or profile link", "aria-label": "Seller's handle or profile link", autocomplete: "off", autocapitalize: "off", spellcheck: "false", required: true });
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Platform" });
  const segBtns = (Object.keys(PLATFORMS) as Platform[]).map((p) => {
    const b = h("button", { type: "button", role: "radio", "aria-checked": String(p === plat) }, PLATFORMS[p]);
    b.onclick = () => { plat = p; segBtns.forEach((x, i) => x.setAttribute("aria-checked", String(Object.keys(PLATFORMS)[i] === p))); };
    return b;
  });
  seg.append(...segBtns);
  const shotIn = h("input", { type: "file", accept: "image/*", class: "visually-hidden", id: `shot-${Math.random().toString(36).slice(2)}` });
  const shotMsg = h("span", { class: "small muted", "aria-live": "polite" }, "or ");
  const shotLabel = h("label", { class: "linkish", for: shotIn.id }, "upload a screenshot of their profile or chat");
  shotMsg.append(shotLabel);
  shotIn.onchange = async () => {
    const f = shotIn.files?.[0];
    if (!f) return;
    fill(shotMsg, "Reading the screenshot…");
    try {
      const r = await readSellerShot(await toJpeg(f));
      const handle = r.handle ? key(r.handle) : "";
      if (!handle) { fill(shotMsg, "Couldn't see a handle in that screenshot. Type it instead, or ", shotLabel); return; }
      sessionStorage.setItem(`shot:${handle}`, JSON.stringify({ source: r.source, ms: r.ms }));
      location.hash = `#/s/${r.platform === "unknown" ? plat : r.platform}/${handle}`;
    } catch (e) {
      fill(shotMsg, errorText(e), " ", shotLabel);
    } finally { shotIn.value = ""; }
  };
  const form = h("form", { class: "search" }, seg, h("div", { class: "search-row" }, icon("search"), input, h("button", { class: "primary", type: "submit" }, "Check seller")), h("div", { class: "shot-row" }, shotIn, shotMsg));
  form.onsubmit = (e) => {
    e.preventDefault();
    const { handle, platform: p } = parseHandle(input.value);
    if (!handle) return input.focus();
    location.hash = `#/s/${p ?? plat}/${handle}`;
  };
  return form;
}

async function home() {
  const recent = h("div", { class: "grid" });
  fill(view, 
    h("section", { class: "hero" },
      h("p", { class: "eyebrow" }, "For buyers on Instagram and TikTok"),
      h("h1", {}, "Check the seller ", h("span", { class: "hl" }, "before"), " you send money."),
      h("p", { class: "lede" }, "Search a vendor's handle. Read reviews from real buyers, each one backed by a receipt or chat our moderators have checked. Our AI agent also tracks the names a seller used before, so a new handle can't hide old reviews."),
      searchForm(),
    ),
    h("section", { class: "steps" },
      ...[
        ["search", "Search a handle", "Paste an @handle or link, or upload a screenshot. AI on your device reads it."],
        ["agent", "The agent investigates", "It checks our reviews, searches the web for the seller's earlier names, then writes you a brief."],
        ["proof", "Read reviews with proof", "Every review shows its receipts and chats. A moderator approves each one first."],
        ["pen", "Add your own", "Bought from them? Your review warns or reassures the next buyer. No sign-up."],
      ].map(([i, t, d], n) => h("div", { class: "step" }, h("span", { class: "num" }, String(n + 1)), icon(i), h("strong", {}, t), h("span", {}, d))),
    ),
    h("a", { class: "card chat-promo", href: "#/chat" },
      icon("chat", 28),
      h("div", {}, h("strong", {}, "Already chatting with a seller?"), h("span", { class: "muted" }, "Paste the chat and we'll point out warning signs, like pressure to pay first or paying into someone else's account. Your details are hidden on your device first.")),
      icon("arrow")),
    h("section", { class: "recent" }, h("h2", {}, "Recently reviewed"), recent),
  );
  try {
    const list = await recentSellers();
    if (!list.length) recent.replaceWith(h("p", { class: "muted" }, "No reviews yet. Search a seller you've bought from and write the first one."));
    else recent.append(...list.map(sellerCard));
  } catch (e) {
    recent.replaceWith(errorBox(e));
  }
}

function sellerCard(s: Seller) {
  const avg = s.ratingSum / Math.max(1, s.approvedCount);
  return h("a", { class: "card seller-card", href: `#/s/${s.platform}/${s.handle}` },
    avatar(s.handle),
    h("div", {}, h("strong", {}, at(s.handle)), h("span", { class: "muted small" }, s.displayName ?? PLATFORMS[s.platform])),
    h("div", { class: "rate" }, stars(avg, "sm"), h("span", { class: "small muted" }, `${s.approvedCount} review${s.approvedCount === 1 ? "" : "s"}`)),
  );
}

// =================== SELLER PAGE ===================
const AGENT_TTL = 3 * 24 * 3600 * 1000;
const agentCache = (handle: string, platform: Platform) => `agent:${platform}:${handle}`;
function cachedAgent(handle: string, platform: Platform): AgentResult | null {
  try { return JSON.parse(sessionStorage.getItem(agentCache(handle, platform)) ?? "null"); } catch { return null; }
}

async function sellerPage(platform: Platform, handle: string) {
  handle = key(handle);
  const head = h("section", { class: "seller-head card" });
  const history = h("div", { class: "history" });
  const agentBox = h("section", { class: "card agent", "aria-live": "polite" });
  const briefBox = h("div", { "aria-live": "polite" });
  const list = h("section", { class: "reviews", "aria-live": "polite" }, h("p", { class: "muted" }, "Loading reviews…"));
  const writeHref = `#/write/${platform}/${handle}`;
  fill(view,
    h("div", { class: "page-top" }, h("a", { class: "back", href: "#/" }, icon("back", 16), "New search"), searchForm("", platform)),
    h("div", { class: "seller-layout" },
      h("div", { class: "main-col" }, head, briefBox, list),
      h("aside", { class: "side-col" }, agentBox,
        h("a", { class: "card chat-promo sm", href: "#/chat" }, icon("chat", 22), h("div", {}, h("strong", {}, `Chatting with ${at(handle)}?`), h("span", { class: "muted small" }, "Paste the chat to check it for warning signs.")), icon("arrow", 18))),
    ),
    h("a", { class: "btn fab primary", href: writeHref }, icon("pen", 18), "Review this seller"),
  );

  let matches: Seller[] = [];
  let reviews: Review[] = [];
  let agent: AgentResult | null = null;
  let webTried = false;
  const id = sellerId(platform, handle);
  const primary = () => matches.find((s) => s.id === id) ?? matches.find((s) => s.handles.includes(handle)) ?? matches[0] ?? null;

  const renderHead = () => {
    const p = primary();
    const n = reviews.length;
    const avg = n ? reviews.reduce((a, r) => a + r.rating, 0) / n : 0;
    const shown = p && p.handle !== handle ? p : null;
    fill(head,
      avatar(handle),
      h("div", { class: "who" },
        h("h1", {}, at(handle)),
        h("p", { class: "muted" },
          [agent?.displayName ?? p?.displayName, PLATFORMS[platform]].filter(Boolean).join(" · "), " · ",
          h("a", { href: profileUrl(platform, handle), target: "_blank", rel: "noopener" }, "Open profile ", icon("out", 13))),
        shown && h("p", { class: "note" }, `This name is linked to ${at(shown.handle)}, so their reviews are shown here too.`),
      ),
      h("div", { class: "score" },
        ...(n ? [h("span", { class: "big" }, avg.toFixed(1)), stars(avg), h("span", { class: "small muted" }, `${n} approved review${n === 1 ? "" : "s"}`)]
          : [h("span", { class: "small muted" }, "No reviews yet")]),
      ),
      history,
    );
    renderHistory();
  };

  const earlierNames = () => {
    const items: { name: string; k: string; tag: string; cls: string; evidence?: string }[] = [];
    const seen = new Set([handle]);
    const add = (name: string, platformName: string, tag: string, cls: string, evidence?: string) => {
      const k = key(name);
      if (!k || seen.has(k)) return;
      seen.add(k);
      items.push({ name: platformName === "business_name" ? name : at(name.replace(/^@/, "")), k, tag, cls, evidence });
    };
    for (const s of matches) {
      add(s.handle, s.platform, "Has reviews here", "rev");
      for (const e of s.history ?? []) add(e.name, e.platform, e.source === "reviewer" ? "Confirmed by reviewers" : "Found by AI agent", e.source === "reviewer" ? "rev" : "ai", e.evidence);
    }
    for (const p of agent?.previousNames ?? []) add(p.name, p.platform, "Found by AI agent", "ai", p.evidence);
    return items;
  };

  const renderHistory = () => {
    const items = earlierNames();
    fill(history,
      h("h2", { class: "label" }, icon("history", 16), "Name history"),
      h("ul", {},
        h("li", {}, h("strong", {}, at(handle)), h("span", { class: "tag now" }, "Current")),
        ...items.map((i) => h("li", {}, h("strong", {}, i.name), h("span", { class: `tag ${i.cls}` }, i.tag), i.evidence && h("span", { class: "ev" }, i.evidence))),
      ),
      items.length ? null : h("p", { class: "small muted" }, agent || webTried ? (models.webSearch ? "No earlier names found." : "No earlier names reported yet. Know one? Add it in a review for +15 points.") : "Looking for earlier names…"),
    );
  };

  const renderReviews = () => {
    renderHead();
    if (!reviews.length) {
      fill(list,
        h("div", { class: "empty card" },
          icon("pen", 28),
          h("h2", {}, `No reviews for ${at(handle)} yet`),
          h("p", { class: "muted" }, "Bought from this seller? Your review, with a receipt or chat as proof, helps the next buyer decide. It takes two minutes and you don't need an account."),
          h("a", { class: "btn primary", href: writeHref }, "Write the first review"),
        ),
      );
      return;
    }
    fill(list, h("h2", { class: "section-title" }, "Reviews"), ...reviews.map((r) => reviewCard(r, r.sellerHandle !== handle ? r.sellerHandle : null)));
  };

  // ----- The agent. Each step shows where it ran: your device, the cloud, or our database. -----
  async function runAgentSteps(forceWeb: boolean) {
    const trace = h("ol", { class: "trace" });
    const findings = h("div", { class: "findings" });
    fill(agentBox,
      h("div", { class: "row" }, h("h2", { class: "label" }, icon("agent", 16), "Seller agent"), h("button", { class: "ghost small", onclick: () => runAgentSteps(true) }, "Run again")),
      trace, findings);
    const step = (label: string) => {
      const text = h("span", { class: "t" }, label);
      const li = h("li", { class: "doing" }, text);
      trace.append(li);
      return {
        done(msg: string, badge?: Node) { li.className = "done"; text.textContent = msg; if (badge) li.append(badge); },
        fail(msg: string) { li.className = "fail"; text.textContent = msg; },
        skip(msg: string) { li.className = "skip"; text.textContent = msg; },
      };
    };

    // 1. (when the buyer started from a screenshot) Read it on the device.
    const shot = sessionStorage.getItem(`shot:${handle}`);
    if (shot) {
      const s = JSON.parse(shot);
      step("").done(`Read ${at(handle)} from your screenshot`, ranChip(s));
    }

    // 2. Our database: reviews under this exact name.
    const s2 = step(`Checking reviews under ${at(handle)}`);
    try {
      matches = await findSellers([handle]);
      reviews = await approvedReviews(matches.map((m) => m.id));
      renderReviews();
      s2.done(`Found ${reviews.length} approved review${reviews.length === 1 ? "" : "s"} under ${at(handle)}`, dbTag());
    } catch (e) {
      s2.fail(`Couldn't load reviews: ${errorText(e)}`);
      fill(list, errorBox(e));
    }

    // 3. Cloud + Google Search: earlier names and what people say online. Cached for 3 days.
    // Off unless shared/models.json has webSearch: true (grounding needs a paid Gemini tier).
    if (models.webSearch) {
    const s3 = step(`Searching the web for ${at(handle)}'s earlier names`);
    const p = primary();
    const saved = forceWeb ? null : (p?.agent && Date.now() - (p.agent.checkedAt?.toMillis?.() ?? 0) < AGENT_TTL ? p.agent : null) ?? cachedAgent(handle, platform);
    if (saved) {
      agent = saved;
      s3.done(`Used a recent web search: ${countNames(saved)}`, h("span", { class: "chip cloud" }, "Cloud, saved"));
    } else {
      try {
        const r = await runAgent(handle, PLATFORMS[platform]);
        agent = r;
        sessionStorage.setItem(agentCache(handle, platform), JSON.stringify(r));
        s3.done(`Searched the web: ${countNames(r)}`, ranChip(r, "Cloud + Google Search"));
        const pr = primary();
        if (pr) saveAgent(pr.id, stripRan(r)).catch((e) => console.warn("Couldn't save agent result", e));
      } catch (e) {
        console.warn("Web search failed", e);
        s3.skip("Couldn't search the web right now");
      }
    }
    }
    webTried = true;
    if (agent) renderFindings(findings, agent);
    renderHistory();

    // 4. Our database again: reviews filed under any earlier name.
    const names = earlierNames();
    if (names.length) {
      const s4 = step(`Checking reviews under ${names.length} earlier name${names.length === 1 ? "" : "s"}`);
      try {
        const more = await findSellers(names.map((n) => n.k));
        for (const m of more) if (!matches.some((x) => x.id === m.id)) matches.push(m);
        const before = reviews.length;
        reviews = await approvedReviews(matches.map((m) => m.id));
        renderReviews();
        const added = reviews.length - before;
        s4.done(added ? `Found ${added} more review${added === 1 ? "" : "s"} under earlier names` : "No more reviews under earlier names", dbTag());
      } catch (e) {
        s4.fail(`Couldn't check earlier names: ${errorText(e)}`);
      }
    }

    // 5. On the device: the buyer's brief. The verdict comes from the data; the AI only explains it.
    const verdict = decideVerdict(reviews, agent);
    if (verdict === "no_track_record") {
      step("").done("Nothing to summarise yet");
      fill(briefBox, unknownSeller(platform, handle, !!agent, writeHref));
      return;
    }
    const s5 = step("Writing your brief");
    fill(briefBox, h("section", { class: "card brief pending" }, h("p", { class: "muted" }, "The agent is writing your brief…")));
    try {
      const b = await writeBrief({
        verdict, handle, platform: PLATFORMS[platform],
        reviews: reviews.map((r) => ({ rating: r.rating, outcome: OUTCOMES[r.outcome], text: r.text })),
        names: earlierNames().map((n) => n.name),
        web: agent ? { summary: agent.summary, mentions: agent.mentions } : null,
      });
      s5.done("Wrote your brief", ranChip(b));
      fill(briefBox, renderBrief(b));
    } catch (e) {
      s5.fail(`Couldn't write the brief: ${errorText(e)}`);
      fill(briefBox);
    }
  }

  renderHead();
  await runAgentSteps(false);
}

const BAD: Outcome[] = ["never_delivered", "not_as_described"];
/** The verdict comes from the reviews and web findings, never from the model. */
function decideVerdict(reviews: Review[], agent: AgentResult | null): Brief["verdict"] {
  const bad = reviews.filter((r) => BAD.includes(r.outcome) || r.rating <= 2).length;
  const complaints = agent?.mentions.filter((m) => m.tone === "complaint").length ?? 0;
  if (!reviews.length) return complaints ? "problems_reported" : "no_track_record";
  if (bad / reviews.length >= 0.5) return "problems_reported";
  if (bad || complaints) return "mixed";
  return "good_track_record";
}

/** Nothing known about this username: say so plainly instead of dressing it up as a profile. */
function unknownSeller(platform: Platform, handle: string, searched: boolean, writeHref: string) {
  return h("section", { class: "card brief none unknown" },
    h("div", { class: "row" }, h("h2", { class: "label" }, icon("agent", 16), "What we know"), h("span", { class: "verdict none" }, "No information yet")),
    h("p", { class: "headline" }, `We don't know anything about ${at(handle)} yet.`),
    h("ul", {},
      h("li", {}, "Nobody has reviewed this account on Confam."),
      models.webSearch ? h("li", {}, searched ? "We found nothing about it online." : "We couldn't search the web for it right now.") : null,
      h("li", {}, `We can't confirm the account exists. Check the spelling, then open it on ${PLATFORMS[platform]} to make sure it's the seller you're talking to.`)),
    h("div", { class: "row" },
      h("a", { class: "btn ghost small", href: profileUrl(platform, handle), target: "_blank", rel: "noopener" }, `Open on ${PLATFORMS[platform]} `, icon("out", 14)),
      h("a", { class: "btn primary small", href: writeHref }, icon("pen", 15), "I bought from them")),
    h("p", { class: "next" }, h("strong", {}, "Before you pay a seller nobody knows: "), "ask to pay on delivery, or pay a small part first. Pay only into an account in the seller's own or business name."),
  );
}

const AGENT_VERDICT: Record<Brief["verdict"], [string, string]> = {
  good_track_record: ["Good track record", "good"],
  mixed: ["Mixed reports", "warn"],
  problems_reported: ["Problems reported", "bad"],
  no_track_record: ["No track record yet", "none"],
};
function renderBrief(b: Brief) {
  const [label, cls] = AGENT_VERDICT[b.verdict] ?? AGENT_VERDICT.no_track_record;
  return h("section", { class: `card brief ${cls}` },
    h("div", { class: "row" }, h("h2", { class: "label" }, icon("agent", 16), "Agent's brief"), ranChip(b)),
    h("span", { class: `verdict ${cls}` }, label),
    h("p", { class: "headline" }, safe(b.headline)),
    b.points.length ? h("ul", {}, ...b.points.map((p) => h("li", {}, safe(p)))) : null,
    b.nextStep && h("p", { class: "next" }, h("strong", {}, "Before you pay: "), safe(b.nextStep)),
  );
}
const dbTag = () => h("span", { class: "chip db" }, "Database");
const countNames = (a: AgentResult) => {
  const n = a.previousNames.length, m = a.mentions.length;
  return `${n} earlier name${n === 1 ? "" : "s"}, ${m} mention${m === 1 ? "" : "s"} online`;
};

function stripRan(a: AgentResult & Partial<Ran>): AgentResult {
  const { source, ms, ...rest } = a as any;
  return rest;
}

function renderFindings(box: HTMLElement, a: AgentResult) {
  const tones = { complaint: "Complaint", positive: "Positive", neutral: "Mention" };
  const widget = h("div", { class: "gsearch" });
  if (a.searchWidget) widget.attachShadow({ mode: "open" }).innerHTML = a.searchWidget; // Google-provided, required with grounding
  fill(box,
    h("h3", { class: "label sm" }, "What the web says"),
    h("p", {}, safe(a.summary) || "Nothing found on the web about this seller. That's normal for small sellers."),
    a.mentions.length ? h("ul", { class: "mentions" }, ...a.mentions.map((m) => h("li", { class: m.tone }, h("span", { class: "tone" }, tones[m.tone] ?? "Mention"), h("span", {}, safe(m.what)), h("span", { class: "src" }, m.source)))) : null,
    a.sources.length ? h("details", { class: "sources" }, h("summary", {}, `${a.sources.length} sources`), h("ul", {}, ...a.sources.map((s) => h("li", {}, h("a", { href: s.uri, target: "_blank", rel: "noopener" }, s.title))))) : null,
    widget,
    h("p", { class: "small muted" }, "The agent reports what's public online. It can be wrong; reviews with proof are the stronger signal."),
  );
}

function reviewCard(r: Review, under: string | null) {
  return h("article", { class: "card review" },
    h("div", { class: "review-top" },
      stars(r.rating),
      h("span", { class: `outcome ${r.outcome}` }, OUTCOMES[r.outcome]),
      h("span", { class: "small muted" }, day(r)),
    ),
    under && h("p", { class: "note small" }, `Written when the seller was ${at(under)}`),
    (r.item || r.amount) && h("p", { class: "item" }, [r.item, r.amount ? naira(r.amount) : ""].filter(Boolean).join(" · ")),
    h("p", { class: "text" }, r.text),
    h("div", { class: "proofs" }, ...r.proofs.map(proofThumb)),
    h("p", { class: "verified small" }, icon("shield", 15), r.approvedBy === "ai" ? "Proof checked by AI" : "Proof checked by a moderator"),
  );
}

function proofThumb(p: Proof) {
  const img = h("img", { alt: p.caption ?? "Proof screenshot" });
  const a = h("a", { class: "thumb", href: "#", title: p.caption ?? "Proof" });
  proofSrc(p).then((src) => { img.src = src; }).catch(() => {});
  a.onclick = async (e) => { e.preventDefault(); const w = window.open(); if (w) w.document.body.innerHTML = `<img src="${await proofSrc(p)}" style="max-width:100%">`; };
  a.append(img);
  if (p.kind) a.append(h("span", {}, KIND_LABEL[p.kind]));
  return a;
}

// =================== WRITE A REVIEW ===================
function writeStart() {
  let plat: Platform = "instagram";
  const input = h("input", { type: "text", placeholder: "@handle or profile link", autocomplete: "off", autocapitalize: "off", required: true });
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Platform" });
  const btns = (Object.keys(PLATFORMS) as Platform[]).map((p) => {
    const b = h("button", { type: "button", role: "radio", "aria-checked": String(p === plat) }, PLATFORMS[p]);
    b.onclick = () => { plat = p; btns.forEach((x, i) => x.setAttribute("aria-checked", String(Object.keys(PLATFORMS)[i] === p))); };
    return b;
  });
  seg.append(...btns);
  const form = h("form", { class: "search" }, seg, h("div", { class: "search-row" }, icon("search"), input, h("button", { class: "primary" }, "Continue")));
  form.onsubmit = (e) => {
    e.preventDefault();
    const { handle, platform } = parseHandle(input.value);
    if (handle) location.hash = `#/write/${platform ?? plat}/${handle}`;
  };
  fill(view, h("section", { class: "narrow" }, h("h1", {}, "Who did you buy from?"), h("p", { class: "muted" }, "Enter the seller's handle."), form));
}

type Draft = { blob: Blob; url: string; triage: ProofTriage | null; covered: boolean; el: HTMLElement };

function writePage(platform: Platform, handle: string) {
  handle = key(handle);
  const draftKey = `draft:${platform}:${handle}`;
  const saved = JSON.parse(localStorage.getItem(draftKey) ?? "{}");
  let rating = saved.rating ?? 0;
  let outcome: Outcome | null = saved.outcome ?? null;
  const proofs: Draft[] = [];
  let lastCheck: TextCheck | null = null;

  const starRow = h("div", { class: "star-input", role: "radiogroup", "aria-label": "Rating" });
  const paintStars = () => [...starRow.children].forEach((b, i) => { b.classList.toggle("on", i < rating); b.setAttribute("aria-checked", String(i + 1 === rating)); });
  for (let i = 1; i <= 5; i++) starRow.append(h("button", { type: "button", role: "radio", "aria-label": `${i} star${i > 1 ? "s" : ""}`, onclick: () => { rating = i; paintStars(); save(); } }, "★"));
  paintStars();

  const outcomeRow = h("div", { class: "chips", role: "radiogroup", "aria-label": "What happened" });
  const paintOutcome = () => [...outcomeRow.children].forEach((b) => b.setAttribute("aria-checked", String((b as HTMLElement).dataset.v === outcome)));
  for (const [k, v] of Object.entries(OUTCOMES)) outcomeRow.append(h("button", { type: "button", role: "radio", "data-v": k, onclick: () => { outcome = k as Outcome; paintOutcome(); save(); } }, v));
  paintOutcome();

  const item = h("input", { type: "text", placeholder: "e.g. Nike Air Force 1, size 43", value: saved.item ?? "", maxlength: 80 });
  const amount = h("input", { type: "text", inputmode: "numeric", placeholder: "e.g. 45000", value: saved.amount ?? "" });
  const text = h("textarea", { rows: 6, maxlength: 1500, placeholder: "What did you order, how did paying and delivery go, and what did you get? Stick to what happened." }, saved.text ?? "");
  const textCheck = h("div", { class: "text-check", "aria-live": "polite" });
  const oldNames = h("input", { type: "text", placeholder: "e.g. @teeclosets, Tee's Closet", value: saved.oldNames ?? "" });
  const fileIn = h("input", { type: "file", accept: "image/*", multiple: true, class: "visually-hidden", id: "proof-in" });
  const proofGrid = h("div", { class: "proof-grid" });
  const addBtn = h("label", { class: "add-proof", for: "proof-in" }, icon("proof", 22), h("strong", {}, "Add proof"), h("span", {}, "Receipt, chat or photo"));
  const out = h("div", { "aria-live": "polite" });
  const submit = h("button", { class: "primary big", type: "submit" }, "Send for review");
  const pointsPreview = h("div", { class: "points-preview", "aria-live": "polite" });
  const updatePoints = () => {
    const names = oldNames.value.split(",").filter((s) => key(s).length >= 3).length;
    const len = text.value.trim().length;
    const pts = pointsFor({ proofs: proofs.length, oldNames: names, textLength: len });
    fill(pointsPreview,
      h("div", { class: "row" }, h("strong", {}, `You'll earn ${pts} points`), h("span", { class: "small muted" }, "when your review is published")),
      h("ul", { class: "small" },
        h("li", { class: "got" }, `Review +${POINTS.review}`),
        h("li", { class: proofs.length ? "got" : "" }, `Proof +${POINTS.proof} each${proofs.length ? ` (${proofs.length})` : ""}`),
        h("li", { class: names ? "got" : "" }, `Earlier name +${POINTS.oldName} each, up to ${MAX_OLD_NAMES}${names ? ` (${Math.min(names, MAX_OLD_NAMES)})` : ""}`),
        h("li", { class: len >= DETAILED_CHARS ? "got" : "" }, `Detailed review (${DETAILED_CHARS}+ characters) +${POINTS.detailed}`)));
  };

  function save() {
    localStorage.setItem(draftKey, JSON.stringify({ rating, outcome, item: item.value, amount: amount.value, text: text.value, oldNames: oldNames.value }));
    updatePoints();
  }
  for (const el of [item, amount, text, oldNames]) el.addEventListener("input", save);

  // On-device text check: runs when the reviewer pauses.
  let timer = 0;
  text.addEventListener("input", () => {
    clearTimeout(timer);
    lastCheck = null;
    if (text.value.trim().length >= 40) timer = setTimeout(runCheck, 1500) as any;
    else fill(textCheck);
  });
  async function runCheck() {
    const v = text.value.trim();
    if (v.length < 20) return;
    fill(textCheck, h("p", { class: "small muted" }, "Checking your review…"));
    try {
      const c = await checkReviewText(v);
      if (text.value.trim() !== v) return;
      lastCheck = c;
      const scrub = scrubNumbers(v);
      if (!c.issues.length && !scrub.removed) {
        fill(textCheck, h("p", { class: "ok small" }, icon("check", 15), "Looks clear and factual.", ranChip(c)));
        return;
      }
      fill(textCheck, h("div", { class: "issues" },
        h("div", { class: "row" }, h("strong", {}, "Before you send"), ranChip(c)),
        h("ul", {},
          ...c.issues.map((i) => h("li", {}, h("strong", {}, ISSUE_LABEL[i.kind]), i.quote && h("q", {}, i.quote))),
          scrub.removed ? h("li", {}, h("strong", {}, "Phone or account numbers will be removed"), h("span", {}, "We never publish them.")) : null),
        c.suggestion && h("div", { class: "suggest" }, h("p", { class: "small muted" }, "Suggested wording:"), h("p", {}, c.suggestion),
          h("button", { type: "button", class: "ghost small", onclick: () => { text.value = c.suggestion; save(); fill(textCheck, h("p", { class: "ok small" }, icon("check", 15), "Updated.")); } }, "Use this wording")),
      ));
    } catch (e) {
      fill(textCheck, h("p", { class: "small muted" }, `Couldn't check the text (${errorText(e)}). You can still send it.`));
    }
  }

  fileIn.onchange = async () => {
    for (const f of [...(fileIn.files ?? [])].slice(0, 4 - proofs.length)) addProof(await toJpeg(f));
    fileIn.value = "";
  };
  function addProof(blob: Blob) {
    const d: Draft = { blob, url: URL.createObjectURL(blob), triage: null, covered: false, el: h("div", { class: "proof-card" }) };
    proofs.push(d);
    updatePoints();
    paintProof(d);
    proofGrid.insertBefore(d.el, addBtn);
    addBtn.hidden = proofs.length >= 4;
    triageProof(blob).then((t) => { d.triage = t; paintProof(d); }).catch((e) => {
      console.warn("Proof triage failed", e);
      d.el.querySelector(".cap")!.textContent = "Couldn't describe this image, but you can still add it.";
    });
  }
  function paintProof(d: Draft) {
    const t = d.triage;
    const cover = h("button", { type: "button", class: "ghost small" }, icon("eyeoff", 15), d.covered ? "Cover more" : "Cover details");
    cover.onclick = async () => {
      const b = await coverDetails(d.blob);
      if (!b) return;
      URL.revokeObjectURL(d.url);
      d.blob = b; d.url = URL.createObjectURL(b); d.covered = true;
      paintProof(d);
    };
    const remove = h("button", { type: "button", class: "x", "aria-label": "Remove" }, icon("x", 14));
    remove.onclick = () => {
      proofs.splice(proofs.indexOf(d), 1);
      updatePoints();
      d.el.remove();
      addBtn.hidden = false;
    };
    fill(d.el, 
      h("img", { src: d.url, alt: t?.caption ?? "Proof" }), remove,
      h("div", { class: "proof-meta" },
        t ? h("div", { class: "row" }, h("span", { class: "kind" }, KIND_LABEL[t.kind]), ranChip(t)) : null,
        h("p", { class: "cap small" }, t ? t.caption : "Reading this image…"),
        t?.hasPersonalInfo && !d.covered ? h("p", { class: "warn small" }, `This seems to show "${t.personalInfo}". You may want to cover it before sending.`) : null,
        d.covered ? h("p", { class: "ok small" }, icon("check", 14), "Details covered on your device") : null,
        cover,
      ),
    );
  }

  const form = h("form", { class: "write", novalidate: true },
    field("Your rating", starRow),
    field("What happened?", outcomeRow),
    h("div", { class: "two" }, field("What did you buy?", item, "optional"), field("How much did you pay?", amount, "optional")),
    field("Your review", h("div", {}, text, textCheck), "Checked by AI on your device when available, before anything is sent."),
    field("Proof", h("div", {}, proofGrid, fileIn), "At least one: a payment receipt, your chat with the seller, or a photo of what arrived. AI checks it against your review when you send. If anything's unclear, a person looks at it first."),
    field("Did this seller use another name before?", oldNames, `Optional, and worth +${POINTS.oldName} points each. Earlier handles or business names, separated by commas. This helps buyers find reviews when sellers change their name.`),
    pointsPreview,
    out,
    h("div", { class: "submit-row" }, submit, h("p", { class: "small muted" }, "Your name is never shown. Phone and account numbers are removed.")),
  );
  proofGrid.append(addBtn);
  updatePoints();

  form.onsubmit = async (e) => {
    e.preventDefault();
    fill(out);
    const problems: string[] = [];
    if (!rating) problems.push("Choose a star rating.");
    if (!outcome) problems.push("Choose what happened.");
    if (text.value.trim().length < 20) problems.push("Write a few sentences about what happened.");
    if (!proofs.length) problems.push("Add at least one proof screenshot.");
    if (problems.length) return out.append(h("div", { class: "error", role: "alert" }, h("ul", {}, ...problems.map((p) => h("li", {}, p)))));
    if (!navigator.onLine) return out.append(h("p", { class: "error" }, "You're offline. Your draft is saved on this device; send it when you're back online."));
    const done = busy(submit, "Sending…");
    try {
      const agent = cachedAgent(handle, platform);
      const sid = await createSeller(platform, handle, agent ? stripRan(agent) : null);
      const id = newReviewId();
      // Compress each proof so it fits in a Firestore document (< ~700 KB).
      const small: Blob[] = [];
      for (const p of proofs) {
        let b = await toJpeg(p.blob, 1280);
        if (b.size > 500_000) b = await toJpeg(p.blob, 900);
        small.push(b);
      }
      const amt = Number(amount.value.replace(/[^\d.]/g, ""));
      const draft = { rating, outcome: outcome!, item: item.value.trim(), amount: amt > 0 ? amt : null, text: scrubNumbers(text.value.trim()).text };
      // The AI moderator (cloud): does the proof back up the review?
      submit.textContent = "AI is checking your proof…";
      let screen: Awaited<ReturnType<typeof screenReview>> | null = null;
      try {
        // Don't keep the buyer waiting: after 12 s the review goes to a person instead.
        screen = await Promise.race([
          screenReview({ handle, platform: PLATFORMS[platform], ...draft, outcome: OUTCOMES[draft.outcome], images: small }),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 12000)),
        ]);
      } catch (e) { console.warn("AI proof check failed or was slow; sending to a moderator", e); }
      const approved = screen?.overall === "approve" && !screen.images.some((i) => i.personalInfo || i.signs.length);
      submit.textContent = "Sending…";
      const uploaded: Proof[] = [];
      for (const [i, b] of small.entries()) {
        const u = await saveProof(id, await blobToDataUrl(b));
        uploaded.push({ ...u, kind: proofs[i].triage?.kind ?? null, caption: proofs[i].triage?.caption ?? null });
      }
      await submitReview({
        ...(screen ? { screen } : {}),
        id, sellerId: sid, sellerHandle: handle, platform, rating, outcome: outcome!,
        item: scrubNumbers(item.value.trim()).text, amount: amt > 0 ? amt : null,
        text: scrubNumbers(text.value.trim()).text,
        oldNames: oldNames.value.split(",").map((s) => s.trim()).filter((s) => key(s).length >= 3).slice(0, 5),
        proofs: uploaded,
        textCheckedOn: lastCheck?.source ?? "",
      }, approved ? "approved" : "pending");
      localStorage.removeItem(draftKey);
      const earned = pointsFor({ proofs: uploaded.length, oldNames: oldNames.value.split(",").filter((s) => key(s).length >= 3).length, textLength: draft.text.length });
      refreshPoints();
      scrollTo(0, 0);
      fill(view, await successScreen({ approved, earned, handle, platform, screen }));
    } catch (err) {
      done();
      out.append(errorBox(err));
    }
  };

  fill(view, 
    h("div", { class: "page-top" }, h("a", { class: "back", href: `#/s/${platform}/${handle}` }, icon("back", 16), "Back")),
    h("section", { class: "write-wrap" },
      h("div", { class: "write-head" }, avatar(handle), h("div", {}, h("p", { class: "eyebrow" }, `Review ${platform === "instagram" ? "an" : "a"} ${PLATFORMS[platform]} seller`), h("h1", {}, at(handle)))),
      form,
    ),
  );
}

function field(label: string, control: HTMLElement, hint?: string) {
  return h("div", { class: "field" }, h("span", { class: "flabel" }, label), hint && h("span", { class: "hint" }, hint), control);
}

// =================== ADMIN ===================
let unsubUser: (() => void) | null = null;
function adminPage() {
  unsubUser?.();
  fill(view, h("p", { class: "muted" }, "Loading…"));
  unsubUser = onUser(async (u) => {
    if (!location.hash.startsWith("#/admin")) return;
    if (!u || u.isAnonymous) {
      const b = h("button", { class: "primary" }, "Sign in with Google");
      b.onclick = async () => { try { await adminSignIn(); } catch (e) { b.after(errorBox(e)); } };
      fill(view, h("section", { class: "narrow card" }, icon("shield", 32), h("h1", {}, "Moderators"), h("p", { class: "muted" }, "Sign in to approve reviews."), b));
      return;
    }
    if (!(await isAdmin())) {
      fill(view, h("section", { class: "narrow card" }, h("h1", {}, "Not a moderator"),
        h("p", { class: "muted" }, `${u.email} isn't on the moderator list. Add a document with this email as its ID to the "admins" collection in Firestore.`),
        h("button", { class: "ghost", onclick: () => adminSignOut() }, "Sign out")));
      return;
    }
    await moderation(u.email!);
  });
}

async function moderation(email: string) {
  const listEl = h("div", { class: "mod-list" }, h("p", { class: "muted" }, "Loading pending reviews…"));
  fill(view, 
    h("div", { class: "row mod-head" }, h("h1", {}, "Pending reviews"), h("span", { class: "small muted" }, email), h("button", { class: "ghost small", onclick: () => adminSignOut() }, "Sign out")),
    listEl,
  );
  let pending: Review[];
  try {
    pending = await pendingReviews();
  } catch (e) {
    return fill(listEl, errorBox(e));
  }
  if (!pending.length) return fill(listEl, h("div", { class: "empty card" }, icon("check", 28), h("h2", {}, "All caught up"), h("p", { class: "muted" }, "No reviews waiting.")));
  fill(listEl, ...pending.map(modCard));
  // AI pre-check, one at a time, saved so it runs once per review.
  for (const r of pending) if (!r.screen) await runScreen(r);
}

const screenSlots = new Map<string, HTMLElement>();
function modCard(r: Review) {
  const slot = h("div", { class: "screen" });
  screenSlots.set(r.id, slot);
  paintScreen(r);
  const approveBtn = h("button", { class: "primary" }, icon("check", 16), "Approve");
  const reason = h("select", { "aria-label": "Reason" },
    ...["Proof doesn't support the review", "Proof looks edited", "Personal details showing", "Wrong seller", "Insulting or not factual", "Duplicate"].map((o) => h("option", {}, o)));
  const rejectBtn = h("button", { class: "ghost danger" }, "Reject");
  const card = h("article", { class: "card mod" },
    h("div", { class: "row" },
      h("a", { href: `#/s/${r.platform}/${r.sellerHandle}`, class: "strong" }, at(r.sellerHandle)),
      h("span", { class: "small muted" }, `${PLATFORMS[r.platform]} · ${day(r)}`),
      r.textCheckedOn && h("span", { class: "small muted" }, `text checked ${r.textCheckedOn === "on_device" ? "on device" : "in cloud"}`)),
    h("div", { class: "review-top" }, stars(r.rating), h("span", { class: `outcome ${r.outcome}` }, OUTCOMES[r.outcome])),
    (r.item || r.amount) && h("p", { class: "item" }, [r.item, r.amount ? naira(r.amount) : ""].filter(Boolean).join(" · ")),
    h("p", { class: "text" }, r.text),
    r.oldNames.length ? h("p", { class: "small" }, h("strong", {}, "Says earlier names were: "), r.oldNames.join(", "), h("span", { class: "muted" }, " (added to name history on approval)")) : null,
    h("div", { class: "proofs big" }, ...r.proofs.map(proofThumb)),
    slot,
    h("div", { class: "mod-actions" }, approveBtn, h("span", { class: "spacer" }), reason, rejectBtn),
  );
  approveBtn.onclick = async () => {
    const done = busy(approveBtn, "Approving…");
    try { await approve(r); card.replaceWith(h("p", { class: "ok card" }, icon("check", 16), `Approved review of ${at(r.sellerHandle)}.`)); }
    catch (e) { done(); card.append(errorBox(e)); }
  };
  rejectBtn.onclick = async () => {
    const done = busy(rejectBtn, "Rejecting…");
    try { await reject(r, reason.value); card.replaceWith(h("p", { class: "muted card" }, `Rejected review of ${at(r.sellerHandle)}: ${reason.value}.`)); }
    catch (e) { done(); card.append(errorBox(e)); }
  };
  return card;
}

async function runScreen(r: Review) {
  const slot = screenSlots.get(r.id);
  slot?.replaceChildren(h("p", { class: "small muted" }, icon("agent", 15), "AI is pre-checking the proof…"));
  try {
    const s = await screenReview({ handle: r.sellerHandle, platform: PLATFORMS[r.platform], rating: r.rating, outcome: OUTCOMES[r.outcome], item: r.item, amount: r.amount, text: r.text, images: await Promise.all(r.proofs.map(async (p) => (await fetch(await proofSrc(p))).blob())) });
    r.screen = s;
    saveScreen(r.id, s).catch(() => {});
    paintScreen(r);
  } catch (e) {
    slot?.replaceChildren(h("p", { class: "small muted" }, `AI pre-check failed: ${errorText(e)}`), h("button", { class: "ghost small", onclick: () => runScreen(r) }, "Retry"));
  }
}

function paintScreen(r: Review) {
  const slot = screenSlots.get(r.id);
  const s = r.screen;
  if (!slot || !s) return;
  const verdict = { approve: ["Looks consistent", "good"], look_closer: ["Look closer", "warn"], reject: ["Suggest rejecting", "bad"] }[s.overall] ?? ["Unclear", "warn"];
  fill(slot, 
    h("div", { class: "row" }, h("strong", {}, "AI pre-check"), h("span", { class: `verdict ${verdict[1]}` }, verdict[0]), ranChip(s)),
    h("p", { class: "small" }, s.reason),
    h("ol", { class: "small" }, ...s.images.map((im) => h("li", {},
      `Supports the review: ${im.supports}. Shows the seller: ${im.showsSeller}.`,
      im.personalInfo ? h("span", { class: "warn" }, " Personal details visible.") : null,
      ...im.signs.map((g) => h("div", { class: "warn" }, `${SIGN_LABEL.get(g.id) ?? g.id}: ${g.detail}`))))),
    h("p", { class: "small muted" }, "The AI can't confirm a payment happened. You decide."),
  );
}

// =================== CHECK A CHAT ===================
function chatPage() {
  const chatBox = h("textarea", { rows: 9, "aria-label": "Your chat with the seller", placeholder: "Paste your chat with the seller here (WhatsApp: ⋮ → More → Export chat, or copy the messages)", spellcheck: "false" });
  const nameBox = h("input", { type: "text", autocomplete: "given-name", placeholder: "Your name, as it appears in the chat (optional)" });
  const shots = h("input", { type: "file", accept: "image/*", multiple: true, class: "visually-hidden", id: "chat-shots" });
  const shotsLabel = h("span", { class: "small muted" });
  const btn = h("button", { class: "primary", type: "submit" }, "Check chat");
  const out = h("div", { class: "chat-out", "aria-live": "polite" });
  shots.onchange = () => {
    const n = shots.files?.length ?? 0;
    shotsLabel.textContent = n ? `${n} screenshot${n > 1 ? "s" : ""} added` : "";
    if (n) chatBox.value = "";
  };
  async function go() {
    const text = chatBox.value;
    const images = text.trim() ? [] : [...(shots.files ?? [])];
    const done = busy(btn, "Checking…");
    fill(out, h("p", { class: "muted" }, "Hiding your details on this device, then checking the chat…"));
    try {
      fill(out, chatResult(await checkChat({ text, images, myName: nameBox.value })));
      out.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      fill(out, errorBox(e));
    } finally { done(); }
  }
  const form = h("form", { class: "write" },
    h("div", { class: "examples" }, h("span", { class: "small muted" }, "Try an example:"),
      ...demoChats.map((d) => h("button", { type: "button", class: "ghost small", onclick: () => { chatBox.value = d.chat; shots.value = ""; shotsLabel.textContent = ""; go(); } }, d.label))),
    chatBox,
    h("div", { class: "name-row" }, icon("lock", 16), nameBox),
    h("div", { class: "row" },
      h("label", { class: "btn ghost small", for: "chat-shots" }, icon("clip", 16), "Or add screenshots"), shots, shotsLabel,
      h("span", { class: "spacer" }), btn),
    h("p", { class: "small muted" }, "Phone numbers, account numbers and your name are hidden on this device before anything is checked. Chats are never stored."),
  );
  form.onsubmit = (e) => { e.preventDefault(); go(); };
  fill(view,
    h("div", { class: "page-top" }, h("a", { class: "back", href: "#/" }, icon("back", 16), "Home")),
    h("section", { class: "write-wrap" },
      h("p", { class: "eyebrow" }, "Before you pay"),
      h("h1", { class: "page-h1" }, "Check your chat with the seller"),
      h("p", { class: "muted lede-sm" }, "Paste the conversation, in any language. We'll point out common warning signs."),
      form, out),
  );
}

function chatLevel(flags: ChatResult["flags"]) {
  const score = flags.reduce((s, f) => s + f.weight, 0);
  if (score === 0) return { cls: "clear", status: "Looks okay so far", title: "No warning signs in this chat", sub: "That's a good start. Still check the seller's reviews before you pay." };
  if (score <= 3) return { cls: "some", status: "Ask before you pay", title: "A few things to check before you pay", sub: "These can be innocent, but ask the seller about them first." };
  return { cls: "many", status: "Hold off paying", title: "Several warning signs in this chat", sub: "Ask for pay on delivery, or buy from a seller you can meet." };
}

function chatResult(r: ChatResult) {
  const lv = chatLevel(r.flags);
  const s = r.seller;
  const m = r.masked;
  const hidden = m ? maskedSummary(m.counts) : "";
  return h("article", { class: `card slip ${lv.cls}` },
    h("span", { class: "status" }, lv.status),
    h("h2", {}, lv.title),
    h("p", { class: "muted" }, lv.sub),
    h("div", { class: "row" }, ranChip(r), r.fallback && h("span", { class: "small warn" }, "quick on-device check, less accurate"), h("span", { class: "small muted" }, r.reason)),
    r.flags.length ? h("ul", { class: "flags" }, ...r.flags.map((f) =>
      h("li", { class: `w${f.weight}` }, h("strong", {}, f.label), f.evidence && h("q", {}, safe(f.evidence)), f.local && h("span", { class: "tag ai" }, "found on your device")))) : null,
    m && h("details", { class: "privacy small" },
      h("summary", {}, hidden ? `Hidden on this device before checking: ${hidden}.` : "See exactly what was checked", r.maskedOnDevice ? " Names and addresses found by the on-device model." : ""),
      h("pre", {}, m.text)),
    s.handle
      ? h("a", { class: "card chat-promo sm", href: `#/s/instagram/${key(s.handle)}` }, avatar(key(s.handle)),
          h("div", {}, h("strong", {}, `See reviews of ${at(key(s.handle))}`), h("span", { class: "muted small" }, "Read what other buyers say, and the seller's name history.")), icon("arrow", 18))
      : h("p", { class: "small muted" }, "Know the seller's handle? ", h("a", { href: "#/" }, "Search their reviews"), " before you pay."),
    (s.item || s.amount) && h("p", { class: "small muted" }, [s.item, s.amount ? naira(s.amount) : ""].filter(Boolean).join(" · ")),
  );
}

// =================== MY POINTS ===================
async function refreshPoints() {
  const pill = $("#points-pill");
  try {
    const mine = await myReviews();
    if (!mine.length) return;
    const pts = mine.filter((r) => r.status === "approved").reduce((a, r) => a + reviewPoints(r), 0);
    fill(pill, "★ ", `${pts} pts`);
    pill.hidden = false;
  } catch { /* points are a bonus; never block the page */ }
}
const reviewPoints = (r: Review) => pointsFor({ proofs: r.proofs.length, oldNames: r.oldNames.length, textLength: r.text.length });
refreshPoints();

async function mePage() {
  fill(view, h("p", { class: "muted" }, "Loading your points…"));
  let mine: Review[];
  try { mine = await myReviews(); } catch (e) { return fill(view, errorBox(e)); }
  const published = mine.filter((r) => r.status === "approved");
  const pts = published.reduce((a, r) => a + reviewPoints(r), 0);
  const waiting = mine.filter((r) => r.status === "pending").reduce((a, r) => a + reviewPoints(r), 0);
  const lv = level(pts);
  const status = { approved: ["Published", "good"], pending: ["Waiting for a person", "warn"], rejected: ["Not published", "bad"] } as const;
  fill(view,
    h("section", { class: "narrow" },
      h("section", { class: "card level-card" },
        h("p", { class: "eyebrow" }, `Level ${lv.n}`),
        h("h1", {}, lv.name),
        h("p", { class: "big-points" }, `${pts}`, h("span", {}, " points")),
        h("div", { class: "bar" }, h("span", { style: `width:${Math.round(lv.progress * 100)}%` })),
        h("p", { class: "small muted" }, lv.next ? `${lv.next.left} points to Level ${lv.n + 1}: ${lv.next.name}` : "Top level. Thank you for keeping buyers safe."),
        waiting ? h("p", { class: "small" }, `+${waiting} more points once your waiting reviews are published.`) : null,
      ),
      h("section", { class: "card" },
        h("h2", { class: "label" }, "How to earn points"),
        h("ul", { class: "earn" },
          h("li", {}, h("strong", {}, `+${POINTS.review}`), " for each published review"),
          h("li", {}, h("strong", {}, `+${POINTS.proof}`), " for each proof (receipt, chat, photo)"),
          h("li", {}, h("strong", {}, `+${POINTS.oldName}`), " for each earlier name of the seller you add. This is how we catch sellers who change their name."),
          h("li", {}, h("strong", {}, `+${POINTS.detailed}`), ` for a detailed review (${DETAILED_CHARS}+ characters)`)),
        isSaved() ? h("p", { class: "small muted" }, "Your points are saved to your account.") : null,
      ),
      isSaved() ? null : saveCard(),
      h("h2", { class: "section-title" }, "Your reviews"),
      mine.length
        ? h("div", { class: "my-reviews" }, ...mine.map((r) => {
            const [label, cls] = status[r.status];
            return h("a", { class: "card my-review", href: `#/s/${r.platform}/${r.sellerHandle}` },
              avatar(r.sellerHandle),
              h("div", {}, h("strong", {}, at(r.sellerHandle)), h("span", { class: "small muted" }, `${day(r)} · ${OUTCOMES[r.outcome]}`)),
              h("div", { class: "my-pts" }, h("span", { class: `verdict ${cls}` }, label), h("span", { class: "small" }, r.status === "rejected" ? "0 pts" : `+${reviewPoints(r)} pts`)));
          }))
        : h("div", { class: "empty card" }, h("p", {}, "You haven't written a review yet."), h("a", { class: "btn primary", href: "#/write" }, "Write your first review")),
    ),
  );
}

// =================== AFTER SENDING A REVIEW ===================
async function successScreen(o: { approved: boolean; earned: number; handle: string; platform: Platform; screen: (Ran & { reason: string }) | null }) {
  let total = 0;
  try { total = (await myReviews()).filter((r) => r.status === "approved").reduce((a, r) => a + reviewPoints(r), 0); } catch { /* shown without total */ }
  const lv = level(total);
  return h("section", { class: "narrow success" },
    h("div", { class: "card success-card" },
      h("div", { class: `success-ic ${o.approved ? "ok" : "wait"}` }, icon(o.approved ? "check" : "shield", 34)),
      h("h1", {}, o.approved ? "Your review is live" : "Thanks, your review is in"),
      h("p", { class: "muted" }, o.approved
        ? `AI checked your proof against what you wrote, and published it on ${at(o.handle)}'s page.`
        : `${o.screen ? `AI wants a person to have a quick look: ${o.screen.reason}` : "We'll check your proof shortly."} It's usually published within a day.`),
      o.screen && h("div", { class: "row center" }, h("span", { class: "small muted" }, "Proof checked"), ranChip(o.screen)),
      h("div", { class: "points-award" },
        h("span", { class: "plus" }, `+${o.earned}`),
        h("div", {}, h("strong", {}, o.approved ? "points awarded" : "points on the way"),
          h("span", { class: "small muted" }, o.approved ? `You now have ${total} points · Level ${lv.n}, ${lv.name}` : "Added when your review is published"))),
      lv.next ? h("div", { class: "bar" }, h("span", { style: `width:${Math.round(lv.progress * 100)}%` })) : null,
      lv.next ? h("p", { class: "small muted" }, `${lv.next.left} points to become a ${lv.next.name}`) : null,
    ),
    isSaved() ? null : saveCard(),
    h("div", { class: "success-actions" },
      h("a", { class: "btn primary", href: `#/s/${o.platform}/${o.handle}` }, o.approved ? "See your review" : "Back to the seller"),
      h("a", { class: "btn ghost", href: "#/write" }, "Review another seller")),
  );
}

function saveCard() {
  const btn = h("button", { class: "primary" }, "Continue with Google");
  const card = h("div", { class: "card save-card" },
    h("strong", {}, "Keep your points"),
    h("p", { class: "small muted" }, "Your points live in this browser for now. Create a free account to keep them on any phone as you work towards Trusted reviewer."),
    btn);
  btn.onclick = async () => {
    const done = busy(btn, "Opening Google…");
    try {
      const u = await saveAccount();
      fill(card, h("p", { class: "ok" }, icon("check", 16), `Saved to ${u.email ?? "your Google account"}. Your points are safe.`));
    } catch (e) {
      done();
      card.append(errorBox(e));
    }
  };
  return card;
}
