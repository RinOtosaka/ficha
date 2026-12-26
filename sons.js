// ===== SEUS SONS =====
// Coloque o arquivo na pasta "sons" e escreva o nome entre as aspas.
// Exemplo: cortante: "espada.mp3",
// Se o arquivo não existir (ou o nome for ""), toca o som gerado pelo código.
const ARQUIVOS = {
  cortante: "cortante.mp3",
  perfurante: "perfurante.mp3",
  concussao: "concussao.mp3",
  fogo: "fogo.mp3",
  frio: "frio.mp3",
  eletrico: "eletrico.mp3",
  trovejante: "trovejante.mp3",
  acido: "acido.mp3",
  veneno: "veneno.mp3",
  necrotico: "necrotico.mp3",
  radiante: "radiante.mp3",
  psiquico: "psiquico.mp3",
  energetico: "energetico.mp3",
  cura: "cura.mp3",
};
// =====================

// camada: [onda, freq. inicial, freq. final, duração, volume, atraso]
const N = "noise";
export const SONS = {
  cortante:   ["Cortante",   [[N, 7000, 1200, .22, .9], ["triangle", 2400, 1800, .25, .15, .08]]],
  perfurante: ["Perfurante", [[N, 2500, 6000, .12, .7], ["sine", 220, 60, .12, .8, .1]]],
  concussao:  ["Concussão",  [["sine", 150, 40, .3, 1], [N, 500, 100, .2, .8]]],
  fogo:       ["Fogo",       [[N, 300, 1800, .5, .9], [N, 1200, 200, .7, .7, .25], ["sawtooth", 90, 45, .6, .2]]],
  frio:       ["Frio",       [["sine", 1800, 2400, .5, .25], ["sine", 2700, 3300, .4, .2, .08], [N, 8000, 5000, .6, .4]]],
  eletrico:   ["Elétrico",   [["sawtooth", 1500, 90, .12, .4], [N, 6000, 2000, .08, 1, .07], ["square", 900, 60, .25, .3, .14], [N, 4000, 500, .25, .8, .2]]],
  trovejante: ["Trovejante", [[N, 900, 60, 1.1, 1], ["sine", 80, 30, 1, .9]]],
  acido:      ["Ácido",      [[N, 3000, 5000, .7, .5], ["sine", 300, 700, .1, .3, .1], ["sine", 250, 600, .1, .3, .28], ["sine", 350, 800, .1, .3, .45]]],
  veneno:     ["Venenoso",   [["sine", 200, 420, .15, .5], ["sine", 170, 380, .15, .5, .18], [N, 6000, 3500, .5, .4, .2]]],
  necrotico:  ["Necrótico",  [["sawtooth", 160, 45, .9, .3], ["sawtooth", 167, 48, .9, .3], [N, 700, 150, .8, .4]]],
  radiante:   ["Radiante",   [["sine", 523, 523, .9, .25], ["sine", 659, 659, .8, .22, .08], ["sine", 784, 784, .7, .2, .16], ["sine", 1047, 1047, .6, .18, .24]]],
  psiquico:   ["Psíquico",   [["sine", 400, 1100, .7, .35], ["sine", 415, 1050, .7, .35], ["sine", 1200, 300, .5, .2, .2]]],
  energetico: ["Energético", [["square", 200, 1400, .2, .25], ["sine", 1400, 100, .35, .6, .18]]],
  cura:       ["Cura",       [["triangle", 440, 440, .25, .4], ["triangle", 554, 554, .25, .4, .14], ["triangle", 659, 659, .25, .4, .28], ["triangle", 880, 880, .5, .4, .42]]],
};

export function volume() {
  try { return Number(localStorage.getItem("ficha-volume") ?? 60) / 100; } catch { return 0.6; }
}

let ctx;
export async function tocar(tipo, crit) {
  const v = volume();
  if (!SONS[tipo] || !v) return;
  ctx ??= new AudioContext();
  await ctx.resume();
  let camadas = SONS[tipo][1];
  if (ARQUIVOS[tipo]) {
    try {
      const endereco = new URL(`sons/${ARQUIVOS[tipo]}`, import.meta.url);
      const resposta = await fetch(endereco, { cache: "no-cache" });
      if (!resposta.ok) throw new Error(`erro ${resposta.status} em ${endereco}`);
      const fonte = ctx.createBufferSource();
      fonte.buffer = await ctx.decodeAudioData(await resposta.arrayBuffer());
      const amp = ctx.createGain();
      amp.gain.value = v;
      fonte.connect(amp).connect(ctx.destination);
      fonte.start();
      camadas = []; // o arquivo tocou: não gera o som do código
    } catch (erro) {
      console.error(`Não foi possível tocar ${ARQUIVOS[tipo]}`, erro);
    }
  }
  for (const [onda, f0, f1, dur, ganho, atraso = 0] of camadas) {
    const t = ctx.currentTime + 0.02 + atraso;
    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.001, t);
    amp.gain.exponentialRampToValueAtTime(ganho * v * 0.6, t + 0.015);
    amp.gain.exponentialRampToValueAtTime(0.001, t + dur);
    let fonte, freq, saida;
    if (onda === N) {
      fonte = ctx.createBufferSource();
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      fonte.buffer = buf;
      saida = ctx.createBiquadFilter();
      saida.type = "bandpass";
      freq = saida.frequency;
      fonte.connect(saida);
    } else {
      fonte = saida = ctx.createOscillator();
      fonte.type = onda;
      freq = fonte.frequency;
    }
    freq.setValueAtTime(f0, t);
    freq.exponentialRampToValueAtTime(f1, t + dur);
    saida.connect(amp).connect(ctx.destination);
    fonte.start(t);
    fonte.stop(t + dur);
  }
}
