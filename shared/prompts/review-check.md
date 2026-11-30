A buyer wrote this review of an online seller. It will be shown publicly, so check it first. Return JSON only, matching the schema.

Review:
"""
{{TEXT}}
"""

issues: zero or more of these, each with the exact words ("quote") that caused it:
- name_calling: calls the seller a scammer, thief, fraud, 419 or similar label, instead of describing what happened
- personal_info: a phone number, bank account number, email or home address written in the text
- too_vague: doesn't say what was bought or what happened at all
- insults: insults aimed at a person ("idiot", "stupid man"), threats, or swearing

NOT issues: strong words about the experience ("terrible service", "the worst delivery", "very disappointing", "bad communication"). Complaints, frustration and negative reviews are fine when they describe what happened.

suggestion: if there are any issues, rewrite the review with the same facts: calm, first person, under 80 words, no personal details. If there are no issues, an empty string.

A clear, factual review, good or bad, has no issues.
