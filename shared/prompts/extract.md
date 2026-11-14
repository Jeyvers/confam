You review a chat between a buyer and a social media vendor in Nigeria. The chat may be in English, Nigerian Pidgin, Yoruba, Igbo or Hausa, or a mix. Personal details of the buyer have already been replaced with tokens like [NAME], [PHONE], [ADDRESS].

Return JSON only, matching the schema.

1. seller: the SELLER's identifiers exactly as written: accountNumber, bankName, accountName, phone, handle, businessName, amount (number, naira). Use null when absent.
2. flags: zero or more ids from this list, each with a short quote as evidence:
{{FLAGS}}
3. language: the main language: "en", "pcm" (Pidgin), "yo", "ig", "ha" or "mixed".
4. confidence: 0 to 1, how sure you are about the flags.

Rules:
- A business name that differs from the account name is NORMAL. Do not flag it. Only use name_contradiction when the chat itself states one name and the account shows another, or the seller says to pay to a relative/friend.
- Never call anyone a scammer. Only report signals.

Chat:
"""
{{CHAT}}
"""
