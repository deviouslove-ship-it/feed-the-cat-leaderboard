// Feed the Cat on Time — global leaderboard API (Vercel Function + Vercel Blob)
// Storage: one JSON blob "feed-cat/scores.json" (top 100 kept).
// Env: BLOB_READ_WRITE_TOKEN (auto-set when a Blob store is connected).
// Local test: LB_LOCAL_FILE=/path/scores.json uses a local file instead.
const fs = require("fs");

const MAX_STREAK = 60;          // hard clamp: beyond this is not credible
const MIN_MS_PER_HIT = 450;     // fastest sweep is 620ms; a hit cannot be faster
const RATE_LIMIT = 10;          // submissions per IP per 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
const BAD_WORDS = ["fuck","shit","bitch","cunt","nigger","nigga","faggot","whore","slut","dick","pussy","asshole","bastard","hitler","nazi","rape","porn","sex","admin","moderator","itchio","vercel"];
const rateMap = new Map();

function cleanName(raw){
  let name = String(raw || "").replace(/[^\p{L}\p{N} _.\-]/gu, "").trim().replace(/\s+/g, " ").slice(0, 16);
  if (name.length < 2) return null;
  const squashed = name.toLowerCase().replace(/[^a-z]/g, "");
  if (BAD_WORDS.some(w => squashed.includes(w))) return null;
  return name;
}
function validate(body){
  const name = cleanName(body && body.name);
  const streak = Math.floor(Number(body && body.streak));
  const bestDev = Number(body && body.bestDev);
  const sessionMs = Number(body && body.sessionMs);
  if (!name) return { error: "Please pick a nicer name (2-16 letters)." };
  if (!Number.isFinite(streak) || streak < 1 || streak > MAX_STREAK)
    return { error: "That streak does not look possible." };
  if (!Number.isFinite(sessionMs) || sessionMs < streak * MIN_MS_PER_HIT)
    return { error: "That run was too fast to be real." };
  return { name, streak,
           bestDev: Number.isFinite(bestDev) ? Math.min(10000, Math.max(0, Math.round(bestDev))) : null };
}
async function loadScores(){
  if (process.env.LB_LOCAL_FILE){
    try { return JSON.parse(fs.readFileSync(process.env.LB_LOCAL_FILE, "utf8")); } catch(e){ return []; }
  }
  const { list } = await import("@vercel/blob");
  const { blobs } = await list({ prefix: "feed-cat/scores.json" });
  if (!blobs.length) return [];
  const r = await fetch(blobs[0].url + "?t=" + Date.now());
  return r.ok ? await r.json() : [];
}
async function saveScores(scores){
  if (process.env.LB_LOCAL_FILE){ fs.writeFileSync(process.env.LB_LOCAL_FILE, JSON.stringify(scores)); return; }
  const { put } = await import("@vercel/blob");
  await put("feed-cat/scores.json", JSON.stringify(scores),
            { access: "public", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json" });
}
function cors(res){
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}
module.exports = async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") return res.status(204).end();
  try {
    if (req.method === "GET"){
      const scores = await loadScores();
      return res.status(200).json({ scores: scores.slice(0, 20) });
    }
    if (req.method === "POST"){
      const ip = String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").split(",")[0].trim();
      const now = Date.now();
      const hits = (rateMap.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
      if (hits.length >= RATE_LIMIT) return res.status(429).json({ error: "Too many submissions. Wait a bit!" });
      hits.push(now); rateMap.set(ip, hits);
      const v = validate(req.body);
      if (v.error) return res.status(400).json({ error: v.error });
      let scores = await loadScores();
      const existing = scores.find(s => s.name.toLowerCase() === v.name.toLowerCase());
      if (existing && existing.streak >= v.streak)
        return res.status(200).json({ scores: scores.slice(0, 20), rank: scores.indexOf(existing) + 1, kept: true });
      scores = scores.filter(s => s.name.toLowerCase() !== v.name.toLowerCase());
      scores.push({ name: v.name, streak: v.streak, bestDev: v.bestDev, at: new Date().toISOString() });
      scores.sort((a, b) => b.streak - a.streak || (a.bestDev ?? 1e9) - (b.bestDev ?? 1e9));
      scores = scores.slice(0, 100);
      await saveScores(scores);
      const rank = scores.findIndex(s => s.name.toLowerCase() === v.name.toLowerCase()) + 1;
      return res.status(200).json({ scores: scores.slice(0, 20), rank });
    }
    return res.status(405).json({ error: "Method not allowed" });
  } catch(e){
    return res.status(503).json({ error: "Leaderboard is taking a nap." });
  }
};
module.exports._test = { cleanName, validate };
