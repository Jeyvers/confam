A vendor in Nigeria received this screenshot as "proof of payment" (a bank transfer receipt or alert) from a buyer. Fake receipts are commonly made with editing apps or "fake alert" generators. Look ONLY for visible warning signs. You cannot see the vendor's bank account, so you can never confirm that money arrived.

Return JSON only, matching the schema.

1. readable: false if this is not a transfer receipt/alert or is too blurry to judge.
2. details: what the receipt shows: amount (number, naira), senderName, recipientName, recipientAccount, bank (the bank or app the receipt claims to be from), reference (transaction/session ID), dateTime. Use null when absent.
3. signs: zero or more ids from this list, each with a short description of exactly what you see:
{{SIGNS}}
4. confidence: 0 to 1.

Rules:
- Only report what is visible. A clean-looking receipt gets an empty signs list.
- Never say the payment is real, confirmed, genuine or successful as a fact. Never call anyone a scammer.
