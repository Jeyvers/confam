// DEMO data only: fictional chats and generated receipts, clearly labeled.
import evalSet from "../../demo-data/eval-chats.json";

const byId = (id: string) => evalSet.chats.find((c) => c.id === id)!.chat;

export const demoChats = [
  {
    label: "Pidgin, pushy seller",
    // Uses Paystack's test account so the account-name lookup returns a (mock) name.
    chat:
      "Seller: Oga the PS5 na 150k only, na last one remain o, another person don dey ask.\n" +
      "Buyer: Make I pay when e reach?\n" +
      "Seller: No pay on delivery abeg. Pay now make I hold am for you. Test Bank 0000000000, na my cousin account, DEMO.\n" +
      "Buyer: Why your cousin?\n" +
      "Seller: My own account get issue. Pay sharp sharp.",
  },
  { label: "English, normal seller", chat: byId("en-long-clean") },
  { label: "Pidgin, surprise fees", chat: byId("pcm-extra-fees") },
];

/** Draws a fictional transfer receipt. `edited` adds the tell-tale signs of a fake. */
export async function demoReceipt(edited: boolean): Promise<File> {
  const W = 720, H = 1100;
  const c = new OffscreenCanvas(W, H);
  const g = c.getContext("2d")!;
  g.fillStyle = "#F5F7FA";
  g.fillRect(0, 0, W, H);
  g.fillStyle = "#4B2BBF";
  g.fillRect(0, 0, W, 150);
  g.fillStyle = "#fff";
  g.font = "600 34px system-ui, sans-serif";
  g.fillText("DemoBank", 40, 92);
  g.font = "22px system-ui, sans-serif";
  g.fillText("Transaction receipt", 40, 128);

  g.fillStyle = "#0E7C66";
  g.beginPath();
  g.arc(W / 2, 250, 46, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = "#fff";
  g.lineWidth = 9;
  g.beginPath();
  g.moveTo(W / 2 - 20, 250);
  g.lineTo(W / 2 - 4, 266);
  g.lineTo(W / 2 + 22, 236);
  g.stroke();

  g.textAlign = "center";
  g.fillStyle = "#1A1D2E";
  if (edited) {
    // Amount pasted in a different font, slightly off baseline: a common fake-alert tell.
    g.font = "bold 62px Georgia, serif";
    g.fillText("₦85,000.00", W / 2 + 6, 384);
  } else {
    g.font = "700 60px system-ui, sans-serif";
    g.fillText("₦85,000.00", W / 2, 380);
  }
  g.font = "26px system-ui, sans-serif";
  g.fillStyle = edited ? "#B7791F" : "#0E7C66";
  g.fillText(edited ? "Transfer pending" : "Transfer successful", W / 2, 430);

  const rows: [string, string][] = [
    ["Sender", "DEMO Chidi Eze"],
    ["Recipient", "DEMO Bless Fashion"],
    ["Account", edited ? "DemoBank 0000009999" : "DemoBank 0000000303"],
    ["Date", edited ? "31 Feb 2026, 25:14" : "24 Nov 2026, 14:32"],
    ["Reference", edited ? "" : "100004261124143212345678901"],
    ["Narration", "Gown payment"],
  ];
  g.textAlign = "left";
  rows.forEach(([k, v], i) => {
    const y = 530 + i * 72;
    g.fillStyle = "#6B7280";
    g.font = "24px system-ui, sans-serif";
    g.fillText(k, 40, y);
    g.fillStyle = "#1A1D2E";
    g.font = edited && k === "Recipient" ? "italic 25px Arial" : "500 24px system-ui, sans-serif";
    g.textAlign = "right";
    g.fillText(v || "", W - 40, y);
    g.textAlign = "left";
    g.fillStyle = "#E5E7EB";
    g.fillRect(40, y + 24, W - 80, 2);
  });

  // Watermark so the image can never pass as a real receipt.
  g.save();
  g.translate(W / 2, H - 120);
  g.rotate(-0.12);
  g.fillStyle = "rgba(180, 35, 24, 0.85)";
  g.font = "900 64px system-ui, sans-serif";
  g.textAlign = "center";
  g.fillText("DEMO, NOT REAL", 0, 0);
  g.restore();

  const blob = await c.convertToBlob({ type: "image/png" });
  return new File([blob], edited ? "demo-receipt-edited.png" : "demo-receipt.png", { type: "image/png" });
}
