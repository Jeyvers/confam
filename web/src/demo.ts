// DEMO data only: fictional chats and generated receipts, clearly labeled.
import evalSet from "../../demo-data/eval-chats.json";

const byId = (id: string) => evalSet.chats.find((c) => c.id === id)!.chat;

export const demoChats = [
  {
    label: "Pidgin, pushy seller",
    chat:
      "Seller: Oga the PS5 na 150k only, na last one remain o, another person don dey ask.\n" +
      "Buyer: Make I pay when e reach?\n" +
      "Seller: No pay on delivery abeg. Pay now make I hold am for you. Test Bank 0000000000, na my cousin account. DM @ps5plugng_demo.\n" +
      "Buyer: Why your cousin?\n" +
      "Seller: My own account get issue. Pay sharp sharp.",
  },
  { label: "English, normal seller", chat: byId("en-long-clean") },
  { label: "Pidgin, surprise fees", chat: byId("pcm-extra-fees") },
];
