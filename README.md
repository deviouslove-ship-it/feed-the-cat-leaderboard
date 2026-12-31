# Feed the Cat on Time — leaderboard backend
Vercel Function (`api/scores.js`) + Vercel Blob (one JSON file, top 100).
Deploy: create Vercel project from this folder, connect a Blob store
(sets BLOB_READ_WRITE_TOKEN), deploy, then set LB_API in the game to
https://<project>.vercel.app/api/scores. Hobby tier: $0 within free limits.
Anti-cheat: streak clamp 60, minimum 450ms per hit vs session time,
10 submissions / 10 min / IP, name filter. Client scores are never fully
trusted — a determined cheat can still fake a plausible run; this stops
casual score editing and absurd values.
