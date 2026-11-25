#!/usr/bin/env node
/* testar-missoes.js — o conferidor de páginas do Guia MongoDB. Node puro: só builtins.
 *
 *   node tools/testar-missoes.js pagina.html [outra.html …]
 *   node tools/testar-missoes.js --todas                 todas as .html da raiz + tools/pagina-teste.html
 *   -q / --quieto                                        mostra só FALHA e aviso (e o resumo)
 *   --sem-sim                                            não roda as metas (só contrato/estrutura/texto)
 *   --simulador ARQUIVO                                  usa outro simulador (contrato {ok, saida, erro})
 *
 * O que REPROVA (FALHA) em cada página:
 *   1. cabeçalho    doctype, lang="pt-BR", <title> terminando em "| Guia MongoDB", meta description
 *                   de 100 a 180 caracteres, assets/style.css, script do tema, favicon
 *   2. estrutura    .layout > nav.sidebar#sidebar + main.main > .content, DOIS .pager, <h1> com .hl,
 *                   p.intro com "Ana", .note "Você vai aprender", assets/site.js antes de </body>
 *   3. conteúdo     >=2 h2 de conteúdo (fora Exercícios/Resumo), >=1 dl.anatomy, >=2 pre.term,
 *                   >=3 div.cenario, >=1 table.ref, <h2>Resumo</h2>, >=3 .mc, >=1 .exercise,
 *                   >=2 caixas .trymongosh. O contrato completo é da AULA; o §2 do CONTRIBUINDO
 *                   dá composição própria a index.html (capa), ref-*.html (tabelas) e
 *                   projeto-*.html (passo a passo) — para elas só as exigências daquele tipo
 *                   valem, e o resumo diz qual tipo foi aplicado.
 *   4. caixas       uma pre.script e uma pre.solucao; data-goal conhecido, com valor e regex que compila
 *   5. metas        o SCRIPT INICIAL falha a meta e a SOLUÇÃO cumpre, rodando de verdade no
 *                   assets/mongoshsim.js (require; se não carregar no Node, roda num sandbox com um
 *                   document falso). Se o simulador ainda não seguir a API
 *                   globalThis.__mongoshsim.executar(codigo) -> {ok, saida, erro}, avisa
 *                   "simulador ausente" e segue — o testador não inventa saída.
 *   6. escape       < > & sem escape dentro de <pre>, fora pre.term e pre.script
 *   7. links        todo *.html de href tem de existir no disco E estar na NIVEIS de assets/site.js
 *   8. placeholders @@, PREENCHER, DESCREVER, ALT1, ERR1, lorem, TODO
 *   9. privacidade  nome do dono da máquina, pasta pessoal real, pasta do superusuário, os IPs da VPS,
 *                   hostname interno da nuvem, MAC e SSID/BSSID
 *  10. tamanho      aviso quando o texto visível tem menos de 2.200 palavras (CONTRIBUINDO §"Tamanho")
 *
 * Código de saída: 0 = tudo ok; 1 = alguma FALHA; 2 = uso errado / página inexistente.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const RAIZ = path.join(__dirname, "..");
const PAGINA_INTERNA = "tools/pagina-teste.html";
const PALAVRAS_MIN = 2200;

/* ------------------------------------------------------------------ argumentos */
const args = process.argv.slice(2);
let quieto = false, todas = false, semSim = false, simuladorPedido = process.env.SIMULADOR || null;
const paginas = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === "--todas") todas = true;
  else if (a === "-q" || a === "--quieto") quieto = true;
  else if (a === "--sem-sim") semSim = true;
  else if (a === "--simulador") { simuladorPedido = args[++i]; if (!simuladorPedido) uso(2); }
  else if (a === "-h" || a === "--help") uso(0);
  else if (a.charAt(0) === "-") { console.error("opção desconhecida: " + a); uso(2); }
  else paginas.push(a);
}
function uso(cod) {
  console.error("uso: node tools/testar-missoes.js [--todas] [-q] [--sem-sim] [--simulador ARQUIVO] pagina.html [outra.html…]\n" +
    "     node tools/testar-missoes.js --todas\n" +
    "  -q          mostra só FALHA e aviso\n" +
    "  --sem-sim   não roda as metas (só contrato, estrutura, links, texto)\n" +
    "  --simulador usa outro simulador (contrato: executar(codigo) -> {ok, saida, erro})");
  process.exit(cod);
}
if (todas) {
  fs.readdirSync(RAIZ).filter((f) => /\.html$/i.test(f)).sort().forEach((f) => paginas.push(f));
  if (fs.existsSync(path.join(RAIZ, PAGINA_INTERNA))) paginas.push(PAGINA_INTERNA);
}
if (!paginas.length) uso(2);

/* ---------------------------------------------------------------- utilidades */
const ENTIDADES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™",
  hellip: "…", mdash: "—", ndash: "–", laquo: "«", raquo: "»", ldquo: "“", rdquo: "”", lsquo: "‘",
  rsquo: "’", bull: "•", middot: "·", deg: "°", times: "×", divide: "÷", euro: "€", pound: "£",
  cent: "¢", sect: "§", para: "¶", ordf: "ª", ordm: "º", larr: "←", rarr: "→", uarr: "↑", darr: "↓",
  harr: "↔", rArr: "⇒", check: "✓", aacute: "á", Aacute: "Á", eacute: "é", Eacute: "É", iacute: "í",
  Iacute: "Í", oacute: "ó", Oacute: "Ó", uacute: "ú", Uacute: "Ú", atilde: "ã", Atilde: "Ã",
  otilde: "õ", Otilde: "Õ", ccedil: "ç", Ccedil: "Ç", acirc: "â", Acirc: "Â", ecirc: "ê", Ecirc: "Ê",
  ocirc: "ô", Ocirc: "Ô", agrave: "à", Agrave: "À", uuml: "ü", Uuml: "Ü", ntilde: "ñ", Ntilde: "Ñ",
  le: "≤", ge: "≥", ne: "≠", shy: "\u00ad", zwj: "\u200d", thinsp: "\u2009", ensp: "\u2002", emsp: "\u2003"
};
function decodificarEntidades(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (t, n) => {
    if (n.charAt(0) === "#") {
      const c = n.charAt(1).toLowerCase() === "x" ? parseInt(n.slice(2), 16) : parseInt(n.slice(1), 10);
      try { return String.fromCodePoint(c); } catch (e) { return t; }
    }
    return Object.prototype.hasOwnProperty.call(ENTIDADES, n) ? ENTIDADES[n] : t;
  });
}
function atributos(s) {
  const r = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(s))) r[m[1].toLowerCase()] = decodificarEntidades(m[2] ?? m[3] ?? m[4] ?? "");
  return r;
}
const classes = (at) => String(at["class"] || "").split(/\s+/).filter(Boolean);
const temClasse = (at, c) => classes(at).includes(c);
const curto = (s, n = 96) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};
const normalizar = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/* texto que o leitor vê: sem comentário, sem <script>/<style>, sem tag, com entidades decodificadas */
function textoVisivel(html) {
  let s = String(html).replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");
  s = s.replace(/<[^>]*>/g, " ");
  return normalizar(decodificarEntidades(s));
}
function contarPalavras(txt) {
  return String(txt).split(/\s+/).filter((t) => /[0-9A-Za-zÀ-ÖØ-öø-ÿ]/.test(t)).length;
}

/* --------------------------------------------------------------- a NIVEIS */
function paginasDaNiveis() {
  const arq = path.join(RAIZ, "assets/site.js");
  if (!fs.existsSync(arq)) return null;
  const js = fs.readFileSync(arq, "utf8");
  const ini = js.indexOf("var NIVEIS");
  if (ini < 0) return null;
  const fim = js.indexOf("\n];", ini);
  const trecho = js.slice(ini, fim < 0 ? js.length : fim);
  const set = new Set();
  for (const m of trecho.matchAll(/\[\s*"([^"]+\.html)"/g)) set.add(m[1]);
  return set.size ? set : null;
}
const NIVEIS = paginasDaNiveis();

/* --------------------------------------------------- varredura de tags HTML */
const VAZIAS = new Set(["br", "hr", "img", "meta", "link", "input", "source", "area", "base",
  "col", "embed", "param", "track", "wbr"]);

/* Comentários e o corpo de <script>/<style> viram espaço (offsets preservados): uma tag
   escrita dentro de uma string de JS não engana o testador, e o número da linha continua certo. */
function prepararHtml(html) {
  let s = html.replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "));
  s = s.replace(/<(script|style)\b([^>]*)>([\s\S]*?)<\/\1\s*>/gi,
    (m, tag, at, corpo) => "<" + tag + at + ">" + corpo.replace(/[^\n]/g, " ") + "</" + tag + ">");
  return s;
}
function varrer(src) {
  const tags = [];
  const re = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let m;
  while ((m = re.exec(src))) {
    tags.push({
      fecha: m[1] === "/", nome: m[2].toLowerCase(), at: atributos(m[3]),
      ini: m.index, fim: re.lastIndex
    });
  }
  return tags;
}
/* fim do elemento (índice do "<" da tag de fechamento) contando aninhamento do mesmo nome */
function fimDoElemento(tags, i) {
  const nome = tags[i].nome;
  if (VAZIAS.has(nome) || tags[i].fecha) return tags[i].fim;
  let prof = 1;
  for (let k = i + 1; k < tags.length; k++) {
    if (tags[k].nome !== nome) continue;
    prof += tags[k].fecha ? -1 : 1;
    if (!prof) return tags[k].ini;
  }
  return null;
}
function listar(tags, nome, filtro) {
  const out = [];
  tags.forEach((t, i) => {
    if (t.fecha || (nome && t.nome !== nome)) return;
    if (filtro && !filtro(t.at, t)) return;
    const fimEl = fimDoElemento(tags, i);
    out.push({ at: t.at, cls: classes(t.at), ini: t.ini, fimTag: t.fim, fimEl, aberto: fimEl !== null });
  });
  return out;
}
const dentroDe = (el, off) => el && off >= el.fimTag && off < (el.fimEl === null ? Infinity : el.fimEl);

/* ----------------------------------------------------------- metas (data-goal) */
const META_NOMES = ["out", "outre", "cmd", "semerro", "erro"];

/* Uma meta por espaço — mas o valor de out:/outre:/cmd:/erro: pode ter espaço
   (data-goal="outre:'nome': 'Ana' semerro"), então só corta onde começa uma meta conhecida.
   ";;" também separa (como no Guia Lua). */
function dividirMetas(meta) {
  const out = [];
  for (const parte of String(meta || "").split(";;")) {
    const re = /(^|\s)(?:(out|outre|cmd|erro)\s*:|(semerro)(?=\s|$))/g;
    const cortes = [];
    let m;
    while ((m = re.exec(parte))) cortes.push(m.index + m[1].length);
    if (!cortes.length) { if (parte.trim()) out.push(parte.trim()); continue; }
    if (cortes[0] > 0 && parte.slice(0, cortes[0]).trim()) out.push(parte.slice(0, cortes[0]).trim());
    for (let i = 0; i < cortes.length; i++) {
      out.push(parte.slice(cortes[i], i + 1 < cortes.length ? cortes[i + 1] : parte.length).trim());
    }
  }
  return out.filter(Boolean);
}
function partesMeta(g) {
  const i = g.indexOf(":");
  return { tipo: (i < 0 ? g : g.slice(0, i)).trim(), val: i < 0 ? "" : g.slice(i + 1).trim(), temValor: i >= 0 };
}
function regexMeta(val, flags) {
  try { return new RegExp(val, flags || "s"); } catch (e) { return null; }
}
function validarMeta(meta) {
  const probs = [];                       // { msg, aviso? } — aviso não reprova a página
  const lista = dividirMetas(meta);
  if (!lista.length) probs.push({ msg: "data-goal vazio (toda caixa precisa de uma meta)" });
  lista.forEach((g) => {
    const p = partesMeta(g);
    if (META_NOMES.indexOf(p.tipo) < 0) {
      probs.push({ msg: 'meta desconhecida "' + p.tipo + '" em "' + g + '" (só ' + META_NOMES.join(", ") + ")" });
      return;
    }
    if (p.tipo === "semerro") {
      if (p.temValor) probs.push({ msg: '"semerro" não leva valor: "' + g + '"' });
      return;
    }
    if (!p.temValor || !p.val) { probs.push({ msg: 'meta sem valor: "' + g + '"' }); return; }
    if (p.tipo === "outre" || p.tipo === "cmd" || p.tipo === "erro") {
      if (!regexMeta(p.val)) probs.push({ msg: 'regex que não compila em "' + g + '": verifique colchetes, parênteses e barras' });
    }
    // out: com um trecho curto casa com quase qualquer saída (§5). Um número puro é legítimo
    // ("a contagem deu 3"), então só avisa.
    if (p.tipo === "out" && p.val.length < 6 && !/^\d+$/.test(p.val)) {
      probs.push({ msg: 'meta fraca: out:"' + p.val + '" casa com quase qualquer saída (o §5 sugere outre: ou um trecho maior)', aviso: true });
    }
  });
  return probs;
}
const metasGraves = (meta) => validarMeta(meta).filter((p) => !p.aviso);
/* resultado de executar() -> metas que falharam */
function metasQueFalharam(meta, ctx) {
  const falhas = [];
  for (const g of dividirMetas(meta)) {
    const p = partesMeta(g);
    let ok = false;
    try {
      if (p.tipo === "out") ok = normalizar(ctx.saida).indexOf(normalizar(p.val)) >= 0;
      else if (p.tipo === "outre") { const re = regexMeta(p.val); ok = !!re && re.test(String(ctx.saida)); }
      else if (p.tipo === "cmd") { const re = regexMeta(p.val); ok = !!re && re.test(String(ctx.codigo)); }
      else if (p.tipo === "semerro") ok = !!ctx.ok && !ctx.erro;
      else if (p.tipo === "erro") { const re = regexMeta(p.val); ok = !ctx.ok && !!re && re.test(String(ctx.erro || "")); }
    } catch (e) { ok = false; }
    if (!ok) falhas.push(g);
  }
  return falhas;
}

/* --------------------------------------------------------------- o simulador */
/* Um "document" de brinquedo: o simulador é feito para o navegador; no Node ele só precisa
   carregar e expor __mongoshsim.executar. Nada de resultado inventado: se não carregar, avisa. */
function elementoFalso() {
  const p = new Proxy(function () {}, {
    get(t, k) {
      if (k === "classList") return { add() {}, remove() {}, toggle() {}, contains() { return false; } };
      if (k === "style") return {};
      if (k === "textContent" || k === "innerHTML" || k === "value" || k === "className") return "";
      if (k === "children" || k === "childNodes" || k === "dataset") return [];
      if (k === "hidden") return true;
      if (k === "length") return 0;
      if (k === "toString" || k === Symbol.toPrimitive) return () => "";
      return p;
    },
    apply() { return p; },
    set() { return true; }
  });
  return p;
}
function documentoFalso() {
  const d = elementoFalso();
  return new Proxy({}, {
    get(t, k) {
      if (k === "querySelectorAll") return () => [];
      if (k === "querySelector" || k === "getElementById" || k === "closest") return () => null;
      if (k === "createElement" || k === "createTextNode") return () => elementoFalso();
      if (k === "documentElement" || k === "body" || k === "head") return elementoFalso();
      if (k === "addEventListener") return () => {};
      return d;
    }
  });
}
function acharApi(x) {
  if (!x) return null;
  if (typeof x.executar === "function") return x;
  if (x.__mongoshsim && typeof x.__mongoshsim.executar === "function") return x.__mongoshsim;
  if (x.default && typeof x.default.executar === "function") return x.default;
  return null;
}
function carregarSimulador(pedido) {
  const arq = pedido ? path.resolve(RAIZ, pedido) : path.join(RAIZ, "assets/mongoshsim.js");
  if (!fs.existsSync(arq)) return { api: null, erro: "não achei " + path.relative(RAIZ, arq) };
  const rel = path.relative(RAIZ, arq);
  // 1) require direto (o simulador pode exportar para Node)
  try {
    const mod = require(arq);
    const api = acharApi(mod) || acharApi(globalThis.__mongoshsim);
    if (api) return { api, de: rel, como: "require" };
  } catch (e) { /* segue para o sandbox */ }
  // 2) sandbox com document falso
  try {
    const ctx = {
      console, setTimeout, clearTimeout, module: { exports: {} }, exports: {},
      document: documentoFalso(), location: { pathname: "/x.html", search: "", hash: "", href: "http://x/x.html" },
      localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} },
      navigator: { userAgent: "node" }, matchMedia: () => ({ matches: false, addEventListener() {} }),
      getComputedStyle: () => ({}), addEventListener() {}, alert() {}
    };
    ctx.window = ctx;
    ctx.globalThis = ctx;
    ctx.self = ctx;
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(arq, "utf8"), ctx, { filename: rel, timeout: 5000 });
    const api = acharApi(ctx.module.exports) || acharApi(ctx.__mongoshsim) || acharApi(ctx.window && ctx.window.__mongoshsim);
    if (api) return { api, de: rel, como: "sandbox" };
    return { api: null, erro: rel + " não expõe executar() (nem module.exports, nem globalThis.__mongoshsim)" };
  } catch (e) {
    return { api: null, erro: rel + " não carrega fora do navegador: " + curto(e && e.message || e, 120) };
  }
}
/* o contrato do CONTRIBUINDO §3: executar(codigo) -> {ok, saida, erro} */
function rodarNoSimulador(api, codigo) {
  if (typeof api.resetar === "function") { try { api.resetar(); } catch (e) { /* opcional */ } }
  let r;
  try {
    r = api.executar(codigo);
  } catch (e) {
    return { ok: false, saida: "", erro: String((e && e.message) || e), cru: true };
  }
  if (r && typeof r === "object" && "ok" in r) {
    return {
      ok: !!r.ok,
      saida: typeof r.saida === "string" ? r.saida : JSON.stringify(r.saida ?? ""),
      erro: r.erro == null ? "" : (typeof r.erro === "string" ? r.erro : JSON.stringify(r.erro)),
      api: true
    };
  }
  return { ok: true, saida: typeof r === "string" ? r : JSON.stringify(r ?? ""), erro: "", api: false, cru: true };
}

/* ------------------------------------------------------ dados proibidos (§8) */
/* Montados em pedaços DE PROPÓSITO: este arquivo fica dentro do repositório do guia, então
   nem o testador pode carregar o nome da máquina real nem os IPs da VPS para o repositório. */
const j = (...p) => p.join("");
const PROIBIDOS = [
  { re: new RegExp(j("wal", "lyson"), "i"), nome: "o nome do dono da máquina" },
  { re: new RegExp(j("/home/", "wal", "lyson"), "i"), nome: "a pasta pessoal real (use /home/ana)" },
  { re: new RegExp(j("\\/ro", "ot") + "\\b", "i"), nome: "a pasta do superusuário (use /home/ana)" },
  { re: new RegExp(j("155\\.138\\.", "199\\.189")), nome: "um IP da VPS" },
  { re: new RegExp(j("3\\.16\\.", "51\\.254")), nome: "um IP da VPS" },
  { re: new RegExp(j("ip-", "172"), "i"), nome: "um hostname interno da nuvem" },
  { re: /\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/i, nome: "um endereço MAC" },
  { re: /\bb?ssid\b/i, nome: "SSID/BSSID da rede wifi" },
  { re: /\/home\/(?!ana\b|seu-nome\b)[a-z][a-z0-9_-]*/i, nome: "uma pasta pessoal que não é a da Ana", generico: true }
];
const PLACEHOLDERS = [
  { re: /@@/, nome: "@@" },
  { re: /\bPREENCHER\b/, nome: "PREENCHER" },
  { re: /\bDESCREVER\b/, nome: "DESCREVER" },
  { re: /\bALT1\b/i, nome: "ALT1" },
  { re: /\bERR1\b/i, nome: "ERR1" },
  { re: /\blorem\b/i, nome: "lorem" },
  { re: /\bTODO\b/, nome: "TODO" }
];
/* tags inline aceitas dentro de um <pre> que não é código de editor */
const TAG_INLINE_OK = /^<\/?(?:mark|b|strong|em|i|u|span|kbd|sup|sub|br|a)(?:\s+[\w-]+\s*=\s*"[^"]*")*\s*\/?>/i;

/* =============================================================== a página ==== */
function testarPagina(arq, sim) {
  const html = fs.readFileSync(arq, "utf8").replace(/^\uFEFF/, "");
  const nomePag = path.basename(arq);
  const src = prepararHtml(html);
  const tags = varrer(src);
  const nLinha = (off) => src.slice(0, off).split("\n").length;
  const itens = [];
  const fal = (linha, msg) => itens.push({ grav: "FALHA", linha, msg });
  const avi = (linha, msg) => itens.push({ grav: "aviso", linha, msg });
  const ok = (linha, msg) => itens.push({ grav: "ok", linha, msg });
  const nFalhas = () => itens.reduce((n, i) => n + (i.grav === "FALHA" ? 1 : 0), 0);

  /* O contrato de AULA vale para as aulas. A capa (index.html), as páginas de referência
     (ref-*.html) e os projetos (projeto-*.html) têm composição própria no §2 do CONTRIBUINDO. */
  const tipo = /^index\.html$/i.test(nomePag) ? "capa"
    : /^ref-/i.test(nomePag) ? "referência"
    : /^projeto-/i.test(nomePag) ? "projeto"
    : "aula";
  const REGRAS = {
    "aula": { intro: 1, note: 1, h1hl: 1, h2: 2, anatomy: 1, term: 2, cenario: 3, ref: 1, resumo: 1, mc: 3, exercicio: 1, caixas: 2, palavras: 1 },
    "projeto": { intro: 1, note: 1, h1hl: 1, h2: 2, anatomy: 1, term: 1, cenario: 0, ref: 1, resumo: 0, mc: 0, exercicio: 0, caixas: 2, palavras: 1 },
    "referência": { intro: 0, note: 0, h1hl: 0, h2: 1, anatomy: 1, term: 1, cenario: 0, ref: 1, resumo: 0, mc: 0, exercicio: 0, caixas: 1, palavras: 0 },
    "capa": { intro: 0, note: 0, h1hl: 0, h2: 1, anatomy: 0, term: 0, cenario: 0, ref: 0, resumo: 0, mc: 0, exercicio: 0, caixas: 1, palavras: 0 }
  };
  const R = REGRAS[tipo];
  const minCaixas = R.caixas;

  /* ------------------------------------------------------------ 1. cabeçalho */
  let n0 = nFalhas();
  if (!/^<!doctype html>/i.test(html)) fal(1, 'falta <!doctype html> como primeira linha do arquivo');
  const htmlTag = listar(tags, "html")[0];
  if (!htmlTag) fal(1, "falta a tag <html>");
  else {
    const lang = htmlTag.at["lang"];
    if (!lang) fal(nLinha(htmlTag.ini), 'o <html> não tem lang="pt-BR"');
    else if (String(lang).toLowerCase() !== "pt-br")
      fal(nLinha(htmlTag.ini), 'o <html> está com lang="' + lang + '" (o guia é pt-BR)');
  }
  const titulo = listar(tags, "title")[0];
  if (!titulo) fal(1, "falta o <title>");
  else {
    const t = normalizar(decodificarEntidades(src.slice(titulo.fimTag, titulo.fimEl ?? src.length)));
    if (!/\|\s*Guia MongoDB$/.test(t))
      fal(nLinha(titulo.ini), 'o <title> tem de terminar em "| Guia MongoDB" (está "' + curto(t, 70) + '")');
    else if (t.length < 20) avi(nLinha(titulo.ini), 'o <title> é curto: "' + t + '"');
  }
  const desc = listar(tags, "meta", (at) => String(at["name"] || "").toLowerCase() === "description")[0];
  if (!desc) fal(1, 'falta <meta name="description" content="…"> (100 a 180 caracteres)');
  else {
    const c = normalizar(desc.at["content"] || "");
    const n = c.length;
    if (n < 100 || n > 180)
      fal(nLinha(desc.ini), "a meta description tem " + n + " caracteres (o guia pede de 100 a 180): \"" +
        curto(c, 120) + (n > 180 ? '"' : '…'));
    if (n && /^.{0,40}(PREENCHER|DESCREVER|@@)/.test(c)) avi(nLinha(desc.ini), "a meta description parece um rascunho");
  }
  const css = listar(tags, "link", (at) => /\bstylesheet\b/i.test(at["rel"] || ""));
  if (!css.length) fal(1, 'falta <link rel="stylesheet" href="assets/style.css">');
  else if (!css.some((l) => (l.at["href"] || "").trim() === "assets/style.css"))
    fal(nLinha(css[0].ini), 'o CSS da página é "' + (css[0].at["href"] || "") + '" (o site inteiro usa assets/style.css)');
  const favicon = listar(tags, "link", (at) => /(^|\s)icon(\s|$)/i.test(at["rel"] || ""));
  if (!favicon.length) fal(1, 'falta o favicon (<link rel="icon" href="data:,">)');
  const scriptTema = listar(tags, "script", (at) => !at["src"]).find((s) => {
    const corpo = html.slice(s.fimTag, s.fimEl ?? html.length);
    return /localStorage/.test(corpo) && /tema|data-theme/.test(corpo);
  });
  if (!scriptTema) fal(1, "falta o script do tema no <head> (o que lê localStorage e põe data-theme)");
  const charset = listar(tags, "meta", (at) => at["charset"] !== undefined)[0];
  if (!charset) avi(1, 'falta <meta charset="utf-8"> no começo do <head>');
  const viewport = listar(tags, "meta", (at) => String(at["name"] || "").toLowerCase() === "viewport")[0];
  if (!viewport) avi(1, 'falta <meta name="viewport" …> (o guia precisa abrir no celular)');
  if (nFalhas() === n0) ok(1, "cabeçalho completo (doctype, lang, title, description com " +
    normalizar(desc ? desc.at["content"] : "").length + " caracteres, CSS, tema, favicon)");

  /* ------------------------------------------------------------ 2. estrutura */
  n0 = nFalhas();
  const layout = listar(tags, "div", (at) => temClasse(at, "layout"))[0];
  const nav = listar(tags, "nav", (at) => temClasse(at, "sidebar") && at["id"] === "sidebar")[0];
  const main = listar(tags, "main", (at) => temClasse(at, "main"))[0];
  const content = listar(tags, "div", (at) => temClasse(at, "content"))[0];
  if (!layout) fal(1, 'falta <div class="layout"> (o esqueleto do CONTRIBUINDO §1)');
  if (!nav) fal(1, 'falta <nav class="sidebar" id="sidebar" aria-label="Tópicos">');
  if (!main) fal(1, 'falta <main class="main">');
  if (!content) fal(1, 'falta <div class="content"> (o main precisa dele por dentro)');
  if (layout && nav && !dentroDe(layout, nav.ini)) fal(nLinha(nav.ini), "o nav.sidebar#sidebar está FORA do .layout");
  if (layout && main && !dentroDe(layout, main.ini)) fal(nLinha(main.ini), "o main.main está FORA do .layout");
  if (main && content && !dentroDe(main, content.ini)) fal(nLinha(content.ini), "o .content está FORA do main.main");
  if (nav && main && nav.ini > main.ini) fal(nLinha(main.ini), "o main.main vem antes do nav.sidebar (a ordem do §1 é nav, depois main)");

  const pagers = listar(tags, "div", (at) => temClasse(at, "pager"));
  if (pagers.length !== 2)
    fal(pagers.length ? nLinha(pagers[0].ini) : 1,
      pagers.length + " .pager na página (são DOIS: um no começo do .content, outro no fim)");

  const h1s = listar(tags, "h1");
  if (!h1s.length) fal(1, "falta o <h1> (o título da aula, com um <span class=\"hl\">)");
  else {
    if (h1s.length > 1) fal(nLinha(h1s[1].ini), h1s.length + " <h1> na página (um só)");
    const dentro = src.slice(h1s[0].fimTag, h1s[0].fimEl ?? src.length);
    if (R.h1hl && !/<span\b[^>]*class\s*=\s*"[^"]*\bhl\b/i.test(dentro))
      fal(nLinha(h1s[0].ini), 'o <h1> não tem o destaque: <span class="hl">…</span>');
  }
  const intro = listar(tags, "p", (at) => temClasse(at, "intro"))[0];
  if (R.intro && !intro) fal(1, 'falta <p class="intro"> (a Ana e o problema dela)');
  else if (R.intro && !/Ana/.test(textoVisivel(src.slice(intro.fimTag, intro.fimEl ?? src.length))))
    fal(nLinha(intro.ini), 'o p.intro não fala da Ana (o guia inteiro é a vida dela)');
  const notas = listar(tags, "div", (at) => temClasse(at, "note"));
  const notaAprender = notas.find((n) => /Você vai aprender/i.test(textoVisivel(src.slice(n.fimTag, n.fimEl ?? src.length))));
  if (R.note && !notaAprender)
    fal(notas.length ? nLinha(notas[0].ini) : 1, 'falta a <div class="note"><strong>Você vai aprender</strong>…');
  const scriptSite = listar(tags, "script", (at) => (at["src"] || "").trim() === "assets/site.js")[0];
  const fimBody = src.toLowerCase().lastIndexOf("</body>");
  if (!scriptSite) fal(1, 'falta <script src="assets/site.js"></script> no fim do <body>');
  else if (fimBody >= 0 && scriptSite.ini > fimBody)
    fal(nLinha(scriptSite.ini), "o assets/site.js está DEPOIS de </body> (tem de vir antes)");
  if (nFalhas() === n0) {
    const exigido = ["layout > sidebar + main > content", "2 pagers", "site.js no fim"];
    if (R.h1hl) exigido.push("h1.hl");
    if (R.intro) exigido.push("intro da Ana");
    if (R.note) exigido.push('note "Você vai aprender"');
    ok(1, "estrutura ok (" + exigido.join(", ") + ")");
  }

  /* ------------------------------------------------------------- 3. conteúdo */
  n0 = nFalhas();
  const h2s = listar(tags, "h2").map((h) => ({
    ini: h.ini, fimTag: h.fimTag, fimEl: h.fimEl,
    txt: textoVisivel(src.slice(h.fimTag, h.fimEl ?? src.length))
  }));
  const h2Conteudo = h2s.filter((h) => !/^(exerc[íi]cios|resumo)\b/i.test(h.txt));
  if (h2Conteudo.length < R.h2)
    fal(1, "só " + h2Conteudo.length + " <h2> de conteúdo (o §2 pede pelo menos " + R.h2 + ", fora Exercícios e Resumo)");
  const anatomias = listar(tags, "dl", (at) => temClasse(at, "anatomy"));
  if (anatomias.length < R.anatomy) fal(1, 'falta a anatomia do comando: <dl class="anatomy"><dt>db</dt><dd>…</dd>…');
  const termos = listar(tags, "pre", (at) => temClasse(at, "term"));
  if (termos.length < R.term)
    fal(termos.length ? nLinha(termos[0].ini) : 1, termos.length + " pre.term (o guia mostra a saída REAL de pelo menos " + R.term + " comando(s))");
  const cenarios = listar(tags, "div", (at) => temClasse(at, "cenario"));
  if (cenarios.length < R.cenario)
    fal(cenarios.length ? nLinha(cenarios[0].ini) : 1,
      cenarios.length + " div.cenario (o §2 pede " + R.cenario + " \"Quando dá errado\", com a mensagem real do mongosh)");
  const tabelasRef = listar(tags, "table", (at) => temClasse(at, "ref"));
  if (tabelasRef.length < R.ref) fal(1, 'falta a tabela de referência rápida: <table class="ref">');
  if (R.resumo && !h2s.some((h) => /^resumo\b/i.test(h.txt))) fal(1, 'falta o <h2>Resumo</h2>');
  const mcs = listar(tags, "div", (at) => temClasse(at, "mc"));
  if (mcs.length < R.mc) fal(mcs.length ? nLinha(mcs[0].ini) : 1, mcs.length + " .mc (a aula termina com " + R.mc + " perguntas de múltipla escolha)");
  const exs = listar(tags, "div", (at) => temClasse(at, "exercise"));
  if (R.exercicio && !exs.length) fal(1, 'falta o <div class="exercise"> (o exercício de completar, com data-answer)');
  // a tabela de referência precisa caber no celular: o assets/style.css só rola dentro de .table-wrap
  const soltas = tabelasRef.filter((t) => {
    const anterior = tags.map((x, i) => ({ x, i })).filter(({ x }) => x.ini < t.ini && temClasse(x.at, "table-wrap") && !x.fecha).pop();
    return !anterior || (anterior.x.fimEl !== null && anterior.x.fimEl < t.ini);
  });
  if (soltas.length)
    avi(nLinha(soltas[0].ini), soltas.length + " table.ref sem <div class=\"table-wrap\"> em volta: no celular ela empurra a página para o lado (o assets/style.css rola dentro do .table-wrap)");
  // a seção "Referência" (quando existe) precisa ter material de referência dentro.
  // Só conta o <h2> que COMEÇA com "Referência" — "Referência", "Referências", "Referência rápida"
  // (com o número da seção na frente, que é como o §2 numera). Título que só fala de referência no
  // meio da frase ("8. Quando a referência quebra") ou que continua em prosa ("Referência ao
  // documento apontado") não é a seção de referência e fica de fora.
  const ehSecaoRef = (txt) => {
    const t = normalizar(txt).replace(/^\d+\s*[.)]\s*/, "");
    return /^referências?$/i.test(t) || /^referências?\s+r[áa]pida\b/i.test(t);
  };
  h2s.filter((h) => ehSecaoRef(h.txt)).forEach((secRef) => {
    const prox = h2s.find((h) => h.ini > secRef.ini);
    const ate = prox ? prox.ini : (content && content.fimEl !== null ? content.fimEl : src.length);
    const temRef = tabelasRef.some((t) => t.ini > secRef.ini && t.ini < ate) ||
      cenarios.some((c) => c.ini > secRef.ini && c.ini < ate);
    if (!temRef) fal(nLinha(secRef.ini), 'a seção "' + curto(secRef.txt, 40) + '" não tem nem table.ref nem div.cenario dentro');
  });
  if (nFalhas() === n0) ok(1, "conteúdo ok para uma página de " + tipo + " (" + h2Conteudo.length + " h2 de conteúdo, " +
    anatomias.length + " dl.anatomy, " + termos.length + " pre.term, " + cenarios.length + " cenários, " +
    tabelasRef.length + " table.ref, " + mcs.length + " .mc, " + exs.length + " exercício" +
    (R.resumo ? ", Resumo" : "") + ")");

  /* --------------------------------------------------------------- 4. caixas */
  n0 = nFalhas();
  const pres = listar(tags, "pre");
  const caixas = [];
  listar(tags, "div", (at) => temClasse(at, "trymongosh")).forEach((box) => {
    if (!box.aberto) { fal(nLinha(box.ini), '<div class="trymongosh"> sem o </div> de fechamento'); return; }
    const dentro = pres.filter((p) => p.ini > box.fimTag && p.ini < box.fimEl);
    caixas.push({
      linha: nLinha(box.ini), at: box.at,
      goal: box.at["data-goal"],
      script: dentro.filter((p) => temClasse(p.at, "script")),
      solucao: dentro.filter((p) => temClasse(p.at, "solucao")),
      temTask: !!listar(tags, "p", (at) => temClasse(at, "try-task")).find((t) => t.ini > box.fimTag && t.ini < box.fimEl)
    });
  });
  if (caixas.length < minCaixas)
    fal(1, caixas.length + " caixa(s) .trymongosh (uma página de " + tipo + " pede pelo menos " +
      R.caixas + " — §2 do CONTRIBUINDO)");

  caixas.forEach((cx, k) => {
    const nome = "caixa " + (k + 1), L = cx.linha;
    const f = (msg) => fal(L, nome + ": " + msg);
    if (cx.script.length !== 1) f(cx.script.length + " pre.script dentro da caixa (é UMA: o código que o leitor edita)");
    if (cx.solucao.length !== 1) f(cx.solucao.length + " pre.solucao dentro da caixa (é UMA: a resposta da missão)");
    cx.script.concat(cx.solucao).forEach((p) => {
      if (!p.at["data-file"]) avi(L, nome + ': o pre.' + (temClasse(p.at, "script") ? "script" : "solucao") +
        ' não tem data-file (a convenção do §3 é data-file="mongosh")');
    });
    if (cx.goal === undefined) f('sem data-goal (a missão precisa dizer o que prova que o aluno acertou)');
    else if (!String(cx.goal).trim()) f("data-goal vazio");
    else validarMeta(cx.goal).forEach((p) => (p.aviso ? avi(L, nome + ": " + p.msg) : f(p.msg)));
    if (!cx.temTask) avi(L, nome + ": sem .try-task (o enunciado da missão que o leitor lê)");
  });
  if (nFalhas() === n0) ok(1, caixas.length + " caixa(s) .trymongosh com script, solução e data-goal válidos");

  /* ---------------------------------------------------------------- 5. metas */
  n0 = nFalhas();
  if (semSim) avi(1, "metas não verificadas (--sem-sim)");
  else if (!sim.api) avi(1, "simulador ausente: " + sim.erro + " — as metas desta página NÃO foram verificadas (integração pendente)");
  else {
    const naApi = [];
    caixas.forEach((cx, k) => {
      const nome = "caixa " + (k + 1), L = cx.linha;
      if (cx.script.length !== 1 || cx.solucao.length !== 1) return;          // já reprovado no bloco 4
      if (cx.goal === undefined || !String(cx.goal).trim()) return;
      if (metasGraves(cx.goal).length) return;                                 // idem
      const codigoIni = src.slice(cx.script[0].fimTag, cx.script[0].fimEl ?? src.length).replace(/^\n/, "");
      const codigoSol = src.slice(cx.solucao[0].fimTag, cx.solucao[0].fimEl ?? src.length).replace(/^\n/, "");
      const ini = rodarNoSimulador(sim.api, codigoIni);
      const sol = rodarNoSimulador(sim.api, codigoSol);
      naApi.push(ini.api !== false && sol.api !== false);
      if (!ini.api || !sol.api) return;                                       // simulador fora do contrato: avisa no fim
      const falhaIni = metasQueFalharam(cx.goal, { ...ini, codigo: codigoIni });
      const falhaSol = metasQueFalharam(cx.goal, { ...sol, codigo: codigoSol });
      if (!falhaIni.length) {
        fal(L, nome + ': o código INICIAL já cumpre a meta "' + curto(cx.goal, 70) + '" (a missão não pede nada)');
      } else if (ini.erro && !/erro:/.test(cx.goal) && !/semerro/.test(cx.goal)) {
        avi(L, nome + ": o código inicial termina com erro: " + curto(ini.erro, 90));
      }
      falhaSol.forEach((g) => {
        const dica = /^erro:/.test(g) ? " (a solução roda sem erro)" : " (saída da solução: " + curto(sol.saida, 110) + ")";
        fal(L, nome + ': a SOLUÇÃO não cumpre "' + curto(g, 70) + '"' + dica);
      });
      if (falhaIni.length && !falhaSol.length)
        ok(L, nome + ' (meta "' + curto(cx.goal, 60) + '"): o inicial falha e a solução cumpre');
    });
    if (naApi.length && naApi.every((x) => !x))
      avi(1, sim.de + " não devolve {ok, saida, erro} (API do §3): metas NÃO verificadas — integração pendente");
  }

  /* --------------------------------------------------------------- 6. escape */
  n0 = nFalhas();
  pres.forEach((p) => {
    if (temClasse(p.at, "term") || temClasse(p.at, "script")) return;         // isentos pelo §3
    const cru = src.slice(p.fimTag, p.fimEl ?? src.length);
    const rotulo = '<pre' + (p.at["class"] ? ' class="' + p.at["class"] + '"' : "") + ">";
    // <, > e & sem escape (as tags inline da lista branca passam inteiras)
    let i = 0, achou = false;
    while (!achou && i < cru.length) {
      const menor = cru.indexOf("<", i), maior = cru.indexOf(">", i);
      const pos = menor < 0 ? maior : maior < 0 ? menor : Math.min(menor, maior);
      if (pos < 0) break;
      if (pos === menor && TAG_INLINE_OK.test(cru.slice(pos))) {
        const fim = cru.indexOf(">", pos);
        i = fim < 0 ? cru.length : fim + 1;
        continue;
      }
      const ch = cru[pos];
      fal(nLinha(p.fimTag + pos), '"' + ch + '" sem escape dentro de ' + rotulo + " (escreva " +
        (ch === "<" ? "&lt;" : "&gt;") + "): " + curto(cru.slice(Math.max(0, pos - 25), pos + 25)));
      achou = true;
    }
    i = cru.indexOf("&");
    while (i >= 0) {
      const ent = /^&(#[0-9]+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/.exec(cru.slice(i));
      const conhecida = ent && (ent[1].charAt(0) === "#" || Object.prototype.hasOwnProperty.call(ENTIDADES, ent[1]));
      if (!conhecida) {
        fal(nLinha(p.fimTag + i), ent
          ? "entidade " + ent[0] + " que o testador não conhece, dentro de " + rotulo + " (use &lt; &gt; &amp; &quot; ou o caractere direto)"
          : '"&" sem escape dentro de ' + rotulo + " (escreva &amp;): " + curto(cru.slice(Math.max(0, i - 25), i + 25)));
        break;
      }
      i = cru.indexOf("&", i + 1);
    }
  });
  if (nFalhas() === n0) ok(1, "escape ok dentro dos " + pres.length + " <pre> (fora pre.term e pre.script)");

  /* ---------------------------------------------------------------- 7. links */
  n0 = nFalhas();
  const vistos = new Set();
  let nLinks = 0;
  for (const m of html.matchAll(/\bhref\s*=\s*("([^"]*)"|'([^']*)')/g)) {
    const alvo = decodificarEntidades(m[2] ?? m[3] ?? "").trim();
    if (!alvo || alvo.charAt(0) === "#" || /^[a-z][a-z0-9+.-]*:/i.test(alvo) || alvo.slice(0, 2) === "//") continue;
    const sem = alvo.split("#")[0].split("?")[0];
    if (!/\.html?$/i.test(sem)) continue;
    if (sem.charAt(0) === "/") { avi(nLinha(m.index), 'link começando com "/": "' + alvo + '" (o site usa caminho relativo)'); continue; }
    const rel = sem.replace(/^\.\//, "");
    if (vistos.has(rel)) continue;
    vistos.add(rel);
    nLinks++;
    const L = nLinha(m.index);
    if (!fs.existsSync(path.join(RAIZ, rel)))
      fal(L, 'link para "' + rel + '", que NÃO existe no disco (é o 404 mais caro do site)');
    if (NIVEIS && !NIVEIS.has(rel))
      fal(L, 'link para "' + rel + '", que não está na NIVEIS de assets/site.js (o menu e o Anterior/Próximo não conhecem a página)');
  }
  if (!NIVEIS) avi(1, "não consegui ler a NIVEIS de assets/site.js: links internos conferidos só no disco");
  if (nFalhas() === n0) ok(1, nLinks ? nLinks + " link(s) interno(s) existem e estão na NIVEIS" : "nenhum link interno para conferir");

  /* --------------------------------------------------------- 8. placeholders */
  n0 = nFalhas();
  const linhas = html.split("\n");
  linhas.forEach((linha, k) => {
    PLACEHOLDERS.forEach((ph) => {
      const m = ph.re.exec(linha);
      if (m) fal(k + 1, "placeholder de rascunho \"" + ph.nome + "\" no texto: " + curto(linha.trim(), 80));
    });
  });
  if (nFalhas() === n0) ok(1, "nenhum placeholder de rascunho");

  /* ----------------------------------------------------------- 9. privacidade */
  n0 = nFalhas();
  linhas.forEach((linha, k) => {
    const achados = [];
    PROIBIDOS.forEach((pr) => {
      pr.re.lastIndex = 0;
      const m = pr.re.exec(linha);
      if (m) achados.push({ ini: m.index, fim: m.index + m[0].length, txt: m[0], nome: pr.nome, generico: !!pr.generico });
    });
    // o mesmo trecho casa com mais de uma regra (ex.: /home/<nome> e /home/<nome>/x): fica a regra
    // específica, não a genérica
    const sobreposto = (a, b) => a.ini < b.fim && b.ini < a.fim;
    achados
      .filter((a) => !achados.some((b) => b !== a && sobreposto(a, b) &&
        ((a.generico && !b.generico) || (a.generico === b.generico && b.fim - b.ini > a.fim - a.ini))))
      .forEach((a) => fal(k + 1, "dado da máquina real na página: \"" + curto(a.txt, 40) + "\" (" + a.nome +
        "; o guia usa só ana@notebook, /home/ana e America/Sao_Paulo)"));
  });
  if (nFalhas() === n0) ok(1, "privacidade ok (nada da máquina real)");

  /* ------------------------------------------------------------- 10. tamanho */
  const palavras = contarPalavras(textoVisivel(src));
  if (R.palavras && palavras < PALAVRAS_MIN)
    avi(1, "texto visível com " + palavras + " palavras (o guia pede " + PALAVRAS_MIN + "+; menos de 2.200 é reprovado na revisão)");

  return { itens: itens.sort((a, b) => a.linha - b.linha), palavras, caixas: caixas.length, tipo };
}

/* ============================================================== principal ==== */
function acharArquivo(p) {
  const cands = [p, path.join(RAIZ, p), path.join(RAIZ, path.basename(p))];
  return cands.find((c) => fs.existsSync(c) && fs.statSync(c).isFile());
}

function main() {
  const sim = semSim ? { api: null, erro: "desligado por --sem-sim" } : carregarSimulador(simuladorPedido);
  if (!semSim) {
    if (sim.api) console.log("simulador: " + sim.de + " (carregado por " + sim.como + ")");
    else console.log("simulador ausente: " + sim.erro + " — as metas serão só avisadas");
  }
  if (NIVEIS) console.log("NIVEIS: " + NIVEIS.size + " páginas em assets/site.js");
  console.log("");

  let totFalha = 0, totAviso = 0, totOk = 0, faltando = 0;
  const ruins = [];
  for (const p of paginas) {
    const arq = acharArquivo(p);
    console.log("== " + p);
    if (!arq) {
      console.log("  FALHA  página não encontrada (mandou o caminho certo?)");
      faltando++;
      ruins.push(p);
      continue;
    }
    let r;
    try {
      r = testarPagina(arq, sim);
    } catch (e) {
      console.log("  FALHA  erro do testador: " + (e && e.stack || e));
      totFalha++;
      ruins.push(p);
      continue;
    }
    const c = { ok: 0, FALHA: 0, aviso: 0 };
    for (const it of r.itens) {
      c[it.grav]++;
      if (quieto && it.grav === "ok") continue;
      console.log("  " + (it.grav + "      ").slice(0, 6) + " linha " + it.linha + ": " + String(it.msg).replace(/\n/g, "↵"));
    }
    console.log("  -> " + c.ok + " ok, " + c.FALHA + " FALHA, " + c.aviso + " aviso · " +
      r.caixas + " caixa(s) · " + r.palavras + " palavras · página de " + r.tipo);
    totOk += c.ok; totFalha += c.FALHA; totAviso += c.aviso;
    if (c.FALHA) ruins.push(p);
  }

  if (paginas.length > 1)
    console.log("\nTOTAL: " + paginas.length + " página(s), " + totOk + " ok, " + totFalha + " FALHA, " + totAviso + " aviso" +
      (ruins.length ? "\ncom FALHA: " + ruins.join(" ") : ""));
  else if (!quieto)
    console.log("");
  process.exitCode = faltando ? 2 : totFalha ? 1 : 0;
}

main();
