"use client";

import { Play } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

// Vídeo de demonstração da landing. A página só carrega a capa (imagem
// otimizada e lazy); o MP4 só é pedido quando a pessoa clica em reproduzir,
// para não pesar no carregamento.
const VIDEO_SRC = "/videos/lugh-demo.mp4";
const POSTER_SRC = "/illustrations/sala-video-capa.jpg";

export function DemoVideo() {
  const [playing, setPlaying] = useState(false);

  return (
    <div className="edge bg-ink relative aspect-video w-full overflow-hidden rounded-[18px] shadow-[7px_7px_0_var(--border)]">
      {/* A capa continua embaixo do player: cobre o instante entre o clique e
          o primeiro quadro do vídeo. */}
      <Image
        src={POSTER_SRC}
        alt="Sala de entrevista do Lugh: vídeo das duas pessoas à esquerda e, à direita, o editor com uma solução em Python"
        fill
        sizes="(min-width: 1240px) 1144px, 92vw"
        className="object-cover"
      />

      {playing ? (
        <video
          src={VIDEO_SRC}
          controls
          autoPlay
          playsInline
          className="absolute inset-0 size-full"
        >
          Seu navegador não reproduz este vídeo.
        </video>
      ) : (
        <button
          type="button"
          onClick={() => setPlaying(true)}
          aria-label="Reproduzir a demonstração da sala (30 segundos, com som)"
          className="group/play absolute inset-0 flex cursor-pointer items-center justify-center bg-black/20 transition-colors duration-200 hover:bg-black/10 focus-visible:outline-none"
        >
          <span className="edge bg-primary text-ink flex size-[clamp(64px,8vw,88px)] items-center justify-center rounded-full shadow-[4px_4px_0_var(--border)] transition-transform duration-200 group-hover/play:scale-105 group-focus-visible/play:ring-4 group-focus-visible/play:ring-white">
            <Play aria-hidden="true" className="ml-1 size-[42%]" fill="currentColor" strokeWidth={0} />
          </span>
        </button>
      )}
    </div>
  );
}
