// Seeds clearly fictional DEMO sellers and reviews, through the same security rules as the website
// (anonymous session + App Check debug token). Every handle starts with "demo_" and every image
// says DEMO, so nothing here can be mistaken for a real seller.
//
//   node scripts/seed-demo.mjs <folder with r1.jpg … r5.jpg, c1.jpg>
//
// What it creates:
//   @demo_teeclosets   2 bad reviews (never delivered), the seller's OLD name
//   @demo_shopwithtee  1 good review, linked to @demo_teeclosets by a reviewer → search it to see
//                      the old name's reviews appear (the "new handle can't hide old reviews" moment)
//   @demo_lagosgadgets 2 good reviews
import fs from "node:fs";

const imgDir = process.argv[2];
if (!imgDir) throw new Error("Pass the folder with the demo images.");
const root = decodeURIComponent(new URL("..", import.meta.url).pathname);
const cfg = fs.readFileSync(root + "web/src/firebase.config.local.ts", "utf8");
const get = (k) => cfg.match(new RegExp(k + ':\\s*"([^"]*)"'))?.[1] ?? cfg.match(new RegExp(k + ' = "([^"]*)"'))?.[1];
const apiKey = get("apiKey"), appId = get("appId"), project = get("projectId"), debug = get("appCheckDebugToken");

const ac = await (await fetch(`https://firebaseappcheck.googleapis.com/v1/projects/${project}/apps/${appId}:exchangeDebugToken?key=${apiKey}`,
  { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ debugToken: debug }) })).json();
if (!ac.token) throw new Error("App Check exchange failed: " + JSON.stringify(ac));
const su = await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${apiKey}`,
  { method: "POST", headers: { "content-type": "application/json", "X-Firebase-AppCheck": ac.token }, body: JSON.stringify({ returnSecureToken: true }) })).json();
if (!su.idToken) throw new Error("Anonymous sign-in failed: " + JSON.stringify(su));
const uid = su.localId;
const H = { "content-type": "application/json", authorization: `Bearer ${su.idToken}`, "X-Firebase-AppCheck": ac.token };
const base = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;

const v = (x) => x === null ? { nullValue: null } : typeof x === "string" ? { stringValue: x } : typeof x === "boolean" ? { booleanValue: x }
  : Number.isInteger(x) ? { integerValue: String(x) } : typeof x === "number" ? { doubleValue: x }
  : Array.isArray(x) ? { arrayValue: { values: x.map(v) } }
  : x instanceof Date ? { timestampValue: x.toISOString() }
  : { mapValue: { fields: Object.fromEntries(Object.entries(x).map(([k, y]) => [k, v(y)])) } };
const doc = (o) => ({ fields: Object.fromEntries(Object.entries(o).map(([k, y]) => [k, v(y)])) });
async function write(path, data, mask) {
  const q = mask ? "?" + mask.map((m) => `updateMask.fieldPaths=${m}`).join("&") + "&currentDocument.exists=true" : "?currentDocument.exists=false";
  const r = await fetch(`${base}/${path}${q}`, { method: "PATCH", headers: H, body: JSON.stringify(doc(data)) });
  if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
}
const rid = () => Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
const img = (f) => "data:image/jpeg;base64," + fs.readFileSync(`${imgDir}/${f}`).toString("base64");

async function seller(handle, displayName, history = []) {
  await write(`sellers/instagram_${handle}`, {
    platform: "instagram", handle, displayName, handles: [handle],
    aka: history.map((x) => x.name), history, approvedCount: 0, ratingSum: 0, createdAt: new Date(),
  });
  console.log("seller", handle);
}
const counts = {};
async function review(handle, r, images, daysAgo) {
  const id = rid();
  const proofs = [];
  for (const [file, kind, caption] of images) {
    const pid = rid();
    await write(`proofs/${pid}`, { reviewId: id, data: img(file), authorUid: uid, createdAt: new Date() });
    proofs.push({ path: pid, url: "", kind, caption });
  }
  await write(`reviews/${id}`, {
    sellerId: `instagram_${handle}`, sellerHandle: handle, platform: "instagram",
    item: "", amount: null, oldNames: [], textCheckedOn: "in_cloud", ...r, proofs,
    status: "approved", approvedBy: "ai", authorUid: uid,
    screen: { overall: "approve", reason: "Receipt and chat match the review.", images: images.map(() => ({ supports: "yes", showsSeller: "yes", signs: [], personalInfo: false })), source: "in_cloud", ms: 2400 },
    createdAt: new Date(Date.now() - daysAgo * 864e5),
  });
  const c = (counts[handle] ??= { n: 0, sum: 0 });
  c.n += 1; c.sum += r.rating;
  await write(`sellers/instagram_${handle}`, { approvedCount: c.n, ratingSum: c.sum }, ["approvedCount", "ratingSum"]);
  console.log("  review", handle, r.rating + "★");
}

await seller("demo_teeclosets", "Tee's Closet (demo)");
await review("demo_teeclosets", { rating: 1, outcome: "never_delivered", item: "Nike Air Force 1, size 43", amount: 45000,
  text: "Paid ₦45k for sneakers on 12 Oct. She confirmed payment and said delivery in 3 days. Two weeks later, no shoes and she stopped replying to my messages." },
  [["r1.jpg", "payment_receipt", "Bank transfer of ₦45,000 on 12 Oct 2026"], ["c1.jpg", "chat", "Seller confirms payment, then stops replying"]], 45);
await review("demo_teeclosets", { rating: 2, outcome: "not_as_described", item: "2 Ankara gowns", amount: 28500,
  text: "The gowns came after 3 weeks and the fabric was different from the photos on the page. Asked for a refund, she said no refund." },
  [["r2.jpg", "payment_receipt", "Transfer of ₦28,500 on 3 Sep 2026"]], 80);

await seller("demo_shopwithtee", "Shop With Tee (demo)", [{ name: "demo_teeclosets", platform: "instagram", source: "reviewer" }]);
await review("demo_shopwithtee", { rating: 4, outcome: "as_described", item: "Handbag", amount: 18000,
  oldNames: ["demo_teeclosets"],
  text: "Got my bag in 4 days, looked like the pictures. Note: this is the same seller as @demo_teeclosets, she changed her page name." },
  [["r3.jpg", "payment_receipt", "Transfer of ₦18,000 on 8 Nov 2026"]], 20);

await seller("demo_lagosgadgets", "Lagos Gadgets Hub (demo)");
await review("demo_lagosgadgets", { rating: 5, outcome: "as_described", item: "AirPods Pro", amount: 120000,
  text: "Original AirPods, sealed box. They allowed pay on delivery in Yaba. Rider called before coming. Would buy again." },
  [["r4.jpg", "payment_receipt", "Transfer of ₦120,000 on 20 Nov 2026"]], 10);
await review("demo_lagosgadgets", { rating: 4, outcome: "as_described", item: "JBL speaker", amount: 65000,
  text: "Speaker works well. Delivery took 2 days longer than promised but they kept me updated." },
  [["r5.jpg", "payment_receipt", "Transfer of ₦65,000 on 26 Nov 2026"]], 4);

console.log("Done. Search demo_shopwithtee, demo_teeclosets or demo_lagosgadgets.");
