// On-device privacy work that runs before anything leaves the browser:
// mask the buyer's details, pull the seller's numbers with regex (no model needed),
// and decide the route with a local language check instead of a model's self-report.

export type MaskCounts = { names: number; phones: number; emails: number; numbers: number; addresses: number };

export type Masked = {
  text: string;
  counts: MaskCounts;
  sellerAccounts: string[]; // distinct 10-digit NUBANs from the seller's lines
  sellerPhones: string[];
};

const PHONE = /(?:\+?234[\s-]?|0)[789][01]\d(?:[\s-]?\d){7}\b/g;
const NUBAN = /(?<![\d+])\d{10}(?!\d)/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
// "[12/11/26, 10:31] Tolu: hi", "12/11/2026, 10:31 - Tolu: hi", "Buyer: hi"
const LINE = /^\s*(?:\[[^\]]*\]\s*|\d{1,2}\/\d{1,2}\/\d{2,4},?\s*\d{1,2}:\d{2}(?:\s*[ap]m)?\s*-\s*)?([^:\n]{1,40}):\s?(.*)$/i;
const BUYER_LABELS = new Set(["buyer", "me", "you", "customer"]);

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function maskChat(chat: string, myName = ""): Masked {
  const counts: MaskCounts = { names: 0, phones: 0, emails: 0, numbers: 0, addresses: 0 };
  const sellerAccounts = new Set<string>();
  const sellerPhones = new Set<string>();
  const me = myName.trim().toLowerCase();

  const lines = chat.split(/\r?\n/).map((line) => {
    const m = line.match(LINE);
    const label = m?.[1]?.trim().toLowerCase() ?? "";
    const isBuyer = !!m && (BUYER_LABELS.has(label) || (!!me && (label === me || label.includes(me))));
    if (!isBuyer) {
      for (const p of line.match(PHONE) ?? []) sellerPhones.add(p.replace(/\D/g, ""));
      for (const n of line.replace(PHONE, " ").match(NUBAN) ?? []) sellerAccounts.add(n);
      return line;
    }
    let body = m![2];
    body = body.replace(PHONE, () => (counts.phones++, "[PHONE]"));
    body = body.replace(NUBAN, () => (counts.numbers++, "[NUMBER]"));
    const prefix = line.slice(0, line.length - m![2].length);
    return prefix + body; // the buyer's own name in the label is masked below, with every other mention
  });

  let text = lines.join("\n").replace(EMAIL, () => (counts.emails++, "[EMAIL]"));
  if (me.length >= 2) text = maskTerms(text, [myName.trim()], "[NAME]", (n) => (counts.names += n));
  return { text, counts, sellerAccounts: [...sellerAccounts], sellerPhones: [...sellerPhones] };
}

/** Replace each term (case-insensitive, whole words where possible). */
export function maskTerms(text: string, terms: string[], token: string, onCount: (n: number) => void): string {
  for (const t of terms.map((t) => t.trim()).filter((t) => t.length >= 2 && !t.startsWith("["))) {
    const re = new RegExp(`(?<![\\w])${escapeRe(t)}(?![\\w])`, "gi");
    let n = 0;
    text = text.replace(re, () => (n++, token));
    onCount(n);
  }
  return text;
}

export function maskedSummary(c: MaskCounts): string {
  const parts: string[] = [];
  const add = (n: number, one: string, many: string) => n && parts.push(`${n} ${n === 1 ? one : many}`);
  add(c.names, "name", "names");
  add(c.phones, "phone number", "phone numbers");
  add(c.emails, "email", "emails");
  add(c.numbers, "account number", "account numbers");
  add(c.addresses, "address", "addresses");
  return parts.join(", ");
}

// Local routing check. Nano can't judge its own language (wrong 5 of 8 in M0).
const LANG_WORDS: Record<string, string[]> = {
  Pidgin: ["abeg", "na", "don", "dem", "no be", "dat", "wahala", "oya", "wetin", "dey", "una", "oga", "wey", "sharp sharp", "no wahala", "e don", "make i", "na im", "abi", "sabi", "fit bring", "pikin", "comot", "shey"],
  Yoruba: ["ẹ", "ṣ", "ọ", "e kaaro", "e jowo", "ejo", "owo", "sanwo", "rara", "beeni", "o wa", "nigbati"],
  Igbo: ["biko", "nna", "kedu", "ego", "nwanne", "daalu", "ọ dị"],
  Hausa: ["don allah", "yanzu", "kudi", "nagode", "sannu", "ina kwana", "wallahi"],
};
export const LONG_CHAT_CHARS = 4000;

export function detectLanguage(chat: string): string | null {
  const t = ` ${chat.toLowerCase()} `;
  let best: [string, number] = ["", 0];
  for (const [lang, words] of Object.entries(LANG_WORDS)) {
    const hits = words.filter((w) => (/^[a-z ]+$/.test(w) ? new RegExp(`\\b${w}\\b`).test(t) : t.includes(w))).length;
    if (hits > best[1]) best = [lang, hits];
  }
  return best[1] >= 2 ? best[0] : null;
}

// Hard rules: never call anyone a scammer, never say a payment is real.
export function safe(s: string | null | undefined): string {
  if (!s) return "";
  return s
    // Drop any sentence that labels a person; we report signals, not verdicts.
    .replace(/[^.!?\n]*\b(scam(?:mer)?s?|fraud(?:ster)?s?|con ?(?:men|man)|419ers?|yahoo ?boys?)\b[^.!?\n]*[.!?]?\s*/gi, "")
    .replace(/\b(payment|transfer|receipt|alert)\s+(is|looks|seems)\s+(real|genuine|legit(?:imate)?|authentic|confirmed|successful)\b/gi, "$1 shows no visible warning signs");
}

export function last4(n: string | null | undefined) {
  const d = (n ?? "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : "";
}

// Deterministic phrase checks. These run on the device for every chat, so the clearest
// signals never depend on a model (Nano over- and under-reports them).
const RELATIVE = "(?:sister|brother|bro|cousin|friend|husband|wife|uncle|aunty|auntie|aunt|mum|mom|mama|papa|dad|boss|pa|manager|partner|oga|madam|in-?law|guy)";
export const PHRASE_RULES: { id: string; re: RegExp }[] = [
  // "na my cousin account", "pay to my sister's account", "use my brother acct"
  { id: "third_party_account", re: new RegExp(`\\bmy\\s+${RELATIVE}(?:'s|s)?\\s+(?:own\\s+)?(?:account|acct|acc|number)\\b`, "i") },
  { id: "third_party_account", re: new RegExp(`\\b(?:account|acct)\\s+(?:na|is|belongs to)\\s+(?:for\\s+)?my\\s+${RELATIVE}\\b`, "i") },
  // "my own account get issue", "my account has a problem", "use this new account"
  { id: "account_change", re: /\bmy\s+(?:own\s+)?(?:account|acct)\s+(?:get|has|have|dey get|is having|get small)\s+(?:an?\s+)?(?:issue|problem|wahala|restriction|block)/i },
  { id: "account_change", re: /\baccount\s+(?:change|don change|has changed|changed)\b/i },
  { id: "account_change", re: /\b(?:use|pay (?:in)?to)\s+(?:this|the)\s+(?:new|other)\s+(?:account|acct)\b/i },
  // "no pay on delivery", "we don't do pay on delivery", "no refund"
  { id: "no_refund", re: /\b(?:no|don'?t do|we no dey do|no dey do)\s+(?:pay(?:ment)?\s+on\s+delivery|POD|refunds?)\b/i },
  { id: "extra_fees", re: /\b(?:clearing|customs|waybill|activation|insurance)\s+(?:fee|charge|money)\b/i },
];

export function phraseFlags(chat: string): { id: string; evidence: string }[] {
  const out: { id: string; evidence: string }[] = [];
  for (const line of chat.split(/\r?\n/)) {
    for (const r of PHRASE_RULES) {
      const m = line.match(r.re);
      if (!m || out.some((o) => o.id === r.id)) continue;
      // Quote just the sentence that matched.
      const body = line.replace(/^[^:]{1,40}:\s*/, "");
      const sentence = body.split(/(?<=[.!?])\s+/).find((x) => r.re.test(x)) ?? body;
      out.push({ id: r.id, evidence: sentence.trim().slice(0, 160) });
    }
  }
  return out;
}
