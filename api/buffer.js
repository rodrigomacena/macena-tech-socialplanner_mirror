// Envio de Reels e carrosséis do calendário para o Buffer (roda na Vercel, nunca no navegador).
// A chave do Buffer e a senha do painel ficam no banco (tela "Configurações" do painel).
// Variáveis de ambiente na Vercel (opcionais, só usadas se o banco ainda não tiver o valor):
//   BUFFER_API_KEY     chave da API do Buffer (publish.buffer.com/settings/api)
//   PAINEL_SENHA       senha que o painel pede antes de enviar
//   BUFFER_CHANNEL_ID  opcional; padrão = canal Instagram @macena.tech
//   KV_REST_API_URL / KV_REST_API_TOKEN (ou UPSTASH_REDIS_REST_URL / _TOKEN): armazenamento Upstash Redis,
//   criado em Vercel > Storage > Upstash Redis. Guarda o que já foi enviado.
const CANAL_PADRAO = "6b0888d78541f09ecbb4fb8d";
const ORG_PADRAO = "6b08880fe4c871a0944f584e";
const CHAVE_ESTADO = "macena:buffer";
const CHAVE_CONFIG = "macena:config";
const crypto = require("crypto");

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

async function lerConfig() {
  const arr = await kv(["HGETALL", CHAVE_CONFIG]);
  const out = {};
  if (Array.isArray(arr)) for (let i = 0; i < arr.length; i += 2) out[arr[i]] = arr[i + 1];
  return out;
}
const hashSenha = (senha, sal = crypto.randomBytes(16).toString("hex")) =>
  `${sal}:${crypto.scryptSync(String(senha), sal, 32).toString("hex")}`;
function confereHash(senha, guardado) {
  const [sal, h] = String(guardado).split(":");
  if (!sal || !h) return false;
  const a = Buffer.from(hashSenha(senha, sal).split(":")[1], "hex"), b = Buffer.from(h, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function senhaOk(cfg, senha) {
  if (!senha) return false;
  if (cfg.senhaHash) return confereHash(senha, cfg.senhaHash);
  return !!process.env.PAINEL_SENHA && senha === process.env.PAINEL_SENHA;
}

// Sessão de login: cookie "usuario.expiracao.assinatura", conferido aqui e no middleware.js.
const COOKIE = "macena_sessao";
const DIAS_SESSAO = 30;
const segredo = () => process.env.PAINEL_SEGREDO || kvToken() || "";
const assinar = (texto) => crypto.createHmac("sha256", "macena-sessao:" + segredo()).update(texto).digest("hex");
function lerSessao(req) {
  const m = String(req.headers.cookie || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=([^;]+)"));
  if (!m || !segredo()) return null;
  const [usuario, exp, sig] = decodeURIComponent(m[1]).split(".");
  if (!usuario || !exp || !sig || Number(exp) < Date.now() / 1000) return null;
  const certa = assinar(`${usuario}.${exp}`);
  if (certa.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(certa), Buffer.from(sig))) return null;
  return Buffer.from(usuario, "base64url").toString();
}
function cookieSessao(usuario) {
  const u = Buffer.from(usuario).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + DIAS_SESSAO * 86400;
  return `${COOKIE}=${u}.${exp}.${assinar(`${u}.${exp}`)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DIAS_SESSAO * 86400}`;
}
const cookieSair = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
const normUsuario = (u) => String(u || "").trim().toLowerCase();

const chaveBuffer = (cfg) => String(cfg.bufferKey || process.env.BUFFER_API_KEY || "").trim();
const chaveValida = (k) => k && !/[^\x21-\x7e]/.test(k);

// Confere se a chave abre a conta no Buffer. Retorna null se ok, ou o motivo do erro.
async function testarChave(k) {
  try {
    const r = await fetch("https://api.buffer.com", {
      method: "POST",
      headers: { Authorization: `Bearer ${k}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: "query { account { id } }" }),
    });
    if (r.status === 401 || r.status === 403) return "o Buffer recusou essa chave";
    const j = await r.json().catch(() => null);
    const msg = j && j.errors && j.errors.map((e) => e.message).join("; ");
    if (msg && /auth|token|key|unauthor|forbidden/i.test(msg)) return "o Buffer recusou essa chave (" + msg + ")";
    return null;
  } catch (e) { return null; } // sem rede para testar: salva assim mesmo
}

// ---- posts do Buffer para o calendário ----
const Q_POSTS = (comAssets, comStatus, comData, v) => `query {
  posts(first: 100${v.after ? ", after: " + JSON.stringify(v.after) : ""}, input: { organizationId: ${JSON.stringify(v.org)}, filter: { channelIds: [${JSON.stringify(v.canal)}]${comStatus ? ", status: [draft, needs_approval, scheduled, sending, sent, error]" : ""}${comData ? `, dueAt: { start: ${JSON.stringify(v.ini)}, end: ${JSON.stringify(v.fim)} }` : ""} }, sort: [{ field: dueAt, direction: desc }] }) {
    edges { node { id status text dueAt sentAt createdAt shareMode ${comAssets ? "error { message } assets { thumbnail }" : ""} } }
    pageInfo { hasNextPage endCursor }
  }
}`;
async function gql(chave, query, variables) {
  const r = await fetch("https://api.buffer.com", {
    method: "POST",
    headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const txt = await r.text();
  let j; try { j = JSON.parse(txt); } catch (_) { throw new Error(`Buffer respondeu ${r.status}`); }
  if (j.errors && j.errors.length) { const e = new Error(j.errors.map((x) => x.message).join("; ")); e.gql = true; throw e; }
  return j.data;
}
async function postsDoMes(chave, mes) {
  const [a, m] = mes.split("-").map(Number);
  const ini = new Date(Date.UTC(a, m - 1, 1) - 86400000).toISOString(), fim = new Date(Date.UTC(a, m, 1) + 86400000).toISOString();
  const canal = process.env.BUFFER_CHANNEL_ID || CANAL_PADRAO;
  // tenta a consulta completa e, se o Buffer recusar algum campo, cai para versões mais simples
  const variantes = [[1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1], [1, 1, 0], [0, 0, 0]];
  let ultimoErro;
  for (const [ca, cs, cd] of variantes) {
    try {
      const out = []; let after = null;
      for (let pag = 0; pag < 5; pag++) {
        const d = await gql(chave, Q_POSTS(ca, cs, cd, { org: await orgId(chave), canal, after, ini, fim }));
        const ps = d.posts;
        for (const e of ps.edges) out.push(e.node);
        const ultima = ps.edges.length && ps.edges[ps.edges.length - 1].node;
        const quando = ultima && (ultima.dueAt || ultima.sentAt || ultima.createdAt);
        if (!ps.pageInfo.hasNextPage || (!cd && quando && quando < ini)) break;
        after = ps.pageInfo.endCursor;
      }
      return out.filter((p) => { const q = p.dueAt || p.sentAt || p.createdAt; return q && q >= ini && q < fim; }).map((p) => ({
        id: p.id, status: p.status, texto: (p.text || "").slice(0, 2200), dueAt: p.dueAt, sentAt: p.sentAt, createdAt: p.createdAt,
        modo: p.shareMode, erro: p.error && p.error.message, thumb: (p.assets || []).map((x) => x && x.thumbnail).find(Boolean) || null,
        thumbs: (p.assets || []).map((x) => x && x.thumbnail).filter(Boolean).slice(0, 20),
      }));
    } catch (e) { ultimoErro = e; if (!e.gql) break; }
  }
  throw ultimoErro;
}
let _org = null;
async function orgId(chave) {
  if (process.env.BUFFER_ORG_ID) return process.env.BUFFER_ORG_ID;
  if (_org) return _org;
  try { const d = await gql(chave, "query { account { organizations { id } } }"); _org = d.account.organizations[0].id; }
  catch (_) { _org = ORG_PADRAO; }
  return _org;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const temBanco = !!(kvUrl() && kvToken());
    const cfg = temBanco ? await lerConfig() : {};
    const b = req.method === "POST" ? (typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {})) : {};

    // ---- login (aberto) ----
    if (req.method === "POST" && b.acao === "login") {
      if (!temBanco) return res.status(500).json({ ok: false, erro: "O banco (Upstash) não está conectado ao projeto na Vercel" });
      if (!segredo()) return res.status(500).json({ ok: false, erro: "Falta o segredo de sessão" });
      const usuario = normUsuario(b.usuario);
      if (!usuario) return res.status(400).json({ ok: false, erro: "Digite o usuário" });
      if (cfg.usuario) {
        if (usuario !== cfg.usuario || !senhaOk(cfg, b.senha)) return res.status(401).json({ ok: false, erro: "Usuário ou senha incorretos" });
      } else {
        // primeiro acesso: o usuário digitado vira o login, e a senha é a que o painel já tinha (ou uma nova, se não havia)
        if (cfg.senhaHash || process.env.PAINEL_SENHA) {
          if (!senhaOk(cfg, b.senha)) return res.status(401).json({ ok: false, erro: "Senha incorreta. No primeiro acesso use a senha que você já tinha no painel." });
          await kv(["HSET", CHAVE_CONFIG, "usuario", usuario, ...(cfg.senhaHash ? [] : ["senhaHash", hashSenha(b.senha)])]);
        } else {
          if (String(b.senha || "").length < 6) return res.status(400).json({ ok: false, erro: "Crie uma senha com pelo menos 6 caracteres" });
          await kv(["HSET", CHAVE_CONFIG, "usuario", usuario, "senhaHash", hashSenha(b.senha)]);
        }
      }
      res.setHeader("Set-Cookie", cookieSessao(usuario));
      return res.status(200).json({ ok: true });
    }
    if (req.method === "POST" && b.acao === "sair") {
      res.setHeader("Set-Cookie", cookieSair());
      return res.status(200).json({ ok: true });
    }
    if (req.method === "GET" && new URL(req.url || "/", "http://x").searchParams.has("inicio")) {
      return res.status(200).json({ ok: true, primeiroAcesso: !cfg.usuario, temSenha: !!(cfg.senhaHash || process.env.PAINEL_SENHA) });
    }

    // ---- daqui pra baixo, só logado ----
    const usuarioLogado = lerSessao(req);
    if (!usuarioLogado) return res.status(401).json({ ok: false, erro: "Sua sessão expirou. Entre de novo.", login: true });

    const mesPosts = req.method === "GET" && new URL(req.url || "/", "http://x").searchParams.get("posts");
    if (mesPosts) {
      if (!/^\d{4}-\d{2}$/.test(mesPosts)) return res.status(400).json({ ok: false, erro: "Mês inválido" });
      const k = chaveBuffer(cfg);
      if (!chaveValida(k)) return res.status(200).json({ ok: false, erro: "Chave do Buffer não configurada" });
      const ck = "macena:bufposts:" + mesPosts;
      const emCache = await kv(["GET", ck]).catch(() => null);
      if (emCache) return res.status(200).json({ ok: true, posts: JSON.parse(emCache), cache: true });
      try {
        const posts = await postsDoMes(k, mesPosts);
        await kv(["SET", ck, JSON.stringify(posts), "EX", "90"]).catch(() => null);
        return res.status(200).json({ ok: true, posts });
      } catch (e) { return res.status(200).json({ ok: false, erro: "Buffer: " + e.message }); }
    }
    if (req.method === "GET") {
      const estado = await lerEstado();
      const k = chaveBuffer(cfg);
      return res.status(200).json({
        ok: true, estado, armazenamento: temBanco, usuario: usuarioLogado,
        configurado: chaveValida(k), chaveFinal: k ? k.slice(-4) : "", chaveNoBanco: !!cfg.bufferKey,
      });
    }
    if (req.method !== "POST") return res.status(405).json({ ok: false, erro: "Método não permitido" });

    if (b.acao === "config") {
      const mud = [];
      if (b.novoUsuario && normUsuario(b.novoUsuario) !== cfg.usuario) mud.push("usuario", normUsuario(b.novoUsuario));
      if (b.novaSenha) {
        if (String(b.novaSenha).length < 6) return res.status(400).json({ ok: false, erro: "A nova senha precisa ter pelo menos 6 caracteres" });
        mud.push("senhaHash", hashSenha(b.novaSenha));
      }
      if (b.bufferKey) {
        const k = String(b.bufferKey).trim();
        if (!chaveValida(k)) return res.status(400).json({ ok: false, erro: "Essa chave tem caracteres estranhos (ex.: pontinhos •••). Copie a chave completa no Buffer." });
        const problema = await testarChave(k);
        if (problema) return res.status(400).json({ ok: false, erro: "Não salvei: " + problema + ". Gere uma chave nova no Buffer e cole aqui." });
        mud.push("bufferKey", k);
      }
      if (!mud.length) return res.status(400).json({ ok: false, erro: "Nada para salvar" });
      await kv(["HSET", CHAVE_CONFIG, ...mud]);
      if (mud.includes("usuario")) res.setHeader("Set-Cookie", cookieSessao(normUsuario(b.novoUsuario)));
      return res.status(200).json({ ok: true });
    }

    if (b.acao === "desmarcar") {
      await kv(["HDEL", CHAVE_ESTADO, b.chave]);
      return res.status(200).json({ ok: true });
    }

    if (b.acao !== "enviar") return res.status(400).json({ ok: false, erro: "Ação desconhecida" });
    const chave = chaveBuffer(cfg);
    if (!chave) return res.status(500).json({ ok: false, erro: "Falta a chave do Buffer: cole em Configurações, no menu do painel" });
    if (!chaveValida(chave)) return res.status(500).json({ ok: false, erro: "A chave do Buffer salva tem caracteres estranhos (ex.: pontinhos •••). Cole a chave completa em Configurações." });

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
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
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
    try { const dd = new Date(registro.dueAt || Date.now()); await kv(["DEL", "macena:bufposts:" + dd.toISOString().slice(0, 7), "macena:bufposts:" + String(b.chave).slice(0, 7)]); } catch (_) {}
    return res.status(200).json({ ok: true, registro, salvo });
  } catch (e) {
    return res.status(500).json({ ok: false, erro: String(e && e.message || e) });
  }
};
