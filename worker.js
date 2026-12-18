// Ongoing Story Board - Monetag ad Mini App (Cloudflare Worker, free plan is enough)
const te = new TextEncoder();
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, typeof data === "string" ? te.encode(data) : data));
}
const hmacHex = async (secret, data) => hex(await hmac(te.encode(secret), data));

function safeEq(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// Validate Telegram WebApp initData -> user object or null
async function verifyInit(initData, botToken) {
  try {
    const p = new URLSearchParams(initData || "");
    const hash = p.get("hash");
    if (!hash) return null;
    p.delete("hash");
    const check = [...p.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
    const secretKey = await hmac(te.encode("WebAppData"), botToken);
    const calc = hex(await hmac(secretKey, check));
    if (!safeEq(calc, hash)) return null;
    if (Date.now() / 1000 - Number(p.get("auth_date") || 0) > 86400) return null;
    return JSON.parse(p.get("user"));
  } catch (e) { return null; }
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });

async function adSig(env, n, u) {
  return (await hmacHex(env.SHARED_SECRET, `${n}.${u}`)).slice(0, 32);
}

// POST /api/start  -> issues a signed start token (timestamp) once the ad flow begins
async function start(req, env) {
  const { n, u, s, initData } = await req.json();
  if (!n || !u || !safeEq(await adSig(env, n, u), s)) return json({ ok: false, err: "Invalid link" }, 403);
  const user = await verifyInit(initData, env.BOT_TOKEN);
  if (!user || String(user.id) !== String(u)) return json({ ok: false, err: "Open this from the bot" }, 403);
  const t = Math.floor(Date.now() / 1000);
  const k = await hmacHex(env.SHARED_SECRET, `start.${n}.${u}.${t}`);
  return json({ ok: true, t, k });
}

// POST /api/complete -> checks timing + identity, then tells the bot to deliver the file
async function complete(req, env) {
  const { n, u, t, k, initData } = await req.json();
  if (!safeEq(await hmacHex(env.SHARED_SECRET, `start.${n}.${u}.${t}`), k)) return json({ ok: false, err: "Invalid session" }, 403);
  const elapsed = Math.floor(Date.now() / 1000) - Number(t);
  const min = Number(env.MIN_WATCH_SECONDS || 5);
  if (elapsed < min) return json({ ok: false, err: "Ad was not watched fully" }, 400);
  if (elapsed > 3600) return json({ ok: false, err: "Session expired, reopen from the bot" }, 400);
  const user = await verifyInit(initData, env.BOT_TOKEN);
  if (!user || String(user.id) !== String(u)) return json({ ok: false, err: "Identity mismatch" }, 403);
  const raw = JSON.stringify({ n, u: String(u), t });
  const r = await fetch(`${env.BOT_API_URL}/api/ad-complete`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Signature": await hmacHex(env.SHARED_SECRET, raw) },
    body: raw,
  });
  if (r.status === 410) return json({ ok: false, err: "Already used or expired" }, 410);
  if (!r.ok) return json({ ok: false, err: "Bot could not confirm, try again" }, 502);
  return json({ ok: true });
}

function page(url, env) {
  const zone = /^\d+$/.test(env.MONETAG_ZONE_ID || "") ? env.MONETAG_ZONE_ID : "0";
  const sdk = env.MONETAG_SDK_URL || "https://libtl.com/sdk.js";
  const adType = env.AD_TYPE === "pop" ? "pop" : "interstitial";
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Unlock</title>
<script src="https://telegram.org/js/telegram-web-app.js"></script>
<style>
:root{--bg:#0e1020;--card:#171b31;--acc:#7c5cff;--acc2:#ff5cae;--txt:#eef0ff;--mut:#8f96bd}
*{box-sizing:border-box;margin:0}
body{min-height:100vh;background:radial-gradient(circle at 30% 10%,#2a1f6b55,transparent 55%),radial-gradient(circle at 80% 90%,#ff5cae33,transparent 50%),var(--bg);
color:var(--txt);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;display:flex;align-items:center;justify-content:center;padding:24px}
.box{width:100%;max-width:380px;text-align:center;background:var(--card);border:1px solid #262c4d;border-radius:26px;padding:34px 24px 28px;box-shadow:0 20px 60px #0008}
.ring{width:96px;height:96px;margin:0 auto 18px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:42px;
background:conic-gradient(from 0deg,var(--acc),var(--acc2),var(--acc));animation:spin 6s linear infinite;position:relative}
.ring::after{content:"";position:absolute;inset:5px;border-radius:50%;background:var(--card)}
.ring span{position:relative;z-index:1;animation:unspin 6s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}@keyframes unspin{to{transform:rotate(-360deg)}}
h1{font-size:22px;margin-bottom:8px}
p{color:var(--mut);font-size:14px;line-height:1.5;margin-bottom:22px;min-height:42px}
button{width:100%;border:0;border-radius:16px;padding:16px;font-size:16px;font-weight:700;color:#fff;cursor:pointer;
background:linear-gradient(90deg,var(--acc),var(--acc2));transition:transform .12s,opacity .2s}
button:active{transform:scale(.97)}button:disabled{opacity:.55}
.ok .ring{animation:none;background:#35e08a}.ok .ring span{animation:none}.err p{color:#ff8a9b}
</style></head><body>
<div class="box" id="box"><div class="ring"><span id="ic">📺</span></div>
<h1 id="h">Unlock your episode</h1>
<p id="m">Watch a short ad to continue. Your file arrives in the bot automatically.</p>
<button id="go">▶ Watch Ad</button></div>
<script src="${sdk}" data-zone="${zone}" data-sdk="show_${zone}"></script>
<script>
const tg=Telegram.WebApp;tg.ready();tg.expand();
const P=new URLSearchParams(location.search),n=P.get("n"),u=P.get("u"),s=P.get("s");
const ZONE="${zone}",TYPE="${adType}";
const $=id=>document.getElementById(id),box=$("box"),go=$("go");
const say=t=>$("m").textContent=t;
async function post(path,body){const r=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});return r.json()}
function fail(t){box.className="box err";$("ic").textContent="⚠️";$("h").textContent="Not completed";say(t);go.disabled=false;go.textContent="↻ Try again"}
go.onclick=async()=>{
  go.disabled=true;say("Loading ad…");
  try{
    const st=await post("/api/start",{n,u,s,initData:tg.initData});
    if(!st.ok)return fail(st.err||"Invalid link");
    const fn=window["show_"+ZONE];
    if(typeof fn!=="function")return fail("Ad could not load. Turn off your ad-blocker / VPN and try again.");
    await (TYPE==="pop"?fn({type:"pop",ymid:n}):fn({ymid:n}));
    say("Verifying…");
    const r=await post("/api/complete",{n,u,t:st.t,k:st.k,initData:tg.initData});
    if(!r.ok)return fail(r.err||"Verification failed");
    box.className="box ok";$("ic").textContent="✅";$("h").textContent="Unlocked!";say("Check the bot chat – your file is on its way.");
    go.style.display="none";tg.HapticFeedback&&tg.HapticFeedback.notificationOccurred("success");setTimeout(()=>tg.close(),1600);
  }catch(e){fail("Ad was not completed. Please try again.")}
};
</script></body></html>`, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (req.method === "GET" && url.pathname === "/") return page(url, env);
      if (req.method === "GET" && url.pathname === "/health") return new Response("ok");
      if (req.method === "POST" && url.pathname === "/api/start") return await start(req, env);
      if (req.method === "POST" && url.pathname === "/api/complete") return await complete(req, env);
    } catch (e) {
      return json({ ok: false, err: "Server error" }, 500);
    }
    return new Response("Not found", { status: 404 });
  },
};
