// Visão pela ficha: grava o alcance nos campos do Smoke & Spectre e suaviza a borda da visão.
export const SHEET = "com.exemplo.ficha/sheet";
export const AMBIENTE = "com.exemplo.ficha/ambiente"; // metadado da cena: "claro" ou "escuro"
const SMOKE = "com.battle-system.smoke/";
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
const BORDA = "2"; // suavidade da borda no Smoke ("Falloff"): 0 = linha dura, até 5
// Dono que não é jogador nem GM: o Smoke só compartilha com todos a visão de token cujo dono é o GM.
// Assim o GM continua vendo (ele vê tudo) e os jogadores não.
const SO_MESTRE = "com.exemplo.ficha/so-mestre";
const DIA = 90; // alcance com ambiente claro

export function alcance(v, escuro, luzes = LUZES) {
  if (!escuro) return DIA;
  const [, plena, penumbra, angulo = 360] = luzes[v.luz] ?? LUZES.nenhuma;
  // o cone vem só da tocha: se o token também enxergasse esse alcance, veria em círculo
  return Math.max(Number(v.escuro) || 0, angulo < 360 ? 0 : plena + penumbra); // 0 = só o próprio quadrado
}

// Metade do tamanho do token em quadrados: o alcance conta a partir da borda, não do centro
const meio = (i) => (i.image && i.grid ? (i.image.width / i.grid.dpi) * Math.abs(i.scale.x) : 1) / 2;

export function iniciarVisao(OBR, isGM, _buildShape, buildImage) {
  let fila = Promise.resolve();
  // meio real do desenho: depois do Replace Image, position pode não ser o centro
  const centroDe = async (id) => (await OBR.scene.items.getItemBounds([id])).center;

  async function aplicar() {
    if (!(await OBR.scene.isReady())) return;
    const items = await OBR.scene.items.getItems((i) => i.metadata[SHEET]?.vision);
    const escuro = (await OBR.scene.getMetadata())[AMBIENTE] === "escuro";
    const escala = (await OBR.scene.grid.getScale()).parsed.multiplier; // 1 quadrado = 1,5 m

    const luzes = await tiposDeLuz(OBR);

    // Só o mestre altera o token, para não haver dois navegadores gravando juntos
    if (isGM) {
      // "Dono" vazio ou um mestre escolhido pelo nome: o token é do GM
      const mestres = [OBR.player.id, ...(await OBR.party.getPlayers()).filter((p) => p.role === "GM").map((p) => p.id)];
      const donoDe = (i) => (mestres.includes(i.metadata[SHEET]?.owner) ? "" : i.metadata[SHEET]?.owner ?? "");

      // tokens do GM com visão ligada fora da ficha (sem ficha, ou sem a ficha controlar) também ficam só para o GM
      const soltos = await OBR.scene.items.getItems((i) => i.layer === "CHARACTER" && i.metadata[SMOKE + "hasVision"] === true
        && !i.metadata[SMOKE + "isTorch"] && !i.metadata[SHEET]?.vision?.on && !donoDe(i)
        && (!!i.metadata[SHEET] || mestres.includes(i.createdUserId)));
      if (soltos.length) await OBR.scene.items.updateItems(soltos.map((i) => i.id), (ds) => {
        for (const d of ds) d.createdUserId = SO_MESTRE;
      });
      const novos = new Map();
      for (const i of items) {
        const v = i.metadata[SHEET].vision;
        if (!v.on) continue;
        const metros = alcance(v, escuro, luzes);
        // token do GM ou oculto: visão só para o GM; senão, só para o jogador escolhido em "Dono"
        const dono = donoDe(i);
        const alvo = dono && i.visible ? dono : SO_MESTRE;
        const ve = !v.cego;
        const range = ve ? Math.round((metros / 1.5 + meio(i) + FOLGA) * escala * 100) / 100 : 0;
        if (i.metadata[SMOKE + "hasVision"] !== ve || Number(i.metadata[SMOKE + "visionRange"]) !== range || i.metadata[SMOKE + "visionFallOff"] !== BORDA || i.createdUserId !== alvo) novos.set(i.id, { ve, range, alvo });
      }
      if (novos.size) await OBR.scene.items.updateItems([...novos.keys()], (ds) => {
        for (const d of ds) {
          d.metadata[SMOKE + "hasVision"] = novos.get(d.id).ve;
          d.metadata[SMOKE + "visionRange"] = novos.get(d.id).range;
          d.metadata[SMOKE + "visionFallOff"] = BORDA;
          d.createdUserId = novos.get(d.id).alvo;
        }
      });
    }

    if (isGM) await tochas(items, escuro, escala, luzes);

    // o token pode ter se movido enquanto as luzes eram geradas
    if (isGM) await alinhar(OBR.scene.items, TOCHA);
  }

  // Leva ícones que ficaram para trás de volta ao centro do token
  async function alinhar(api, chave) {
    const presos = await api.getItems((i) => i.metadata[chave]);
    if (!presos.length) return;
    const ids = new Set(presos.map((p) => p.attachedTo));
    const tokens = await OBR.scene.items.getItems((i) => ids.has(i.id));
    const pos = new Map(await Promise.all(tokens.map(async (i) => [i.id, await centroDe(i.id)])));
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
      q.marca = `fundo|${BORDA}|${q.angulo}|${dir}|${q.img.url}|${dpi}|${q.grid.offset.x}|${q.grid.offset.y}`
        // trocar a imagem do token recria a luz
        + `|${q.token.image?.url}|${q.token.grid?.dpi}|${q.token.grid?.offset.x}|${q.token.grid?.offset.y}`;
      q.centro = await centroDe(q.token.id);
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
    const criar = [...quero].filter(([id]) => !tem.has(id)).map(([id, { token, centro, range, img, grid, marca, angulo, rot }]) =>
      buildImage({ url: img.url, mime: img.mime, width: img.width, height: img.height }, grid)
        .name("Luz da ficha").position(centro).rotation(rot).attachedTo(id)
        .disableAttachmentBehavior(angulo < 360 ? ["SCALE"] : ["SCALE", "ROTATION"])
        .layer("ATTACHMENT").locked(true).disableHit(true).visible(token.visible)
        // no fundo da camada, para não cobrir as barras do Owl Trackers
        .zIndex(1).disableAutoZIndex(true)
        .metadata({
          [TOCHA]: marca, [SMOKE + "hasVision"]: true, [SMOKE + "isTorch"]: true, [SMOKE + "visionRange"]: range,
          [SMOKE + "visionSourceRange"]: "0", [SMOKE + "visionFallOff"]: BORDA, [SMOKE + "visionInAngle"]: String(angulo),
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
