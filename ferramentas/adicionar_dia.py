#!/usr/bin/env python3
"""Adiciona (ou atualiza) um dia no calendário do @macena.tech.

Uso:  python3 ferramentas/adicionar_dia.py pauta.json [pauta2.json ...]
      python3 ferramentas/adicionar_dia.py --indice      (só refaz dias/index.json)

O arquivo de pauta é o JSON do dia (formato em ferramentas/exemplo-pauta.json).
Campos terminados em "_fonte" apontam para arquivos em /mnt/project-files: o script
gera versões leves para a web em midia/<data>/ e troca o campo pelo caminho final.
  reels[].video_fonte   -> reels[].video  (MP4 720p, ~3-6 MB)
  reels[].video_fonte   -> também reels[].video_post (1080p, qualidade de postagem) em todo Reel
  reels[].capa_fonte    -> reels[].capa   (JPG). Sem capa, tira um quadro do vídeo.
  carrossel.slides_fonte (pasta com slide-N.png) -> carrossel.slides [JPG leve] e carrossel.slides_post [JPG alta]
Dados de status: rascunho | em-revisao | pronto | agendado | postado
"""
import json, os, re, subprocess, sys, glob

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIAS = os.path.join(RAIZ, "dias")
MIDIA = os.path.join(RAIZ, "midia")


def sh(*args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)


def slug(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s[:40] or "item"


def video_web(src, dst):
    sh("ffmpeg", "-y", "-i", src, "-vf", "scale=720:-2", "-c:v", "libx264", "-preset", "veryfast",
       "-crf", "28", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", dst)


def video_post(src, dst):
    # versão para postar (Buffer/Instagram): 1080 de largura, boa qualidade
    sh("ffmpeg", "-y", "-i", src, "-vf", "scale=1080:-2", "-c:v", "libx264", "-preset", "medium",
       "-crf", "21", "-maxrate", "5M", "-bufsize", "10M", "-pix_fmt", "yuv420p", "-r", "30", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", dst)


def imagem_web(src, dst, largura):
    sh("ffmpeg", "-y", "-i", src, "-vf", f"scale={largura}:-2", "-q:v", "4", dst)


def quadro(src, dst, seg=1.5):
    sh("ffmpeg", "-y", "-ss", str(seg), "-i", src, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", dst)


def processar(p):
    data = p["data"]
    # todo Reel precisa de legenda completa (descrição + hashtags), porque pode ser arrastado pro Buffer a qualquer momento
    sem = [r.get("id") or r.get("titulo") for r in p.get("reels", []) if not (r.get("legenda") or "").strip()]
    if sem:
        sys.exit(f"Reel sem legenda em {data}: {', '.join(map(str, sem))}. Escreva a legenda (com hashtags) antes de adicionar.")
    pasta = os.path.join(MIDIA, data)
    os.makedirs(pasta, exist_ok=True)
    rel = lambda f: os.path.relpath(f, RAIZ)
    for i, r in enumerate(p.get("reels", [])):
        nome = r.get("id") or slug(r.get("titulo", f"reel-{i+1}"))
        r["id"] = nome
        if r.get("video_fonte"):
            fonte = r.pop("video_fonte")
            dst = os.path.join(pasta, nome + ".mp4")
            video_web(fonte, dst)
            r["video"] = rel(dst)
            if True:  # todo Reel ganha versão de postagem, para poder ir ao Buffer arrastando
                dpost = os.path.join(pasta, nome + "-post.mp4")
                video_post(fonte, dpost)
                r["video_post"] = rel(dpost)
        if r.get("capa_fonte"):
            dst = os.path.join(pasta, nome + "-capa.jpg")
            imagem_web(r.pop("capa_fonte"), dst, 540)
            r["capa"] = rel(dst)
        elif r.get("video") and not r.get("capa"):
            dst = os.path.join(pasta, nome + "-capa.jpg")
            quadro(os.path.join(RAIZ, r["video"]), dst, r.get("capa_segundo", 1.5))
            r["capa"] = rel(dst)
    c = p.get("carrossel")
    if c and c.get("slides_fonte"):
        src = c.pop("slides_fonte")
        arqs = sorted(glob.glob(os.path.join(src, "slide-*.png")),
                      key=lambda f: int(re.findall(r"(\d+)", os.path.basename(f))[0]))
        c["slides"], c["slides_post"] = [], []
        for n, f in enumerate(arqs, 1):
            dst = os.path.join(pasta, f"slide-{n}.jpg")
            imagem_web(f, dst, 540)
            c["slides"].append(rel(dst))
            dpost = os.path.join(pasta, f"slide-{n}-post.jpg")
            sh("ffmpeg", "-y", "-i", f, "-q:v", "2", dpost)
            c["slides_post"].append(rel(dpost))
    with open(os.path.join(DIAS, data + ".json"), "w", encoding="utf-8") as fh:
        json.dump(p, fh, ensure_ascii=False, indent=1)
    print("ok", data)


def indice():
    itens = []
    for f in sorted(glob.glob(os.path.join(DIAS, "????-??-??.json"))):
        d = json.load(open(f, encoding="utf-8"))
        reels = d.get("reels", [])
        c = d.get("carrossel")
        itens.append({
            "data": d["data"],
            "titulo": d.get("titulo", ""),
            # leg = começo da legenda, usado pelo painel para reconhecer o post no Buffer; envio = tem mídia de postagem
            "reels": [{"id": r.get("id", ""), "titulo": r.get("titulo", ""), "status": r.get("status", "em-revisao"), "principal": r.get("principal", False),
                       "horario": r.get("horario", ""), "leg": (r.get("legenda") or "")[:160], "envio": bool(r.get("video_post"))} for r in reels],
            "carrossel": ({"titulo": c.get("titulo", ""), "status": c.get("status", "em-revisao"), "horario": c.get("horario", ""),
                           "leg": (c.get("legenda") or "")[:160], "envio": bool(c.get("slides_post"))} if c else None),
            "tendencias": len(d.get("tendencias", [])),
        })
    with open(os.path.join(DIAS, "index.json"), "w", encoding="utf-8") as fh:
        json.dump({"atualizado": __import__("datetime").datetime.now(__import__("zoneinfo").ZoneInfo("America/Sao_Paulo")).isoformat(timespec="minutes"), "dias": itens}, fh, ensure_ascii=False, indent=1)
    print("indice:", len(itens), "dias")


if __name__ == "__main__":
    args = sys.argv[1:]
    for a in args:
        if a != "--indice":
            processar(json.load(open(a, encoding="utf-8")))
    indice()
