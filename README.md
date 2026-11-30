# Calendário de postagens do @macena.tech

Site estático (sem build) publicado na Vercel. Cada push na branch `main` vira site novo.

- `index.html`, `estilo.css`, `app.js`: a página (identidade Ultravioleta).
- `dias/AAAA-MM-DD.json`: tudo de um dia (tendências, ideias, reels, carrossel).
- `dias/index.json`: resumo usado para desenhar o mês (gerado pelo script).
- `midia/AAAA-MM-DD/`: vídeos 720p e slides em JPG, versões leves para a web.
- `ferramentas/adicionar_dia.py pauta.json`: comprime a mídia, grava o dia e refaz o índice.
- `ferramentas/exemplo-pauta.json`: modelo do JSON que a rotina diária preenche.

Status possíveis: rascunho, em-revisao, pronto (aprovado), agendado, postado.

## Envio para o Buffer
`api/buffer.js` (função da Vercel) recebe o formulário do painel e cria o post no Buffer pela API GraphQL.
A chave do Buffer e a senha do painel ficam no banco (hash `macena:config`; senha guardada como hash scrypt), salvas pela tela Configurações do painel.
As variáveis `BUFFER_API_KEY` e `PAINEL_SENHA` na Vercel são só reserva, usadas enquanto o banco não tiver o valor.
Variáveis na Vercel: `BUFFER_API_KEY`, `PAINEL_SENHA` e o armazenamento Upstash Redis (`KV_REST_API_URL`/`KV_REST_API_TOKEN`),
que guarda o que já foi enviado. Só o Reel principal (com `video_post`) e o carrossel (com `slides_post`) têm o botão.
