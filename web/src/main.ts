import "@fontsource-variable/plus-jakarta-sans";
import "./styles.css";
import appConfig from "../../shared/app.config.json";
import {
  runAgent, checkReviewText, checkChat, readSellerShot, writeBrief, type ChatResult, type Brief, triageProof, screenReview, nanoStatus, initNano, toJpeg, OfflineError,
  ISSUE_LABEL, KIND_LABEL, SIGN_LABEL, type AgentResult, type ProofTriage, type TextCheck, type Ran,
} from "./ai";
import {
  findSellers, recentSellers, createSeller, saveAgent, approvedReviews, newReviewId, saveProof, blobToDataUrl, proofSrc, submitReview,
  isAdmin, pendingReviews, saveScreen, approve, reject, OUTCOMES, type Seller, type Review, type Outcome, type Proof,
} from "./data";
import { parseHandle, key, profileUrl, sellerId, scrubNumbers, PLATFORMS, type Platform } from "./handles";
import { coverDetails } from "./redact";
import { maskedSummary, safe } from "./privacy";
import { demoChats } from "./demo";
import { adminSignIn, adminSignOut, onUser } from "./firebase";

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
const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;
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
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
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

// ---------- shell: app bar on top, tab bar at the bottom ----------
const view = h("main", { id: "view" });
document.title = `${appConfig.appName}: ${appConfig.tagline}`;
const tabs = [
  ["#/", "search", "Search"],
  ["#/chat", "chat", "Check chat"],
  ["#/write", "pen", "Review"],
] as const;
const tabBar = h("nav", { class: "tabbar", "aria-label": "Main" },
  ...tabs.map(([href, ic, label]) => h("a", { href, "data-tab": href }, icon(ic, 22), h("span", {}, label))));
$("#app").append(
  h("header", { class: "appbar" },
    h("a", { class: "brand", href: "#/" }, h("img", { src: "/logo.svg", alt: "", width: 28, height: 28 }), h("span", {}, appConfig.appName)),
    h("span", { id: "device" }),
  ),
  h("div", { class: "offline", id: "offline", hidden: true }, "You're offline. You can still check a chat or draft a review on this device."),
  view,
  h("footer", { class: "foot" },
    h("p", {}, `Reviews are written by buyers and describe their own experience. AI checks every proof before a review appears, and a person looks at anything unclear. ${appConfig.appName} can't promise that any seller is safe.`),
  ),
  tabBar,
);
function markTab() {
  const hsh = location.hash || "#/";
  const cur = hsh.startsWith("#/chat") ? "#/chat" : hsh.startsWith("#/write") ? "#/write" : "#/";
  for (const a of tabBar.querySelectorAll("a")) a.classList.toggle("on", a.dataset.tab === cur);
}

async function renderDevice() {
  const el = $("#device");
  fill(el);
  const s = await nanoStatus();
  if (s === "available") el.append(h("span", { class: "pill ok", title: "Gemini Nano is built into this browser, so some checks run privately on your device." }, "Private AI on"));
  else if (s === "downloadable") {
    const b = h("button", { class: "pill action", title: "Download Chrome's built-in AI so some checks run privately on your device" }, "Turn on private AI");
    b.onclick = async () => {
      b.disabled = true;
      const ok = await initNano((p) => (b.textContent = `Downloading ${Math.round(p * 100)}%`));
      if (!ok) b.textContent = "Couldn't turn it on";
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
  return home();
}
addEventListener("hashchange", () => { route(); markTab(); });
markTab();
route();

// =================== HOME ===================
function searchForm(initial = "", platform: Platform = "instagram", compact = false) {
  let plat = platform;
  const input = h("input", { type: "text", value: initial, placeholder: "Seller's @username or link", "aria-label": "Seller's username or profile link", autocomplete: "off", autocapitalize: "off", spellcheck: "false", required: true });
  const seg = h("div", { class: "seg", role: "radiogroup", "aria-label": "Platform" });
  const segBtns = (Object.keys(PLATFORMS) as Platform[]).map((p) => {
    const b = h("button", { type: "button", role: "radio", "aria-checked": String(p === plat) }, PLATFORMS[p]);
    b.onclick = () => { plat = p; segBtns.forEach((x, i) => x.setAttribute("aria-checked", String(Object.keys(PLATFORMS)[i] === p))); };
    return b;
  });
  seg.append(...segBtns);
  const shotIn = h("input", { type: "file", accept: "image/*", class: "visually-hidden", id: `shot-${Math.random().toString(36).slice(2)}` });
  const shotBtn = h("label", { class: "btn ghost shot-btn", for: shotIn.id }, icon("camera", 18), "Use a screenshot instead");
  const shotMsg = h("p", { class: "small muted shot-msg", "aria-live": "polite" });
  shotIn.onchange = async () => {
    const f = shotIn.files?.[0];
    if (!f) return;
    fill(shotMsg, "Reading the screenshot…");
    try {
      const r = await readSellerShot(await toJpeg(f));
      const handle = r.handle ? key(r.handle) : "";
      if (!handle) { fill(shotMsg, "We couldn't find a username in that picture. Try typing it."); return; }
      sessionStorage.setItem(`shot:${handle}`, JSON.stringify({ source: r.source, ms: r.ms }));
      location.hash = `#/s/${r.platform === "unknown" ? plat : r.platform}/${handle}`;
    } catch (e) {
      fill(shotMsg, errorText(e));
    } finally { shotIn.value = ""; }
  };
  const form = h("form", { class: `search${compact ? " compact" : ""}` },
    compact ? null : seg,
    h("div", { class: "search-row" }, icon("search"), input, h("button", { class: "primary", type: "submit", "aria-label": "Check seller" }, compact ? icon("arrow", 18) : "Check")),
    compact ? null : h("div", { class: "shot-row" }, shotIn, shotBtn),
    shotMsg);
  form.onsubmit = (e) => {
    e.preventDefault();
    const { handle, platform: p } = parseHandle(input.value);
    if (!handle) return input.focus();
    location.hash = `#/s/${p ?? plat}/${handle}`;
  };
  return form;
}

async function home() {
  const recent = h("div", { class: "hscroll" });
  fill(view,
    h("section", { class: "hero" },
      h("h1", {}, "Who are you buying from?"),
      h("p", { class: "lede" }, "Check an Instagram or TikTok seller before you send money. See what other buyers say, with proof."),
      searchForm(),
    ),
    h("section", { class: "block" },
      h("h2", { class: "block-title" }, "Recently checked sellers"),
      recent),
    h("a", { class: "card promo", href: "#/chat" },
      h("span", { class: "promo-ic" }, icon("chat", 24)),
      h("div", {}, h("strong", {}, "Already chatting with a seller?"), h("span", {}, "Paste the chat. We'll tell you if anything looks off.")),
      icon("arrow", 18)),
    h("a", { class: "card promo", href: "#/write" },
      h("span", { class: "promo-ic" }, icon("pen", 24)),
      h("div", {}, h("strong", {}, "Bought from someone?"), h("span", {}, "Leave a review with your receipt. It helps the next buyer.")),
      icon("arrow", 18)),
    h("section", { class: "block how" },
      h("h2", { class: "block-title" }, "How it works"),
      h("ol", {},
        h("li", {}, h("strong", {}, "Type the seller's username"), " or upload a screenshot of their page."),
        h("li", {}, h("strong", {}, "We look everywhere"), ": reviews on Confam, and Google for any old names they used."),
        h("li", {}, h("strong", {}, "You get a simple answer"), " and tips before you pay."))),
  );
  try {
    const list = await recentSellers();
    if (!list.length) recent.replaceWith(h("p", { class: "muted small" }, "No reviews yet. Search a seller you've bought from and write the first one."));
    else recent.append(...list.map(sellerCard));
  } catch (e) {
    recent.replaceWith(errorBox(e));
  }
}

/** The seller's real profile picture when we can get it, their initial otherwise. */
function dp(platform: Platform, handle: string, size = 48) {
  const hue = [...handle].reduce((a, c) => a + c.charCodeAt(0), 0) % 360;
  const box = h("span", { class: "dp", style: `--h:${hue};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px` },
    handle.replace(/[^a-z0-9]/gi, "").slice(0, 1).toUpperCase() || "?");
  const img = h("img", { alt: "", loading: "lazy", referrerpolicy: "no-referrer", src: `https://unavatar.io/${platform}/${encodeURIComponent(handle)}?fallback=false` });
  img.onload = () => box.append(img);
  img.onerror = () => img.remove();
  return box;
}
const avatar = (handle: string) => dp("instagram", handle);

function sellerCard(s: Seller) {
  const avg = s.ratingSum / Math.max(1, s.approvedCount);
  return h("a", { class: "card mini-seller", href: `#/s/${s.platform}/${s.handle}` },
    dp(s.platform, s.handle, 52),
    h("strong", {}, at(s.handle)),
    h("span", { class: "rate" }, "★ ", avg.toFixed(1), h("span", { class: "muted" }, ` · ${s.approvedCount}`)),
  );
}

// =================== SELLER PAGE ===================
const AGENT_TTL = 3 * 24 * 3600 * 1000;
const agentCache = (handle: string, platform: Platform) => `agent:${platform}:${handle}`;
function cachedAgent(handle: string, platform: Platform): AgentResult | null {
  try { return JSON.parse(sessionStorage.getItem(agentCache(handle, platform)) ?? "null"); } catch { return null; }
}

const BAD: Outcome[] = ["never_delivered", "not_as_described"];
/** The verdict comes from the data, never from the model. The AI only puts it into words. */
function decideVerdict(reviews: Review[], agent: AgentResult | null): Brief["verdict"] {
  const bad = reviews.filter((r) => BAD.includes(r.outcome) || r.rating <= 2).length;
  const complaints = agent?.mentions.filter((m) => m.tone === "complaint").length ?? 0;
  if (!reviews.length) return complaints ? "problems_reported" : "no_track_record";
  if (bad / reviews.length >= 0.5) return "problems_reported";
  if (bad || complaints) return "mixed";
  return "good_track_record";
}

async function sellerPage(platform: Platform, handle: string) {
  handle = key(handle);
  const writeHref = `#/write/${platform}/${handle}`;
  const statsEl = h("div", { class: "stats" });
  const akaEl = h("div", { class: "aka" });
  const nameEl = h("p", { class: "muted small" }, PLATFORMS[platform]);
  const verdictEl = h("div", { "aria-live": "polite" });
  const howEl = h("details", { class: "how-checked card", open: true }, h("summary", {}, "How we checked this"));
  const howList = h("ol", { class: "trace" });
  howEl.append(howList);
  const feed = h("section", { class: "feed", "aria-live": "polite" });
  const webFeed = h("section", { class: "feed" });
  fill(view,
    h("div", { class: "subbar" }, h("a", { class: "back", href: "#/", "aria-label": "Back" }, icon("back", 20)), searchForm("", platform, true)),
    h("section", { class: "profile" },
      dp(platform, handle, 88),
      h("div", { class: "profile-id" },
        h("h1", {}, at(handle)),
        nameEl,
        h("a", { class: "btn ghost small", href: profileUrl(platform, handle), target: "_blank", rel: "noopener" }, `Open on ${PLATFORMS[platform]}`, icon("out", 14)),
      ),
      statsEl,
      akaEl,
    ),
    verdictEl,
    h("div", { class: "feed-head" }, h("h2", {}, "Buyer reviews"), h("a", { class: "btn primary small", href: writeHref }, icon("pen", 16), "Write one")),
    feed,
    webFeed,
    howEl,
  );

  let matches: Seller[] = [];
  let reviews: Review[] = [];
  let agent: AgentResult | null = null;
  let searching = true;
  const id = sellerId(platform, handle);
  const primary = () => matches.find((s) => s.id === id) ?? matches.find((s) => s.handles.includes(handle)) ?? matches[0] ?? null;

  const earlierNames = () => {
    const items: { name: string; k: string; byAI: boolean }[] = [];
    const seen = new Set([handle]);
    const add = (name: string, pl: string, byAI: boolean) => {
      const k = key(name);
      if (!k || seen.has(k)) return;
      seen.add(k);
      items.push({ name: pl === "business_name" ? name : at(name.replace(/^@/, "")), k, byAI });
    };
    for (const s of matches) {
      add(s.handle, s.platform, false);
      for (const e of s.history ?? []) add(e.name, e.platform, e.source === "agent");
    }
    for (const p of agent?.previousNames ?? []) add(p.name, p.platform, true);
    return items;
  };

  const renderProfile = () => {
    const n = reviews.length;
    const avg = n ? reviews.reduce((a, r) => a + r.rating, 0) / n : 0;
    const names = earlierNames();
    const display = agent?.displayName ?? primary()?.displayName;
    fill(nameEl, [display, PLATFORMS[platform]].filter(Boolean).join(" · "));
    fill(statsEl,
      h("div", {}, h("strong", {}, n ? `★ ${avg.toFixed(1)}` : "–"), h("span", {}, "rating")),
      h("div", {}, h("strong", {}, String(n)), h("span", {}, n === 1 ? "review" : "reviews")),
      h("div", {}, h("strong", {}, searching && !names.length ? "…" : String(names.length)), h("span", {}, names.length === 1 ? "old name" : "old names")));
    fill(akaEl, names.length
      ? h("p", { class: "small" }, h("span", { class: "muted" }, "Also used: "), ...names.flatMap((x, i) => [i ? ", " : "", h("strong", {}, x.name)]),
          primary() && primary()!.handle !== handle ? h("span", { class: "muted" }, ". Their reviews are included below.") : null)
      : null);
  };

  const renderFeed = () => {
    renderProfile();
    if (!reviews.length) {
      fill(feed, h("div", { class: "empty" },
        h("p", {}, h("strong", {}, "No reviews yet.")),
        h("p", { class: "muted" }, "Bought from this seller? Tell others how it went. Add your receipt or chat as proof. No sign-up."),
        h("a", { class: "btn primary", href: writeHref }, "Write the first review")));
      return;
    }
    fill(feed, ...reviews.map((r) => reviewCard(r, r.sellerHandle !== handle ? r.sellerHandle : null)));
  };

  const renderVerdict = (b: Brief | null, verdict: Brief["verdict"]) => {
    const [label, cls] = AGENT_VERDICT[verdict];
    const plain: Record<Brief["verdict"], string> = {
      no_track_record: "Nobody has reviewed this seller on Confam yet. That doesn't mean they're bad, just unknown.",
      good_track_record: "Buyers who reviewed this seller mostly got what they paid for.",
      mixed: "Some buyers had problems with this seller.",
      problems_reported: "Several buyers reported problems with this seller.",
    };
    const tips: Record<Brief["verdict"], string> = {
      no_track_record: "Ask to pay on delivery, or pay a small part first. Never pay into an account in someone else's name without asking why.",
      good_track_record: "Still pay into an account in the seller's own or business name, and keep your receipt.",
      mixed: "Read the reviews below, and ask to pay on delivery if you can.",
      problems_reported: "Be careful. Ask to pay on delivery, or buy from someone you can meet.",
    };
    fill(verdictEl, h("section", { class: `verdict-card ${cls}` },
      h("div", { class: "row" }, h("span", { class: "verdict-label" }, label), b ? ranChip(b) : null),
      h("p", { class: "verdict-text" }, b?.headline ? safe(b.headline) : plain[verdict]),
      b?.points.length ? h("ul", {}, ...b.points.map((p) => h("li", {}, safe(p)))) : null,
      h("p", { class: "tip" }, h("strong", {}, "Before you pay: "), b?.nextStep ? safe(b.nextStep) : tips[verdict]),
    ));
  };

  // ----- The agent. Each step says where it ran: on this device, in the cloud, or our database. -----
  const step = (label: string) => {
    const text = h("span", { class: "t" }, label);
    const li = h("li", { class: "doing" }, text);
    howList.append(li);
    return {
      done(msg: string, badge?: Node) { li.className = "done"; text.textContent = msg; if (badge) li.append(badge); },
      skip(msg: string) { li.className = "skip"; text.textContent = msg; },
    };
  };
  fill(verdictEl, h("section", { class: "verdict-card none loading" }, h("p", { class: "verdict-text" }, `Checking ${at(handle)}…`)));
  renderProfile();
  fill(feed, h("p", { class: "muted small" }, "Loading reviews…"));

  const shot = sessionStorage.getItem(`shot:${handle}`);
  if (shot) step("").done("Read the username from your screenshot", ranChip(JSON.parse(shot)));

  const s1 = step("Looking for reviews on Confam");
  try {
    matches = await findSellers([handle]);
    reviews = await approvedReviews(matches.map((m) => m.id));
    renderFeed();
    s1.done(`Looked for reviews on Confam: ${reviews.length} found`, dbTag());
  } catch (e) {
    s1.skip("Couldn't load reviews right now");
    fill(feed, errorBox(e));
  }

  const s2 = step("Searching Google for old names and posts about them");
  const p = primary();
  const saved = (p?.agent && Date.now() - (p.agent.checkedAt?.toMillis?.() ?? 0) < AGENT_TTL ? p.agent : null) ?? cachedAgent(handle, platform);
  if (saved) {
    agent = saved;
    s2.done(`Searched Google recently: ${countNames(saved)}`, h("span", { class: "chip cloud" }, "Cloud"));
  } else {
    try {
      const r = await runAgent(handle, PLATFORMS[platform]);
      agent = r;
      sessionStorage.setItem(agentCache(handle, platform), JSON.stringify(r));
      s2.done(`Searched Google: ${countNames(r)}`, ranChip(r, "Cloud + Google"));
      const pr = primary();
      if (pr) saveAgent(pr.id, stripRan(r)).catch((e) => console.warn("Couldn't save agent result", e));
    } catch (e) {
      console.warn("Web search failed", e);
      s2.skip("Google search isn't available right now");
    }
  }
  searching = false;
  if (agent) renderWeb(webFeed, agent);
  renderProfile();

  const names = earlierNames();
  if (names.length) {
    const s3 = step(`Looking for reviews under ${names.length} old name${names.length === 1 ? "" : "s"}`);
    try {
      const more = await findSellers(names.map((n) => n.k));
      for (const m of more) if (!matches.some((x) => x.id === m.id)) matches.push(m);
      const before = reviews.length;
      reviews = await approvedReviews(matches.map((m) => m.id));
      renderFeed();
      const added = reviews.length - before;
      s3.done(added ? `Found ${added} more review${added === 1 ? "" : "s"} under old names` : "No reviews under old names", dbTag());
    } catch {
      s3.skip("Couldn't check old names right now");
    }
  }

  const verdict = decideVerdict(reviews, agent);
  if (verdict === "no_track_record") {
    renderVerdict(null, verdict);
  } else {
    const s4 = step("Writing a short summary for you");
    try {
      const b = await writeBrief({
        verdict, handle, platform: PLATFORMS[platform],
        reviews: reviews.map((r) => ({ rating: r.rating, outcome: OUTCOMES[r.outcome], text: r.text })),
        names: earlierNames().map((n) => n.name),
        web: agent ? { summary: agent.summary, mentions: agent.mentions } : null,
      });
      s4.done("Wrote this summary", ranChip(b));
      renderVerdict(b, verdict);
    } catch {
      s4.skip("Summary not available");
      renderVerdict(null, verdict);
    }
  }
  howEl.open = false;
}

const AGENT_VERDICT: Record<Brief["verdict"], [string, string]> = {
  good_track_record: ["Good track record", "good"],
  mixed: ["Mixed reviews", "warn"],
  problems_reported: ["Problems reported", "bad"],
  no_track_record: ["No reviews yet", "none"],
};
const dbTag = () => h("span", { class: "chip db" }, "Confam");
const countNames = (a: AgentResult) => {
  const n = a.previousNames.length, m = a.mentions.length;
  return `${n} old name${n === 1 ? "" : "s"}, ${m} post${m === 1 ? "" : "s"}`;
};

function stripRan(a: AgentResult & Partial<Ran>): AgentResult {
  const { source, ms, ...rest } = a as any;
  return rest;
}

function renderWeb(box: HTMLElement, a: AgentResult) {
  if (!a.mentions.length) return fill(box);
  const tones = { complaint: "Complaint", positive: "Good", neutral: "Mention" };
  const widget = h("div", { class: "gsearch" });
  if (a.searchWidget) widget.attachShadow({ mode: "open" }).innerHTML = a.searchWidget; // Google-provided, required with grounding
  fill(box,
    h("div", { class: "feed-head" }, h("h2", {}, "What people say online"), h("span", { class: "chip cloud" }, "Found by AI")),
    ...a.mentions.map((m) => h("article", { class: "comment" },
      h("span", { class: `dp web ${m.tone}` }, icon("globe", 18)),
      h("div", { class: "bubble" },
        h("div", { class: "who" }, h("strong", {}, m.source || "Online"), h("span", { class: `pill-tone ${m.tone}` }, tones[m.tone] ?? "Mention")),
        h("p", {}, safe(m.what))))),
    a.sources.length ? h("details", { class: "sources small" }, h("summary", {}, `Sources (${a.sources.length})`), h("ul", {}, ...a.sources.map((s) => h("li", {}, h("a", { href: s.uri, target: "_blank", rel: "noopener" }, s.title))))) : null,
    widget,
  );
}

function reviewCard(r: Review, under: string | null) {
  return h("article", { class: "comment" },
    h("span", { class: "dp buyer" }, icon("user", 18)),
    h("div", { class: "bubble" },
      h("div", { class: "who" }, h("strong", {}, "Verified buyer"), stars(r.rating, "sm"), h("span", { class: "muted small" }, day(r))),
      h("span", { class: `outcome ${r.outcome}` }, OUTCOMES[r.outcome]),
      under && h("p", { class: "small muted" }, `When the seller was called ${at(under)}`),
      (r.item || r.amount) && h("p", { class: "item" }, [r.item, r.amount ? naira(r.amount) : ""].filter(Boolean).join(" · ")),
      h("p", { class: "text" }, r.text),
      r.proofs.length ? h("div", { class: "proofs" }, ...r.proofs.map(proofThumb)) : null,
      h("p", { class: "verified small" }, icon("shield", 14), r.approvedBy === "ai" ? "Proof checked by AI" : "Proof checked by a person"),
    ),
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

  function save() {
    localStorage.setItem(draftKey, JSON.stringify({ rating, outcome, item: item.value, amount: amount.value, text: text.value, oldNames: oldNames.value }));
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
      d.el.remove();
      addBtn.hidden = false;
    };
    fill(d.el, 
      h("img", { src: d.url, alt: t?.caption ?? "Proof" }), remove,
      h("div", { class: "proof-meta" },
        t ? h("div", { class: "row" }, h("span", { class: "kind" }, KIND_LABEL[t.kind]), ranChip(t)) : null,
        h("p", { class: "cap small" }, t ? t.caption : "Reading this image…"),
        t?.hasPersonalInfo && !d.covered ? h("p", { class: "warn small" }, "This shows a phone number, account number or address. Cover them before sending.") : null,
        d.covered ? h("p", { class: "ok small" }, icon("check", 14), "Details covered on your device") : null,
        cover,
      ),
    );
  }

  const form = h("form", { class: "write", novalidate: true },
    field("Your rating", starRow),
    field("What happened?", outcomeRow),
    h("div", { class: "two" }, field("What did you buy?", item, "optional"), field("How much did you pay? (₦)", amount, "optional")),
    field("Your review", h("div", {}, text, textCheck), "Checked by AI on your device when available, before anything is sent."),
    field("Proof", h("div", {}, proofGrid, fileIn), "At least one: a payment receipt, your chat with the seller, or a photo of what arrived. AI checks it against your review when you send. If anything's unclear, a person looks at it first."),
    field("Did this seller use another name before?", oldNames, "optional. Earlier handles or business names, separated by commas."),
    out,
    h("div", { class: "submit-row" }, submit, h("p", { class: "small muted" }, "Your name is never shown. Phone and account numbers are removed.")),
  );
  proofGrid.append(addBtn);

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
        screen = await screenReview({ handle, platform: PLATFORMS[platform], ...draft, outcome: OUTCOMES[draft.outcome], images: small });
      } catch (e) { console.warn("AI proof check failed; sending to a moderator", e); }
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
      fill(view, h("section", { class: "narrow done card" },
        icon(approved ? "check" : "shield", 36),
        h("h1", {}, approved ? "Published. Thank you." : "Thanks. Your review is in."),
        screen && h("div", { class: "row" }, h("span", { class: "small muted" }, "AI proof check"), ranChip(screen)),
        h("p", { class: "muted" }, approved
          ? `The AI checked your proof against your review, and it's now live on ${at(handle)}'s page. You've just made it safer for the next buyer.`
          : `${screen ? `The AI wants a person to take a look: ${screen.reason}` : "We couldn't run the AI check right now."} A moderator will review it, usually within a day.`),
        h("a", { class: "btn primary", href: `#/s/${platform}/${handle}` }, approved ? "See your review" : "Back to the seller"),
      ));
    } catch (err) {
      done();
      out.append(errorBox(err));
    }
  };

  fill(view, 
    h("div", { class: "page-top" }, h("a", { class: "back", href: `#/s/${platform}/${handle}` }, icon("back", 16), "Back")),
    h("section", { class: "write-wrap" },
      h("div", { class: "write-head" }, avatar(handle), h("div", {}, h("p", { class: "eyebrow" }, `Review a ${PLATFORMS[platform]} seller`), h("h1", {}, at(handle)))),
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
      h("p", { class: "muted lede-sm" }, "Paste the conversation. We'll point out common warning signs, in English, Pidgin, Yoruba, Igbo or Hausa."),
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
