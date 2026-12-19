# Facility attendance code

The facility display and API share one Base32 seed of at least 20 random bytes. The generator uses RFC 6238 TOTP with HMAC-SHA-1 and 30-second Unix time steps. It returns four decimal digits as a string so a code such as `0042` keeps its leading zeroes. The API accepts the current step and one step on each side, comparing the strings in constant time.

A member enters the code on the dashboard or through the optional Discord bot. An invalid submission leaves attendance unchanged. Multiple people can use the same code in a step. Attendance state governs repeat check-ins and checkouts for each member. The code is evidence that the member had access to the displayed value. Someone can relay a live code. Member identity comes from the signed-in session or Discord account.

After password login, the display receives the seed over the dashboard origin and generates new codes locally. The API signs an HttpOnly session cookie that expires after 12 hours and uses Secure in production. Seed responses are not cached. The page keeps the seed in memory and clears it on logout or expiry. Anyone with the seed can generate future codes, so use a trusted facility device. [API setup and rate limits](../../apps/api/README.md#facility-attendance-display)
