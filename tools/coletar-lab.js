#!/usr/bin/env node
/* coletar-lab.js — colhe a saída REAL do mongosh do laboratório para os casos do
 * tools/testar-sim.js e grava tools/lab-fixtures.json.
 *
 *   cd ~/lab-mongo && ./bin/mongod --dbpath ./data --port 27017 --bind_ip 127.0.0.1 \
 *       --logpath ./log/mongod.log --fork
 *   node tools/coletar-lab.js                 # regrava tools/lab-fixtures.json
 *   node tools/coletar-lab.js --ver           # só mostra o que seria colhido
 *   LAB_PORTA=27040 node tools/coletar-lab.js # outro mongod (porta) com o mesmo seed.js
 *
 * O laboratório é achado em $LAB_MONGO (padrão: $HOME/lab-mongo) e precisa ter
 * bin/mongosh, bin/mongod e seed.js (o banco padrão da seção 4 do CONTRIBUINDO).
 * Cada caso começa com o banco recém-semeado, num mongosh interativo de verdade
 * (pty via `script`), porque só o modo interativo mostra prompt e Type "it" for more.
 *
 * Este arquivo NÃO é usado pelo site nem pelo tools/testar-sim.js: ele só existe para
 * provar de onde veio cada linha esperada. As fixtures ficam versionadas no repositório.
 */
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawnSync } = require("child_process");

const RAIZ = path.join(__dirname, "..");
const LAB = process.env.LAB_MONGO || path.join(os.homedir(), "lab-mongo");
const ARQ = path.join(__dirname, "lab-fixtures.json");
const MARCA = "@@@FIM@@@";
const PORTA = process.env.LAB_PORTA || "27017";
const URI = "mongodb://127.0.0.1:" + PORTA + "/loja";
const soVer = process.argv.indexOf("--ver") >= 0;

/* Os casos. Um por assunto do guia: leitura, escrita, agregação, índices, erro e shell.
   "cmd" é exatamente o que o aluno digita na caixa (pode ter várias linhas). */
const CASOS = [
  { id: "find-todos", cmd: "db.usuarios.find({})" },
  { id: "find-saopaulo", cmd: 'db.usuarios.find({ cidade: "São Paulo" })' },
  { id: "find-projecao", cmd: "db.usuarios.find({}, { nome: 1, _id: 0 })" },
  { id: "findone-inline", cmd: "db.usuarios.findOne({}, { nome: 1, _id: 0 })" },
  { id: "findone", cmd: 'db.usuarios.findOne({ nome: "Ana" })' },
  { id: "findone-null", cmd: 'db.usuarios.findOne({ nome: "Zeca" })' },
  { id: "find-sort", cmd: "db.usuarios.find({ idade: { $gte: 28 } }).sort({ idade: -1 })" },
  { id: "find-skip-limit", cmd: "db.usuarios.find({}).sort({ idade: 1 }).skip(1).limit(2)" },
  { id: "find-array", cmd: 'db.usuarios.find({ tags: "dev" })' },
  { id: "find-regex", cmd: "db.usuarios.find({ nome: /^A/ })" },
  { id: "produtos-filtro-projecao", cmd: "db.produtos.find({ preco: { $lt: 30 } }, { nome: 1, preco: 1, _id: 0 })" },
  { id: "count", cmd: 'db.usuarios.countDocuments({ cidade: "São Paulo" })' },
  { id: "distinct", cmd: 'db.usuarios.distinct("tags")' },
  { id: "insertone-objid", cmd: 'db.usuarios.insertOne({ nome: "Diego", idade: 41, cidade: "Recife", tags: [] })' },
  { id: "insertone-id4", cmd: 'db.usuarios.insertOne({ _id: 4, nome: "Diego" })' },
  { id: "insertone-multilinha", cmd: 'db.produtos.insertOne({\n  _id: 4,\n  nome: "Boné",\n  preco: 39.9,\n  estoque: 5,\n  categoria: "roupa"\n})' },
  { id: "insertmany", cmd: 'db.usuarios.insertMany([{ _id: 4, nome: "Diego" }, { _id: 5, nome: "Elisa" }])' },
  { id: "updateone", cmd: 'db.usuarios.updateOne({ nome: "Ana" }, { $set: { idade: 29 } })' },
  { id: "updatemany-inc", cmd: 'db.usuarios.updateMany({ cidade: "São Paulo" }, { $inc: { idade: 1 } })' },
  { id: "update-sem-mudanca", cmd: 'db.usuarios.updateMany({ cidade: "São Paulo" }, { $set: { cidade: "São Paulo" } })' },
  { id: "update-upsert", cmd: 'db.usuarios.updateOne({ nome: "Zeca" }, { $set: { cidade: "Recife", idade: 30 } }, { upsert: true })' },
  { id: "deleteone", cmd: "db.usuarios.deleteOne({ _id: 3 })" },
  { id: "deletemany", cmd: 'db.usuarios.deleteMany({ cidade: "São Paulo" })' },
  { id: "createindex", cmd: "db.produtos.createIndex({ nome: 1 })" },
  { id: "indices", cmd: "db.produtos.createIndex({ categoria: 1 })\ndb.produtos.getIndexes()" },
  { id: "aggregate-unwind-group", cmd: 'db.pedidos.aggregate([{ $unwind: "$itens" }, { $group: { _id: "$cliente", qtd: { $sum: "$itens.qtd" } } }, { $sort: { _id: 1 } }])' },
  { id: "aggregate-avg", cmd: 'db.produtos.aggregate([{ $group: { _id: "$categoria", media: { $avg: "$preco" } } }, { $sort: { _id: 1 } }])' },
  { id: "aggregate-count", cmd: 'db.usuarios.aggregate([{ $match: { cidade: "São Paulo" } }, { $count: "total" }])' },
  { id: "erro-e11000", cmd: 'db.usuarios.insertOne({ _id: 1, nome: "Zeca" })' },
  { id: "erro-operador", cmd: "db.usuarios.find({ idade: { $maior: 30 } })" },
  { id: "erro-reference", cmd: "usuario.find({})" },
  { id: "erro-exclusao-projecao", cmd: "db.usuarios.find({}, { nome: 1, idade: 0 })" },
  { id: "erro-sintaxe", cmd: 'db.usuarios.find({ nome: "Ana" }) )' },
  { id: "shell-show-collections", cmd: "show collections" },
  { id: "shell-db", cmd: "db" },
  { id: "shell-use", cmd: "use admin" },
  { id: "shell-use-depois", cmd: "use admin\ndb.getName()" },
  { id: "shell-show-dbs", cmd: "show dbs" },
  { id: "tipos-objectid", cmd: 'ObjectId("6b0760c98b9161797689b03d")' },
  { id: "tipos-isodate", cmd: 'ISODate("2024-03-01T12:00:00Z")' },
  { id: "find-elemmatch", cmd: 'db.pedidos.find({ itens: { $elemMatch: { qtd: { $gte: 2 } } } })' },
  { id: "estado-entre-linhas", cmd: 'db.produtos.updateOne({ nome: "Caneca" }, { $inc: { estoque: 5 } })\ndb.produtos.findOne({ nome: "Caneca" })' },
  { id: "paginacao", cmd: 'for (let i = 4; i <= 25; i++) db.usuarios.insertOne({ _id: i, nome: "A" + i })\ndb.usuarios.find({})\nit' }
];

/* --------------------------------------------------------------- a colheita */

const { spawn } = require("child_process");

const PROMPT = /^(loja|admin|config|local|test)> /;
const CONTINUA = /^\.\.\. /;

function semAnsi(s) {
  return String(s).replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "").replace(/\x00/g, "").replace(/\r/g, "");
}

function semear() {
  execFileSync(path.join(LAB, "bin/mongosh"), ["--quiet", URI, "seed.js"], { cwd: LAB, stdio: "pipe", timeout: 60000 });
}

/* Abre um mongosh interativo de verdade (pty via `script`), espera o primeiro prompt,
   manda o comando e sai. Sem corrida com o readline. */
function colher(cmd) {
  return new Promise((resolve, reject) => {
    const p = spawn("script", ["-q", "-c", "stty -echo; ./bin/mongosh --quiet " + URI, "/dev/null"], { cwd: LAB });
    let saida = "", enviado = false, terminou = false;
    const limite = setTimeout(() => {
      terminou = true;
      try { p.kill("SIGKILL"); } catch (e) { /* já morreu */ }
      reject(new Error("tempo esgotado colhendo: " + cmd));
    }, 30000);

    p.stdout.on("data", (pedaco) => {
      saida += pedaco.toString("utf8");
      if (!enviado && /^(loja|admin|config|local|test)> $/m.test(semAnsi(saida))) {
        enviado = true;
        setTimeout(() => { try { p.stdin.write(cmd + "\nexit\n"); } catch (e) { /* processo saiu */ } }, 350);
      }
    });
    p.on("error", (e) => { clearTimeout(limite); if (!terminou) { terminou = true; reject(e); } });
    p.on("close", () => {
      clearTimeout(limite);
      if (terminou) return;
      terminou = true;
      resolve(saida);
    });
  });
}

function extrair(bruto) {
  const linhas = semAnsi(bruto).split("\n");
  const inicio = linhas.findIndex((l) => PROMPT.test(l));
  if (inicio < 0) throw new Error("não achei o prompt do mongosh na saída");
  return linhas.slice(inicio)
    .filter((l) => !PROMPT.test(l) && !CONTINUA.test(l) && l.indexOf("Session terminated") !== 0)
    .join("\n")
    .replace(/^\n+|\n+$/g, "");
}

/* ------------------------------------------------------------------- main */

if (!fs.existsSync(path.join(LAB, "bin/mongosh"))) {
  console.error("laboratório não encontrado em " + LAB + " (defina LAB_MONGO)");
  process.exit(2);
}

(async function main() {
  const fixtures = [];
  for (const caso of CASOS) {
    semear();
    const saida = extrair(await colher(caso.cmd));
    fixtures.push({ id: caso.id, cmd: caso.cmd, real: saida });
    console.log((soVer ? "  " : "colhido ") + caso.id.padEnd(28) + saida.split("\n").length + " linha(s)");
  }
  if (soVer) return;
  fs.writeFileSync(ARQ, JSON.stringify(fixtures, null, 2) + "\n");
  console.log("\n" + fixtures.length + " casos gravados em " + path.relative(RAIZ, ARQ));
})().catch((e) => { console.error(e.message || e); process.exit(1); });
