(() => {
  const MESES = ["janeiro","fevereiro","março","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
  const SEM = ["seg","ter","qua","qui","sex","sáb","dom"];
  const SEM_LONGO = ["domingo","segunda","terça","quarta","quinta","sexta","sábado"];
  const STATUS = {postado:"Postado", pronto:"Aprovado", agendado:"Agendado", "em-revisao":"Em revisão", rascunho:"Rascunho"};
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const hojeISO = () => iso(new Date());
  const parse = s => { const [y,m,d] = s.split("-").map(Number); return new Date(y, m-1, d); };

  let indice = {}, ano, mes, sel;
  const cache = {};
  let estadoBuffer = {}, bufferInfo = {};
  // posts que já estão no Buffer (agendados, publicados, rascunhos), por mês "AAAA-MM"
  const postsBuf = {}, postsBufErro = {};
  const BST = {draft: ["rascunho", "Rascunho"], needs_approval: ["em-revisao", "Aguardando aprovação"], scheduled: ["agendado", "Agendado"],
    sending: ["agendado", "Enviando"], sent: ["postado", "Publicado"], error: ["erro", "Erro"]};
  const quandoPost = p => new Date(p.sentAt || p.dueAt || p.createdAt);
  const horaPost = p => { const d = quandoPost(p); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  const postsDoDia = k => (postsBuf[k.slice(0, 7)] || []).filter(p => iso(quandoPost(p)) === k).sort((a, b) => quandoPost(a) - quandoPost(b));
  async function carregarPostsBuf(chaveMes, forcar) {
    if (!forcar && (postsBuf[chaveMes] || postsBufErro[chaveMes] === "carregando")) return;
    postsBufErro[chaveMes] = "carregando";
    try {
      const r = await fetch(`api/buffer?posts=${chaveMes}`, {cache: "no-store"});
      if (r.status === 401) return irLogin();
      const j = await r.json();
      if (j.ok) { postsBuf[chaveMes] = j.posts; delete postsBufErro[chaveMes]; } else postsBufErro[chaveMes] = j.erro || "erro";
    } catch (e) { postsBufErro[chaveMes] = "Falha de conexão"; }
    // o mês visível pode incluir dias do mês vizinho
    desenharMes(true);
    if (sel && sel.startsWith(chaveMes)) pintarDetalhe();
  }
  const chaveB = (data, id) => `${data}:${id}`;
  const fmtData = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("pt-BR", {day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"}).replace(",", " às"); };

  $("#semana").innerHTML = SEM.map(s => `<div>${s}</div>`).join("");

  function piorStatus(lista) {
    const ordem = ["rascunho","em-revisao","agendado","pronto","postado"];
    return lista.reduce((a, s) => ordem.indexOf(s) < ordem.indexOf(a) ? s : a, "postado");
  }

  function desenharMes(semBuscar) {
    $("#mes").textContent = `${MESES[mes]} ${ano}`;
    const primeiro = new Date(ano, mes, 1);
    const inicio = new Date(primeiro);
    inicio.setDate(1 - ((primeiro.getDay() + 6) % 7));
    const hoje = hojeISO();
    let html = "";
    const offset = (primeiro.getDay() + 6) % 7, nDias = new Date(ano, mes + 1, 0).getDate();
    const total = Math.ceil((offset + nDias) / 7) * 7;
    for (let i = 0; i < total; i++) {
      const d = new Date(inicio); d.setDate(inicio.getDate() + i);
      const k = iso(d), info = indice[k];
      const bps = postsDoDia(k);
      const cls = ["dia", d.getMonth() !== mes && "fora", k === hoje && "hoje", k === sel && "sel", !info && !bps.length && "vazio"].filter(Boolean).join(" ");
      let marcas = "";
      if (info) {
        if (info.reels.length) {
          const st = piorStatus(info.reels.map(r => r.status));
          marcas += `<div class="mk r"><i class="m reel"></i><span>${info.reels.length > 1 ? info.reels.length + " Reels" : "Reel"}</span><i class="st ${st}" title="${STATUS[st]||st}"></i></div>`;
        }
        if (info.carrossel) marcas += `<div class="mk c"><i class="m carr"></i><span>Carrossel</span><i class="st ${info.carrossel.status}" title="${STATUS[info.carrossel.status]||""}"></i></div>`;
      }
      const noBuffer = bps.length || Object.keys(estadoBuffer).some(x => x.startsWith(k + ":"));
      const bufHtml = bps.slice(0, 2).map(p => `<div class="mk b" title="Buffer: ${(BST[p.status] || [])[1] || p.status}"><i class="st ${(BST[p.status] || ["rascunho"])[0]}"></i><span>${horaPost(p)} · ${esc((p.texto || "Post").split("\n")[0])}</span></div>`).join("") + (bps.length > 2 ? `<div class="mk b"><span>+${bps.length - 2} no Buffer</span></div>` : "");
      html += `<button class="${cls}" data-d="${k}" ${info || bps.length ? "" : 'tabindex="-1"'} aria-label="${d.getDate()} de ${MESES[d.getMonth()]}${info ? ": " + esc(info.titulo) : ""}">
        <span class="topo-dia"><span class="n">${d.getDate()}</span>${noBuffer ? '<span class="bf" title="Já enviado ao Buffer">Buffer</span>' : ""}</span>${info ? `<span class="tt">${esc(info.titulo)}</span>` : ""}${info || bufHtml ? `<div class="marcas">${marcas}${bufHtml}</div>` : ""}</button>`;
    }
    $("#dias").innerHTML = html;
    desenharStats();
    if (!semBuscar) {
      const mm = `${ano}-${String(mes + 1).padStart(2, "0")}`;
      carregarPostsBuf(mm);
    }
  }

  function desenharStats() {
    const pref = `${ano}-${String(mes + 1).padStart(2, "0")}-`;
    const dias = Object.values(indice).filter(d => d.data.startsWith(pref));
    const reels = dias.flatMap(d => d.reels || []);
    const carr = dias.filter(d => d.carrossel).map(d => d.carrossel);
    const postados = [...reels, ...carr].filter(x => x.status === "postado").length;
    const revisar = [...reels, ...carr].filter(x => x.status === "em-revisao" || x.status === "rascunho").length;
    const bm = postsBuf[pref.slice(0, 7)];
    const noBuffer = bm ? bm.length : Object.keys(estadoBuffer).filter(k => k.startsWith(pref)).length;
    const pl = (n, s, p) => `${n} ${n === 1 ? s : p}`;
    const subBuf = bm ? `${pl(bm.filter(p => p.status === "scheduled").length, "agendado", "agendados")} · ${pl(bm.filter(p => p.status === "sent").length, "publicado", "publicados")}` : (postsBufErro[pref.slice(0, 7)] && postsBufErro[pref.slice(0, 7)] !== "carregando" ? "não consegui ler o Buffer" : "lendo o Buffer…");
    const st = (n, cls, t, sub) => `<div class="stat"><div class="num ${cls}">${n}</div><div style="min-width:0"><b>${t}</b><small>${sub}</small></div></div>`;
    $("#stats").innerHTML =
      st(dias.length, "m", "Dias com pauta", `em ${MESES[mes]}`) +
      st(reels.length, "r", "Reels", pl(reels.filter(r => r.principal).length, "do dia", "do dia") + ` · ${reels.filter(r => !r.principal).length} extras`) +
      st(carr.length, "c", "Carrosséis", pl(postados, "post publicado", "posts publicados")) +
      st(noBuffer, "o", "No Buffer", subBuf);
  }

  // saudação e tema
  (() => {
    const h = new Date().getHours();
    $("#ola").textContent = `${h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"}, Rodrigo!`;
    const d = new Date();
    $("#hojeTxt").textContent = `${SEM_LONGO[d.getDay()]}, ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;
    const bt = $("#tema");
    const rotulo = () => bt.textContent = document.documentElement.dataset.theme === "light" ? "Tema escuro" : "Tema claro";
    rotulo();
    bt.onclick = () => {
      const novo = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = novo;
      try { localStorage.setItem("tema", novo); } catch (_) {}
      rotulo();
    };
  })();

  $("#dias").addEventListener("click", e => {
    const b = e.target.closest(".dia"); if (!b) return;
    abrir(b.dataset.d, true);
  });
  $("#ant").onclick = () => { mes--; if (mes < 0) { mes = 11; ano--; } desenharMes(); };
  $("#prox").onclick = () => { mes++; if (mes > 11) { mes = 0; ano++; } desenharMes(); };
  $("#hoje").onclick = () => abrir(hojeISO(), true);

  function titulo(d) {
    const t = esc(d.titulo || ""), k = d.destaque && esc(d.destaque);
    return k && t.includes(k) ? t.replace(k, `<span class="k">${k}</span>`) : t;
  }
  const pill = s => `<span class="pill ${s}">${STATUS[s] || esc(s)}</span>`;
  const copiavel = (txt, rot) => `<div><div class="sec-t"><span class="eye">${rot}</span><button class="copiar" data-copiar>Copiar</button></div><div class="caixa">${esc(txt)}</div></div>`;

  function blocoReel(r, grande, d) {
    const metas = [pill(r.status||"em-revisao"), r.duracao && `<span class="pill">${String(r.duracao).replace(".",",")} s</span>`,
      r.horario && `<span class="pill hot">postar ${esc(r.horario)}</span>`, r.formato && `<span class="pill">${esc(r.formato)}</span>`,
      r.postado_em && `<span class="pill">em ${esc(r.postado_em)}</span>`].filter(Boolean).join("");
    return `<div class="card" id="r-${esc(r.id)}">
      <div class="sec-t"><span class="eye">${grande ? "Reel do dia" : "Vídeo"}</span></div>
      <div class="reel">
        ${r.video ? `<video src="${esc(r.video)}" ${r.capa ? `poster="${esc(r.capa)}"` : ""} controls playsinline preload="${grande ? "metadata" : "none"}"></video>` : (r.capa ? `<img src="${esc(r.capa)}" alt="">` : "")}
        <div class="txt">
          <h3>${esc(r.titulo)}</h3>
          <div class="meta">${metas}</div>
          ${r.texto_capa ? `<div class="lead">Texto de capa: “${esc(r.texto_capa)}”</div>` : ""}
          ${r.nota ? `<div class="lead">${esc(r.nota)}</div>` : ""}
          ${r.link ? `<a href="${esc(r.link)}" target="_blank" rel="noopener">Ver no Instagram ↗</a>` : ""}
          ${r.roteiro && r.roteiro.length ? `<div><div class="eye" style="margin-bottom:8px">roteiro narrado</div><div class="roteiro">${r.roteiro.map(l => `<p>${esc(l)}</p>`).join("")}</div></div>` : ""}
          ${r.legenda ? copiavel(r.legenda, "legenda do reel") : ""}
        </div>
      </div>${grande && d && r.video_post ? blocoBuffer(d, r, "reel") : ""}</div>`;
  }

  function render(d) {
    const dt = parse(d.data);
    const reels = d.reels || [];
    const princ = reels.filter(r => r.principal);
    const outros = reels.filter(r => !r.principal);
    let h = `<div class="card">
      <div class="eye">${SEM_LONGO[dt.getDay()]}, ${dt.getDate()} de ${MESES[dt.getMonth()]}</div>
      <h2>${titulo(d)}</h2>
      ${d.resumo ? `<p class="lead">${esc(d.resumo)}</p>` : ""}
    </div>`;
    if (d.tendencias && d.tendencias.length) h += `<div class="card"><div class="sec-t"><span class="eye">tendências do dia</span></div><ol class="tr">${
      d.tendencias.map(t => `<li><b>${esc(t.titulo)}</b>${t.angulo ? `<span class="ang">${esc(t.angulo)}</span>` : ""}${t.fonte || t.url ? `<span class="src">${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.fonte || "fonte")}</a>` : esc(t.fonte)}</span>` : ""}</li>`).join("")}</ol></div>`;
    princ.forEach(r => h += blocoReel(r, true, d));
    const c = d.carrossel;
    if (c) {
      const metas = [pill(c.status||"em-revisao"), c.slides && `<span class="pill">${c.slides.length} slides</span>`, c.horario && `<span class="pill hot">postar ${esc(c.horario)}</span>`, c.postado_em && `<span class="pill">em ${esc(c.postado_em)}</span>`].filter(Boolean).join("");
      h += `<div class="card"><div class="sec-t"><span class="eye">carrossel</span></div>
        <h3 style="margin-bottom:10px">${esc(c.titulo)}</h3><div class="meta" style="margin-bottom:14px">${metas}</div>
        ${c.slides ? `<div class="slides">${c.slides.map((s, i) => `<img src="${esc(s)}" alt="Slide ${i+1}" loading="lazy" data-zoom>`).join("")}</div>` : ""}
        ${c.nota ? `<p class="lead" style="margin-top:10px">${esc(c.nota)}</p>` : ""}
        ${c.link ? `<p style="margin:10px 0 0"><a href="${esc(c.link)}" target="_blank" rel="noopener">Ver no Instagram ↗</a></p>` : ""}
        ${c.legenda ? `<div style="margin-top:14px">${copiavel(c.legenda, "legenda do carrossel")}</div>` : ""}
        ${c.slides_post ? blocoBuffer(d, c, "carrossel") : ""}
      </div>`;
    } else if (princ.length) {
      h += `<div class="card"><span class="eye">carrossel</span><p class="lead" style="margin-top:8px">Sem carrossel neste dia. Eles saem 2 a 3 vezes por semana.</p></div>`;
    }
    if (outros.length) h += `<div class="card"><div class="sec-t"><span class="eye">outros vídeos produzidos (${outros.length})</span></div><div class="outros">${
      outros.map(r => `<button class="outro" data-video="${esc(r.video||"")}"><img src="${esc(r.capa||"")}" alt="" loading="lazy"><span>${esc(r.titulo)}</span><span style="display:flex;align-items:center;gap:6px;color:var(--txt3);font-size:11px"><i class="st ${r.status}"></i>${STATUS[r.status]||""}${r.duracao ? " · " + Math.round(r.duracao) + " s" : ""}</span></button>`).join("")}</div></div>`;
    if (d.ideias && d.ideias.length) h += `<div class="card"><div class="sec-t"><span class="eye">ideias com potencial</span></div><ol class="id">${
      d.ideias.map(i => `<li><b>${esc(i.titulo)}</b>${i.texto ? `<br><span>${esc(i.texto)}</span>` : ""}</li>`).join("")}</ol></div>`;
    if (d.notas) h += `<div class="card"><span class="eye">notas</span><p class="lead" style="margin-top:8px">${esc(d.notas)}</p></div>`;
    return h;
  }

  // ---------- Buffer ----------
  const MODOS = {addToQueue: "Na fila do Buffer", shareNext: "No próximo horário livre", customScheduled: "Agendado", shareNow: "Publicado agora", rascunho: "Salvo como rascunho"};
  const itensBuffer = {};
  function valorPadraoHora(d, item) {
    const h = (item.horario || (item.slides ? "19:00" : "12:30")).padStart(5, "0");
    let v = `${d.data}T${h}`;
    if (new Date(v) < new Date(Date.now() + 15 * 60000)) {
      const t = new Date(Date.now() + 60 * 60000); t.setMinutes(Math.ceil(t.getMinutes() / 15) * 15, 0, 0);
      v = `${iso(t)}T${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    }
    return v;
  }
  function blocoBuffer(d, item, tipo) {
    const id = tipo === "reel" ? item.id : "carrossel";
    const chave = chaveB(d.data, id);
    itensBuffer[chave] = {d, item, tipo};
    const reg = estadoBuffer[chave];
    if (reg) return `<div class="bf-bloco"><div class="bf-ok">
        <div><b>Enviado ao Buffer</b> em ${fmtData(reg.enviadoEm)} · ${MODOS[reg.modo] || reg.modo}${reg.modo === "customScheduled" && reg.dueAt ? " para " + fmtData(reg.dueAt) : ""}${reg.igTipo ? " · " + ({reel: "Reel", post: "Post", story: "Story"}[reg.igTipo] || reg.igTipo) : ""}</div>
        <div class="bf-acoes"><a href="https://publish.buffer.com" target="_blank" rel="noopener">Abrir o Buffer ↗</a><button class="lnk" data-bf-abrir="${esc(chave)}">Enviar de novo</button><button class="lnk" data-bf-desmarcar="${esc(chave)}">Desmarcar</button></div>
      </div></div>`;
    return `<div class="bf-bloco"><button class="btn-prim" data-bf-abrir="${esc(chave)}">Enviar para o Buffer</button></div>`;
  }
  function formBuffer(chave) {
    const {d, item, tipo} = itensBuffer[chave];
    const reg = estadoBuffer[chave];
    const capaS = item.capa_segundo != null ? item.capa_segundo : "";
    return `<form class="bf-form" data-tipo="${tipo}" data-chave="${esc(chave)}"
        data-midia='${esc(JSON.stringify(tipo === "reel" ? {video: item.video_post} : {slides: item.slides_post}))}'>
        <div class="mod-cab"><div><div class="eye">${tipo === "reel" ? "Reel" : "Carrossel"} · ${esc(d.data.split("-").reverse().join("/"))}</div><h3>${esc(item.titulo || "")}</h3></div><button type="button" class="x" data-fechar aria-label="Fechar">✕</button></div>
        <div class="mod-corpo"><div class="bf-grid">
          <label class="full">Legenda<textarea name="texto" rows="8">${esc(item.legenda || "")}</textarea></label>
          <label>Quando publicar
            <select name="modo">
              <option value="customScheduled">Em data e hora específicas</option>
              <option value="addToQueue">Na fila do Buffer</option>
              <option value="shareNext">No próximo horário livre</option>
              <option value="shareNow">Publicar agora</option>
              <option value="rascunho">Só salvar como rascunho</option>
            </select></label>
          <label data-quando>Data e hora (Brasília)<input type="datetime-local" name="quando" value="${valorPadraoHora(d, item)}"></label>
          <label>Formato no Instagram
            <select name="igTipo">${tipo === "reel"
              ? '<option value="reel">Reel</option><option value="story">Story</option>'
              : '<option value="post">Post (carrossel no feed)</option>'}</select></label>
          ${tipo === "reel" ? `<label>Capa do vídeo (segundo)<input type="number" name="capaS" min="0" step="0.1" value="${esc(capaS)}" placeholder="ex.: 2,2"></label>
          <label class="chk full"><input type="checkbox" name="noFeed" checked> Mostrar o Reel também no feed</label>` : `<label>Texto alternativo dos slides<input name="altText" value="${esc(item.titulo || "")}"></label>`}
          <label class="full">Primeiro comentário (opcional)<textarea name="primeiroComentario" rows="2" placeholder="Ex.: hashtags extras ou um link"></textarea></label>
          <label>Colaboradores (até 5 @)<input name="colaboradores" placeholder="@perfil1 @perfil2"></label>
          <label>Localização (opcional)<input name="local" placeholder="Ex.: São Paulo"></label>
          <label class="chk"><input type="checkbox" name="ia"> Marcar como conteúdo feito com IA</label>
          <label class="chk"><input type="checkbox" name="lembrete"> Só me lembrar de postar (não publicar sozinho)</label>
        </div></div>
        <div class="bf-rodape"><span class="bf-msg" role="status"></span><button type="button" class="btn" data-fechar>Cancelar</button><button type="submit" class="btn-prim">${reg ? "Enviar de novo" : "Enviar para o Buffer"}</button></div>
      </form>`;
  }
  function formConfig() {
    const i = bufferInfo || {};
    return `<form class="cfg-form">
        <div class="mod-cab"><div><div class="eye">Painel</div><h3>Configurações</h3></div><button type="button" class="x" data-fechar aria-label="Fechar">✕</button></div>
        <div class="mod-corpo"><div class="bf-grid">
          <div class="full cfg-st">
            <span><i class="st ${i.configurado ? "postado" : "em-revisao"}"></i>Chave do Buffer: ${i.configurado ? `salva (termina em ${esc(i.chaveFinal)})` : "não configurada"}</span>
            <span><i class="st ${i.armazenamento ? "postado" : "em-revisao"}"></i>Banco: ${i.armazenamento ? "conectado" : "não conectado"}</span>
          </div>
          <label class="full">Chave da API do Buffer<input name="bufferKey" autocomplete="off" spellcheck="false" placeholder="${i.configurado ? "Deixe em branco para manter a atual" : "Cole aqui a chave completa"}">
            <small>Pegue em <a href="https://publish.buffer.com/settings/api" target="_blank" rel="noopener">publish.buffer.com/settings/api</a>. Copie a chave inteira, não a versão com pontinhos.</small></label>
          <label>Usuário de login<input name="novoUsuario" autocomplete="username" autocapitalize="none" spellcheck="false" value="${esc(i.usuario || "")}"></label>
          <label>Nova senha (opcional)<input type="password" name="novaSenha" autocomplete="new-password" placeholder="Mínimo 6 caracteres"></label>
        </div></div>
        <div class="bf-rodape"><span class="bf-msg" role="status"></span><button type="button" class="btn" data-fechar>Cancelar</button><button type="submit" class="btn-prim">Salvar</button></div>
      </form>`;
  }

  // modal
  const modal = document.createElement("div"); modal.className = "modal"; modal.hidden = true;
  modal.innerHTML = `<div class="mod-caixa" role="dialog" aria-modal="true"></div>`;
  document.body.appendChild(modal);
  const caixa = modal.firstElementChild;
  function abrirModal(html) {
    caixa.innerHTML = html; modal.hidden = false; document.body.classList.add("travado");
    const q = caixa.querySelector("[data-quando]"); if (q) q.hidden = caixa.querySelector("[name=modo]").value !== "customScheduled";
    const f = caixa.querySelector("textarea,input:not([type=hidden])"); if (f && window.innerWidth > 700) f.focus();
  }
  function fecharModal() { modal.hidden = true; caixa.innerHTML = ""; document.body.classList.remove("travado"); }
  modal.addEventListener("mousedown", e => { if (e.target === modal) fecharModal(); });
  modal.addEventListener("click", e => { if (e.target.closest("[data-fechar]")) fecharModal(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !modal.hidden) fecharModal(); });
  modal.addEventListener("change", e => {
    if (e.target.name === "modo") e.target.form.querySelector("[data-quando]").hidden = e.target.value !== "customScheduled";
  });
  $("#config").onclick = () => abrirModal(formConfig());

  const irLogin = () => location.replace("/login" + location.hash);
  async function carregarBuffer() {
    try {
      const r = await fetch("api/buffer", {cache: "no-store"});
      if (r.status === 401) return irLogin();
      const j = await r.json();
      bufferInfo = j; estadoBuffer = j.estado || {};
    } catch (_) { bufferInfo = {erro: true}; }
    $("#config").classList.toggle("alerta", !!(bufferInfo && !bufferInfo.erro && !bufferInfo.configurado));
    const u = bufferInfo && bufferInfo.usuario; if (u) $("#sair").title = "Sair (" + u + ")";
  }
  $("#sair").onclick = async () => { try { await fetch("api/buffer", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({acao: "sair"})}); } catch (_) {} irLogin(); };
  async function postar(corpo) {
    const r = await fetch("api/buffer", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(corpo)});
    const j = await r.json().catch(() => ({ok: false, erro: "Resposta inválida do servidor"}));
    if (r.status === 401 && j.login) irLogin();
    return {r, j};
  }

  modal.addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target, msg = f.querySelector(".bf-msg"), btn = f.querySelector("[type=submit]");
    const v = n => f.elements[n] ? f.elements[n].value : "";
    const ck = n => !!(f.elements[n] && f.elements[n].checked);
    const erro = t => { msg.className = "bf-msg erro"; msg.textContent = t; btn.disabled = false; };

    if (f.classList.contains("cfg-form")) {
      const corpo = {acao: "config", novoUsuario: v("novoUsuario").trim(), novaSenha: v("novaSenha"), bufferKey: v("bufferKey").trim()};
      const mudouUsuario = corpo.novoUsuario && corpo.novoUsuario.toLowerCase() !== (bufferInfo.usuario || "");
      if (!corpo.novaSenha && !corpo.bufferKey && !mudouUsuario) return erro("Nada mudou.");
      if (!mudouUsuario) delete corpo.novoUsuario;
      btn.disabled = true; msg.className = "bf-msg"; msg.textContent = corpo.bufferKey ? "Conferindo a chave no Buffer…" : "Salvando…";
      try {
        const {j} = await postar(corpo);
        if (!j.ok) return erro(j.erro || "Não deu certo.");
        await carregarBuffer();
        msg.className = "bf-msg ok"; msg.textContent = "Salvo!";
        setTimeout(fecharModal, 900);
      } catch (err) { erro("Falha de conexão: " + err.message); }
      return;
    }

    const modo = v("modo");
    if (modo === "shareNow" && !confirm("Publicar agora no Instagram?")) return;
    const campos = {texto: v("texto"), modo, igTipo: v("igTipo"), noFeed: f.elements.noFeed ? ck("noFeed") : true,
      primeiroComentario: v("primeiroComentario"), colaboradores: v("colaboradores"), local: v("local"),
      ia: ck("ia"), lembrete: ck("lembrete"), altText: v("altText")};
    if (modo === "customScheduled") { const q = new Date(v("quando")); if (isNaN(q)) return erro("Escolha data e hora."); campos.quando = q.toISOString(); }
    const cs = parseFloat(String(v("capaS")).replace(",", ".")); if (Number.isFinite(cs)) campos.capaMs = cs * 1000;
    const midia = JSON.parse(f.dataset.midia);
    btn.disabled = true; msg.className = "bf-msg"; msg.textContent = "Enviando…";
    try {
      const {r, j} = await postar({acao: "enviar", chave: f.dataset.chave, tipo: f.dataset.tipo, campos, ...midia});
      if (!j.ok) return erro(j.erro || "Não deu certo.");
      estadoBuffer[f.dataset.chave] = j.registro;
      if (!j.salvo) alert("Enviado ao Buffer, mas o banco do painel não está conectado: a marcação de enviado não vai ficar salva.");
      fecharModal();
      desenharMes(true); setTimeout(() => carregarPostsBuf(sel.slice(0, 7), true), 1500); pintarDetalhe();
    } catch (err) { erro("Falha de conexão: " + err.message); }
  });

  function cartaoBuffer(k) {
    const ps = postsDoDia(k), erro = postsBufErro[k.slice(0, 7)];
    if (!ps.length && !(erro && erro !== "carregando")) return "";
    const itens = ps.map(p => {
      const [cls, rot] = BST[p.status] || ["rascunho", p.status];
      return `<li><div class="bp-thumb">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : ""}</div>
        <div class="bp-txt"><div class="meta"><span class="pill ${cls}">${rot}</span><span class="pill">${p.status === "sent" ? "publicado às" : "às"} ${horaPost(p)}</span></div>
        <p>${esc(p.texto || "(sem legenda)")}</p>${p.erro ? `<p class="bp-erro">${esc(p.erro)}</p>` : ""}</div></li>`;
    }).join("");
    return `<div class="card"><div class="sec-t"><span class="eye">no Buffer (${ps.length})</span><a href="https://publish.buffer.com" target="_blank" rel="noopener">Abrir o Buffer ↗</a></div>
      ${ps.length ? `<ul class="bp">${itens}</ul>` : `<p class="lead">Não consegui ler os posts do Buffer: ${esc(erro)}</p>`}</div>`;
  }
  function pintarDetalhe() {
    const k = sel; if (!k) return;
    const dt = parse(k);
    let h = cache[k] ? render(cache[k]) : `<div class="card vazio-det"><div class="eye">${SEM_LONGO[dt.getDay()]}, ${dt.getDate()} de ${MESES[dt.getMonth()]}</div><h2>${postsDoDia(k).length ? "Só posts do Buffer" : "Nada programado"}</h2><p class="lead">A pauta chega todo dia por volta das 7h. Os dias com conteúdo mostram as etiquetas de Reel e Carrossel.</p></div>`;
    const cb = cartaoBuffer(k);
    if (cb) h = cache[k] ? insereDepoisDoTopo(h, cb) : h + cb;
    $("#det").innerHTML = h;
  }
  // o cartão do Buffer entra logo depois do cartão de título do dia
  function insereDepoisDoTopo(h, cb) {
    const i = h.indexOf('<div class="card">', 10);
    return i > 0 ? h.slice(0, i) + cb + h.slice(i) : h + cb;
  }
  async function abrir(k, rolar) {
    sel = k;
    const dt = parse(k);
    if (dt.getMonth() !== mes || dt.getFullYear() !== ano) { ano = dt.getFullYear(); mes = dt.getMonth(); }
    desenharMes();
    if (location.hash !== "#" + k) history.replaceState(null, "", "#" + k);
    const det = $("#det");
    if (indice[k] && !cache[k]) {
      det.innerHTML = `<div class="card"><span class="eye">carregando…</span></div>`;
      try { cache[k] = await (await fetch(`dias/${k}.json`, {cache: "no-cache"})).json(); }
      catch (e) { if (sel === k) det.innerHTML = `<div class="card"><p class="lead">Não consegui abrir este dia.</p></div>`; return; }
    }
    if (sel === k) pintarDetalhe();
    if (rolar && window.innerWidth <= 1100) det.scrollIntoView({behavior: "smooth", block: "start"});
  }

  // copiar legenda, ampliar slide, tocar outros vídeos
  const lb = document.createElement("div"); lb.className = "lb"; lb.hidden = true; document.body.appendChild(lb);
  lb.onclick = e => { if (e.target === lb || e.target.tagName === "IMG") { lb.hidden = true; lb.innerHTML = ""; } };
  document.addEventListener("keydown", e => { if (e.key === "Escape") { lb.hidden = true; lb.innerHTML = ""; } });
  $("#det").addEventListener("click", async e => {
    const cp = e.target.closest("[data-copiar]");
    if (cp) {
      const txt = cp.closest("div").parentElement.querySelector(".caixa").textContent;
      try { await navigator.clipboard.writeText(txt); cp.textContent = "Copiado!"; cp.classList.add("ok"); setTimeout(() => { cp.textContent = "Copiar"; cp.classList.remove("ok"); }, 1600); } catch (_) {}
      return;
    }
    const z = e.target.closest("[data-zoom]");
    if (z) { lb.innerHTML = `<img src="${z.src}" alt="">`; lb.hidden = false; return; }
    const ab = e.target.closest("[data-bf-abrir]");
    if (ab) { abrirModal(formBuffer(ab.dataset.bfAbrir)); return; }
    const dm = e.target.closest("[data-bf-desmarcar]");
    if (dm) {
      if (!confirm("Desmarcar como enviado? Isso não apaga o post no Buffer.")) return;
      const {r} = await postar({acao: "desmarcar", chave: dm.dataset.bfDesmarcar});
      if (r.ok) { delete estadoBuffer[dm.dataset.bfDesmarcar]; desenharMes(); pintarDetalhe(); } else if (r.status !== 401) alert("Não consegui desmarcar.");
      return;
    }
    const o = e.target.closest(".outro");
    if (o && o.dataset.video) { lb.innerHTML = `<video src="${o.dataset.video}" controls autoplay playsinline></video>`; lb.hidden = false; }
  });

  Promise.all([fetch("dias/index.json", {cache: "no-cache"}).then(r => { if (r.status === 401) { irLogin(); throw new Error("login"); } return r.json(); }), carregarBuffer()]).then(([j]) => {
    j.dias.forEach(d => indice[d.data] = d);
    const datas = Object.keys(indice).sort();
    const h = hojeISO();
    const alvo = (location.hash.slice(1).match(/^\d{4}-\d{2}-\d{2}$/) || [])[0] || (indice[h] ? h : datas[datas.length - 1] || h);
    const dt = parse(alvo); ano = dt.getFullYear(); mes = dt.getMonth();
    abrir(alvo, false);
    const m = (j.atualizado || "").match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)/);
    if (m) $("#rod").textContent = `Atualizado em ${m[3]}/${m[2]}/${m[1]} às ${m[4]}`;
  });
})();
