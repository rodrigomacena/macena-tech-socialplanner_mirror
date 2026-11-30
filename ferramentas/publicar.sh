#!/usr/bin/env bash
# Publica o calendário: copia /mnt/project-files/calendario/ para o repositório rodrigomacena/macena-tech-socialplanner_mirror
# e faz push na main. Lá, a GitHub Action .github/workflows/espelho.yml copia tudo para o repositório oficial
# da empresa (rodrigomacena-prismalogic/macena.tech-socialplanner), que a Vercel publica.
# O repositório espelho precisa estar nas fontes da sessão (add_repo rodrigomacena/macena-tech-socialplanner_mirror, push).
# Uso: bash ferramentas/publicar.sh "mensagem do commit"
set -euo pipefail
REPO="${CAL_REPO:-rodrigomacena/macena-tech-socialplanner_mirror}"
SRC="/mnt/project-files/calendario/"
MSG="${1:-Atualiza calendário}"
G() { git -c safe.directory="*" "$@"; }
DIR="$(mktemp -d)/repo"
G clone -q "https://github.com/${REPO}.git" "$DIR"
cd "$DIR"
G checkout -q -B main
# troca o conteúdo da cópia (menos .git) pela versão atual do calendário
find . -mindepth 1 -maxdepth 1 ! -name .git -exec rm -r -- {} +
cp -a "$SRC". .
G add -A
if G diff --cached --quiet; then echo "nada novo para publicar"; exit 0; fi
G -c user.name="Claude" -c user.email="noreply@anthropic.com" commit -q -m "$MSG"
ok=0
for i in 1 2 3 4; do
  if G push -q origin HEAD:main; then ok=1; break; fi
  sleep $((2**i))
done
[ "$ok" = 1 ] || { echo "falha no push para $REPO"; exit 1; }
echo "publicado: $(G rev-parse --short HEAD)"
