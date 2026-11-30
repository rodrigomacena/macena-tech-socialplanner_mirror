# Calendário de postagens do @macena.tech

Site estático (sem build) publicado na Vercel. Cada push na branch `main` vira site novo.

- `index.html`, `estilo.css`, `app.js`: a página (identidade Ultravioleta).
- `dias/AAAA-MM-DD.json`: tudo de um dia (tendências, ideias, reels, carrossel).
- `dias/index.json`: resumo usado para desenhar o mês (gerado pelo script).
- `midia/AAAA-MM-DD/`: vídeos 720p e slides em JPG, versões leves para a web.
- `ferramentas/adicionar_dia.py pauta.json`: comprime a mídia, grava o dia e refaz o índice.
- `ferramentas/exemplo-pauta.json`: modelo do JSON que a rotina diária preenche.

Status possíveis: rascunho, em-revisao, pronto (aprovado), agendado, postado.
