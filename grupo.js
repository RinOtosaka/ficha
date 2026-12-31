// Mochila do grupo: salva nos dados da sala, um registro por item
const BASE = "com.exemplo.ficha/grupo/";
const ITEM = BASE + "item/", MOEDA = BASE + "moeda/", LOG = BASE + "log";
const MOEDAS = ["pc", "pp", "pe", "po", "pl"];

let ctx, ouvindo = false, ocupado = false, apagar = "";

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);
const igual = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const inteiro = (v) => Math.min(999999, Math.max(0, Math.trunc(Number(v)) || 0));

const itensDe = (meta) => Object.entries(meta)
  .filter(([k, v]) => k.startsWith(ITEM) && v)
  .map(([chave, v]) => ({ chave, ...v }))
  .sort((a, b) => a.n.localeCompare(b.n));

async function gravar(meta, mudancas, texto) {
  if (texto) mudancas[LOG] = [`${ctx.sheet.name || "Alguém"} ${texto}`.slice(0, 70), ...(meta[LOG] ?? [])].slice(0, 6);
  const depois = { ...meta, ...mudancas };
  const tamanho = (o) => new TextEncoder().encode(JSON.stringify(o)).length;
  if (tamanho(depois) > 15500 && tamanho(depois) > tamanho(meta)) {
    ctx.warn("A sala está sem espaço. Apague itens do grupo.");
    return false;
  }
  await OBR.room.setMetadata(mudancas);
  return true;
}

// Soma ao item de mesmo nome ou cria um novo; devolve as mudanças (ou null se lotou)
function somar(meta, { n, q, t, l }) {
  const itens = itensDe(meta);
  const atual = itens.find((i) => igual(i.n, n));
  if (!atual && itens.length >= 60) return ctx.warn("A mochila do grupo chegou a 60 itens."), null;
  const chave = atual?.chave ?? ITEM + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const novo = { n: atual?.n ?? n, q: Math.min(9999, (atual?.q ?? 0) + q) };
  if (atual?.t || t) novo.t = (atual?.t || t).slice(0, 80);
  if (atual?.l ?? l) novo.l = atual?.l ?? l;
  return { [chave]: novo };
}

// Uma operação por vez, sempre partindo dos dados mais recentes da sala
async function operar(fn) {
  if (ocupado) return;
  ocupado = true;
  try { await fn(await OBR.room.getMetadata()); }
  catch (erro) { console.error(erro); ctx.warn("Não foi possível mexer na mochila do grupo."); }
  ocupado = false;
  await desenhar();
}

const guardarItem = (id, quantos) => operar(async (meta) => {
  const { sheet } = ctx;
  const item = sheet.bag.find((b) => b.id === id);
  const q = Math.min(inteiro(quantos), item?.qty ?? 0);
  if (!q || !item.name.trim()) return ctx.warn("Escolha um item com nome e quantidade.");
  const mudancas = somar(meta, { n: item.name.trim(), q, t: item.note, l: item.light });
  if (!mudancas || !(await gravar(meta, mudancas, `guardou ${q}x ${item.name}`))) return;
  item.qty -= q;
  // item ligado a um ataque continua na mochila com 0, para não perder a ligação
  if (!item.qty && !sheet.actions.some((a) => a.item === item.id)) {
    ctx.saiu(item);
    sheet.bag.splice(sheet.bag.indexOf(item), 1);
  }
  ctx.atualizar();
});

const pegarItem = (chave, quantos) => operar(async (meta) => {
  const { sheet } = ctx;
  const doGrupo = meta[chave];
  const q = Math.min(inteiro(quantos), doGrupo?.q ?? 0);
  if (!q) return ctx.warn("Esse item não está mais na mochila do grupo.");
  const meu = sheet.bag.find((b) => igual(b.name, doGrupo.n));
  if (!meu && sheet.bag.length >= 60) return ctx.warn("Sua mochila chegou a 60 itens.");
  const resta = doGrupo.q - q;
  if (!(await gravar(meta, { [chave]: resta ? { ...doGrupo, q: resta } : undefined }, `pegou ${q}x ${doGrupo.n}`))) return;
  if (meu) meu.qty = Math.min(9999, meu.qty + q);
  else sheet.bag.push({ id: `b${Date.now()}`, name: doGrupo.n, qty: q, note: doGrupo.t ?? "", ...(doGrupo.l !== undefined ? { light: doGrupo.l } : {}) });
  ctx.atualizar();
});

// modo: "guardar" (sai da ficha), "pegar" (vai para a ficha) ou "saque" (dinheiro novo)
const moedas = (tipo, quantos, modo) => operar(async (meta) => {
  const { sheet } = ctx;
  const grupo = meta[MOEDA + tipo] ?? 0, minhas = sheet.coins[tipo] ?? 0;
  let q = inteiro(quantos);
  if (modo === "guardar") q = Math.min(q, minhas);
  if (modo === "pegar") q = Math.min(q, grupo);
  if (!q) return ctx.warn("Não há moedas suficientes.");
  const verbo = { guardar: "guardou", pegar: "pegou", saque: "adicionou" }[modo];
  if (!(await gravar(meta, { [MOEDA + tipo]: grupo + (modo === "pegar" ? -q : q) }, `${verbo} ${q} ${tipo.toUpperCase()}`))) return;
  if (modo === "saque") return;
  sheet.coins = { ...sheet.coins, [tipo]: minhas + (modo === "pegar" ? q : -q) };
  ctx.atualizarMoedas();
});

function linha(...filhos) {
  const div = el("div");
  div.style.cssText = "display:flex;gap:4px;align-items:center;margin-bottom:4px";
  div.append(...filhos);
  return div;
}
const largo = (campo) => (campo.style.cssText = "flex:1;min-width:0", campo);
const numero = (valor) => {
  const campo = el("input", { type: "number", min: 1, value: valor });
  campo.style.cssText = "width:56px;text-align:center";
  return campo;
};
const botao = (texto, onclick) => el("button", { textContent: texto, onclick });
const escolha = (opcoes) => {
  const select = el("select");
  select.append(...opcoes.map(([valor, texto]) => el("option", { value: valor, textContent: texto })));
  select.value = opcoes[0]?.[0] ?? "";
  return select;
};

async function desenhar() {
  const caixa = document.querySelector("#grupo");
  if (!caixa || !ctx) return;
  const meta = await OBR.room.getMetadata();
  const itens = itensDe(meta), pode = ctx.canEdit;
  document.querySelector("#grupoCount").textContent = itens.length ? `(${itens.length})` : "";

  const saldo = el("p", { textContent: MOEDAS.map((m) => `${meta[MOEDA + m] ?? 0} ${m.toUpperCase()}`).join("  |  ") });
  const lista = itens.map((i) => {
    const nome = largo(el("span", { textContent: `${i.n} (${i.q})`, title: i.t ?? "" }));
    if (!pode) return linha(nome);
    const q = numero(1);
    return linha(nome, q, botao("Pegar", () => pegarItem(i.chave, q.value)),
      botao(apagar === i.chave ? "Apagar?" : "✕", () => {
        if (apagar !== i.chave) { apagar = i.chave; return desenhar(); }
        apagar = "";
        operar((m) => gravar(m, { [i.chave]: undefined }, `apagou ${i.n}`));
      }));
  });
  const partes = [saldo, ...(lista.length ? lista : [el("small", { textContent: "Nenhum item no grupo." })])];

  if (pode) {
    const meus = ctx.sheet.bag.filter((b) => b.qty > 0 && b.name.trim());
    if (meus.length) {
      const item = largo(escolha(meus.map((b) => [b.id, `${b.name} (${b.qty})`]))), q = numero(1);
      partes.push(el("small", { textContent: "Da minha mochila" }), linha(item, q, botao("Guardar", () => guardarItem(item.value, q.value))));
    }
    const nome = largo(el("input", { placeholder: "Item novo (saque)", maxLength: 40 })), qn = numero(1);
    partes.push(linha(nome, qn, botao("Adicionar", () => {
      const n = nome.value.trim(), q = inteiro(qn.value);
      if (!n || !q) return ctx.warn("Informe o nome e a quantidade.");
      operar(async (m) => { const mud = somar(m, { n, q }); if (mud) await gravar(m, mud, `adicionou ${q}x ${n}`); });
    })));
    const valor = largo(el("input", { type: "number", min: 1, placeholder: "Moedas" }));
    const tipo = escolha(MOEDAS.map((m) => [m, m.toUpperCase()]));
    tipo.value = "po";
    partes.push(linha(valor, tipo,
      botao("Guardar", () => moedas(tipo.value, valor.value, "guardar")),
      botao("Pegar", () => moedas(tipo.value, valor.value, "pegar")),
      botao("Saque", () => moedas(tipo.value, valor.value, "saque"))));
  }
  for (const texto of meta[LOG] ?? []) partes.push(el("small", { textContent: texto, style: "display:block" }));
  caixa.replaceChildren(...partes);
}

let OBR;
export function montarGrupo(contexto) {
  ctx = contexto;
  OBR = contexto.OBR;
  if (!ouvindo) {
    ouvindo = true;
    // não redesenha enquanto a pessoa digita aqui dentro
    OBR.room.onMetadataChange(() => { if (!document.activeElement?.matches("#grupo input")) desenhar(); });
  }
  return desenhar();
}
