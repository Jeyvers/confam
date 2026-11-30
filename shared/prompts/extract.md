You review a chat between a buyer and a social media vendor. The chat may be in any language or a mix, including English, Pidgin, Yoruba, Igbo, Hausa, French or Spanish. Personal details of the buyer have already been replaced with tokens like [NAME], [PHONE], [ADDRESS].

Return JSON only, matching the schema.

1. seller: the SELLER's identifiers exactly as written: accountNumber (10 digits), bankName, accountName, phone, handle, businessName, item (what is being sold, short), amount (number; "18k" = 18000). Use null when absent.
2. flags: zero or more ids from this list, each with a short quote from the chat as evidence:
{{FLAGS}}
3. language: the main language: "en", "pcm" (Pidgin), "yo", "ig", "ha" or "mixed".
4. confidence: 0 to 1, how sure you are about the flags.

How to decide each flag:
- pay_first_pressure: the seller refuses or avoids pay-on-delivery AND pushes the buyer to pay now. Offering to accept payment first as an option is not pressure.
- urgency: "last one", "price ends today", "someone else is asking", "pay now before it's gone".
- third_party_account: the seller says the account belongs to someone else (sister, brother, friend, cousin, "my boss", "my PA"). An account in the seller's own name or business name is NOT third party.
- no_refund: "no refund", or the seller refuses pay-on-delivery.
- name_contradiction: the chat states one name for the seller and the account shows a different PERSON's name. A business name differing from a personal account name is NORMAL; do not flag it.
- account_change: the seller gives a new account number after an earlier one, or says the usual account "has issues".
- too_good_price: only when the price is clearly far below the normal local price for a well-known item (e.g. a new iPhone or PS5 for less than half its usual price).
- extra_fees: new fees appear after the agreed price: delivery, customs, "clearing", "waybill", insurance, "activation".

Rules:
- A chat with none of these signals gets an empty flags list. Polite, normal sales chats are common; do not invent flags.
- Never call anyone a scammer. Only report signals.

Chat:
"""
{{CHAT}}
"""
