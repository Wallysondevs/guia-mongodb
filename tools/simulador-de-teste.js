#!/usr/bin/env node
/* simulador-de-teste.js — NÃO É O SIMULADOR DO SITE.
 *
 * É um DUPLO DE TESTE, de brinquedo, que só cumpre o contrato do CONTRIBUINDO §3
 *   globalThis.__mongoshsim.executar(codigo) -> { ok, saida, erro }
 * com um punhado de comandos sobre o banco padrão da §4. Ele existe para o
 * tools/testar-missoes.js poder ser exercitado (e provado) enquanto o
 * assets/mongoshsim.js de verdade está sendo escrito por outro agente:
 *
 *   node tools/testar-missoes.js --simulador tools/simulador-de-teste.js pagina.html
 *
 * Não use este arquivo no site e não copie as saídas dele para uma aula:
 * a saída de verdade vem do mongod do laboratório (§6).
 */
"use strict";

function banco() {
  return {
    usuarios: [
      { _id: 1, nome: "Ana", idade: 28, cidade: "São Paulo", tags: ["dev", "leitura"], vip: true },
      { _id: 2, nome: "Bruno", idade: 34, cidade: "Rio de Janeiro", tags: ["dev", "musica"] },
      { _id: 3, nome: "Carla", idade: 25, cidade: "São Paulo", tags: ["design"], vip: true }
    ],
    produtos: [
      { _id: 1, nome: "Camiseta", preco: 49.9, estoque: 10, categoria: "roupa" },
      { _id: 2, nome: "Caneca", preco: 29.9, estoque: 0, categoria: "casa" },
      { _id: 3, nome: "Adesivo", preco: 5, estoque: 100, categoria: "casa" }
    ],
    pedidos: [
      { _id: 1, cliente: "Ana", status: "entregue", itens: [{ produto: "Camiseta", qtd: 1, preco: 49.9 }] },
      { _id: 2, cliente: "Bruno", status: "pendente", itens: [{ produto: "Caneca", qtd: 2, preco: 29.9 }] }
    ]
  };
}
let db = banco();
function resetar() { db = banco(); }

/* formata como o mongosh: aspas simples, chaves sem aspas */
function citar(v) {
  if (typeof v === "string") return "'" + v + "'";
  if (v === null) return "null";
  if (Array.isArray(v)) return "[ " + v.map(citar).join(", ") + " ]";
  if (typeof v === "object") {
    return "{ " + Object.keys(v).map((k) => k + ": " + citar(v[k])).join(", ") + " }";
  }
  return String(v);
}
function imprimir(docs) {
  if (!docs.length) return "";
  return "[\n  " + docs.map(citar).join(",\n  ") + "\n]";
}
function erro(msg) { return { ok: false, saida: "", erro: "MongoServerError: " + msg }; }

function casa(doc, filtro) {
  return Object.keys(filtro || {}).every((campo) => {
    const cond = filtro[campo];
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      if ("$gt" in cond) return Number(doc[campo]) > Number(cond.$gt);
      if ("$gte" in cond) return Number(doc[campo]) >= Number(cond.$gte);
      if ("$lt" in cond) return Number(doc[campo]) < Number(cond.$lt);
      if ("$eq" in cond) return doc[campo] === cond.$eq;
    }
    return doc[campo] === cond;
  });
}

function lerObjeto(texto) {
  // como no mongosh, o filtro é um objeto JavaScript: chaves sem aspas, texto com aspas
  let s = texto.trim().replace(/'/g, '"');
  s = s.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":');
  return JSON.parse(s);
}

function executar(codigo) {
  resetar();
  const cmd = String(codigo || "").trim().replace(/;+$/, "");
  if (!cmd) return { ok: true, saida: "", erro: "" };
  if ((cmd.match(/{/g) || []).length !== (cmd.match(/}/g) || []).length) {
    return { ok: false, saida: "", erro: 'SyntaxError: Unexpected token, expected "," (1:28)' };
  }
  const m = /^db\.([A-Za-z_][\w]*)\.(find|findOne|countDocuments)\(\s*(\{[^]*?\})?\s*\)$/.exec(cmd);
  if (!m) {
    if (/^db\.[\w]+\.(find|findOne|countDocuments)\(/.test(cmd))
      return { ok: false, saida: "", erro: "SyntaxError: Unexpected token: verifique as chaves e as aspas do filtro" };
    if (/^show\s+collections$/.test(cmd)) return { ok: true, saida: Object.keys(db).join("\n"), erro: "" };
    return erro("comando não suportado pelo duplo de teste: " + cmd.slice(0, 60));
  }
  const [, colecao, metodo, filtroTxt] = m;
  if (!db[colecao]) return { ok: true, saida: "", erro: "", aviso: "coleção vazia" };
  let filtro = {};
  if (filtroTxt) {
    try { filtro = lerObjeto(filtroTxt); } catch (e) {
      return { ok: false, saida: "", erro: "SyntaxError: Unexpected token em " + filtroTxt.slice(0, 40) };
    }
  }
  const achados = db[colecao].filter((d) => casa(d, filtro));
  if (metodo === "findOne") return { ok: true, saida: achados.length ? citar(achados[0]) : "null", erro: "" };
  if (metodo === "countDocuments") return { ok: true, saida: String(achados.length), erro: "" };
  return { ok: true, saida: imprimir(achados), erro: "" };
}

const API = { executar, resetar, banco: () => db };
if (typeof module !== "undefined" && module.exports) module.exports = API;   // Node (o testador)
if (typeof window !== "undefined") window.__mongoshsim = API;                // navegador (duplo de teste)
