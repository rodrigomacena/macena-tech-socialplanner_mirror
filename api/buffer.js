// Envio de Reels e carrosséis do calendário para o Buffer (roda na Vercel, nunca no navegador).
// Variáveis de ambiente na Vercel:
//   BUFFER_API_KEY     chave da API do Buffer (publish.buffer.com/settings/api)
//   PAINEL_SENHA       senha que o painel pede antes de enviar
//   BUFFER_CHANNEL_ID  opcional; padrão = canal Instagram @macena.tech
//   KV_REST_API_URL / KV_REST_API_TOKEN (ou UPSTASH_REDIS_REST_URL / _TOKEN): armazenamento Upstash Redis,
//   criado em Vercel > Storage > Upstash Redis. Guarda o que já foi enviado.
const CANAL_PADRAO = "6b0888d78541f09ecbb4fb8d";
const CHAVE_ESTADO = "macena:buffer";

// Aceita os nomes padrão e também nomes com prefixo (ex.: STORAGE_KV_REST_API_URL), que a Vercel cria
// quando o banco é conectado com um prefixo personalizado.
function acharEnv(sufixos) {
  for (const suf of sufixos) if (process.env[suf]) return process.env[suf];
  for (const [k, v] of Object.entries(process.env)) if (v && sufixos.some((suf) => k.endsWith("_" + suf))) return v;
  return null;
}
const kvUrl = () => acharEnv(["KV_REST_API_URL", "UPSTASH_REDIS_REST_URL", "REDIS_REST_URL"]);
const kvToken = () => acharEnv(["KV_REST_API_TOKEN", "UPSTASH_REDIS_REST_TOKEN", "REDIS_REST_TOKEN"]);
// só nomes (nunca valores) das variáveis de banco, para diagnóstico
const nomesBanco = () => Object.keys(process.env).filter((k) => /KV|REDIS|UPSTASH/i.test(k)).sort();

async function kv(cmd) {
  if (!kvUrl() || !kvToken()) return null;
  const r = await fetch(kvUrl(), {
    method: "POST",
    headers: { Authorization: `Bearer ${kvToken()}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmd),
  });
  const j = await r.json();
  if (j.error) throw new Error("Armazenamento: " + j.error);
  return j.result;
}

async function lerEstado() {
  const arr = await kv(["HGETALL", CHAVE_ESTADO]);
  const out = {};
  if (Array.isArray(arr)) for (let i = 0; i < arr.length; i += 2) { try { out[arr[i]] = JSON.parse(arr[i + 1]); } catch (_) {} }
  return out;
}

const MUTATION = `mutation CriarPost($input: CreatePostInput!) {
  createPost(input: $input) {
    ... on PostActionSuccess { post { id status dueAt } }
    ... on MutationError { message }
  }
}`;

function senhaOk(req, body) {
  const s = process.env.PAINEL_SENHA;
  if (!s) return false;
  return (body && body.senha) === s || req.headers["x-painel-senha"] === s;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const estado = await lerEstado();
      return res.status(200).json({ ok: true, estado, armazenamento: !!(kvUrl() && kvToken()), configurado: !!process.env.BUFFER_API_KEY, variaveisBanco: nomesBanco() });
    }
    if (req.method !== "POST") return res.status(405).json({ ok: false, erro: "Método não permitido" });

    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    if (!senhaOk(req, b)) return res.status(401).json({ ok: false, erro: "Senha incorreta" });

    if (b.acao === "testar-senha") return res.status(200).json({ ok: true });

    if (b.acao === "desmarcar") {
      await kv(["HDEL", CHAVE_ESTADO, b.chave]);
      return res.status(200).json({ ok: true });
    }

    if (b.acao !== "enviar") return res.status(400).json({ ok: false, erro: "Ação desconhecida" });
    if (!process.env.BUFFER_API_KEY) return res.status(500).json({ ok: false, erro: "Falta BUFFER_API_KEY na Vercel" });
    if (/[^\x21-\x7e]/.test(process.env.BUFFER_API_KEY.trim())) return res.status(500).json({ ok: false, erro: "A BUFFER_API_KEY salva na Vercel tem caracteres estranhos (ex.: pontinhos •••). Copie a chave completa de novo no Buffer, cole na Vercel e faça Redeploy." });

    const c = b.campos || {};
    const base = `https://${req.headers["x-forwarded-host"] || req.headers.host}/`;
    const url = (p) => new URL(String(p).replace(/^\/+/, ""), base).toString();

    // mídia
    let assets = [];
    if (b.tipo === "reel") {
      if (!b.video) return res.status(400).json({ ok: false, erro: "Este Reel não tem vídeo em qualidade de postagem" });
      const v = { url: url(b.video) };
      if (Number.isFinite(c.capaMs) && c.capaMs >= 0) v.metadata = { thumbnailOffset: Math.round(c.capaMs) };
      assets = [{ video: v }];
    } else if (b.tipo === "carrossel") {
      if (!Array.isArray(b.slides) || !b.slides.length) return res.status(400).json({ ok: false, erro: "Carrossel sem slides" });
      assets = b.slides.slice(0, 20).map((s, i) => ({ image: { url: url(s), metadata: { altText: c.altText ? `${c.altText} (slide ${i + 1})` : `Slide ${i + 1}` } } }));
    } else return res.status(400).json({ ok: false, erro: "Tipo inválido" });

    const ig = { type: c.igTipo || (b.tipo === "reel" ? "reel" : "post"), shouldShareToFeed: c.igTipo === "story" ? false : c.noFeed !== false };
    if (c.primeiroComentario) ig.firstComment = String(c.primeiroComentario);
    if (c.ia) ig.isAiGenerated = true;
    if (c.colaboradores) {
      const col = String(c.colaboradores).split(/[\s,;]+/).map((x) => x.replace(/^@/, "")).filter(Boolean).slice(0, 5);
      if (col.length && ig.type !== "story") ig.collaborators = col;
    }
    if (c.local) ig.geolocation = { text: String(c.local) };

    const input = {
      text: String(c.texto || ""),
      channelId: process.env.BUFFER_CHANNEL_ID || CANAL_PADRAO,
      schedulingType: c.lembrete ? "notification" : "automatic",
      assets,
      metadata: { instagram: ig },
    };
    if (c.modo === "rascunho") { input.saveToDraft = true; input.mode = "addToQueue"; }
    else input.mode = c.modo || "addToQueue";
    if (input.mode === "customScheduled") {
      const d = new Date(c.quando);
      if (isNaN(d) || d.getTime() < Date.now() + 60000) return res.status(400).json({ ok: false, erro: "Escolha uma data e hora no futuro" });
      input.dueAt = d.toISOString();
    }

    const r = await fetch("https://api.buffer.com", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.BUFFER_API_KEY.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: MUTATION, variables: { input } }),
    });
    const txt = await r.text();
    let j; try { j = JSON.parse(txt); } catch (_) { return res.status(502).json({ ok: false, erro: `Buffer respondeu ${r.status}: ${txt.slice(0, 200)}` }); }
    if (j.errors && j.errors.length) return res.status(502).json({ ok: false, erro: "Buffer: " + j.errors.map((e) => e.message).join("; ") });
    const p = j.data && j.data.createPost;
    if (!p || !p.post) return res.status(400).json({ ok: false, erro: "Buffer: " + ((p && p.message) || "resposta inesperada") });

    const registro = {
      postId: p.post.id, status: p.post.status || null, dueAt: p.post.dueAt || input.dueAt || null,
      modo: c.modo || "addToQueue", igTipo: ig.type, enviadoEm: new Date().toISOString(),
    };
    let salvo = false;
    try { if (await kv(["HSET", CHAVE_ESTADO, b.chave, JSON.stringify(registro)]) !== null) salvo = true; } catch (_) {}
    return res.status(200).json({ ok: true, registro, salvo });
  } catch (e) {
    return res.status(500).json({ ok: false, erro: String(e && e.message || e) });
  }
};
