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

  $("#semana").innerHTML = SEM.map(s => `<div>${s}</div>`).join("");

  function piorStatus(lista) {
    const ordem = ["rascunho","em-revisao","agendado","pronto","postado"];
    return lista.reduce((a, s) => ordem.indexOf(s) < ordem.indexOf(a) ? s : a, "postado");
  }

  function desenharMes() {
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
      const cls = ["dia", d.getMonth() !== mes && "fora", k === hoje && "hoje", k === sel && "sel", !info && "vazio"].filter(Boolean).join(" ");
      let marcas = "";
      if (info) {
        if (info.reels.length) {
          const st = piorStatus(info.reels.map(r => r.status));
          marcas += `<div class="mk r"><i class="m reel"></i><span>${info.reels.length > 1 ? info.reels.length + " Reels" : "Reel"}</span><i class="st ${st}" title="${STATUS[st]||st}"></i></div>`;
        }
        if (info.carrossel) marcas += `<div class="mk c"><i class="m carr"></i><span>Carrossel</span><i class="st ${info.carrossel.status}" title="${STATUS[info.carrossel.status]||""}"></i></div>`;
      }
      html += `<button class="${cls}" data-d="${k}" ${info ? "" : 'tabindex="-1"'} aria-label="${d.getDate()} de ${MESES[d.getMonth()]}${info ? ": " + esc(info.titulo) : ""}">
        <span class="n">${d.getDate()}</span>${info ? `<span class="tt">${esc(info.titulo)}</span><div class="marcas">${marcas}</div>` : ""}</button>`;
    }
    $("#dias").innerHTML = html;
  }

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

  function blocoReel(r, grande) {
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
      </div></div>`;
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
    princ.forEach(r => h += blocoReel(r, true));
    const c = d.carrossel;
    if (c) {
      const metas = [pill(c.status||"em-revisao"), c.slides && `<span class="pill">${c.slides.length} slides</span>`, c.horario && `<span class="pill hot">postar ${esc(c.horario)}</span>`, c.postado_em && `<span class="pill">em ${esc(c.postado_em)}</span>`].filter(Boolean).join("");
      h += `<div class="card"><div class="sec-t"><span class="eye">carrossel</span></div>
        <h3 style="margin-bottom:10px">${esc(c.titulo)}</h3><div class="meta" style="margin-bottom:14px">${metas}</div>
        ${c.slides ? `<div class="slides">${c.slides.map((s, i) => `<img src="${esc(s)}" alt="Slide ${i+1}" loading="lazy" data-zoom>`).join("")}</div>` : ""}
        ${c.nota ? `<p class="lead" style="margin-top:10px">${esc(c.nota)}</p>` : ""}
        ${c.link ? `<p style="margin:10px 0 0"><a href="${esc(c.link)}" target="_blank" rel="noopener">Ver no Instagram ↗</a></p>` : ""}
        ${c.legenda ? `<div style="margin-top:14px">${copiavel(c.legenda, "legenda do carrossel")}</div>` : ""}
      </div>`;
    } else if (princ.length) {
      h += `<div class="card"><span class="eye">carrossel</span><p class="lead" style="margin-top:8px">Sem carrossel neste dia. Eles saem 2 a 3 vezes por semana.</p></div>`;
    }
    if (outros.length) h += `<div class="card"><div class="sec-t"><span class="eye">outros vídeos produzidos (${outros.length})</span></div><div class="outros">${
      outros.map(r => `<button class="outro" data-video="${esc(r.video||"")}"><img src="${esc(r.capa||"")}" alt="" loading="lazy"><span>${esc(r.titulo)}</span><span style="display:flex;align-items:center;gap:6px;color:var(--nevoa);font-size:11px"><i class="st ${r.status}"></i>${STATUS[r.status]||""}${r.duracao ? " · " + Math.round(r.duracao) + " s" : ""}</span></button>`).join("")}</div></div>`;
    if (d.ideias && d.ideias.length) h += `<div class="card"><div class="sec-t"><span class="eye">ideias com potencial</span></div><ol class="id">${
      d.ideias.map(i => `<li><b>${esc(i.titulo)}</b>${i.texto ? `<br><span>${esc(i.texto)}</span>` : ""}</li>`).join("")}</ol></div>`;
    if (d.notas) h += `<div class="card"><span class="eye">notas</span><p class="lead" style="margin-top:8px">${esc(d.notas)}</p></div>`;
    return h;
  }

  async function abrir(k, rolar) {
    sel = k;
    const dt = parse(k);
    if (dt.getMonth() !== mes || dt.getFullYear() !== ano) { ano = dt.getFullYear(); mes = dt.getMonth(); }
    desenharMes();
    if (location.hash !== "#" + k) history.replaceState(null, "", "#" + k);
    const det = $("#det");
    if (!indice[k]) {
      det.innerHTML = `<div class="card vazio-det"><div class="eye">${SEM_LONGO[dt.getDay()]}, ${dt.getDate()} de ${MESES[dt.getMonth()]}</div><h2>Nada programado</h2><p class="lead">A pauta chega todo dia por volta das 7h. Os dias com conteúdo mostram as etiquetas de Reel e Carrossel.</p></div>`;
    } else {
      det.innerHTML = `<div class="card"><span class="eye">carregando…</span></div>`;
      try {
        cache[k] = cache[k] || await (await fetch(`dias/${k}.json`, {cache: "no-cache"})).json();
        if (sel === k) det.innerHTML = render(cache[k]);
      } catch (e) { det.innerHTML = `<div class="card"><p class="lead">Não consegui abrir este dia.</p></div>`; }
    }
    if (rolar && window.innerWidth <= 980) det.scrollIntoView({behavior: "smooth", block: "start"});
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
    const o = e.target.closest(".outro");
    if (o && o.dataset.video) { lb.innerHTML = `<video src="${o.dataset.video}" controls autoplay playsinline></video>`; lb.hidden = false; }
  });

  fetch("dias/index.json", {cache: "no-cache"}).then(r => r.json()).then(j => {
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
