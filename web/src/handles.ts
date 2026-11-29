// Handles and names are matched on a normalised key so "@Shop.Tee", "instagram.com/shop.tee/"
// and "Shop Tee" all search the same way.

export type Platform = "instagram" | "tiktok";
export const PLATFORMS: Record<Platform, string> = { instagram: "Instagram", tiktok: "TikTok" };

/** Pull a handle (and platform, when it's a link) out of whatever the user pasted. */
export function parseHandle(input: string): { handle: string; platform: Platform | null } {
  let s = input.trim();
  let platform: Platform | null = null;
  const url = s.match(/(?:https?:\/\/)?(?:www\.|m\.|vm\.)?(instagram\.com|instagr\.am|tiktok\.com)\/@?([^/?#\s]+)/i);
  if (url) {
    platform = /tiktok/i.test(url[1]) ? "tiktok" : "instagram";
    s = url[2];
  }
  const handle = s.replace(/^@+/, "").trim().toLowerCase().replace(/[^a-z0-9._]/g, "").replace(/^\.+|\.+$/g, "");
  return { handle, platform };
}

/** Search key for a handle or business name: lowercase letters, digits, dot and underscore. */
export const key = (name: string) => name.trim().replace(/^@+/, "").toLowerCase().replace(/[^a-z0-9._]/g, "");

export const sellerId = (platform: Platform, handle: string) => `${platform}_${handle}`;

export function profileUrl(platform: Platform, handle: string) {
  return platform === "tiktok" ? `https://www.tiktok.com/@${handle}` : `https://www.instagram.com/${handle}/`;
}

// Hard rule: account and phone numbers are never published. They're replaced in review text on this device.
const PHONE = /(?:\+?234[\s-]?|0)[789][01]\d(?:[\s-]?\d){7}\b/g;
const NUBAN = /(?<![\d+])\d{10}(?!\d)/g;
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
export function scrubNumbers(text: string): { text: string; removed: number } {
  let removed = 0;
  const out = text
    .replace(EMAIL, () => (removed++, "[email removed]"))
    .replace(PHONE, () => (removed++, "[phone removed]"))
    .replace(NUBAN, () => (removed++, "[account number removed]"));
  return { text: out, removed };
}
