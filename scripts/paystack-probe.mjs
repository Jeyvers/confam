// M0 check: what does Paystack's Resolve Account Number do with a TEST secret key?
// Usage: PAYSTACK_SECRET_KEY=sk_test_xxx node scripts/paystack-probe.mjs <account_number> <bank_code>
// Use your OWN account number for the real-account test. Output is not saved anywhere.
const key = process.env.PAYSTACK_SECRET_KEY;
if (!key?.startsWith("sk_test_")) throw new Error("Set PAYSTACK_SECRET_KEY to a sk_test_ key");
const [acct, bank] = process.argv.slice(2);
const h = { Authorization: `Bearer ${key}` };

const banks = await (await fetch("https://api.paystack.co/bank?country=nigeria&perPage=100", { headers: h })).json();
console.log(`GET /bank: status=${banks.status}, ${banks.data?.length ?? 0} banks (e.g. ${banks.data?.slice(0, 3).map((b) => `${b.name}=${b.code}`).join(", ")})`);

async function resolve(a, b, label) {
  const r = await fetch(`https://api.paystack.co/bank/resolve?account_number=${a}&bank_code=${b}`, { headers: h });
  const j = await r.json();
  console.log(`${label}: HTTP ${r.status} ${j.message}${j.data ? ` → name="${j.data.account_name}"` : ""}`);
}
if (acct && bank) await resolve(acct, bank, "your account");
await resolve("0000000000", "001", "Paystack test bank 001"); // documented test-bank pattern, may 4xx
await resolve("1234567890", bank ?? "058", "invalid account");
