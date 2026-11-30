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

  let indice = {}, ano, mes, sel, vista = "pauta";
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
    if (sel) pintarDetalhe();
  }
  const chaveB = (data, id) => `${data}:${id}`;
  // Liga cada post do Buffer ao Reel/carrossel da pauta: pelo id salvo ao enviar pelo painel ou pelo começo da legenda.
  const norm = t => String(t || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
  let ligacao = {porChave: {}, usados: new Set(), porPost: {}};
  function ligar() {
    const todos = Object.values(postsBuf).flat(), porId = {};
    todos.forEach(p => porId[p.id] = p);
    const porChave = {}, usados = new Set();
    const itens = [];
    Object.values(indice).forEach(d => {
      (d.reels || []).forEach(r => r.id && itens.push({chave: chaveB(d.data, r.id), leg: r.leg}));
      if (d.carrossel) itens.push({chave: chaveB(d.data, "carrossel"), leg: d.carrossel.leg});
    });
    itens.forEach(it => {
      const reg = estadoBuffer[it.chave];
      if (reg && porId[reg.postId]) { porChave[it.chave] = porId[reg.postId]; usados.add(reg.postId); }
    });
    itens.forEach(it => {
      if (porChave[it.chave]) return;
      const a = norm(it.leg).slice(0, 40); if (a.length < 15) return;
      const p = todos.find(x => { if (usados.has(x.id)) return false; const t = norm(x.texto); return t.startsWith(a) || (t.length >= 20 && a.startsWith(t)); });
      if (p) { porChave[it.chave] = p; usados.add(p.id); }
    });
    const porPost = {};
    Object.entries(porChave).forEach(([ch, p]) => porPost[p.id] = ch.endsWith(":carrossel") ? "Carrossel" : "Reel");
    ligacao = {porChave, usados, porPost};
  }
  const avulsosDoDia = k => postsDoDia(k).filter(p => !ligacao.usados.has(p.id));
  // selo do Buffer: publicado / agendado / rascunho / erro, com horário
  function selo(p, curto) {
    if (!p) return "";
    const dd = quandoPost(p), dia = curto ? "" : `${String(dd.getDate()).padStart(2, "0")}/${String(dd.getMonth() + 1).padStart(2, "0")} `;
    const ic = {sent: "✓", scheduled: "◷", sending: "◷", draft: "✎", needs_approval: "✎", error: "!"}[p.status] || "•";
    return `<span class="selo ${p.status}" title="Buffer: ${(BST[p.status] || [])[1] || p.status}">${ic} ${p.status === "draft" ? "rascunho" : dia + horaPost(p)}</span>`;
  }
  const fmtData = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("pt-BR", {day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit"}).replace(",", " às"); };

  document.querySelectorAll(".semana").forEach(el => el.innerHTML = SEM.map(s => `<div>${s.slice(0, 1).toUpperCase()}${s.slice(1, 3)}</div>`).join(""));

  function piorStatus(lista) {
    const ordem = ["rascunho","em-revisao","agendado","pronto","postado"];
    return lista.reduce((a, s) => ordem.indexOf(s) < ordem.indexOf(a) ? s : a, "postado");
  }

  function desenharMes(semBuscar) {
    ligar();
    $("#mes").textContent = `${MESES[mes]} ${ano}`;
    const primeiro = new Date(ano, mes, 1);
    const inicio = new Date(primeiro);
    inicio.setDate(1 - ((primeiro.getDay() + 6) % 7));
    const hoje = hojeISO();
    let html = "", htmlB = "";
    const offset = (primeiro.getDay() + 6) % 7, nDias = new Date(ano, mes + 1, 0).getDate();
    const total = Math.ceil((offset + nDias) / 7) * 7;
    for (let i = 0; i < total; i++) {
      const d = new Date(inicio); d.setDate(inicio.getDate() + i);
      const k = iso(d), info = indice[k];
      const bps = postsDoDia(k);
      const cls = ["dia", d.getMonth() !== mes && "fora", k === hoje && "hoje", k === sel && vista === "pauta" && "sel", !info && !bps.length && "vazio"].filter(Boolean).join(" ");
      // calendário de cima: pauta sugerida
      let rec = "", extras = 0;
      if (info) {
        extras = info.reels.filter(r => !r.principal).length;
        const linha = (tipo, rot, chave, st, envio) => {
          const p = chave && ligacao.porChave[chave];
          return `<div class="it ${tipo}${p ? " feito" : ""}"${envio ? ` draggable="true" data-arrasta="${esc(chave)}" title="Arraste até um dia do calendário do Buffer para agendar"` : ""}><span>${rot}</span>${p ? '<i class="ok" title="Já está no Buffer">✓</i>' : `<i class="st ${st}" title="${STATUS[st] || st}"></i>`}</div>`;
        };
        info.reels.filter(r => r.principal).forEach(r => rec += linha("r", "Reel", chaveB(k, r.id), r.status, r.envio));
        if (info.carrossel) rec += linha("c", "Carr.", chaveB(k, "carrossel"), info.carrossel.status, info.carrossel.envio);
      }
      const aria = `${d.getDate()} de ${MESES[d.getMonth()]}`;
      html += `<div class="${cls.replace(" vazio", info ? "" : " vazio")}" role="button" data-d="${k}" tabindex="${info ? 0 : -1}" aria-label="${aria}${info ? ": " + esc(info.titulo) : ""}" ${info ? `title="${esc(info.titulo)}"` : ""}>
        <div class="cab"><span class="n">${d.getDate()}</span>${extras ? `<span class="ex" title="${extras} vídeos extras">+${extras}</span>` : ""}</div>${rec}</div>`;
      // calendário de baixo: Buffer
      const lin = bp => { const tipo = ligacao.porPost[bp.id]; return `<div class="bl ${tipo === "Carrossel" ? "c" : tipo ? "r" : "o"}" title="${tipo || "Post fora da pauta"} · ${esc((bp.texto || "").split("\n")[0])}">${selo(bp, true)}</div>`; };
      const cabe = bps.length > 2 ? 1 : 2;
      const buf = bps.slice(0, cabe).map(lin).join("") + (bps.length > cabe ? `<div class="bl mais">+${bps.length - cabe}</div>` : "");
      const clsB = ["dia", d.getMonth() !== mes && "fora", k === hoje && "hoje", k === sel && vista === "buffer" && "sel", !bps.length && !info && "vazio", k < hoje && "passado"].filter(Boolean).join(" ");
      htmlB += `<div class="${clsB}" role="button" data-d="${k}" tabindex="${d.getMonth() !== mes ? -1 : 0}" aria-label="${aria}: ${bps.length} no Buffer">
        <div class="cab"><span class="n">${d.getDate()}</span></div>${buf}</div>`;
    }
    $("#diasP").innerHTML = html;
    $("#diasB").innerHTML = htmlB;
    desenharCheck();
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
    $("#bufResumo").textContent = subBuf;
    const st = (n, cls, t, sub) => `<div class="stat"><div class="num ${cls}">${n}</div><div style="min-width:0"><b>${t}</b><small>${sub}</small></div></div>`;
    $("#stats").innerHTML =
      st(dias.length, "m", "Dias com pauta", `em ${MESES[mes]}`) +
      st(reels.length, "r", "Reels", pl(reels.filter(r => r.principal).length, "do dia", "do dia") + ` · ${reels.filter(r => !r.principal).length} extras`) +
      st(carr.length, "c", "Carrosséis", pl(postados, "post publicado", "posts publicados")) +
      st(noBuffer, "o", "No Buffer", subBuf);
  }

  // trava os calendários na tela quando os dois cabem inteiros na janela
  function ajustarFixo() {
    const bc = $(".bloco-cal"); if (!bc) return;
    const cabe = bc.offsetHeight + 32 <= window.innerHeight && window.innerWidth > 900;
    bc.classList.toggle("fixo", cabe);
  }
  window.addEventListener("resize", ajustarFixo);
  if (window.ResizeObserver) new ResizeObserver(ajustarFixo).observe(document.querySelector(".bloco-cal"));
  // menu lateral recolhível (lembra a escolha neste navegador)
  $("#recolher").onclick = () => {
    const r = document.documentElement.classList.toggle("menu-recolhido");
    $("#recolher").setAttribute("aria-label", r ? "Abrir menu" : "Recolher menu"); $("#recolher").title = r ? "Abrir menu" : "Recolher menu";
    try { localStorage.setItem("menu", r ? "recolhido" : "aberto"); } catch (_) {}
  };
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

  $(".bloco-cal").addEventListener("click", e => {
    const b = e.target.closest(".dia"); if (!b) return;
    if (b.closest("#diasB")) { if (b.classList.contains("fora") && !postsDoDia(b.dataset.d).length) return; vista = "buffer"; }
    else { if (b.classList.contains("vazio")) return; vista = "pauta"; }
    abrir(b.dataset.d, true);
  });
  $(".bloco-cal").addEventListener("keydown", e => {
    if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("dia")) { e.preventDefault(); e.target.click(); }
  });
  // arrastar um Reel/carrossel até um dia abre o envio ao Buffer já com aquela data
  let arrastando = null;
  $(".bloco-cal").addEventListener("dragstart", e => {
    const it = e.target.closest("[data-arrasta]"); if (!it) return;
    arrastando = it.dataset.arrasta; e.dataTransfer.effectAllowed = "copy"; e.dataTransfer.setData("text/plain", arrastando);
    document.body.classList.add("arrastando");
  });
  // Reels do painel da direita (inclusive os "outros vídeos") também podem ser arrastados até o Buffer
  $("#det").addEventListener("dragstart", e => {
    const it = e.target.closest("[data-arrasta]"); if (!it) return;
    arrastando = it.dataset.arrasta; e.dataTransfer.effectAllowed = "copy"; e.dataTransfer.setData("text/plain", arrastando);
    document.body.classList.add("arrastando");
  });
  $("#det").addEventListener("dragend", () => { arrastando = null; document.body.classList.remove("arrastando"); document.querySelectorAll(".dia.alvo").forEach(x => x.classList.remove("alvo")); });
  $(".bloco-cal").addEventListener("dragend", () => { arrastando = null; document.body.classList.remove("arrastando"); document.querySelectorAll(".dia.alvo").forEach(x => x.classList.remove("alvo")); });
  $(".bloco-cal").addEventListener("dragover", e => {
    const c = e.target.closest("#diasB .dia"); if (!arrastando || !c || c.classList.contains("fora")) return;
    if (c.dataset.d < hojeISO()) return; // dia que já passou não recebe
    e.preventDefault(); e.dataTransfer.dropEffect = "copy";
    document.querySelectorAll(".dia.alvo").forEach(x => x !== c && x.classList.remove("alvo")); c.classList.add("alvo");
  });
  $(".bloco-cal").addEventListener("drop", e => {
    const c = e.target.closest("#diasB .dia"); if (!arrastando || !c || c.dataset.d < hojeISO()) return;
    e.preventDefault(); const chave = arrastando, alvo = c.dataset.d;
    c.classList.remove("alvo"); abrirEnvio(chave, alvo);
  });
  async function abrirEnvio(chave, dataAlvo) {
    const [data, id] = [chave.slice(0, 10), chave.slice(11)];
    try { cache[data] = cache[data] || await (await fetch(`dias/${data}.json`, {cache: "no-cache"})).json(); }
    catch (_) { return alert("Não consegui abrir esse item."); }
    const d = cache[data];
    const item = id === "carrossel" ? d.carrossel : (d.reels || []).find(r => r.id === id);
    if (!item) return;
    itensBuffer[chave] = {d, item, tipo: id === "carrossel" ? "carrossel" : "reel"};
    abrirModal(formBuffer(chave, dataAlvo));
  }
  $("#ant").onclick = () => { mes--; if (mes < 0) { mes = 11; ano--; } desenharMes(); };
  $("#prox").onclick = () => { mes++; if (mes > 11) { mes = 0; ano++; } desenharMes(); };
  $("#hoje").onclick = () => abrir(hojeISO(), true);

  function titulo(d) {
    const t = esc(d.titulo || ""), k = d.destaque && esc(d.destaque);
    return k && t.includes(k) ? t.replace(k, `<span class="k">${k}</span>`) : t;
  }
  const pill = s => `<span class="pill ${s}">${STATUS[s] || esc(s)}</span>`;
  const copiavel = (txt, rot) => `<div><div class="sec-t"><span class="eye">${rot}</span><button class="copiar" data-copiar>Copiar</button></div><div class="caixa">${esc(txt)}</div></div>`;

  // etiqueta "já usado": o Reel já está no Buffer (publicado ou agendado), foi enviado pelo painel ou foi marcado como postado
  function usoReel(d, r) {
    const ch = chaveB(d.data, r.id), p = ligacao.porChave[ch], reg = estadoBuffer[ch];
    const dm = x => { const t = new Date(x); return isNaN(t) ? "" : `${String(t.getDate()).padStart(2, "0")}/${String(t.getMonth() + 1).padStart(2, "0")}`; };
    if (p && p.status === "sent") return {cls: "pub", txt: `Postado ${dm(p.sentAt || p.dueAt)}`};
    if (p && p.status !== "error") return {cls: "ag", txt: p.status === "draft" ? "Rascunho no Buffer" : `Agendado ${dm(p.dueAt)}`};
    if (reg) return {cls: "ag", txt: "Enviado ao Buffer"};
    if (r.status === "postado") return {cls: "pub", txt: r.postado_em ? `Postado ${esc(r.postado_em)}` : "Postado"};
    return null;
  }
  const etiquetaUso = (d, r) => { const u = usoReel(d, r); return u ? `<span class="uso ${u.cls}">✓ ${u.txt}</span>` : ""; };
  function blocoReel(r, grande, d) {
    const metas = [pill(r.status||"em-revisao"), r.duracao && `<span class="pill">${String(r.duracao).replace(".",",")} s</span>`,
      r.horario && `<span class="pill hot">postar ${esc(r.horario)}</span>`, r.formato && `<span class="pill">${esc(r.formato)}</span>`,
      r.postado_em && `<span class="pill">em ${esc(r.postado_em)}</span>`].filter(Boolean).join("");
    return `<div class="card" id="r-${esc(r.id)}">
      <div class="sec-t"><span class="eye">${grande ? "Reel do dia" : "Vídeo"}</span>${d ? etiquetaUso(d, r).replace('class="uso', 'class="uso inline') : ""}</div>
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
      </div>${d ? blocoBuffer(d, r, "reel") : ""}</div>`;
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
        ${c.slides ? `<button type="button" class="btn-ig" data-ig="0"><svg viewBox="0 0 16 16"><rect x="2" y="2" width="12" height="12" rx="3.5"/><circle cx="8" cy="8" r="2.8"/></svg>Ver como no Instagram</button>
        <div class="slides" data-legenda="${esc(c.legenda || "")}">${c.slides.map((s, i) => `<img src="${esc(s)}" alt="Slide ${i+1}" loading="lazy" data-ig="${i}">`).join("")}</div>` : ""}
        ${c.nota ? `<p class="lead" style="margin-top:10px">${esc(c.nota)}</p>` : ""}
        ${c.link ? `<p style="margin:10px 0 0"><a href="${esc(c.link)}" target="_blank" rel="noopener">Ver no Instagram ↗</a></p>` : ""}
        ${c.legenda ? `<div style="margin-top:14px">${copiavel(c.legenda, "legenda do carrossel")}</div>` : ""}
        ${blocoBuffer(d, c, "carrossel")}
      </div>`;
    } else if (princ.length) {
      h += `<div class="card"><span class="eye">carrossel</span><p class="lead" style="margin-top:8px">Sem carrossel neste dia. Eles saem 2 a 3 vezes por semana.</p></div>`;
    }
    if (outros.length) h += `<div class="card"><div class="sec-t"><span class="eye">outros vídeos produzidos (${outros.length})</span><small class="dica-arr">Arraste um vídeo até um dia do calendário do Buffer para agendar</small></div><div class="outros">${
      outros.map(r => `<button class="outro" data-video="${esc(r.video||"")}"${r.video_post ? ` draggable="true" data-arrasta="${esc(d.data + ":" + r.id)}" title="Arraste até um dia do calendário do Buffer para agendar"` : ""}><span class="outro-capa"><img src="${esc(r.capa||"")}" alt="" loading="lazy" draggable="false">${etiquetaUso(d, r)}</span><span>${esc(r.titulo)}</span><span style="display:flex;align-items:center;gap:6px;color:var(--txt3);font-size:11px"><i class="st ${r.status}"></i>${STATUS[r.status]||""}${r.duracao ? " · " + Math.round(r.duracao) + " s" : ""}</span></button>`).join("")}</div></div>`;
    if (d.ideias && d.ideias.length) h += `<div class="card"><div class="sec-t"><span class="eye">ideias com potencial</span></div><ol class="id">${
      d.ideias.map(i => `<li><b>${esc(i.titulo)}</b>${i.texto ? `<br><span>${esc(i.texto)}</span>` : ""}</li>`).join("")}</ol></div>`;
    if (d.notas) h += `<div class="card"><span class="eye">notas</span><p class="lead" style="margin-top:8px">${esc(d.notas)}</p></div>`;
    return h;
  }

  // ---------- Buffer ----------
  const MODOS = {addToQueue: "Na fila do Buffer", shareNext: "No próximo horário livre", customScheduled: "Agendado", shareNow: "Publicado agora", rascunho: "Salvo como rascunho"};
  const itensBuffer = {};
  function valorPadraoHora(d, item, dataAlvo) {
    const h = (item.horario || (item.slides ? "19:00" : "12:30")).padStart(5, "0");
    let v = `${dataAlvo || d.data}T${h}`;
    if (new Date(v) < new Date(Date.now() + 15 * 60000)) {
      const t = new Date(Date.now() + 60 * 60000); t.setMinutes(Math.ceil(t.getMinutes() / 15) * 15, 0, 0);
      v = `${iso(t)}T${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    }
    return v;
  }
  function blocoBuffer(d, item, tipo) {
    const id = tipo === "reel" ? item.id : "carrossel";
    const chave = chaveB(d.data, id);
    const podeEnviar = tipo === "reel" ? !!item.video_post : !!item.slides_post;
    if (podeEnviar) itensBuffer[chave] = {d, item, tipo};
    const p = ligacao.porChave[chave], reg = estadoBuffer[chave];
    const acoes = `<div class="bf-acoes"><a href="https://publish.buffer.com" target="_blank" rel="noopener">Abrir o Buffer ↗</a>${podeEnviar ? `<button class="lnk" data-bf-abrir="${esc(chave)}">Enviar de novo</button>` : ""}${reg ? `<button class="lnk" data-bf-desmarcar="${esc(chave)}">Desmarcar</button>` : ""}</div>`;
    if (p) {
      const frase = {sent: `Publicado no Instagram em ${fmtData(p.sentAt || p.dueAt)}`, scheduled: `Agendado no Buffer para ${fmtData(p.dueAt)}`, sending: "Sendo publicado agora",
        draft: "Salvo como rascunho no Buffer", needs_approval: "No Buffer, aguardando aprovação", error: "O Buffer não conseguiu publicar"}[p.status] || "No Buffer";
      return `<div class="bf-bloco"><div class="bf-ok ${p.status}"><div><b>${frase}</b>${p.erro ? `<br>${esc(p.erro)}` : ""}</div>${acoes}</div></div>`;
    }
    if (reg) return `<div class="bf-bloco"><div class="bf-ok">
        <div><b>Enviado ao Buffer</b> em ${fmtData(reg.enviadoEm)} · ${MODOS[reg.modo] || reg.modo}${reg.modo === "customScheduled" && reg.dueAt ? " para " + fmtData(reg.dueAt) : ""}</div>${acoes}</div></div>`;
    return podeEnviar ? `<div class="bf-bloco"><button class="btn-prim" data-bf-abrir="${esc(chave)}">Enviar para o Buffer</button><span class="dica">ou arraste o item no calendário até o dia em que quer postar</span></div>` : "";
  }
  function formBuffer(chave, dataAlvo) {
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
          <label data-quando>Data e hora (Brasília)<input type="datetime-local" name="quando" value="${valorPadraoHora(d, item, dataAlvo)}"></label>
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
    const ps = avulsosDoDia(k), erro = postsBufErro[k.slice(0, 7)];
    if (!ps.length && !(erro && erro !== "carregando")) return "";
    if (!ps.length) return `<div class="card"><p class="lead">Não consegui ler os posts do Buffer: ${esc(erro)}</p></div>`;
    return `<div class="card"><div class="sec-t"><span class="eye">Outros posts do dia no Instagram (${ps.length})</span><a href="https://publish.buffer.com" target="_blank" rel="noopener">Abrir o Buffer ↗</a></div>
      <div class="outros">${ps.map(p => `<div class="outro bp-item">${p.thumb ? `<img src="${esc(p.thumb)}" alt="" loading="lazy">` : `<div class="bp-vazio"></div>`}
        <span>${selo(p, true)}</span><span class="bp-leg">${esc((p.texto || "").split("\n")[0] || "Feito direto no Instagram")}</span></div>`).join("")}</div></div>`;
  }
  // checklist de hoje: o plano pede 1 Reel por dia e o carrossel quando a pauta do dia tem um
  function desenharCheck() {
    const el = $("#checkHoje"); if (!el) return;
    const k = hojeISO(), info = indice[k], ps = postsDoDia(k), erro = postsBufErro[k.slice(0, 7)];
    const carregando = !postsBuf[k.slice(0, 7)] && (!erro || erro === "carregando");
    const valido = p => p.status !== "error";
    const doTipo = t => ps.filter(p => ligacao.porPost[p.id] === t && valido(p));
    let reels = doTipo("Reel"), carrs = doTipo("Carrossel");
    ps.filter(p => !ligacao.porPost[p.id] && valido(p)).forEach(p => ((p.thumbs || []).length > 1 ? carrs : reels).push(p));
    const princ = info && (info.reels || []).find(r => r.principal);
    const itens = [{rot: "Reel do dia", tit: princ && princ.titulo, posts: reels, chave: princ && princ.envio ? chaveB(k, princ.id) : ""}];
    if (info && info.carrossel) itens.push({rot: "Carrossel", tit: info.carrossel.titulo, posts: carrs, chave: info.carrossel.envio ? chaveB(k, "carrossel") : ""});
    const linha = it => {
      const pronto = it.posts.filter(p => p.status !== "draft" && p.status !== "needs_approval");
      const p = pronto.find(x => x.status === "sent") || pronto[0];
      const rasc = !p && it.posts[0];
      const est = p ? (p.status === "sent" ? `Publicado às ${horaPost(p)}` : `Agendado para ${horaPost(p)}`) : rasc ? "Rascunho no Buffer, sem data" : carregando ? "Conferindo o Buffer…" : "Pendente";
      const cls = p ? (p.status === "sent" ? "ok" : "ag") : rasc ? "ra" : "pend";
      return `<div class="ch-it ${cls}"${it.chave && !p ? ` draggable="true" data-arrasta="${esc(it.chave)}"` : ""}>
        <span class="ch-box">${p ? "✓" : ""}</span>
        <span class="ch-txt"><b>${it.rot}</b>${it.tit ? `<small>${esc(it.tit)}</small>` : ""}</span>
        <span class="ch-est">${est}</span>
        ${!p && !carregando && it.chave ? `<button type="button" class="ch-btn" data-ch-agendar="${esc(it.chave)}">Agendar</button>` : ""}</div>`;
    };
    const feitos = itens.filter(it => it.posts.some(p => p.status !== "draft" && p.status !== "needs_approval")).length;
    el.innerHTML = `<div class="ch-cab"><b>Hoje</b><small>${carregando ? "" : feitos === itens.length ? "Tudo no Buffer" : `${feitos} de ${itens.length} no Buffer`}</small></div>${itens.map(linha).join("")}
      ${erro && erro !== "carregando" ? `<p class="ch-erro">Não consegui ler o Buffer: ${esc(erro)}</p>` : ""}`;
  }
  $("#checkHoje").addEventListener("click", e => { const b = e.target.closest("[data-ch-agendar]"); if (b) abrirEnvio(b.dataset.chAgendar, hojeISO()); });

  // calendário de baixo: detalhe do que está no Buffer naquele dia
  function detalheBuffer(k) {
    const dt = parse(k), ps = postsDoDia(k), erro = postsBufErro[k.slice(0, 7)];
    const titulo = `${SEM_LONGO[dt.getDay()]}, ${dt.getDate()} de ${MESES[dt.getMonth()]}`;
    let h = `<div class="card"><div class="sec-t"><span class="eye">Buffer · ${titulo}</span><a href="https://publish.buffer.com" target="_blank" rel="noopener">Abrir o Buffer ↗</a></div>
      <h2>${ps.length ? (ps.length === 1 ? "1 post neste dia" : `${ps.length} posts neste dia`) : erro === "carregando" ? "Carregando o Buffer…" : "Nada agendado"}</h2>
      ${!ps.length && erro && erro !== "carregando" ? `<p class="lead">Não consegui ler os posts do Buffer: ${esc(erro)}</p>` : ""}
      ${!ps.length && !erro && k >= hojeISO() ? `<p class="lead">Para agendar, arraste um Reel ou carrossel da pauta de cima até este dia.</p>` : ""}</div>`;
    ps.forEach(p => {
      const ch = Object.keys(ligacao.porChave).find(c => ligacao.porChave[c].id === p.id);
      const tipo = ligacao.porPost[p.id] || (p.modo ? "" : "");
      const st = BST[p.status] || ["", p.status];
      const quando = p.status === "sent" ? `Publicado em ${fmtData(p.sentAt || p.dueAt)}` : p.status === "draft" ? "Rascunho, sem data" : `${st[1]} para ${fmtData(p.dueAt)}`;
      const thumbs = (p.thumbs && p.thumbs.length ? p.thumbs : p.thumb ? [p.thumb] : []);
      const titPauta = ch && (() => { const [d, id] = ch.split(":"); const info = indice[d]; if (!info) return ""; const it = id === "carrossel" ? info.carrossel : (info.reels || []).find(r => r.id === id); return it && (it.titulo || ""); })();
      h += `<div class="card bd-post">
        <div class="meta" style="margin-bottom:12px"><span class="pill ${st[0]}">${esc(st[1])}</span>${tipo ? `<span class="pill">${tipo}</span>` : `<span class="pill">Fora da pauta</span>`}<span class="pill">${esc(quando)}</span></div>
        ${titPauta ? `<h3 style="margin-bottom:10px">${esc(titPauta)}</h3>` : ""}
        ${p.erro ? `<p class="lead" style="color:var(--erro)">Erro no Buffer: ${esc(p.erro)}</p>` : ""}
        ${thumbs.length ? `<div class="slides" data-legenda="${esc(p.texto || "")}">${thumbs.map((t, i) => `<img src="${esc(t)}" alt="Mídia ${i+1}" loading="lazy" data-ig="${i}">`).join("")}</div>` : ""}
        ${p.texto ? `<div style="margin-top:14px">${copiavel(p.texto, "legenda no Buffer")}</div>` : `<p class="lead">Sem legenda.</p>`}
        ${ch ? `<button type="button" class="btn-ig" style="margin-top:12px" data-ver-pauta="${esc(ch.split(":")[0])}">Ver na pauta sugerida</button>` : ""}
      </div>`;
    });
    return h;
  }
  function pintarDetalhe() {
    const k = sel; if (!k) return;
    if (vista === "buffer") { $("#det").innerHTML = detalheBuffer(k); return; }
    const dt = parse(k);
    const h = cache[k] ? render(cache[k]) : `<div class="card vazio-det"><div class="eye">${SEM_LONGO[dt.getDay()]}, ${dt.getDate()} de ${MESES[dt.getMonth()]}</div><h2>${postsDoDia(k).length ? "Sem pauta neste dia" : "Nada programado"}</h2><p class="lead">A pauta chega todo dia por volta das 7h. Para agendar, arraste um Reel ou carrossel de outro dia até aqui.</p></div>`;
    $("#det").innerHTML = h + cartaoBuffer(k);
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
  lb.onclick = e => { if (e.target === lb || (e.target.tagName === "IMG" && !e.target.closest(".ig"))) { lb.hidden = true; lb.innerHTML = ""; } };
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") { lb.hidden = true; lb.innerHTML = ""; }
    if (!lb.hidden && lb.querySelector(".ig") && (e.key === "ArrowRight" || e.key === "ArrowLeft")) lb.querySelector(e.key === "ArrowRight" ? ".ig-prox" : ".ig-ant").click();
  });
  // Prévia do carrossel como no Instagram: arrasta pro lado (dedo ou mouse), setas, bolinhas e contador.
  function abrirIG(slides, ini, legenda) {
    const leg = (legenda || "").trim();
    lb.innerHTML = `<div class="ig" role="dialog" aria-label="Prévia do carrossel">
      <div class="ig-cab"><span class="ig-av">m</span><b>macena.tech</b><button type="button" class="ig-x" aria-label="Fechar">✕</button></div>
      <div class="ig-palco"><div class="ig-trilho">${slides.map((s, i) => `<div class="ig-sl"><img src="${esc(s)}" alt="Slide ${i+1}" draggable="false"></div>`).join("")}</div>
        <span class="ig-cont"></span>
        <button type="button" class="ig-ant" aria-label="Slide anterior">‹</button><button type="button" class="ig-prox" aria-label="Próximo slide">›</button></div>
      <div class="ig-acoes"><svg viewBox="0 0 24 24"><path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/></svg><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-3.2-6.4A8 8 0 0 1 20 12zm0 0 .8 7.5L14 18"/></svg><svg viewBox="0 0 24 24"><path d="M21 3 3 10l7 3 3 7z"/></svg><div class="ig-bol">${slides.map(() => "<i></i>").join("")}</div><svg viewBox="0 0 24 24" class="ig-salvar"><path d="M6 3h12v18l-6-5-6 5z"/></svg></div>
      ${leg ? `<div class="ig-leg"><b>macena.tech</b> ${esc(leg)}</div>` : ""}
    </div>`;
    lb.hidden = false;
    const tr = lb.querySelector(".ig-trilho"), cont = lb.querySelector(".ig-cont"), bol = [...lb.querySelectorAll(".ig-bol i")];
    const ant = lb.querySelector(".ig-ant"), prox = lb.querySelector(".ig-prox");
    let atual = 0;
    const w = () => tr.clientWidth;
    const marcar = () => {
      atual = Math.round(tr.scrollLeft / w());
      cont.textContent = `${atual + 1}/${slides.length}`;
      bol.forEach((b, i) => b.classList.toggle("on", i === atual));
      ant.hidden = atual === 0; prox.hidden = atual === slides.length - 1;
    };
    const ir = (i, suave = true) => { i = Math.max(0, Math.min(slides.length - 1, i)); tr.scrollTo({left: i * w(), behavior: suave ? "smooth" : "auto"}); };
    tr.addEventListener("scroll", () => requestAnimationFrame(marcar), {passive: true});
    ant.onclick = () => ir(atual - 1); prox.onclick = () => ir(atual + 1);
    lb.querySelector(".ig-x").onclick = () => { lb.hidden = true; lb.innerHTML = ""; };
    // arrastar com o mouse (no celular o próprio scroll com snap já faz o swipe)
    let x0 = null, s0 = 0, moveu = false;
    tr.addEventListener("pointerdown", e => { if (e.pointerType !== "mouse") return; x0 = e.clientX; s0 = tr.scrollLeft; moveu = false; tr.classList.add("arrastando"); tr.setPointerCapture(e.pointerId); });
    tr.addEventListener("pointermove", e => { if (x0 === null) return; const dx = e.clientX - x0; if (Math.abs(dx) > 4) moveu = true; tr.scrollLeft = s0 - dx; });
    const soltar = e => {
      if (x0 === null) return;
      const dx = e.clientX - x0; x0 = null; tr.classList.remove("arrastando");
      const base = Math.round(s0 / w());
      ir(Math.abs(dx) > w() * 0.15 ? base + (dx < 0 ? 1 : -1) : base);
    };
    tr.addEventListener("pointerup", soltar); tr.addEventListener("pointercancel", soltar);
    requestAnimationFrame(() => { ir(ini || 0, false); marcar(); });
  }
  $("#det").addEventListener("click", async e => {
    const cp = e.target.closest("[data-copiar]");
    if (cp) {
      const txt = cp.closest("div").parentElement.querySelector(".caixa").textContent;
      try { await navigator.clipboard.writeText(txt); cp.textContent = "Copiado!"; cp.classList.add("ok"); setTimeout(() => { cp.textContent = "Copiar"; cp.classList.remove("ok"); }, 1600); } catch (_) {}
      return;
    }
    const vp = e.target.closest("[data-ver-pauta]");
    if (vp) { vista = "pauta"; abrir(vp.dataset.verPauta, false); return; }
    const ig = e.target.closest("[data-ig]");
    if (ig) { const sl = ig.closest(".card").querySelector(".slides"); abrirIG([...sl.querySelectorAll("img")].map(i => i.getAttribute("src")), +ig.dataset.ig, sl.dataset.legenda); return; }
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
    // carrega também o mês atual e o próximo, para saber quais Reels já foram usados mesmo vendo outro mês
    { const h0 = parse(hojeISO()), h1 = new Date(h0.getFullYear(), h0.getMonth() + 1, 1);
      const mP = `${h1.getFullYear()}-${String(h1.getMonth() + 1).padStart(2, "0")}`;
      setTimeout(() => { carregarPostsBuf(`${h0.getFullYear()}-${String(h0.getMonth() + 1).padStart(2, "0")}`); carregarPostsBuf(mP); }, 800); }
    const m = (j.atualizado || "").match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d)/);
    if (m) $("#rod").textContent = `Atualizado em ${m[3]}/${m[2]}/${m[1]} às ${m[4]}`;
  });
})();
