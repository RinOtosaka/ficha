// Visão pela ficha: grava o alcance nos campos do Smoke & Spectre e desenha os limites de luz.
export const SHEET = "com.exemplo.ficha/sheet";
export const AMBIENTE = "com.exemplo.ficha/ambiente"; // metadado da cena: "claro" ou "escuro"
const SMOKE = "com.battle-system.smoke/";
const ANEL = "com.exemplo.ficha/anel";
const TOCHA = "com.exemplo.ficha/tocha"; // objeto de luz preso ao token, visto por todos

// [nome, luz plena, penumbra ALÉM da plena], em metros (PHB 2014)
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
const DIA = 90, SEM_NADA = 0.75; // alcance com ambiente claro / no escuro sem luz nem visão

export function alcance(v, escuro, luzes = LUZES) {
  if (!escuro) return DIA;
  const [, plena, penumbra] = luzes[v.luz] ?? LUZES.nenhuma;
  return Math.max(Number(v.escuro) || 0, plena + penumbra) || SEM_NADA;
}

// Metade do tamanho do token em quadrados: o alcance conta a partir da borda, não do centro
const meio = (i) => (i.image && i.grid ? (i.image.width / i.grid.dpi) * Math.abs(i.scale.x) : 1) / 2;

export function iniciarVisao(OBR, isGM, buildShape, buildImage) {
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
        const range = Math.round((alcance(v, escuro, luzes) / 1.5 + meio(i) + FOLGA) * escala * 100) / 100;
        if (i.metadata[SMOKE + "hasVision"] !== true || Number(i.metadata[SMOKE + "visionRange"]) !== range) novos.set(i.id, range);
      }
      if (novos.size) await OBR.scene.items.updateItems([...novos.keys()], (ds) => {
        for (const d of ds) {
          d.metadata[SMOKE + "hasVision"] = true;
          d.metadata[SMOKE + "visionRange"] = novos.get(d.id);
        }
      });
    }

    if (isGM) await tochas(items, escuro, escala, luzes);

    // Anéis locais: amarelo = fim da luz plena, azul = fim da penumbra
    const quero = new Map();
    for (const i of items) {
      const v = i.metadata[SHEET].vision;
      const [, plena, penumbra] = luzes[v.luz] ?? LUZES.nenhuma;
      if (!escuro || !v.on || !(plena + penumbra)) continue;
      for (const [metros, cor] of [[plena, "#ffd75e"], [plena + penumbra, "#6fa8ff"]])
        if (metros) quero.set(`${i.id}|${metros}|${cor}|${dpi}|${i.visible}|${meio(i)}`, { i, metros, cor });
    }
    const atuais = await OBR.scene.local.getItems((l) => l.metadata[ANEL]);
    const sobra = atuais.filter((a) => !quero.has(a.metadata[ANEL])).map((a) => a.id);
    if (sobra.length) await OBR.scene.local.deleteItems(sobra);
    const feitos = new Set(atuais.map((a) => a.metadata[ANEL]));
    const criar = [...quero].filter(([k]) => !feitos.has(k)).map(([k, { i, metros, cor }]) => {
      const d = (metros / 1.5 + meio(i)) * dpi * 2;
      return buildShape().shapeType("CIRCLE").width(d).height(d).position(i.position)
        .fillOpacity(0).strokeColor(cor).strokeWidth(dpi / 25).strokeOpacity(0.8).strokeDash([dpi / 8, dpi / 8])
        .attachedTo(i.id).disableAttachmentBehavior(["SCALE", "ROTATION"]).visible(i.visible)
        .layer("ATTACHMENT").locked(true).disableHit(true).metadata({ [ANEL]: k }).build();
    });
    if (criar.length) await OBR.scene.local.addItems(criar);
  }

  // Cria, ajusta ou apaga a tocha de cada token
  async function tochas(items, escuro, escala, luzes) {
    const quero = new Map();
    for (const i of items) {
      const v = i.metadata[SHEET].vision;
      const [, plena, penumbra] = luzes[v.luz] ?? LUZES.nenhuma;
      if (escuro && v.on && plena + penumbra) quero.set(i.id, { token: i, range: Math.round(((plena + penumbra) / 1.5 + meio(i) + FOLGA) * escala * 100) / 100 });
    }
    // O item fica no centro do token (é de lá que sai a luz); só o desenho vai para o canto,
    // deslocado por dx/dy (em quadrados; positivo = direita / baixo)
    const padrao = { url: new URL("tocha.svg", import.meta.url).href.split("?")[0], mime: "image/svg+xml", width: 100, height: 100 };
    for (const q of quero.values()) {
      q.img = q.token.metadata[SHEET].vision.img ?? padrao;
      const { dx = 0, dy = 0, tam = ICONE } = q.token.metadata[SHEET].vision;
      const dpi = Math.max(q.img.width, q.img.height) / tam;
      const desvio = (meio(q.token) - ICONE / 2) * dpi;
      q.grid = { dpi, offset: { x: q.img.width / 2 - desvio - dx * dpi, y: q.img.height / 2 - desvio - dy * dpi } };
      q.marca = `fundo|${q.img.url}|${dpi}|${q.grid.offset.x}|${q.grid.offset.y}`;
    }
    const atuais = await OBR.scene.items.getItems((i) => i.metadata[TOCHA]);
    const apagar = [], mudar = new Map(), tem = new Set();
    for (const t of atuais) {
      const q = quero.get(t.attachedTo);
      // imagem ou tamanho do token mudou: apaga e cria de novo
      if (!q || tem.has(t.attachedTo) || t.metadata[TOCHA] !== q.marca) { apagar.push(t.id); continue; }
      tem.add(t.attachedTo);
      if (Number(t.metadata[SMOKE + "visionRange"]) !== q.range) mudar.set(t.id, q.range);
    }
    if (apagar.length) await OBR.scene.items.deleteItems(apagar);
    if (mudar.size) await OBR.scene.items.updateItems([...mudar.keys()], (ds) => {
      for (const d of ds) d.metadata[SMOKE + "visionRange"] = mudar.get(d.id);
    });
    const criar = [...quero].filter(([id]) => !tem.has(id)).map(([id, { token, range, img, grid, marca }]) =>
      buildImage({ url: img.url, mime: img.mime, width: img.width, height: img.height }, grid)
        .name("Luz da ficha").position(token.position).attachedTo(id).disableAttachmentBehavior(["SCALE", "ROTATION"])
        .layer("ATTACHMENT").locked(true).disableHit(true).visible(token.visible)
        // no fundo da camada, para não cobrir as barras do Owl Trackers
        .zIndex(1).disableAutoZIndex(true)
        .metadata({
          [TOCHA]: marca, [SMOKE + "hasVision"]: true, [SMOKE + "isTorch"]: true, [SMOKE + "visionRange"]: range,
          [SMOKE + "visionSourceRange"]: "0", [SMOKE + "visionFallOff"]: "0", [SMOKE + "visionInAngle"]: "360",
          [SMOKE + "visionOutAngle"]: "360", [SMOKE + "visionDark"]: "0",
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
