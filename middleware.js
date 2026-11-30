// Login do painel: só deixa abrir o calendário quem tem o cookie de sessão assinado (feito em api/buffer.js, ação "login").
// Ficam abertos: a tela de login, a API (ela confere a sessão sozinha), as fontes e a pasta midia/,
// porque o Buffer precisa baixar o vídeo e os slides direto do site na hora de postar.
export const config = {
  matcher: ["/((?!login|api/|midia/|fontes/|estilo\\.css|favicon).*)"],
};

const COOKIE = "macena_sessao";

function segredo() {
  return process.env.PAINEL_SEGREDO || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN ||
    Object.entries(process.env).find(([k, v]) => v && /_(KV_REST_API_TOKEN|REDIS_REST_TOKEN)$/.test(k))?.[1] || "";
}

async function assinatura(texto) {
  const enc = new TextEncoder();
  const chave = await crypto.subtle.importKey("raw", enc.encode("macena-sessao:" + segredo()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", chave, enc.encode(texto));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function sessaoValida(cookieHeader) {
  const m = (cookieHeader || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!m || !segredo()) return false;
  const [usuario, exp, sig] = decodeURIComponent(m[1]).split(".");
  if (!usuario || !exp || !sig || Number(exp) < Date.now() / 1000) return false;
  const certa = await assinatura(`${usuario}.${exp}`);
  if (certa.length !== sig.length) return false;
  let dif = 0;
  for (let i = 0; i < certa.length; i++) dif |= certa.charCodeAt(i) ^ sig.charCodeAt(i);
  return dif === 0;
}

export default async function middleware(request) {
  if (await sessaoValida(request.headers.get("cookie"))) {
    return new Response(null, { headers: { "x-middleware-next": "1" } });
  }
  const url = new URL(request.url);
  if (url.pathname.startsWith("/dias/")) return new Response("Faça login", { status: 401 });
  return Response.redirect(new URL("/login", url), 307);
}
