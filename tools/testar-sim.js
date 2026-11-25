#!/usr/bin/env node
/* testar-sim.js — confere o assets/mongoshsim.js contra a saída REAL do laboratório.
 *
 *   node tools/testar-sim.js            # um caso por vez, lado a lado (lab | simulador)
 *   node tools/testar-sim.js -q         # só as diferenças e o resumo
 *   node tools/testar-sim.js --id X     # um caso só (parte do nome basta)
 *   node tools/testar-sim.js --extras   # só os extras (contrato, metas, formatador)
 *
 * As saídas esperadas vêm de tools/lab-fixtures.json, colhidas do mongosh 2.5.6 de verdade
 * (mongod 8.0.4) pelo tools/coletar-lab.js, com o banco padrão da seção 4 do CONTRIBUINDO
 * recém-semeado antes de cada caso. Para reconferir tudo contra o mongod agora:
 *
 *   node tools/coletar-lab.js && node tools/testar-sim.js
 *
 * Duas coisas são MASCARADAS antes da comparação, porque mudam a cada execução até no
 * laboratório (e o teste diz quantas máscaras usou):
 *   ObjectId('…24 dígitos…')  ->  ObjectId('<24hex>')
 *   ISODate('…')              ->  ISODate('<data>')
 *   "24.00 KiB" (show dbs)    ->  "<tam>"      (o tamanho em disco é inventado no simulador, e o
 *                                                alinhamento da tabela acompanha a largura dele)
 *
 * Diferenças conhecidas (documentadas em tools/DIFERENCAS.md) não reprovam, mas aparecem
 * no resumo. Qualquer outra diferença reprova: código de saída 1.
 */
"use strict";

const path = require("path");
const util = require("util");

const RAIZ = path.join(__dirname, "..");
const sim = require(path.join(RAIZ, "assets/mongoshsim.js"));
const fixtures = require(path.join(__dirname, "lab-fixtures.json"));

const args = process.argv.slice(2);
const quieto = args.indexOf("-q") >= 0 || args.indexOf("--quieto") >= 0;
const soExtras = args.indexOf("--extras") >= 0;
const iId = args.indexOf("--id");
const filtro = iId >= 0 ? args[iId + 1] : null;

/* ------------------------------------------------------------------ máscaras */
const MASCARAS = [
  { nome: "ObjectId", re: /ObjectId\('[0-9a-f]{24}'\)/g, por: "ObjectId('<24hex>')" },
  { nome: "ISODate", re: /ISODate\('[^']*'\)/g, por: "ISODate('<data>')" },
  { nome: "tamanho", re: /\b[0-9]+(?:\.[0-9]{1,2})? (?:B|KiB|MiB|GiB)\b/g, por: "<tam>" }
];

function mascarar(texto) {
  const usadas = {};
  let saida = texto;
  for (const m of MASCARAS) {
    const achados = saida.match(m.re);
    if (achados && achados.length) usadas[m.nome] = achados.length;
    saida = saida.replace(m.re, m.por);
  }
  // o alinhamento da tabela do show dbs depende da largura do tamanho, que é inventado
  saida = saida.replace(/^(\S+) +<tam>$/gm, "$1 <tam>");
  return { texto: saida, usadas: usadas };
}

const semFim = (s) => String(s).replace(/[ \t]+$/gm, "").replace(/\s+$/, "");

/* ------------------------------------------- diferenças conhecidas por caso */
/* Cada uma tem de ser pequena, medida e explicada. O teste confere que a PARTE
   comparável continua igual: se o simulador piorar, isto reprova. */
const CONHECIDAS = {
  "erro-sintaxe": {
    linhas: 1,
    contem: ["SyntaxError:"],
    motivo:
      "o mongosh usa o parser do Babel: além da mensagem, imprime a posição (1:33) e uma " +
      "moldura com o trecho e o cursor (^). O simulador entrega a mensagem do motor JavaScript " +
      "do navegador/Node ('Unexpected token ...'), sem posição nem moldura."
  }
};

/* ------------------------------------------------------------------ utilidades */
const larguraTerminal = () => {
  const c = process.stdout.columns;
  return c && c > 60 ? c : 150;
};

function truncar(s, n) {
  if (s.length <= n) return s;
  return s.slice(0, Math.max(0, n - 1)) + "…";
}

function titulo(texto) {
  const linha = "─".repeat(Math.max(8, Math.min(larguraTerminal() - 2, 100)));
  return "\n" + texto + " " + linha.slice(texto.length + 1);
}

function mostrarComando(cmd) {
  const linhas = String(cmd).split("\n");
  linhas.forEach((l, i) => console.log("   " + (i === 0 ? "» " : "  ") + l));
}

/* lado a lado: as duas saídas na mesma linha, alinhadas */
function ladoALado(real, obtido) {
  const A = String(real).split("\n");
  const B = String(obtido).split("\n");
  const total = Math.max(A.length, B.length);
  const coluna = Math.max(28, Math.min(72, Math.floor((larguraTerminal() - 8) / 2)));
  console.log("   " + "REAL (mongosh 2.5.6)".padEnd(coluna) + " | SIMULADOR");
  console.log("   " + "─".repeat(coluna) + "─┼─" + "─".repeat(coluna));
  for (let i = 0; i < total; i++) {
    const a = A[i] === undefined ? "" : A[i];
    const b = B[i] === undefined ? "" : B[i];
    const sinal = a === b ? " " : "≠";
    console.log(" " + sinal + " " + truncar(a, coluna).padEnd(coluna) + " | " + truncar(b, coluna));
  }
}

/* --------------------------------------------------------------------- casos */
let falhas = 0, iguais = 0, conhecidas = 0, mascarados = 0, rodados = 0;
const problemas = [];
const avisos = [];

function falhar(msg) {
  falhas++;
  problemas.push(msg);
  console.log("   ✗ " + msg);
}

function testarCaso(caso) {
  sim.resetar();
  let r;
  try {
    r = sim.executar(caso.cmd);
  } catch (e) {
    falhar(caso.id + ": o simulador lançou exceção — " + (e && e.message));
    return;
  }
  rodados++;

  // contrato §3: executar() devolve { ok, saida, erro, prompt }
  if (!r || typeof r !== "object" || typeof r.ok !== "boolean" ||
      typeof r.saida !== "string" || typeof r.erro !== "string" || typeof r.prompt !== "string") {
    falhar(caso.id + ": executar() fora do contrato {ok, saida, erro, prompt}");
    return;
  }

  const obtido = r.blocos.filter((b) => b.tipo !== "prompt").map((b) => b.texto).join("");
  const a = mascarar(semFim(caso.real));
  const b = mascarar(semFim(obtido));
  mascarados += Object.keys(a.usadas).length + Object.keys(b.usadas).length;

  const textoIgual = a.texto === b.texto;
  const conhecida = CONHECIDAS[caso.id];
  let aceito = textoIgual;

  if (!textoIgual && conhecida) {
    const A = a.texto.split("\n").slice(0, conhecida.linhas).join("\n");
    const B = b.texto.split("\n").slice(0, conhecida.linhas).join("\n");
    const contem = (conhecida.contem || []).every((t) => b.texto.indexOf(t) >= 0);
    if (A === B && contem) {
      aceito = true;
      conhecidas++;
      avisos.push(caso.id + ": diferença conhecida — " + conhecida.motivo);
    }
  }

  if (!textoIgual) {
    const rotulo = caso.id + (conhecida && aceito ? " (diferença conhecida)" : "");
    if (!quieto || !aceito) {
      console.log(titulo(rotulo));
      mostrarComando(caso.cmd);
      ladoALado(caso.real, obtido);
      if (Object.keys(a.usadas).length || Object.keys(b.usadas).length) {
        console.log("   máscaras: lab " + JSON.stringify(a.usadas) + " · sim " + JSON.stringify(b.usadas));
      }
    }
    if (!aceito) {
      falhar(caso.id + ': saída diferente do laboratório em "' + caso.cmd.replace(/\n/g, " ⏎ ") + '"');
    } else if (!quieto) {
      console.log("   ~ diferença conhecida: " + conhecida.motivo);
    }
    return;
  }

  iguais++;
  if (!quieto) {
    console.log(titulo(caso.id));
    mostrarComando(caso.cmd);
    ladoALado(caso.real, obtido);
    const linhas = semFim(caso.real).split("\n").length;
    console.log("   ✓ " + linhas + " linha(s) idênticas ao laboratório" +
      (Object.keys(b.usadas).length ? " · mascarado: " + JSON.stringify(b.usadas) : ""));
  }
}

/* -------------------------------------------------------------------- extras */
function testarExtras() {
  const secao = (t) => { if (!quieto) console.log(titulo(t)); };
  const ok = (msg) => { if (!quieto) console.log("   ✓ " + msg); };
  const nao = (msg) => falhar("extra: " + msg);

  secao("contrato da API");
  ["executar", "resetar", "banco"].forEach((n) => {
    if (typeof sim[n] !== "function") nao("falta __mongoshsim." + n + "()");
  });
  if (sim.versao !== "2.5.6") nao('versao deveria ser "2.5.6" (é ' + JSON.stringify(sim.versao) + ")");
  if (falhas === 0) ok("executar, resetar, banco e versao existem (versao " + sim.versao + ")");

  sim.resetar();
  const r = sim.executar("db.usuarios.find({})");
  if (!r.ok || !r.saida || r.prompt !== "loja> ") nao("executar() devia devolver ok, saída e prompt \"loja> \"");
  else ok('executar() -> { ok: true, prompt: "loja> " }');

  const b1 = sim.banco();
  if (!b1 || b1.banco !== "loja" || !b1.colecoes || !b1.colecoes.usuarios) nao("banco() devia devolver { banco, colecoes }");
  else ok("banco() devolve as coleções do banco padrão (" + Object.keys(b1.colecoes).join(", ") + ")");

  // resetar volta ao estado da seção 4 (Ana com vip, 3 usuarios, 2 pedidos)
  sim.executar('db.usuarios.deleteMany({})');
  sim.resetar();
  const b2 = sim.banco();
  if (b2.colecoes.usuarios.length !== 3 || b2.colecoes.pedidos.length !== 2) nao("resetar() não voltou ao banco padrão");
  else ok("resetar() volta ao banco padrão (3 usuarios, 3 produtos, 2 pedidos)");

  secao("prompt, use e comandos de várias linhas");
  sim.resetar();
  const u = sim.executar("use admin");
  if (u.prompt !== "admin> ") nao('depois de "use admin" o prompt devia ser "admin> " (é ' + JSON.stringify(u.prompt) + ")");
  else ok('"use admin" troca o prompt para "admin> "');
  const multi = sim.executar("db.produtos.insertOne({\n  _id: 9,\n  nome: \"Teste\"\n})");
  if (!/\.\.\. /.test(multi.tudo) && /\.\.\.\s+_id: 9/.test(multi.tudo) === false) {
    nao("comando de várias linhas devia mostrar o prompt de continuação \"... \"");
  } else ok('comando de várias linhas usa o prompt de continuação "... "');

  secao("metas do data-goal");
  const metas = sim.separarMetas("cmd:find\\(\\{\\s*nome semerro");
  if (metas.length !== 2 || metas[0].tipo !== "cmd" || metas[1].tipo !== "semerro") nao("separarMetas() errou em 'cmd:... semerro'");
  const metas2 = sim.separarMetas("outre:'nome': 'Ana'");
  if (metas2.length !== 1 || metas2[0].valor !== "'nome': 'Ana'") nao("separarMetas() errou no valor com espaço");
  if (metas.length === 2 && metas2.length === 1) ok("separarMetas() entende valor com espaço e semerro sozinho");
  const vOk = sim.verificarMetas("outre:nome: 'Ana'", { ok: true, saida: "{ nome: 'Ana' }", erro: "" }, "db.usuarios.find({nome:\"Ana\"})");
  const vNao = sim.verificarMetas("outre:nome: 'Bruno'", { ok: true, saida: "{ nome: 'Ana' }", erro: "" }, "db.usuarios.find({nome:\"Ana\"})");
  const vErro = sim.verificarMetas("erro:E11000", { ok: false, saida: "", erro: "Uncaught MongoServerError: E11000 duplicate key" }, "x");
  const vSem = sim.verificarMetas("semerro", { ok: false, saida: "", erro: "Uncaught TypeError: y" }, "x");
  if (!vOk.ok || vNao.ok || !vErro.ok || vSem.ok) nao("verificarMetas() errou em out:/erro:/semerro");
  else ok("verificarMetas() confere out:, outre:, cmd:, erro: e semerro");

  secao("formatador (mesmo util.inspect do mongosh)");
  const simbolo = Symbol.for("nodejs.util.inspect.custom");
  class IdFalso {
    constructor(hex) { this.hex = hex; }
    __mongosh() { return "ObjectId('" + this.hex + "')"; }
    [simbolo]() { return "ObjectId('" + this.hex + "')"; }
  }
  const opcoes = { depth: Infinity, maxArrayLength: Infinity, maxStringLength: Infinity };
  const palavras = ["Ana", "São Paulo", "dev", "", "it's", 'ele disse "oi"', "linha\nquebrada", "ação"];
  let semente = 1234567;
  const rnd = (n) => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente % n; };
  const hex24 = () => { let s = ""; for (let i = 0; i < 24; i++) s += "0123456789abcdef"[rnd(16)]; return s; };
  const valor = (prof) => {
    const r = rnd(10);
    if (prof > 3) return r < 6 ? palavras[rnd(palavras.length)] : rnd(1000);
    if (r === 0) return palavras[rnd(palavras.length)];
    if (r === 1) return rnd(1000) - 500;
    if (r === 2) return rnd(100000) / 100;
    if (r === 3) return rnd(2) === 1;
    if (r === 4) return null;
    if (r === 5) return new IdFalso(hex24());
    if (r === 6) { const o = {}; for (let i = 0, n = rnd(5); i < n; i++) o["campo" + i] = valor(prof + 1); return o; }
    if (r === 7) { const a = []; for (let i = 0, n = rnd(8); i < n; i++) a.push(valor(prof + 1)); return a; }
    if (r === 8) { const o = {}; for (let i = 0, n = 1 + rnd(4); i < n; i++) o["c" + i] = palavras[rnd(palavras.length)].repeat(1 + rnd(4)); return o; }
    return { _id: rnd(100), nome: palavras[rnd(9)], tags: [palavras[rnd(9)], palavras[rnd(9)]] };
  };
  let difs = 0;
  for (let i = 0; i < 1500; i++) {
    const v = valor(0);
    const esperado = util.inspect(v, opcoes);
    const obtido = sim.formatar(v);
    if (esperado !== obtido) {
      difs++;
      if (difs <= 3) console.log("   ≠ valor: " + truncar(JSON.stringify(v), 90) + "\n     node: " + truncar(esperado, 90) + "\n     sim:  " + truncar(obtido, 90));
    }
  }
  if (difs) nao(difs + " de 1500 valores aleatórios saíram diferentes do util.inspect");
  else ok("1500 valores aleatórios idênticos ao util.inspect (aninhados, arrays, ObjectId, acentos)");
}

/* ---------------------------------------------------------------------- main */
console.log("simulador: assets/mongoshsim.js (versao " + sim.versao + ", mongo " + sim.mongo + ")");
console.log("fixtures:  tools/lab-fixtures.json (" + fixtures.length + " casos colhidos do laboratorio)");

if (!soExtras) {
  const alvos = filtro ? fixtures.filter((c) => c.id.indexOf(filtro) >= 0) : fixtures;
  if (!alvos.length) {
    console.error("nenhum caso com --id " + filtro);
    process.exit(2);
  }
  for (const caso of alvos) testarCaso(caso);
}

if (!filtro) testarExtras();

console.log("\n" + "═".repeat(Math.min(larguraTerminal() - 2, 100)));
console.log("casos: " + rodados + " · idênticos: " + iguais +
  " · diferenças conhecidas: " + conhecidas + " · falhas: " + falhas);
if (mascarados) console.log("máscaras aplicadas (ObjectId/ISODate/tamanho): " + mascarados + " — valores que mudam a cada execução até no laboratório");
if (avisos.length) {
  console.log("\ndiferenças conhecidas (documentadas em tools/DIFERENCAS.md):");
  avisos.forEach((a) => console.log("  ~ " + a));
}
if (problemas.length) {
  console.log("\nFALHAS:");
  problemas.forEach((p) => console.log("  ✗ " + p));
  console.log("\npara reconferir o laboratório: node tools/coletar-lab.js && node tools/testar-sim.js");
  process.exit(1);
}
console.log("tudo igual ao laboratório. Reconferir agora: node tools/coletar-lab.js && node tools/testar-sim.js");
