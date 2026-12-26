// ===== SEUS SONS =====
// Coloque o arquivo na pasta "sons" e escreva o nome entre as aspas.
// Exemplo: cortante: "espada.mp3",
// Se o arquivo falhar, nenhum som toca e um aviso mostra o erro.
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

// tipo: [nome mostrado na ficha]
export const SONS = {
  cortante: ["Cortante"],
  perfurante: ["Perfurante"],
  concussao: ["Concussão"],
  fogo: ["Fogo"],
  frio: ["Frio"],
  eletrico: ["Elétrico"],
  trovejante: ["Trovejante"],
  acido: ["Ácido"],
  veneno: ["Venenoso"],
  necrotico: ["Necrótico"],
  radiante: ["Radiante"],
  psiquico: ["Psíquico"],
  energetico: ["Energético"],
  cura: ["Cura"],
};

export function volume() {
  try { return Number(localStorage.getItem("ficha-volume") ?? 60) / 100; } catch { return 0.6; }
}

let ctx;
export async function tocar(tipo) {
  const v = volume();
  if (!ARQUIVOS[tipo] || !v) return;
  ctx ??= new AudioContext();
  await ctx.resume();
  const endereco = new URL(`sons/${ARQUIVOS[tipo]}`, import.meta.url);
  const resposta = await fetch(endereco, { cache: "no-cache" });
  if (!resposta.ok) throw new Error(`${ARQUIVOS[tipo]}: erro ${resposta.status} (arquivo não encontrado?)`);
  const fonte = ctx.createBufferSource();
  try {
    fonte.buffer = await ctx.decodeAudioData(await resposta.arrayBuffer());
  } catch {
    throw new Error(`${ARQUIVOS[tipo]}: o navegador não conseguiu ler o áudio`);
  }
  const amp = ctx.createGain();
  amp.gain.value = v;
  fonte.connect(amp).connect(ctx.destination);
  fonte.start();
}
