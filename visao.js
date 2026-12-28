// Visão pela ficha: grava o alcance nos campos do Smoke & Spectre e desenha os limites de luz.
export const SHEET = "com.exemplo.ficha/sheet";
export const AMBIENTE = "com.exemplo.ficha/ambiente"; // metadado da cena: "claro" ou "escuro"
const SMOKE = "com.battle-system.smoke/";
const ANEL = "com.exemplo.ficha/anel";

// [nome, luz plena, penumbra ALÉM da plena], em metros (PHB 2014)
export const LUZES = {
  nenhuma: ["Nenhuma", 0, 0],
  vela: ["Vela", 1.5, 1.5],
  lampiao: ["Lampião", 4.5, 9],
  tocha: ["Tocha", 6, 6],
  magia: ["Magia Luz", 6, 6],
  lanterna: ["Lanterna coberta", 9, 9],
};
const DIA = 90, SEM_NADA = 0.75; // alcance com ambiente claro / no escuro sem luz nem visão

export function alcance(v, escuro) {
  if (!escuro) return DIA;
  const [, plena, penumbra] = LUZES[v.luz] ?? LUZES.nenhuma;
  return Math.max(Number(v.escuro) || 0, plena + penumbra) || SEM_NADA;
}

export function iniciarVisao(OBR, isGM, buildShape) {
  let fila = Promise.resolve();

  async function aplicar() {
    if (!(await OBR.scene.isReady())) return;
    const items = await OBR.scene.items.getItems((i) => i.metadata[SHEET]?.vision);
    const escuro = (await OBR.scene.getMetadata())[AMBIENTE] === "escuro";
    const escala = (await OBR.scene.grid.getScale()).parsed.multiplier; // 1 quadrado = 1,5 m
    const dpi = await OBR.scene.grid.getDpi();

    // Só o mestre altera o token, para não haver dois navegadores gravando juntos
    if (isGM) {
      const novos = new Map();
      for (const i of items) {
        const v = i.metadata[SHEET].vision;
        if (!v.on) continue;
        const range = String(Math.round((alcance(v, escuro) / 1.5) * escala * 100) / 100);
        if (i.metadata[SMOKE + "hasVision"] !== true || String(i.metadata[SMOKE + "visionRange"]) !== range) novos.set(i.id, range);
      }
      if (novos.size) await OBR.scene.items.updateItems([...novos.keys()], (ds) => {
        for (const d of ds) {
          d.metadata[SMOKE + "hasVision"] = true;
          d.metadata[SMOKE + "visionRange"] = novos.get(d.id);
        }
      });
    }

    // Anéis locais: amarelo = fim da luz plena, azul = fim da penumbra
    const quero = new Map();
    for (const i of items) {
      const v = i.metadata[SHEET].vision;
      const [, plena, penumbra] = LUZES[v.luz] ?? LUZES.nenhuma;
      if (!escuro || !v.on || !plena) continue;
      for (const [metros, cor] of [[plena, "#ffd75e"], [plena + penumbra, "#6fa8ff"]])
        quero.set(`${i.id}|${metros}|${cor}|${dpi}|${i.visible}`, { i, metros, cor });
    }
    const atuais = await OBR.scene.local.getItems((l) => l.metadata[ANEL]);
    const sobra = atuais.filter((a) => !quero.has(a.metadata[ANEL])).map((a) => a.id);
    if (sobra.length) await OBR.scene.local.deleteItems(sobra);
    const feitos = new Set(atuais.map((a) => a.metadata[ANEL]));
    const criar = [...quero].filter(([k]) => !feitos.has(k)).map(([k, { i, metros, cor }]) => {
      const d = (metros / 1.5) * dpi * 2;
      return buildShape().shapeType("CIRCLE").width(d).height(d).position(i.position)
        .fillOpacity(0).strokeColor(cor).strokeWidth(dpi / 25).strokeOpacity(0.8).strokeDash([dpi / 8, dpi / 8])
        .attachedTo(i.id).disableAttachmentBehavior(["SCALE", "ROTATION"]).visible(i.visible)
        .layer("ATTACHMENT").locked(true).disableHit(true).metadata({ [ANEL]: k }).build();
    });
    if (criar.length) await OBR.scene.local.addItems(criar);
  }

  const agendar = () => (fila = fila.then(aplicar).catch(console.error));
  OBR.scene.items.onChange(agendar);
  OBR.scene.onMetadataChange(agendar);
  OBR.scene.grid.onChange(agendar);
  OBR.scene.onReadyChange(agendar);
  agendar();
}
