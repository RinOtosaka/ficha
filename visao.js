import { buildEffect } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm";
// Visão pela ficha: grava o alcance nos campos do Smoke & Spectre e desenha as áreas de luz.
export const SHEET = "com.exemplo.ficha/sheet";
export const AMBIENTE = "com.exemplo.ficha/ambiente"; // metadado da cena: "claro" ou "escuro"
const SMOKE = "com.battle-system.smoke/";
const ANEL = "com.exemplo.ficha/anel";
const TOCHA = "com.exemplo.ficha/tocha"; // objeto de luz preso ao token, visto por todos

// [nome, luz plena, penumbra ALÉM da plena, ângulo do cone], em metros (PHB 2014) e graus (sem ângulo = 360)
export const LUZES = {
  nenhuma: ["Nenhuma", 0, 0],
  vela: ["Vela", 1.5, 1.5],
  lampiao: ["Lampião", 4.5, 9],
  tocha: ["Tocha", 6, 6],
  magia: ["Magia Luz", 6, 6],
  lanterna: ["Lanterna coberta", 9, 9],
};
const ICONE = 0.4; // tamanho padrão do ícone da luz, em quadrados
const FOLGA = 0.2; // quadrados a mais: o Smoke para um pouco antes do alcance gravado
export const MINHAS = "com.exemplo.ficha/luzes"; // tipos criados na mesa (metadado da sala)
export const tiposDeLuz = async (OBR) => ({ ...LUZES, ...(await OBR.room.getMetadata())[MINHAS] });
const DIA = 90; // alcance com ambiente claro

// Sombra única para todas as luzes: em cada ponto vale a luz mais forte, para a borda escura
// de um token não apagar a claridade de outro. Sai preto pré-multiplicado (só a opacidade).
function sombra(circulos) {
  const x = Math.min(...circulos.map((c) => c.x - c.raio)), y = Math.min(...circulos.map((c) => c.y - c.raio));
  const width = Math.max(...circulos.map((c) => c.x + c.raio)) - x, height = Math.max(...circulos.map((c) => c.y + c.raio)) - y;
  const n = (v) => v.toFixed(3);
  const sksl = `
float escuro(vec2 p, vec2 centro, float raio, float plena) {
  float r = distance(p, centro) / raio;
  if (r > 1.0) return 2.0;
  float perto = min(r / max(plena, 0.001), 1.0);
  float leve = plena > 0.0 ? 0.2 : 0.0;
  return r < plena ? leve * perto * perto : mix(leve, 0.85, pow((r - plena) / max(1.0 - plena, 0.001), 1.4));
}
half4 main(float2 coord) {
  float a = 2.0;
${circulos.map((c) => `  a = min(a, escuro(coord, vec2(${n(c.x - x)}, ${n(c.y - y)}), ${n(c.raio)}, ${n(c.plena)}));`).join("\n")}
  if (a > 1.0) a = 0.0;
  return half4(0.0, 0.0, 0.0, a);
}
`;
  return { x, y, width, height, sksl };
}

export function alcance(v, escuro, luzes = LUZES) {
  if (!escuro) return DIA;
  const [, plena, penumbra, angulo = 360] = luzes[v.luz] ?? LUZES.nenhuma;
  // o cone vem só da tocha: se o token também enxergasse esse alcance, veria em círculo
  return Math.max(Number(v.escuro) || 0, angulo < 360 ? 0 : plena + penumbra); // 0 = sem visão
}

// Metade do tamanho do token em quadrados: o alcance conta a partir da borda, não do centro
const meio = (i) => (i.image && i.grid ? (i.image.width / i.grid.dpi) * Math.abs(i.scale.x) : 1) / 2;

export function iniciarVisao(OBR, isGM, _buildShape, buildImage) {
  let fila = Promise.resolve();

  async function aplicar() {
    if (!(await OBR.scene.isReady())) return;
    const items = await OBR.scene.items.getItems((i) => i.metadata[SHEET]?.vision);
    const escuro = (await OBR.scene.getMetadata())[AMBIENTE] === "escuro";
    const escala = (await OBR.scene.grid.getScale()).parsed.multiplier; // 1 quadrado = 1,5 m
    const dpi = await OBR.scene.grid.getDpi();

    const luzes = await tiposDeLuz(OBR);

    // Só o mestre altera o token, para não haver dois navegadores gravando juntos
    if (isGM) {
      const novos = new Map();
      for (const i of items) {
        const v = i.metadata[SHEET].vision;
        if (!v.on) continue;
        const metros = alcance(v, escuro, luzes);
        const ve = i.visible && metros > 0; // token oculto, ou no escuro sem alcance: sem visão
        const range = ve ? Math.round((metros / 1.5 + meio(i) + FOLGA) * escala * 100) / 100 : 0;
        if (i.metadata[SMOKE + "hasVision"] !== ve || Number(i.metadata[SMOKE + "visionRange"]) !== range) novos.set(i.id, { ve, range });
      }
      if (novos.size) await OBR.scene.items.updateItems([...novos.keys()], (ds) => {
        for (const d of ds) {
          d.metadata[SMOKE + "hasVision"] = novos.get(d.id).ve;
          d.metadata[SMOKE + "visionRange"] = novos.get(d.id).range;
        }
      });
    }

    if (isGM) await tochas(items, escuro, escala, luzes);

    // Sombra local. A luz carregada todos veem; a visão no escuro, só o dono do token e o mestre
    const circulos = [];
    for (const i of items) {
      const { vision: v, owner } = i.metadata[SHEET];
      if (!escuro || !v.on || (!isGM && !i.visible)) continue;
      const [, plena, penumbra, angulo = 360] = luzes[v.luz] ?? LUZES.nenhuma;
      const luz = angulo < 360 ? 0 : plena + penumbra; // cones não entram no degradê
      const noEscuro = isGM || owner === OBR.player.id ? Number(v.escuro) || 0 : 0;
      const metros = Math.max(luz, noEscuro);
      if (!metros) continue;
      const q = metros / 1.5 + meio(i);
      circulos.push({ x: i.position.x, y: i.position.y, raio: q * dpi, plena: luz && plena ? (plena / 1.5 + meio(i)) / q : 0 });
    }
    const area = circulos.length ? sombra(circulos) : null;
    const marca = area && `sombra|${area.x}|${area.y}|${area.sksl}`;
    const atuais = await OBR.scene.local.getItems((l) => l.metadata[ANEL]);
    const sobra = atuais.filter((a) => a.metadata[ANEL] !== marca).map((a) => a.id);
    if (sobra.length) await OBR.scene.local.deleteItems(sobra);
    if (area && sobra.length === atuais.length) await OBR.scene.local.addItems([
      buildEffect().effectType("STANDALONE").width(area.width).height(area.height).sksl(area.sksl)
        .position({ x: area.x, y: area.y }).layer("DRAWING").locked(true).disableHit(true)
        .metadata({ [ANEL]: marca }).build()]);

    // o token pode ter se movido enquanto as luzes eram geradas
    if (isGM) await alinhar(OBR.scene.items, TOCHA);
  }

  // Leva ícones que ficaram para trás de volta ao centro do token
  async function alinhar(api, chave) {
    const presos = await api.getItems((i) => i.metadata[chave]);
    if (!presos.length) return;
    const ids = new Set(presos.map((p) => p.attachedTo));
    const pos = new Map((await OBR.scene.items.getItems((i) => ids.has(i.id))).map((i) => [i.id, i.position]));
    const fora = presos.filter((p) => {
      const alvo = pos.get(p.attachedTo);
      return alvo && Math.hypot(alvo.x - p.position.x, alvo.y - p.position.y) > 0.5;
    });
    if (fora.length) await api.updateItems(fora.map((p) => p.id), (ds) => {
      for (const d of ds) d.position = { ...pos.get(d.attachedTo) };
    });
  }

  // Cria, ajusta ou apaga a tocha de cada token
  async function tochas(items, escuro, escala, luzes) {
    const quero = new Map();
    for (const i of items) {
      const v = i.metadata[SHEET].vision;
      const [, plena, penumbra, angulo = 360] = luzes[v.luz] ?? LUZES.nenhuma;
      if (escuro && v.on && i.visible && plena + penumbra) quero.set(i.id, { token: i, angulo, range: Math.round(((plena + penumbra) / 1.5 + meio(i) + FOLGA) * escala * 100) / 100 });
    }
    // O item fica no centro do token (é de lá que sai a luz); só o desenho vai para o canto,
    // deslocado por dx/dy (em quadrados; positivo = direita / baixo)
    const padrao = { url: new URL("tocha.svg", import.meta.url).href.split("?")[0], mime: "image/svg+xml", width: 100, height: 100 };
    for (const q of quero.values()) {
      q.img = q.token.metadata[SHEET].vision.img ?? padrao;
      const { dx = 0, dy = 0, tam = ICONE } = q.token.metadata[SHEET].vision;
      const dpi = Math.max(q.img.width, q.img.height) / tam;
      const desvio = (meio(q.token) - ICONE / 2) * dpi;
      // o cone gira junto com o token; a posição do ícone é compensada pelo ajuste de direção
      const cone = q.angulo < 360;
      const dir = cone ? q.token.metadata[SHEET].vision.dir ?? 0 : 0;
      q.rot = cone ? ((q.token.rotation ?? 0) + dir) % 360 : 0;
      const x = desvio + dx * dpi, y = desvio + dy * dpi;
      const c = Math.cos((dir * Math.PI) / 180), s = Math.sin((dir * Math.PI) / 180);
      q.grid = { dpi, offset: { x: q.img.width / 2 - (x * c + y * s), y: q.img.height / 2 - (y * c - x * s) } };
      q.marca = `fundo|${q.angulo}|${dir}|${q.img.url}|${dpi}|${q.grid.offset.x}|${q.grid.offset.y}`;
    }
    const atuais = await OBR.scene.items.getItems((i) => i.metadata[TOCHA]);
    const apagar = [], mudar = new Map(), tem = new Set();
    for (const t of atuais) {
      const q = quero.get(t.attachedTo);
      // imagem ou tamanho do token mudou: apaga e cria de novo
      if (!q || tem.has(t.attachedTo) || t.metadata[TOCHA] !== q.marca) { apagar.push(t.id); continue; }
      tem.add(t.attachedTo);
      if (Number(t.metadata[SMOKE + "visionRange"]) !== q.range || Math.abs((t.rotation ?? 0) - q.rot) > 0.5) mudar.set(t.id, q);
    }
    if (apagar.length) await OBR.scene.items.deleteItems(apagar);
    if (mudar.size) await OBR.scene.items.updateItems([...mudar.keys()], (ds) => {
      for (const d of ds) {
        d.metadata[SMOKE + "visionRange"] = mudar.get(d.id).range;
        d.rotation = mudar.get(d.id).rot;
      }
    });
    const criar = [...quero].filter(([id]) => !tem.has(id)).map(([id, { token, range, img, grid, marca, angulo, rot }]) =>
      buildImage({ url: img.url, mime: img.mime, width: img.width, height: img.height }, grid)
        .name("Luz da ficha").position(token.position).rotation(rot).attachedTo(id)
        .disableAttachmentBehavior(angulo < 360 ? ["SCALE"] : ["SCALE", "ROTATION"])
        .layer("ATTACHMENT").locked(true).disableHit(true).visible(token.visible)
        // no fundo da camada, para não cobrir as barras do Owl Trackers
        .zIndex(1).disableAutoZIndex(true)
        .metadata({
          [TOCHA]: marca, [SMOKE + "hasVision"]: true, [SMOKE + "isTorch"]: true, [SMOKE + "visionRange"]: range,
          [SMOKE + "visionSourceRange"]: "0", [SMOKE + "visionFallOff"]: "0", [SMOKE + "visionInAngle"]: String(angulo),
          [SMOKE + "visionOutAngle"]: String(angulo), [SMOKE + "visionDark"]: "0",
        })
        .build());
    if (criar.length) await OBR.scene.items.addItems(criar);
  }

  const agendar = () => (fila = fila.then(aplicar).catch(console.error));
  OBR.scene.items.onChange(agendar);
  OBR.scene.onMetadataChange(agendar);
  OBR.scene.grid.onChange(agendar);
  OBR.room.onMetadataChange(agendar);
  OBR.scene.onReadyChange(agendar);
  agendar();
}
