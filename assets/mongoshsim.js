/* ============================================================================
   mongoshsim.js — simulador do mongosh 2.5.6 para o Guia MongoDB
   ----------------------------------------------------------------------------
   Roda em DOIS lugares, sem dependências e sem rede:
     • navegador — monta as caixas <div class="trymongosh" data-goal="...">
       (o assets/site.js injeta este arquivo quando a página tem uma caixa);
     • Node — `node tools/testar-sim.js` usa globalThis.__mongoshsim.executar().

   API:
     __mongoshsim.executar(codigo) -> { ok, saida, erro, prompt, tudo, blocos }
     __mongoshsim.resetar()        -> volta ao banco padrão (loja, seção 4)
     __mongoshsim.banco()          -> cópia do estado { banco, colecoes }
     __mongoshsim.versao           -> "2.5.6"
     __mongoshsim.criarSessao()    -> sessão independente (cada caixa tem a sua)

   A formatação da saída foi calibrada contra o mongosh 2.5.6 do laboratório
   (mongod 8.0.4). O que o simulador não reproduz está listado em
   tools/DIFERENCAS.md — leia antes de escrever uma aula que dependa disso.
   ========================================================================= */
(function (raiz) {
  "use strict";

  var MONGOSH_VERSAO = "2.5.6";
  var MONGO_VERSAO = "8.0.4";
  var BANCO_PADRAO = "loja";

  // O mongosh imprime documentos com util.inspect({depth: Infinity,
  // maxArrayLength: Infinity, maxStringLength: Infinity}) e os defaults do
  // Node: breakLength 80 e compact 3. Estes números vieram do laboratório
  // (71 caracteres cabem numa linha; 72 quebram).
  var LARGURA = 80;
  var COMPACTO = 3;
  var PAGINA_CURSOR = 20; // documentos antes de Type "it" for more

  /* ==========================================================================
     1. Tipos parecidos com os do BSON (só o que aparece nas aulas)
     ========================================================================== */

  function hex(n, tam) {
    var s = n.toString(16);
    while (s.length < tam) s = "0" + s;
    return s.slice(-tam);
  }

  // 24 dígitos hexadecimais: 4 de tempo + 5 "de máquina" + 3 de contador
  var maquinaObjId = (function () {
    var s = "";
    for (var i = 0; i < 10; i++) s += hex(Math.floor(Math.random() * 16), 1);
    return s;
  })();
  var contadorObjId = 0;

  function novoHexObjId() {
    var ts = Math.floor(Date.now() / 1000);
    return hex(ts, 8) + maquinaObjId + hex(contadorObjId++, 6);
  }

  function ObjectId(hexadecimal) {
    if (!(this instanceof ObjectId)) return new ObjectId(hexadecimal);
    if (hexadecimal === undefined || hexadecimal === null) {
      this.hex = novoHexObjId();
    } else if (hexadecimal instanceof ObjectId) {
      this.hex = hexadecimal.hex;
    } else {
      var s = String(hexadecimal).toLowerCase();
      if (!/^[0-9a-f]{24}$/.test(s)) {
        throw new Error("Argument passed in must be a string of 12 bytes or a string of 24 hex characters, or a 12 byte buffer, got " + JSON.stringify(String(hexadecimal)));
      }
      this.hex = s;
    }
  }
  ObjectId.prototype.toString = function () { return this.hex; };
  ObjectId.prototype.toHexString = function () { return this.hex; };
  ObjectId.prototype.toJSON = function () { return this.hex; };
  ObjectId.prototype.equals = function (outro) { return outro instanceof ObjectId && outro.hex === this.hex; };
  ObjectId.prototype.getTimestamp = function () { return new Date(parseInt(this.hex.slice(0, 8), 16) * 1000); };
  ObjectId.prototype.__mongosh = function () { return "ObjectId('" + this.hex + "')"; };
  ObjectId.isValid = function (v) { return v instanceof ObjectId || (typeof v === "string" && /^[0-9a-f]{24}$/i.test(v)); };

  function Long(valor) {
    if (!(this instanceof Long)) return new Long(valor);
    this.valor = Number(valor);
  }
  Long.prototype.toString = function () { return String(this.valor); };
  Long.prototype.valueOf = function () { return this.valor; };
  Long.prototype.__mongosh = function () { return "Long('" + this.valor + "')"; };

  function Decimal128(valor) {
    if (!(this instanceof Decimal128)) return new Decimal128(valor);
    this.valor = String(valor);
  }
  Decimal128.prototype.toString = function () { return this.valor; };
  Decimal128.prototype.__mongosh = function () { return "Decimal128('" + this.valor + "')"; };

  // ISODate() é só um Date no mongosh; o Date é impresso como ISODate('...')
  function ISODate(texto) {
    if (texto === undefined) return new Date();
    if (texto instanceof Date) return new Date(texto.getTime());
    if (typeof texto === "number") return new Date(texto);
    return new Date(String(texto));
  }

  /* ==========================================================================
     2. Impressão de valores — porte reduzido do util.inspect do Node 22
        (é o mesmo formatador que o mongosh usa; ver tools/DIFERENCAS.md)
     ========================================================================== */

  function repetir(s, n) {
    var r = "";
    while (n-- > 0) r += s;
    return r;
  }

  // strEscape() do Node: aspas simples, duplas ou crase, o que escapar menos
  function escaparTexto(s, aspas) {
    var base = String(s).replace(/[\x00-\x1f\x5c\x7f-\x9f]/g, function (c) {
      switch (c) {
        case "\\": return "\\\\";
        case "\b": return "\\b";
        case "\t": return "\\t";
        case "\n": return "\\n";
        case "\f": return "\\f";
        case "\r": return "\\r";
        case "\v": return "\\v";
        default:
          return "\\x" + (c.charCodeAt(0) < 16 ? "0" : "") + c.charCodeAt(0).toString(16);
      }
    });
    if (aspas === "'") base = base.replace(/'/g, "\\'");
    return base;
  }

  function entreAspas(s) {
    var texto = String(s);
    var aspas = "'";
    if (texto.indexOf("'") !== -1) {
      if (texto.indexOf('"') === -1) aspas = '"';
      else if (texto.indexOf("`") === -1 && texto.indexOf("${") === -1) aspas = "`";
    }
    return aspas + escaparTexto(texto, aspas) + aspas;
  }

  function formatarNumero(n) {
    if (n !== n) return "NaN";
    if (n === Infinity) return "Infinity";
    if (n === -Infinity) return "-Infinity";
    if (n === 0 && 1 / n === -Infinity) return "-0";
    return String(n);
  }

  var RE_CHAVE_SIMPLES = /^[a-zA-Z_][a-zA-Z_0-9]*$/;

  function formatarValor(ctx, valor, profundidade) {
    if (valor === null) return "null";
    var tipo = typeof valor;
    if (tipo === "string") return entreAspas(valor);
    if (tipo === "number") return formatarNumero(valor);
    if (tipo === "boolean") return valor ? "true" : "false";
    if (tipo === "undefined") return "undefined";
    if (tipo === "bigint") return String(valor) + "n";
    if (tipo === "symbol") return String(valor);
    if (tipo === "function") return "[Function: " + (valor.name || "(anonymous)") + "]";
    if (valor instanceof Date) {
      return "ISODate('" + (isNaN(valor.getTime()) ? String(valor) : valor.toISOString()) + "')";
    }
    if (typeof valor.__mongosh === "function") {
      // um Proxy (db.usuarios, por exemplo) pode não ter representação própria:
      // nesse caso segue para o formato genérico em vez de estourar.
      try { return valor.__mongosh(); } catch (e) { /* cai no formatarContainer */ }
    }
    if (valor instanceof RegExp) return String(valor);
    if (ctx.vistos.indexOf(valor) !== -1) return "[Circular *1]";
    return formatarContainer(ctx, valor, profundidade);
  }

  function formatarPropriedade(ctx, objeto, chave, tipo, profundidade) {
    var nome = "";
    if (tipo !== "array") {
      if (typeof chave === "symbol") {
        nome = "[" + String(chave) + "]";
      } else if (chave === "__proto__") {
        nome = "['__proto__']";
      } else if (RE_CHAVE_SIMPLES.test(chave)) {
        nome = chave;
      } else {
        nome = entreAspas(chave);
      }
    }
    var nivelSalvo = ctx.nivel;
    ctx.nivel += 2; // compact 3 (número) => diff 2
    var texto = formatarValor(ctx, objeto[chave], profundidade);
    ctx.nivel = nivelSalvo;
    if (tipo === "array") return texto;
    return nome + ": " + texto;
  }

  function formatarContainer(ctx, valor, profundidade) {
    var ehArray = Array.isArray(valor);
    var braces = ehArray ? ["[", "]"] : ["{", "}"];
    var chaves = ehArray ? null : Object.keys(valor);
    if (ehArray && valor.length === 0) return "[]";
    if (!ehArray && chaves.length === 0) return "{}";

    var nivelSalvo = ctx.nivel;
    var prof = profundidade + 1;      // recurseTimes += 1
    ctx.currentDepth = prof;
    ctx.vistos.push(valor);
    var saida = [], i;
    if (ehArray) {
      for (i = 0; i < valor.length; i++) {
        saida.push(formatarPropriedade(ctx, valor, i, "array", prof));
      }
    } else {
      for (i = 0; i < chaves.length; i++) {
        saida.push(formatarPropriedade(ctx, valor, chaves[i], "objeto", prof));
      }
    }
    ctx.vistos.pop();
    ctx.nivel = nivelSalvo;
    return reduzirParaUmaLinha(ctx, saida, "", braces, ehArray ? "array" : "objeto", valor, prof);
  }

  function abaixoDoLimite(ctx, saida, inicio, base) {
    var total = saida.length + inicio;
    if (total + saida.length > ctx.breakLength) return false;
    for (var i = 0; i < saida.length; i++) {
      total += saida[i].length;
      if (total > ctx.breakLength) return false;
    }
    return base === "" || base.indexOf("\n") === -1;
  }

  // groupArrayElements() do Node: alinha arrays longos em colunas
  function agruparElementos(ctx, saida, valor) {
    var total = 0, maior = 0, i = 0;
    var n = saida.length;
    var espaco = 2;
    var larguras = [], larguraLinha = [];
    for (i = 0; i < n; i++) {
      var largura = saida[i].length;
      larguras[i] = largura;
      total += largura + espaco;
      if (maior < largura) maior = largura;
    }
    var maximo = maior + espaco;
    if (!(maximo * 3 + ctx.nivel < ctx.breakLength && (total / maximo > 5 || maior <= 6))) return saida;

    var vies = Math.sqrt(maximo - total / saida.length);
    var maxViesado = Math.max(maximo - 3 - vies, 1);
    var colunas = Math.min(
      Math.round(Math.sqrt(2.5 * maxViesado * n) / maxViesado),
      Math.floor((ctx.breakLength - ctx.nivel) / maximo),
      ctx.compact * 4,
      15
    );
    if (colunas <= 1) return saida;

    for (i = 0; i < colunas; i++) {
      var linha = 0;
      for (var j = i; j < saida.length; j += colunas) {
        if (larguras[j] > linha) linha = larguras[j];
      }
      larguraLinha[i] = linha + espaco;
    }

    var alinharNoFim = false; // padStart só quando todos são números
    for (i = 0; i < saida.length; i++) {
      if (typeof valor[i] !== "number" && typeof valor[i] !== "bigint") { alinharNoFim = true; break; }
    }

    var resultado = [];
    for (i = 0; i < n; i += colunas) {
      var limite = Math.min(i + colunas, n);
      var texto = "";
      var k = i;
      for (; k < limite - 1; k++) {
        var preenchimento = larguraLinha[k - i] + saida[k].length - larguras[k];
        texto += preencher(saida[k] + ", ", preenchimento, alinharNoFim);
      }
      if (alinharNoFim) {
        texto += saida[k];
      } else {
        var pad = larguraLinha[k - i] + saida[k].length - larguras[k] - espaco;
        texto += preencher(saida[k], pad, false);
      }
      resultado.push(texto);
    }
    return resultado;
  }

  function preencher(s, tamanho, noFim) {
    if (s.length >= tamanho) return s;
    var sobra = repetir(" ", tamanho - s.length);
    return noFim ? s + sobra : sobra + s;
  }

  function reduzirParaUmaLinha(ctx, saida, base, braces, extras, valor, recurse) {
    // compact = 3 (número >= 1)
    var entradas = saida.length;
    if (extras === "array" && entradas > 6) saida = agruparElementos(ctx, saida, valor);
    if (ctx.currentDepth - recurse < ctx.compact && entradas === saida.length) {
      var inicio = saida.length + ctx.nivel + braces[0].length + base.length + 10;
      if (abaixoDoLimite(ctx, saida, inicio, base)) {
        var juntas = saida.join(", ");
        if (juntas.indexOf("\n") === -1) {
          return (base ? base + " " : "") + braces[0] + " " + juntas + " " + braces[1];
        }
      }
    }
    var indentacao = "\n" + repetir(" ", ctx.nivel);
    return (base ? base + " " : "") + braces[0] + indentacao + "  " +
      saida.join("," + indentacao + "  ") + indentacao + braces[1];
  }

  // imprime um valor como o mongosh imprime o resultado de uma linha
  function formatar(valor) {
    var ctx = {
      breakLength: LARGURA,
      compact: COMPACTO,
      nivel: 0,
      depth: Infinity,
      currentDepth: 0,
      vistos: []
    };
    return formatarValor(ctx, valor, 0);
  }

  // Formatação própria da mensagem de dupKey do Mongo: { _id: 1 }
  function valorDupKey(v) {
    if (typeof v === "string") return "\"" + v + "\"";
    if (v === null) return "null";
    if (v === undefined) return "undefined";
    if (v instanceof ObjectId) return "ObjectId('" + v.hex + "')";
    if (typeof v === "number" || typeof v === "boolean") return String(v);
    if (v instanceof Date) return "new Date(" + v.getTime() + ")";
    return formatar(v);
  }

  function chaveDupKey(chave) {
    var partes = Object.keys(chave).map(function (k) { return k + ": " + valorDupKey(chave[k]); });
    return "{ " + partes.join(", ") + " }";
  }

  /* ==========================================================================
     3. Banco padrão (CONTRIBUINDO.md, seção 4) — a única fonte de dados
     ========================================================================== */

  function bancoPadrao() {
    return {
      usuarios: [
        { _id: 1, nome: "Ana", idade: 28, cidade: "São Paulo", tags: ["dev", "leitura"], vip: true },
        { _id: 2, nome: "Bruno", idade: 34, cidade: "Rio de Janeiro", tags: ["dev", "musica"] },
        { _id: 3, nome: "Carla", idade: 25, cidade: "São Paulo", tags: ["design"] }
      ],
      produtos: [
        { _id: 1, nome: "Camiseta", preco: 49.9, estoque: 10, categoria: "roupa" },
        { _id: 2, nome: "Caneca", preco: 29.9, estoque: 0, categoria: "casa" },
        { _id: 3, nome: "Adesivo", preco: 5.0, estoque: 100, categoria: "casa" }
      ],
      pedidos: [
        { _id: 1, cliente: "Ana", status: "entregue", itens: [{ produto: "Camiseta", qtd: 1, preco: 49.9 }] },
        { _id: 2, cliente: "Bruno", status: "pendente", itens: [{ produto: "Caneca", qtd: 2, preco: 29.9 }] }
      ]
    };
  }

  /* ==========================================================================
     4. Utilidades de documento
     ========================================================================== */

  function clonar(v) {
    if (v === null || typeof v !== "object") return v;
    if (v instanceof Date) return new Date(v.getTime());
    if (v instanceof ObjectId) return new ObjectId(v.hex);
    if (typeof v.__mongosh === "function") return v;
    if (Array.isArray(v)) return v.map(clonar);
    var o = {};
    for (var k in v) {
      if (Object.prototype.hasOwnProperty.call(v, k)) o[k] = clonar(v[k]);
    }
    return o;
  }

  function ehObjetoSimples(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v) &&
      !(v instanceof Date) && !(v instanceof RegExp) && !(v instanceof ObjectId);
  }

  function ehIgual(a, b) {
    if (a === b) return true;
    if (a === null || b === null || a === undefined || b === undefined) return false;
    if (a instanceof ObjectId || b instanceof ObjectId) return a instanceof ObjectId && b instanceof ObjectId && a.hex === b.hex;
    if (a instanceof Date || b instanceof Date) return a instanceof Date && b instanceof Date && a.getTime() === b.getTime();
    if (Array.isArray(a) !== Array.isArray(b)) return false;
    if (Array.isArray(a)) {
      if (a.length !== b.length) return false;
      for (var i = 0; i < a.length; i++) if (!ehIgual(a[i], b[i])) return false;
      return true;
    }
    if (typeof a === "object" && typeof b === "object") {
      var ka = Object.keys(a), kb = Object.keys(b);
      if (ka.length !== kb.length) return false;
      for (var j = 0; j < ka.length; j++) {
        if (!Object.prototype.hasOwnProperty.call(b, ka[j])) return false;
        if (!ehIgual(a[ka[j]], b[ka[j]])) return false;
      }
      return true;
    }
    return false;
  }

  function lerCaminho(doc, caminho) {
    var partes = String(caminho).split(".");
    var atual = doc;
    for (var i = 0; i < partes.length; i++) {
      if (atual === null || atual === undefined) return undefined;
      atual = atual[partes[i]];
    }
    return atual;
  }

  // valores que o filtro do Mongo enxerga num caminho (atravessa arrays)
  function valoresNoCaminho(doc, caminho) {
    var partes = String(caminho).split(".");
    var atual = [doc];
    for (var i = 0; i < partes.length; i++) {
      var proximos = [];
      for (var j = 0; j < atual.length; j++) {
        var alvo = atual[j];
        if (alvo === null || alvo === undefined) continue;
        if (Array.isArray(alvo)) {
          if (/^\d+$/.test(partes[i])) {
            var indice = parseInt(partes[i], 10);
            if (indice < alvo.length) proximos.push(alvo[indice]);
          } else {
            for (var k = 0; k < alvo.length; k++) {
              var item = alvo[k];
              if (item !== null && typeof item === "object" && partes[i] in item) proximos.push(item[partes[i]]);
            }
          }
        } else if (typeof alvo === "object" && partes[i] in alvo) {
          proximos.push(alvo[partes[i]]);
        }
      }
      atual = proximos;
    }
    return atual;
  }

  // Em expressão de agregação, "$itens.qtd" atravessa o array e vira [1, 2] — mesmo
  // com um elemento só, vira [1] (o lerCaminho simples devolveria undefined).
  // Usado pelos acumuladores $sum/$avg/$min/$max.
  function lerCaminhoComArray(doc, caminho) {
    var partes = String(caminho).split(".");
    var atual = [doc];
    var atravessou = false;
    for (var i = 0; i < partes.length; i++) {
      var proximos = [];
      for (var j = 0; j < atual.length; j++) {
        var alvo = atual[j];
        if (alvo === null || alvo === undefined) continue;
        if (Array.isArray(alvo)) {
          atravessou = true;
          for (var k = 0; k < alvo.length; k++) {
            var item = alvo[k];
            if (item !== null && typeof item === "object" && partes[i] in item) proximos.push(item[partes[i]]);
          }
        } else if (typeof alvo === "object" && partes[i] in alvo) {
          proximos.push(alvo[partes[i]]);
        }
      }
      atual = proximos;
    }
    if (!atual.length) return undefined;
    return atravessou ? atual : atual[0];
  }

  function criarCaminho(doc, caminho, valor) {
    var partes = String(caminho).split(".");
    var atual = doc;
    for (var i = 0; i < partes.length - 1; i++) {
      var p = partes[i];
      if (atual[p] === null || atual[p] === undefined || typeof atual[p] !== "object") atual[p] = {};
      atual = atual[p];
    }
    atual[partes[partes.length - 1]] = valor;
  }

  function apagarCaminho(doc, caminho) {
    var partes = String(caminho).split(".");
    var atual = doc;
    for (var i = 0; i < partes.length - 1; i++) {
      atual = atual === null || atual === undefined ? undefined : atual[partes[i]];
      if (atual === null || atual === undefined || typeof atual !== "object") return;
    }
    delete atual[partes[partes.length - 1]];
  }

  function tipoBson(v) {
    if (v === undefined) return "missing";
    if (v === null) return "null";
    if (Array.isArray(v)) return "array";
    if (v instanceof ObjectId) return "objectId";
    if (v instanceof Date) return "date";
    if (v instanceof RegExp) return "regex";
    if (typeof v === "number") return v === Math.floor(v) && isFinite(v) ? "int" : "double";
    if (typeof v === "boolean") return "bool";
    return typeof v; // string, object
  }

  // aproxima a ordem de tipos do BSON para sort/comparação
  function pesoDoTipo(v) {
    if (v === undefined || v === null) return 5;
    if (typeof v === "number") return 1;
    if (typeof v === "string") return 2;
    if (Array.isArray(v)) return 4;
    if (typeof v === "object") return 3;
    if (typeof v === "boolean") return 6;
    return 9;
  }

  function compararValores(a, b) {
    var pa = pesoDoTipo(a), pb = pesoDoTipo(b);
    if (pa !== pb) return pa < pb ? -1 : 1;
    if (a === undefined || a === null) return 0;
    if (a instanceof ObjectId) { a = a.hex; b = b.hex; }
    if (a instanceof Date) { a = a.getTime(); b = b.getTime(); }
    if (typeof a === "object") { a = formatar(a); b = formatar(b); }
    if (a === b) return 0;
    return a < b ? -1 : 1;
  }

  function chaveOrdenavel(v) {
    if (Array.isArray(v)) {
      var menor = null;
      for (var i = 0; i < v.length; i++) if (menor === null || compararValores(v[i], menor) < 0) menor = v[i];
      return menor;
    }
    return v;
  }

  function ordenarDocumentos(docs, spec) {
    var chaves = Object.keys(spec);
    return docs.slice().sort(function (a, b) {
      for (var i = 0; i < chaves.length; i++) {
        var direcao = spec[chaves[i]] < 0 ? -1 : 1;
        var va = chaveOrdenavel(lerCaminho(a, chaves[i]));
        var vb = chaveOrdenavel(lerCaminho(b, chaves[i]));
        var cmp = compararValores(va, vb);
        if (cmp !== 0) return cmp * direcao;
      }
      return 0;
    });
  }

  /* ==========================================================================
     5. Filtros (find/update/delete/aggregate $match)
     ========================================================================== */

  function pareceOperador(cond) {
    if (!ehObjetoSimples(cond)) return false;
    var chaves = Object.keys(cond);
    if (!chaves.length) return false;
    for (var i = 0; i < chaves.length; i++) if (chaves[i].charAt(0) !== "$") return false;
    return true;
  }

  function casarTipo(valor, tipos) {
    var lista = Array.isArray(tipos) ? tipos : [tipos];
    var atual = tipoBson(valor);
    return lista.some(function (t) {
      t = String(t).toLowerCase();
      if (t === "number") return typeof valor === "number";
      if (t === "object") return atual === "object";
      if (t === "missing") return valor === undefined;
      if ((t === "int" || t === "long") && typeof valor === "number") return valor === Math.floor(valor);
      return atual === t;
    });
  }

  function casarOperadores(valor, ops) {
    var chaves = Object.keys(ops);
    for (var i = 0; i < chaves.length; i++) {
      var op = chaves[i], arg = ops[op];
      if (op === "$eq") { if (!casarIgualdade(valor, arg)) return false; }
      else if (op === "$ne") { if (casarIgualdade(valor, arg)) return false; }
      else if (op === "$gt") { if (!(compararValores(valor, arg) > 0)) return false; }
      else if (op === "$gte") { if (!(compararValores(valor, arg) >= 0)) return false; }
      else if (op === "$lt") { if (!(compararValores(valor, arg) < 0)) return false; }
      else if (op === "$lte") { if (!(compararValores(valor, arg) <= 0)) return false; }
      else if (op === "$in") { if (!arg.some(function (x) { return casarIgualdade(valor, x); })) return false; }
      else if (op === "$nin") { if (arg.some(function (x) { return casarIgualdade(valor, x); })) return false; }
      else if (op === "$exists") { if ((valor !== undefined) !== !!arg) return false; }
      else if (op === "$type") { if (!casarTipo(valor, arg)) return false; }
      else if (op === "$regex") {
        var re = arg instanceof RegExp ? arg : new RegExp(arg, ops.$options || "");
        if (Array.isArray(valor)) {
          if (!valor.some(function (x) { return typeof x === "string" && re.test(x); })) return false;
        } else if (typeof valor !== "string" || !re.test(valor)) return false;
      }
      else if (op === "$options") { /* usado junto com $regex */ }
      else if (op === "$not") {
        if (pareceOperador(arg)) { if (casarOperadores(valor, arg)) return false; }
        else if (arg instanceof RegExp) { if (typeof valor === "string" && arg.test(valor)) return false; }
        else if (casarIgualdade(valor, arg)) return false;
      }
      else if (op === "$size") { if (!Array.isArray(valor) || valor.length !== arg) return false; }
      else if (op === "$all") {
        if (!Array.isArray(valor)) return false;
        if (!arg.every(function (x) { return valor.some(function (y) { return casarIgualdade(y, x); }); })) return false;
      }
      else if (op === "$elemMatch") {
        if (!Array.isArray(valor)) return false;
        if (!valor.some(function (x) { return pareceOperador(arg) ? casarOperadores(x, arg) : casarDocumento(x, arg); })) return false;
      }
      else if (op === "$mod") { if (typeof valor !== "number" || valor % arg[0] !== arg[1]) return false; }
      else {
        throw erroMongo("MongoServerError", "unknown operator: " + op, "BadValue");
      }
    }
    return true;
  }

  function casarIgualdade(valor, alvo) {
    if (alvo === null) return valor === null || valor === undefined;
    if (Array.isArray(valor) && !Array.isArray(alvo)) {
      return valor.some(function (x) { return ehIgual(x, alvo); });
    }
    if (alvo instanceof RegExp) {
      if (Array.isArray(valor)) return valor.some(function (x) { return typeof x === "string" && alvo.test(x); });
      return typeof valor === "string" && alvo.test(valor);
    }
    return ehIgual(valor, alvo);
  }

  function casarCampo(valor, cond) {
    if (pareceOperador(cond)) return casarOperadores(valor, cond);
    return casarIgualdade(valor, cond);
  }

  function casarDocumento(doc, filtro) {
    if (!filtro) return true;
    if (!ehObjetoSimples(filtro)) {
      throw erroMongo("MongoInvalidArgumentError", "Query filter must be a plain object or ObjectId");
    }
    var chaves = Object.keys(filtro);
    if (!chaves.length) return true;
    for (var i = 0; i < chaves.length; i++) {
      var campo = chaves[i], cond = filtro[campo];
      if (campo === "$and") {
        if (!cond.every(function (f) { return casarDocumento(doc, f); })) return false;
        continue;
      }
      if (campo === "$or") {
        if (!cond.some(function (f) { return casarDocumento(doc, f); })) return false;
        continue;
      }
      if (campo === "$nor") {
        if (cond.some(function (f) { return casarDocumento(doc, f); })) return false;
        continue;
      }
      if (campo === "$not") {
        if (casarDocumento(doc, cond)) return false;
        continue;
      }
      if (campo === "$expr") {
        if (!ehVerdadeiro(avaliarExpr(doc, cond, {}))) return false;
        continue;
      }
      if (campo.charAt(0) === "$") {
        throw erroMongo("MongoServerError", "unknown top level operator: " + campo + ". If you have a field name that starts with a '$' symbol, consider using $getField or $setField.", "Location15983");
      }
      var valores = valoresNoCaminho(doc, campo);
      if (!valores.length) {
        if (!casarCampo(undefined, cond)) return false;
      } else if (!valores.some(function (v) { return casarCampo(v, cond); })) {
        return false;
      }
    }
    return true;
  }

  function ehVerdadeiro(v) { return !(v === false || v === null || v === undefined || v === 0 || v === ""); }

  /* ==========================================================================
     6. Projeção
     ========================================================================== */

  function projetar(doc, proj) {
    if (!proj) return clonar(doc);
    if (!ehObjetoSimples(proj) && !Array.isArray(proj)) {
      throw erroMongo("MongoInvalidArgumentError", "Projection must be a plain object");
    }
    var todas = Object.keys(proj);
    if (!todas.length) return clonar(doc);
    if (todas.length === 1 && todas[0] === "_id") {
      if (proj._id === 0 || proj._id === false) {
        var semId = clonar(doc);
        delete semId._id;
        return semId;
      }
      return { _id: clonar(doc._id) };
    }
    var chaves = todas.filter(function (k) { return k !== "_id"; });
    if (!chaves.length) return clonar(doc);

    var incluir = null;
    chaves.forEach(function (k) {
      var v = proj[k];
      if (v === 1 || v === true) { if (incluir === false) throw erroMongo("MongoServerError", "Cannot do inclusion on field " + k + " in exclusion projection", "Location31253"); incluir = true; }
      else if (v === 0 || v === false) { if (incluir === true) throw erroMongo("MongoServerError", "Cannot do exclusion on field " + k + " in inclusion projection", "Location31254"); incluir = false; }
      else if (ehObjetoSimples(v)) { if (incluir === false) throw erroMongo("MongoServerError", "Cannot do inclusion on field " + k + " in exclusion projection", "Location31253"); incluir = true; }
      else throw erroMongo("MongoServerError", "Invalid projection: " + formatar(v), "Location31254");
    });

    if (incluir) {
      var saida = {};
      chaves.forEach(function (k) {
        var v = proj[k];
        var valor = lerCaminho(doc, k);
        if (valor === undefined) return;
        if (ehObjetoSimples(v)) {
          if (v.$slice !== undefined) {
            var corte = v.$slice;
            if (Array.isArray(valor)) valor = corte < 0 ? valor.slice(corte) : valor.slice(0, corte);
          }
        }
        criarCaminho(saida, k, clonar(valor));
      });
      if (proj._id !== 0 && proj._id !== false && doc._id !== undefined) saida._id = clonar(doc._id);
      // _id primeiro, como o Mongo devolve
      var ordenado = {};
      if ("_id" in saida) ordenado._id = saida._id;
      Object.keys(saida).forEach(function (k) { if (k !== "_id") ordenado[k] = saida[k]; });
      return ordenado;
    }
    var copia = clonar(doc);
    chaves.forEach(function (k) { if (proj[k] === 0 || proj[k] === false) apagarCaminho(copia, k); });
    if (proj._id === 0 || proj._id === false) delete copia._id;
    return copia;
  }

  /* ==========================================================================
     7. Updates
     ========================================================================== */

  var MODIFICADORES = ["$set", "$unset", "$inc", "$mul", "$min", "$max", "$rename", "$push",
    "$addToSet", "$pop", "$pull", "$pullAll", "$setOnInsert", "$currentDate"];

  function validarUpdate(update) {
    if (Array.isArray(update)) {
      throw erroMongo("MongoInvalidArgumentError", "Updates with aggregation pipelines are not supported by the simulator");
    }
    if (!ehObjetoSimples(update)) {
      throw erroMongo("MongoInvalidArgumentError", "Update document must be a plain object");
    }
    var chaves = Object.keys(update);
    var comOperador = 0, semOperador = 0;
    chaves.forEach(function (k) { if (k.charAt(0) === "$") comOperador++; else semOperador++; });
    if (comOperador && semOperador) {
      throw erroMongo("MongoInvalidArgumentError", "Update document requires atomic operators");
    }
    chaves.forEach(function (k) {
      if (k.charAt(0) === "$" && MODIFICADORES.indexOf(k) === -1) {
        throw erroMongo("MongoServerError", "Unknown modifier: " + k + ". Expected a valid update modifier or pipeline-style update specified as an array");
      }
    });
  }

  // "itens.$.qtd": o $ vale pelo primeiro elemento de itens que casa com a condição
  // que o filtro da consulta impõe a esse array. Sem condição (ou sem casamento), o
  // servidor recusa o update inteiro.
  function indicePosicional(doc, caminho, filtro) {
    var partes = String(caminho).split(".");
    var pos = partes.indexOf("$");
    if (pos === -1) {
      // $[] e $[identificador] (arrayFilters) não estão implementados: melhor recusar
      // do que dizer "modifiedCount: 1" sem mudar nada.
      if (String(caminho).indexOf("$[") !== -1) {
        throw erroSimulador("o operador $[] ou $[identificador] no update",
          "use o operador posicional $, que pega o primeiro elemento que casa com o filtro");
      }
      return caminho;
    }
    var erro = erroMongo("MongoServerError", "The positional operator did not find the match needed from the query.");
    var prefixo = partes.slice(0, pos).join(".");
    var lista = lerCaminho(doc, prefixo);
    if (!Array.isArray(lista)) throw erro;
    var sub = {}, temCondicao = false;
    Object.keys(filtro || {}).forEach(function (k) {
      if (k === prefixo) {
        var cond = filtro[k];
        if (ehObjetoSimples(cond) && ehObjetoSimples(cond.$elemMatch)) {
          Object.keys(cond.$elemMatch).forEach(function (c) { criarCaminho(sub, c, clonar(cond.$elemMatch[c])); });
          temCondicao = true;
        }
      } else if (k.indexOf(prefixo + ".") === 0) {
        criarCaminho(sub, k.slice(prefixo.length + 1), clonar(filtro[k]));
        temCondicao = true;
      }
    });
    if (!temCondicao) throw erro;
    for (var i = 0; i < lista.length; i++) {
      if (ehObjetoSimples(lista[i]) && casarDocumento(lista[i], sub)) {
        partes[pos] = String(i);
        return partes.join(".");
      }
    }
    throw erro;
  }

  // troca os caminhos com $ de um update pelos caminhos com o índice de verdade
  function resolverPosicional(doc, update, filtro) {
    var temPosicional = false;
    Object.keys(update).forEach(function (op) {
      if (op.charAt(0) !== "$" || !ehObjetoSimples(update[op])) return;
      Object.keys(update[op]).forEach(function (c) {
        // $ e $[]/$[id] aparecem como segmento do caminho, sempre com $
        if (String(c).split(".").some(function (p) { return p.charAt(0) === "$"; })) temPosicional = true;
      });
    });
    if (!temPosicional) return update;
    var novo = {};
    Object.keys(update).forEach(function (op) {
      var arg = update[op];
      if (op.charAt(0) !== "$" || !ehObjetoSimples(arg)) { novo[op] = arg; return; }
      var argNovo = {};
      Object.keys(arg).forEach(function (c) {
        argNovo[indicePosicional(doc, c, filtro)] = arg[c];
      });
      novo[op] = argNovo;
    });
    return novo;
  }

  function aplicarUpdate(doc, update, ehInsercao, filtro) {
    validarUpdate(update);
    update = resolverPosicional(doc, update, filtro || {});
    var chaves = Object.keys(update);
    var mudou = false;
    if (!chaves.length) return false;
    var usaOperador = chaves[0].charAt(0) === "$";

    if (!usaOperador) {
      if (update._id !== undefined && !ehIgual(update._id, doc._id)) {
        throw erroMongo("MongoServerError", "Performing an update on the path '_id' would modify the immutable field '_id'");
      }
      var idAntigo = doc._id;
      Object.keys(doc).forEach(function (k) { delete doc[k]; });
      Object.keys(update).forEach(function (k) { doc[k] = clonar(update[k]); });
      if (doc._id === undefined && idAntigo !== undefined) doc._id = idAntigo;
      return true;
    }

    chaves.forEach(function (op) {
      var arg = update[op];
      if (op === "$set" || op === "$setOnInsert") {
        if (op === "$setOnInsert" && !ehInsercao) return;
        Object.keys(arg).forEach(function (caminho) {
          if (caminho === "_id" || caminho.split(".")[0] === "_id") {
            if (!ehIgual(arg[caminho], doc._id)) {
              throw erroMongo("MongoServerError", "Performing an update on the path '_id' would modify the immutable field '_id'");
            }
            return;
          }
          if (!ehIgual(lerCaminho(doc, caminho), arg[caminho])) {
            criarCaminho(doc, caminho, clonar(arg[caminho]));
            mudou = true;
          }
        });
      } else if (op === "$unset") {
        Object.keys(arg).forEach(function (caminho) {
          if (lerCaminho(doc, caminho) !== undefined) { apagarCaminho(doc, caminho); mudou = true; }
        });
      } else if (op === "$inc" || op === "$mul") {
        Object.keys(arg).forEach(function (caminho) {
          var atual = lerCaminho(doc, caminho);
          if (atual !== undefined && typeof atual !== "number") {
            throw erroMongo("MongoServerError", "Cannot apply " + op + " to a value of non-numeric type. {_id: " +
              valorDupKey(doc._id) + "} has the field '" + caminho + "' of non-numeric type " + tipoBson(atual));
          }
          var novo = op === "$inc" ? (atual || 0) + arg[caminho] : (atual === undefined ? 0 : atual) * arg[caminho];
          if (!ehIgual(novo, atual)) { criarCaminho(doc, caminho, novo); mudou = true; }
        });
      } else if (op === "$min" || op === "$max") {
        Object.keys(arg).forEach(function (caminho) {
          var atual = lerCaminho(doc, caminho);
          var comparacao = atual === undefined ? null : compararValores(arg[caminho], atual);
          var troca = atual === undefined || (op === "$min" ? comparacao < 0 : comparacao > 0);
          if (troca) { criarCaminho(doc, caminho, clonar(arg[caminho])); mudou = true; }
        });
      } else if (op === "$rename") {
        Object.keys(arg).forEach(function (caminho) {
          var atual = lerCaminho(doc, caminho);
          if (atual === undefined) return;
          apagarCaminho(doc, caminho);
          criarCaminho(doc, arg[caminho], atual);
          mudou = true;
        });
      } else if (op === "$push" || op === "$addToSet") {
        Object.keys(arg).forEach(function (caminho) {
          var lista = lerCaminho(doc, caminho);
          if (lista === undefined) { lista = []; criarCaminho(doc, caminho, lista); }
          if (!Array.isArray(lista)) {
            throw erroMongo("MongoServerError", "The field '" + caminho + "' must be an array but is of type " + tipoBson(lista) + " in document {_id: " + valorDupKey(doc._id) + "}", "Location2");
          }
          var espec = arg[caminho];
          var itens = ehObjetoSimples(espec) && espec.$each ? espec.$each : [espec];
          itens.forEach(function (item) {
            if (op === "$addToSet") {
              if (lista.some(function (x) { return ehIgual(x, item); })) return;
              lista.push(clonar(item));
              mudou = true;
            } else {
              lista.push(clonar(item));
              mudou = true;
            }
          });
          if (op === "$push" && ehObjetoSimples(espec) && espec.$slice !== undefined) {
            var n = espec.$slice;
            var recorte = n >= 0 ? lista.slice(0, n) : lista.slice(lista.length + n);
            lista.length = 0;
            recorte.forEach(function (x) { lista.push(x); });
          }
        });
      } else if (op === "$pop") {
        Object.keys(arg).forEach(function (caminho) {
          var lista = lerCaminho(doc, caminho);
          if (!Array.isArray(lista) || !lista.length) return;
          if (arg[caminho] === -1) lista.shift(); else lista.pop();
          mudou = true;
        });
      } else if (op === "$pull") {
        Object.keys(arg).forEach(function (caminho) {
          var lista = lerCaminho(doc, caminho);
          if (!Array.isArray(lista)) return;
          var cond = arg[caminho];
          var antes = lista.length;
          var restante = lista.filter(function (x) {
            if (pareceOperador(cond)) return !casarOperadores(x, cond);
            if (ehObjetoSimples(cond)) return !casarDocumento(x, cond);
            return !ehIgual(x, cond);
          });
          if (restante.length !== antes) {
            lista.length = 0;
            restante.forEach(function (x) { lista.push(x); });
            mudou = true;
          }
        });
      } else if (op === "$pullAll") {
        Object.keys(arg).forEach(function (caminho) {
          var lista = lerCaminho(doc, caminho);
          if (!Array.isArray(lista)) return;
          var antes = lista.length;
          var restante = lista.filter(function (x) {
            return !arg[caminho].some(function (y) { return ehIgual(x, y); });
          });
          if (restante.length !== antes) {
            lista.length = 0;
            restante.forEach(function (x) { lista.push(x); });
            mudou = true;
          }
        });
      } else if (op === "$currentDate") {
        Object.keys(arg).forEach(function (caminho) {
          criarCaminho(doc, caminho, new Date());
          mudou = true;
        });
      }
    });
    return mudou;
  }

  /* ==========================================================================
     8. Agregação
     ========================================================================== */

  var OPERADORES_EXPRESSAO = ["$add", "$subtract", "$multiply", "$divide", "$mod", "$concat",
    "$toUpper", "$toLower", "$ifNull", "$cond", "$eq", "$ne", "$gt", "$gte", "$lt", "$lte",
    "$size", "$arrayElemAt", "$literal", "$sum", "$avg", "$min", "$max", "$concatArrays",
    "$toString", "$type", "$and", "$or", "$not"];

  function avaliarExpr(doc, expr, variaveis) {
    if (typeof expr === "string") {
      if (expr.charAt(0) === "$") {
        if (expr === "$$ROOT") return doc;
        if (expr.slice(0, 2) === "$$") {
          var nome = expr.slice(2);
          if (variaveis && nome in variaveis) return variaveis[nome];
          return undefined;
        }
        return lerCaminho(doc, expr.slice(1));
      }
      return expr;
    }
    if (Array.isArray(expr)) {
      return expr.map(function (x) { return avaliarExpr(doc, x, variaveis); });
    }
    if (!ehObjetoSimples(expr)) return expr;
    var chaves = Object.keys(expr);
    if (chaves.length !== 1 || chaves[0].charAt(0) !== "$") {
      var objeto = {};
      chaves.forEach(function (k) { objeto[k] = avaliarExpr(doc, expr[k], variaveis); });
      return objeto;
    }
    var op = chaves[0], arg = expr[op];
    if (OPERADORES_EXPRESSAO.indexOf(op) === -1) {
      throw erroMongo("MongoServerError", "Unrecognized expression '" + op + "'", "Location168");
    }
    function av(x) { return avaliarExpr(doc, x, variaveis); }
    function lista(x) { return (Array.isArray(x) ? x : [x]).map(av); }
    if (op === "$literal") return arg;
    if (op === "$add") return lista(arg).reduce(function (a, b) { return a + b; }, 0);
    if (op === "$multiply") return lista(arg).reduce(function (a, b) { return a * b; }, 1);
    if (op === "$subtract") { var s = lista(arg); return s[0] - s[1]; }
    if (op === "$divide") { var d = lista(arg); return d[0] / d[1]; }
    if (op === "$mod") { var m = lista(arg); return m[0] % m[1]; }
    if (op === "$concat") return lista(arg).join("");
    if (op === "$toUpper") return String(av(arg)).toUpperCase();
    if (op === "$toLower") return String(av(arg)).toLowerCase();
    if (op === "$toString") return String(av(arg));
    if (op === "$ifNull") return av(arg[0]) === null || av(arg[0]) === undefined ? av(arg[1]) : av(arg[0]);
    if (op === "$cond") {
      if (Array.isArray(arg)) return ehVerdadeiro(av(arg[0])) ? av(arg[1]) : av(arg[2]);
      return ehVerdadeiro(av(arg.if)) ? av(arg.then) : av(arg.else);
    }
    if (op === "$eq") return ehIgual(av(arg[0]), av(arg[1]));
    if (op === "$ne") return !ehIgual(av(arg[0]), av(arg[1]));
    if (op === "$gt") return compararValores(av(arg[0]), av(arg[1])) > 0;
    if (op === "$gte") return compararValores(av(arg[0]), av(arg[1])) >= 0;
    if (op === "$lt") return compararValores(av(arg[0]), av(arg[1])) < 0;
    if (op === "$lte") return compararValores(av(arg[0]), av(arg[1])) <= 0;
    if (op === "$and") return lista(arg).every(ehVerdadeiro);
    if (op === "$or") return lista(arg).some(ehVerdadeiro);
    if (op === "$not") return !ehVerdadeiro(av(arg[0] === undefined ? arg : arg[0]));
    if (op === "$size") { var arr = av(arg); return Array.isArray(arr) ? arr.length : 0; }
    if (op === "$arrayElemAt") { var par = lista(arg); var alvo = par[0]; return Array.isArray(alvo) ? alvo[par[1]] : undefined; }
    if (op === "$concatArrays") return lista(arg).reduce(function (a, b) { return a.concat(b); }, []);
    if (op === "$type") return tipoBson(av(arg));
    if (op === "$sum" || op === "$avg" || op === "$min" || op === "$max") {
      // com UMA expressão que resolve para array, o servidor percorre o array
      // ($sum: "$itens.qtd" soma as qtds); com várias, cada valor conta como um.
      var argumentos = (Array.isArray(arg) ? arg : [arg]).map(function (x) {
        if (typeof x === "string" && x.charAt(0) === "$" && x.charAt(1) !== "$") {
          return lerCaminhoComArray(doc, x.slice(1));
        }
        return av(x);
      });
      var valores = [];
      if (argumentos.length === 1 && Array.isArray(argumentos[0])) {
        valores = argumentos[0].slice();
      } else {
        valores = argumentos;
      }
      valores = valores.filter(function (v) { return v !== null && v !== undefined; });
      if (op === "$sum" || op === "$avg") {
        var numeros = valores.filter(function (v) { return typeof v === "number"; });
        if (!numeros.length) return op === "$sum" ? 0 : null;
        var soma = numeros.reduce(function (a, b) { return a + b; }, 0);
        return op === "$sum" ? soma : soma / numeros.length;
      }
      // $min/$max comparam qualquer tipo (string, data, array), pela ordem do BSON
      if (!valores.length) return null;
      return valores.reduce(function (a, b) {
        var c = compararValores(a, b);
        return op === "$min" ? (c <= 0 ? a : b) : (c >= 0 ? a : b);
      });
    }
    return undefined;
  }

  function executarPipeline(docsOriginais, pipeline) {
    if (!Array.isArray(pipeline)) {
      throw erroMongo("MongoServerError", "aggregate() requires a pipeline array", "TypeMismatch");
    }
    var docs = docsOriginais.map(clonar);
    pipeline.forEach(function (estagio) {
      if (!ehObjetoSimples(estagio)) {
        throw erroMongo("MongoServerError", "Each element of the 'pipeline' array must be an object", "TypeMismatch");
      }
      var nomes = Object.keys(estagio);
      if (nomes.length !== 1) {
        throw erroMongo("MongoServerError", "A pipeline stage specification object must contain exactly one field.", "Location40323");
      }
      var est = nomes[0], arg = estagio[est];
      if (est === "$match") {
        docs = docs.filter(function (d) { return casarDocumento(d, arg); });
      } else if (est === "$group") {
        if (!ehObjetoSimples(arg) || !("_id" in arg)) {
          throw erroMongo("MongoServerError", "a group specification must include an _id", "Location15955");
        }
        var ordem = [], grupos = {};
        var acumuladores = Object.keys(arg).filter(function (k) { return k !== "_id"; });
        acumuladores.forEach(function (nome) {
          var spec = arg[nome];
          if (!ehObjetoSimples(spec)) return;
          var op = Object.keys(spec)[0];
          if (op === "$sum" || op === "$avg" || op === "$min" || op === "$max" ||
            op === "$first" || op === "$last" || op === "$push" || op === "$addToSet" || op === "$count") {
            return;
          }
          throw erroMongo("MongoServerError", "unknown group operator '" + op + "'", "Location15952");
        });
        docs.forEach(function (d) {
          var chave = avaliarExpr(d, arg._id, {});
          var id = formatar(chave === undefined ? null : chave);
          if (!grupos[id]) {
            grupos[id] = { doc: { _id: chave === undefined ? null : chave }, estado: {} };
            acumuladores.forEach(function (nome) {
              grupos[id].estado[nome] = { n: 0, soma: 0, valor: undefined, lista: [], tem: false };
            });
            ordem.push(id);
          }
          var g = grupos[id];
          acumuladores.forEach(function (nome) {
            var spec = arg[nome], st = g.estado[nome];
            var op = Object.keys(spec)[0], expr = spec[op];
            var v = op === "$count" ? 1 : avaliarExpr(d, expr, {});
            if (op === "$sum") { st.soma += typeof v === "number" ? v : 0; }
            else if (op === "$avg") { if (typeof v === "number") { st.soma += v; st.n++; } }
            else if (op === "$min") { if (!st.tem || compararValores(v, st.valor) < 0) { st.valor = v; st.tem = true; } }
            else if (op === "$max") { if (!st.tem || compararValores(v, st.valor) > 0) { st.valor = v; st.tem = true; } }
            else if (op === "$first") { if (!st.tem) { st.valor = v; st.tem = true; } }
            else if (op === "$last") { st.valor = v; st.tem = true; }
            else if (op === "$push") { st.lista.push(v); st.tem = true; }
            else if (op === "$addToSet") {
              if (!st.lista.some(function (x) { return ehIgual(x, v); })) st.lista.push(v);
              st.tem = true;
            }
            else if (op === "$count") { st.n++; st.tem = true; }
          });
        });
        docs = ordem.map(function (id) {
          var g = grupos[id];
          acumuladores.forEach(function (nome) {
            var spec = arg[nome], st = g.estado[nome], op = Object.keys(spec)[0];
            if (op === "$sum") g.doc[nome] = st.soma;
            else if (op === "$avg") g.doc[nome] = st.n ? st.soma / st.n : null;
            else if (op === "$push" || op === "$addToSet") g.doc[nome] = st.lista;
            else if (op === "$count") g.doc[nome] = st.n;
            else g.doc[nome] = st.tem ? st.valor : null;
          });
          return g.doc;
        });
      } else if (est === "$project") {
        docs = docs.map(function (d) { return projetarPipeline(d, arg); });
      } else if (est === "$addFields" || est === "$set") {
        docs = docs.map(function (d) {
          var novo = clonar(d);
          Object.keys(arg).forEach(function (k) { criarCaminho(novo, k, clonar(avaliarExpr(d, arg[k], {}))); });
          return novo;
        });
      } else if (est === "$unset") {
        var campos = Array.isArray(arg) ? arg : [arg];
        docs = docs.map(function (d) {
          var novo = clonar(d);
          campos.forEach(function (c) { apagarCaminho(novo, c); });
          return novo;
        });
      } else if (est === "$sort") {
        docs = ordenarDocumentos(docs, arg);
      } else if (est === "$limit") {
        docs = docs.slice(0, arg);
      } else if (est === "$skip") {
        docs = docs.slice(arg);
      } else if (est === "$count") {
        docs = [{ [arg]: docs.length }];
      } else if (est === "$unwind") {
        var caminho = typeof arg === "string" ? arg : arg.path;
        var preservar = typeof arg === "object" && arg.preserveNullAndEmptyArrays;
        var nomeIndice = typeof arg === "object" && arg.includeArrayIndex;
        if (typeof caminho !== "string" || caminho.charAt(0) !== "$") {
          throw erroMongo("MongoServerError", "path option to $unwind stage should be prefixed with a '$': " + formatar(caminho), "Location28818");
        }
        var campo = caminho.slice(1);
        var novos = [];
        docs.forEach(function (d) {
          var valor = lerCaminho(d, campo);
          if (Array.isArray(valor) && valor.length) {
            valor.forEach(function (item, indice) {
              var copia = clonar(d);
              criarCaminho(copia, campo, clonar(item));
              if (nomeIndice) criarCaminho(copia, nomeIndice, indice);
              novos.push(copia);
            });
          } else if (preservar) {
            novos.push(d);
          }
        });
        docs = novos;
      } else if (est === "$replaceRoot" || est === "$replaceWith") {
        var expr = est === "$replaceRoot" ? arg.newRoot : arg;
        docs = docs.map(function (d) {
          var novo = avaliarExpr(d, expr, {});
          if (!ehObjetoSimples(novo)) {
            throw erroMongo("MongoServerError", "$replaceRoot requires a document", "Location40228");
          }
          return novo;
        });
      } else if (est === "$sortByCount") {
        var mapa = {}, lista = [];
        docs.forEach(function (d) {
          var v = avaliarExpr(d, arg, {});
          var k = formatar(v);
          if (!mapa[k]) { mapa[k] = { _id: v, count: 0 }; lista.push(k); }
          mapa[k].count++;
        });
        docs = lista.map(function (k) { return mapa[k]; });
        docs = ordenarDocumentos(docs, { count: -1 });
      } else {
        throw erroMongo("MongoServerError", "Unrecognized pipeline stage name: '" + est + "'", "Location40324");
      }
    });
    return docs;
  }

  // $project dentro do aggregate: inclusão, exclusão e campos calculados
  function projetarPipeline(doc, spec) {
    if (!ehObjetoSimples(spec)) {
      throw erroMongo("MongoServerError", "Invalid $project :: caused by :: projection specification must be an object", "Location31254");
    }
    var chaves = Object.keys(spec);
    if (!chaves.length) {
      throw erroMongo("MongoServerError", "Invalid $project :: caused by :: projection specification must have at least one field", "Location51272");
    }
    // só o _id: { _id: 1 } devolve apenas o _id; { _id: 0 } tira o _id e mantém o resto
    var soId = chaves.every(function (k) { return k === "_id"; });
    if (soId) {
      if (spec._id === 0 || spec._id === false) {
        var semId = clonar(doc);
        delete semId._id;
        return semId;
      }
      return doc._id === undefined ? {} : { _id: clonar(doc._id) };
    }
    var incluir = 0, excluir = 0, calcular = 0;
    chaves.forEach(function (k) {
      var v = spec[k];
      // _id é a exceção: pode ser excluído de uma projeção de inclusão e incluído
      // numa de exclusão. Só os outros campos entram na regra de não misturar.
      if (k === "_id") return;
      if (v === 1 || v === true) incluir++;
      else if (v === 0 || v === false) excluir++;
      else calcular++;
    });
    if (incluir && excluir) {
      var campoExclusao = chaves.filter(function (k) {
        return k !== "_id" && (spec[k] === 0 || spec[k] === false);
      })[0];
      throw erroMongo("MongoServerError", "Invalid $project :: caused by :: Cannot do exclusion on field " +
        campoExclusao + " in inclusion projection", "Location31254");
    }
    if (incluir || calcular) {
      var saida = {};
      chaves.forEach(function (k) {
        var v = spec[k];
        if (v === 0 || v === false) return;
        if (v === 1 || v === true) {
          var valor = lerCaminho(doc, k);
          if (valor !== undefined) criarCaminho(saida, k, clonar(valor));
        } else {
          criarCaminho(saida, k, clonar(avaliarExpr(doc, v, {})));
        }
      });
      if (spec._id !== 0 && spec._id !== false && doc._id !== undefined && !("_id" in saida)) {
        var ordenado = { _id: clonar(doc._id) };
        Object.keys(saida).forEach(function (k) { ordenado[k] = saida[k]; });
        return ordenado;
      }
      return saida;
    }
    var copia = clonar(doc);
    chaves.forEach(function (k) { if (spec[k] === 0 || spec[k] === false) apagarCaminho(copia, k); });
    return copia;
  }

  /* ==========================================================================
     9. Índices
     ========================================================================== */

  function indiceId() {
    return { v: 2, key: { _id: 1 }, name: "_id_" };
  }

  function nomeDoIndice(keys) {
    return Object.keys(keys).map(function (k) { return k + "_" + keys[k]; }).join("_");
  }

  function conferirIndicesUnicos(nomeDb, nomeCol, col) {
    col.indices.forEach(function (ix) {
      if (!ix.unique) return;
      var vistos = [];
      col.docs.forEach(function (d) {
        var chave = {};
        Object.keys(ix.key).forEach(function (k) { chave[k] = lerCaminho(d, k); });
        if (vistos.some(function (v) { return ehIgual(v, chave); })) {
          throw erroMongo("MongoServerError", "E11000 duplicate key error collection: " + nomeDb +
            "." + nomeCol + " index: " + ix.name + " dup key: " + chaveDupKey(chave));
        }
        vistos.push(chave);
      });
    });
  }

  function erroMongo(nome, mensagem, codigo) {
    var e = new Error(mensagem);
    e.name = nome;
    e.codigo = codigo || null;
    e.doMongo = true;
    return e;
  }

  /* ==========================================================================
     10. Cursor
     ========================================================================== */

  function Cursor(docs, projecao) {
    this._docs = docs;
    this._ordem = null;
    this._limite = null;
    this._pulo = 0;
    this._projecao = projecao || null;
  }
  Cursor.prototype.sort = function (spec) {
    if (!ehObjetoSimples(spec)) {
      throw erroMongo("MongoInvalidArgumentError", "Invalid sort specification, expected an object");
    }
    this._ordem = spec;
    return this;
  };
  Cursor.prototype.limit = function (n) { this._limite = Number(n); return this; };
  Cursor.prototype.skip = function (n) { this._pulo = Number(n); return this; };
  Cursor.prototype.toArray = function () {
    var d = this._docs.slice();
    if (this._ordem) d = ordenarDocumentos(d, this._ordem);
    if (this._pulo) d = d.slice(this._pulo);
    if (this._limite !== null) d = d.slice(0, this._limite);
    // a projeção vem DEPOIS da ordem: o servidor ordena por campos que a projeção
    // pode nem devolver (find({}, { nome: 1 }).sort({ idade: -1 }) ordena por idade)
    if (this._projecao) {
      var proj = this._projecao;
      d = d.map(function (x) { return projetar(x, proj); });
    }
    return d;
  };
  Cursor.prototype.count = function () { return this.toArray().length; };
  Cursor.prototype.forEach = function (fn) {
    var d = this.toArray();
    for (var i = 0; i < d.length; i++) fn(d[i], i);
  };
  Cursor.prototype.map = function (fn) { return this.toArray().map(fn); };
  Cursor.prototype.hasNext = function () { return this.toArray().length > 0; };
  Cursor.prototype.next = function () { var d = this.toArray(); return d.length ? d[0] : null; };
  Cursor.prototype.pretty = function () { return this; };
  Cursor.prototype.maxTimeMS = function () { return this; };
  Cursor.prototype.batchSize = function () { return this; };
  Cursor.prototype.close = function () { return undefined; };
  Cursor.prototype.explain = function () {
    throw erroSimulador("Cursor.explain", "a saída real tem hostname, hashes e ~40 parâmetros do servidor");
  };
  Cursor.prototype.toString = function () { return "[object Cursor]"; };

  function erroSimulador(metodo, dica) {
    var e = new Error("o simulador do Guia MongoDB não reproduz " + metodo + "()" +
      (dica ? " — " + dica : ""));
    e.name = "MongoshSimError";
    e.doSimulador = true;
    return e;
  }

  /* ==========================================================================
     11. Separação do texto em comandos (linha a linha, como o REPL)
     ========================================================================== */

  function podeIniciarRegex(anterior) {
    return anterior === "" || "(,=:[!&|?{};+-*%~^<>".indexOf(anterior) !== -1;
  }

  function separarComandos(texto) {
    var bruto = String(texto === undefined || texto === null ? "" : texto);
    var pedacos = [];
    var i = 0, inicio = 0, n = bruto.length;
    var profundidade = 0;
    var estado = null;      // null | "'" | '"' | '`' | '//' | '/*' | 'regex'
    var emClasse = false;
    var anterior = "";

    function fechar(fim) {
      var trecho = bruto.slice(inicio, fim);
      var limpo = trecho.replace(/^[\s;]+/, "").replace(/\s+$/, "");
      if (limpo) pedacos.push({ bruto: limpo, codigo: limpo.replace(/;$/, "").trim() });
      inicio = fim;
    }

    while (i < n) {
      var c = bruto.charAt(i), prox = bruto.charAt(i + 1);
      if (estado === "//") {
        if (c === "\n") estado = null;
        i++;
        continue;
      }
      if (estado === "/*") {
        if (c === "*" && prox === "/") { estado = null; i += 2; continue; }
        i++;
        continue;
      }
      if (estado === "'" || estado === '"' || estado === "`") {
        if (c === "\\") { i += 2; continue; }
        if (c === estado) estado = null;
        i++;
        continue;
      }
      if (estado === "regex") {
        if (c === "\\") { i += 2; continue; }
        if (c === "[") emClasse = true;
        else if (c === "]") emClasse = false;
        else if (c === "/" && !emClasse) estado = null;
        i++;
        continue;
      }
      if (c === "/" && prox === "/") { estado = "//"; i += 2; continue; }
      if (c === "/" && prox === "*") { estado = "/*"; i += 2; continue; }
      if (c === '"' || c === "'" || c === "`") { estado = c; i++; continue; }
      if (c === "/" && podeIniciarRegex(anterior)) { estado = "regex"; emClasse = false; i++; continue; }
      if (c === "(" || c === "[" || c === "{") profundidade++;
      else if (c === ")" || c === "]" || c === "}") profundidade = Math.max(0, profundidade - 1);
      else if ((c === ";" || c === "\n") && profundidade === 0) {
        fechar(i + 1);
        anterior = "";
        i++;
        continue;
      }
      if (!/\s/.test(c)) anterior = c;
      i++;
    }
    fechar(n);
    return pedacos.filter(function (p) {
      return p.bruto.replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "").trim() !== "";
    }).map(function (p) {
      return { bruto: p.bruto, codigo: p.codigo, tipo: ehComandoShell(p.codigo) ? "shell" : "js" };
    });
  }

  var COMANDOS_SHELL = [
    /^use(\s|$)/,
    /^show(\s|$)/,
    /^db$/,
    /^it$/,
    /^help(\(\))?$/,
    /^version(\(\))?$/,
    /^(exit|quit)(\(\))?$/,
    /^(cls|console\.clear\(\))$/
  ];

  function ehComandoShell(codigo) {
    var t = String(codigo).trim().replace(/;$/, "").trim();
    for (var i = 0; i < COMANDOS_SHELL.length; i++) {
      if (COMANDOS_SHELL[i].test(t)) return true;
    }
    return false;
  }

  /* ==========================================================================
     12. Sessão do shell
     ========================================================================== */

  // métodos de cursor que, chamados na coleção, não existem no mongosh real
  var METODOS_SO_DE_CURSOR = ["limit", "skip", "sort", "pretty", "toArray"];

  var NOMES_API = ["db", "ObjectId", "ISODate", "Long", "NumberLong", "NumberInt",
    "NumberDecimal", "Decimal128", "Double", "Int32", "print", "printjson", "sleep"];

  // nomes sombreados com undefined dentro do código do aluno (sem rede, sem DOM)
  var NOMES_SOMBRA = ["fetch", "XMLHttpRequest", "WebSocket", "localStorage", "sessionStorage",
    "document", "window", "globalThis", "self", "top", "parent", "frames", "navigator",
    "location", "history", "process", "require", "module", "exports", "importScripts",
    "Worker", "indexedDB", "alert", "confirm", "prompt", "open", "setTimeout", "setInterval",
    "setImmediate", "queueMicrotask", "Buffer", "console"];

  function criarSessao() {
    var estado = null;
    var pendente = null;
    var buffers = [];
    var renders = [];
    var indiceAtual = -1;
    var prompts = [];
    var dbProxy = null;

    /* ------------------------- estado ------------------------- */

    function resetar() {
      estado = { atual: BANCO_PADRAO, bancos: {} };
      estado.bancos[BANCO_PADRAO] = { colecoes: {} };
      var padrao = bancoPadrao();
      Object.keys(padrao).forEach(function (nome) {
        estado.bancos[BANCO_PADRAO].colecoes[nome] = { docs: padrao[nome], indices: [indiceId()] };
      });
      pendente = null;
      return { banco: estado.atual };
    }

    function banco() {
      var cols = colecoesDoBanco(estado.atual) || {};
      var copia = {};
      Object.keys(cols).forEach(function (n) { copia[n] = cols[n].docs.map(clonar); });
      return { banco: estado.atual, colecoes: copia };
    }

    function colecoesDoBanco(nome) {
      var b = estado.bancos[nome];
      return b ? b.colecoes : null;
    }

    function obterColecao(nomeDb, nomeCol, criar) {
      if (!estado.bancos[nomeDb]) {
        if (!criar) return null;
        estado.bancos[nomeDb] = { colecoes: {} };
      }
      var cols = estado.bancos[nomeDb].colecoes;
      if (!cols[nomeCol]) {
        if (!criar) return null;
        cols[nomeCol] = { docs: [], indices: [indiceId()] };
      }
      return cols[nomeCol];
    }

    function nomesDeColecoes() {
      var cols = colecoesDoBanco(estado.atual) || {};
      return Object.keys(cols).sort();
    }

    function nomesDosBancos() {
      var nomes = { admin: true, config: true, local: true };
      Object.keys(estado.bancos).forEach(function (n) {
        var cols = estado.bancos[n].colecoes;
        if (Object.keys(cols).length) nomes[n] = true;
      });
      return Object.keys(nomes).sort();
    }

    // tamanho inventado (o real depende do disco); só o formato é fiel
    function tamanhoDoBanco(nome) {
      if (nome === "admin") return 40960;
      if (nome === "config") return 77824;
      if (nome === "local") return 40960;
      var cols = colecoesDoBanco(nome) || {};
      var docs = 0;
      Object.keys(cols).forEach(function (c) { docs += cols[c].docs.length; });
      return 8192 + 1024 * (docs + Object.keys(cols).length);
    }

    function formatarTamanho(bytes) {
      if (bytes >= 1024 * 1024) return (bytes / 1048576).toFixed(2) + " MiB";
      if (bytes >= 1024) return (bytes / 1024).toFixed(2) + " KiB";
      return bytes + "  B";
    }

    function promptAtual() { return estado.atual + "> "; }

    /* ------------------------- coleções ------------------------- */

    function exigirArgumento(valor, posicao, metodo) {
      if (valor === undefined) {
        throw erroMongo("MongoshInvalidInputError", "[COMMON-10001] Missing required argument at position " +
          posicao + " (Collection." + metodo + ")");
      }
    }

    function validarFiltro(filtro) {
      if (filtro === undefined || filtro === null) return {};
      if (filtro instanceof ObjectId) return { _id: filtro };
      if (!ehObjetoSimples(filtro)) {
        throw erroMongo("MongoInvalidArgumentError", "Query filter must be a plain object or ObjectId");
      }
      return filtro;
    }

    // O mongosh não recusa valor "que não é documento" no insertOne: ele copia as
    // propriedades do valor. Então "Ana" vira { '0': 'A', '1': 'n', '2': 'a' },
    // [1, 2] vira { '0': 1, '1': 2 } e 42/null viram {} (e o _id entra depois).
    function normalizarDocumento(valor) {
      var doc = {};
      if (valor === null || valor === undefined) return doc;
      var caixa = Object(valor);
      Object.keys(caixa).forEach(function (k) { doc[k] = caixa[k]; });
      return doc;
    }

    function criarColecao(nomeCol) {
      function col() { return obterColecao(estado.atual, nomeCol, false); }
      function docs() { var c = col(); return c ? c.docs : []; }

      var alvo = {};

      alvo.find = function (filtro, projecao) {
        var f = validarFiltro(filtro);
        var achados = docs().filter(function (d) { return casarDocumento(d, f); });
        return new Cursor(achados.map(clonar), projecao);
      };

      alvo.findOne = function (filtro, projecao) {
        var f = validarFiltro(filtro);
        var achados = docs().filter(function (d) { return casarDocumento(d, f); });
        return achados.length ? projetar(achados[0], projecao) : null;
      };

      alvo.insertOne = function (doc, opcoes) {
        exigirArgumento(doc, 0, "insertOne");
        var c = obterColecao(estado.atual, nomeCol, true);
        var novo = clonar(ehObjetoSimples(doc) ? doc : normalizarDocumento(doc));
        if (novo._id === undefined) novo._id = new ObjectId();
        if (c.docs.some(function (d) { return ehIgual(d._id, novo._id); })) {
          throw erroMongo("MongoServerError", "E11000 duplicate key error collection: " + estado.atual +
            "." + nomeCol + " index: _id_ dup key: " + chaveDupKey({ _id: novo._id }));
        }
        c.docs.push(novo);
        try {
          conferirIndicesUnicos(estado.atual, nomeCol, c);
        } catch (e) {
          c.docs.pop();
          throw e;
        }
        return { acknowledged: true, insertedId: novo._id };
      };

      alvo.insertMany = function (lista, opcoes) {
        exigirArgumento(lista, 0, "insertMany");
        if (!Array.isArray(lista)) {
          throw erroMongo("MongoInvalidArgumentError", "Argument \"docs\" must be an array of documents");
        }
        if (!lista.length) {
          throw erroMongo("MongoInvalidArgumentError", "Invalid BulkOperation, Batch cannot be empty");
        }
        var c = obterColecao(estado.atual, nomeCol, true);
        var ids = {};
        var inseridos = [];
        lista.forEach(function (doc, i) {
          var novo = clonar(ehObjetoSimples(doc) ? doc : normalizarDocumento(doc));
          if (novo._id === undefined) novo._id = new ObjectId();
          var repetido = c.docs.concat(inseridos).some(function (d) { return ehIgual(d._id, novo._id); });
          if (repetido) {
            throw erroMongo("MongoServerError", "E11000 duplicate key error collection: " + estado.atual +
              "." + nomeCol + " index: _id_ dup key: " + chaveDupKey({ _id: novo._id }));
          }
          inseridos.push(novo);
          ids[i] = novo._id;
        });
        var antesDoLote = c.docs.length;
        inseridos.forEach(function (d) { c.docs.push(d); });
        try {
          conferirIndicesUnicos(estado.atual, nomeCol, c);
        } catch (e) {
          c.docs.length = antesDoLote;
          throw e;
        }
        return { acknowledged: true, insertedIds: ids };
      };

      function executarUpdate(metodo, filtro, update, opcoes) {
        exigirArgumento(filtro, 0, metodo);
        exigirArgumento(update, 1, metodo);
        var f = validarFiltro(filtro);
        var op = opcoes || {};
        validarUpdate(update);
        var c = obterColecao(estado.atual, nomeCol, true);
        var alvos = c.docs.filter(function (d) { return casarDocumento(d, f); });
        if (metodo !== "updateMany" && alvos.length > 1) alvos = [alvos[0]];
        var casados = 0, modificados = 0, idInserido = null;
        alvos.forEach(function (d) {
          casados++;
          var antes = clonar(d);
          if (aplicarUpdate(d, update, false, f)) {
            modificados++;
            try {
              conferirIndicesUnicos(estado.atual, nomeCol, c);
            } catch (e) {
              Object.keys(d).forEach(function (k) { delete d[k]; });
              Object.keys(antes).forEach(function (k) { d[k] = antes[k]; });
              throw e;
            }
          }
        });
        if (!casados && op.upsert) {
          var base = {};
          Object.keys(f).forEach(function (k) {
            if (k.charAt(0) === "$") return;
            var v = f[k];
            if (v === null || typeof v !== "object" || v instanceof ObjectId || v instanceof Date) {
              criarCaminho(base, k, clonar(v));
            }
          });
          aplicarUpdate(base, update, true, f);
          if (base._id === undefined) base._id = new ObjectId();
          if (c.docs.some(function (d) { return ehIgual(d._id, base._id); })) {
            throw erroMongo("MongoServerError", "E11000 duplicate key error collection: " + estado.atual +
              "." + nomeCol + " index: _id_ dup key: " + chaveDupKey({ _id: base._id }));
          }
          c.docs.push(base);
          try {
            conferirIndicesUnicos(estado.atual, nomeCol, c);
          } catch (e) {
            c.docs.pop();
            throw e;
          }
          idInserido = base._id;
        }
        return {
          acknowledged: true,
          insertedId: idInserido,
          matchedCount: casados,
          modifiedCount: modificados,
          upsertedCount: idInserido === null ? 0 : 1
        };
      }

      alvo.updateOne = function (filtro, update, opcoes) { return executarUpdate("updateOne", filtro, update, opcoes); };
      alvo.updateMany = function (filtro, update, opcoes) { return executarUpdate("updateMany", filtro, update, opcoes); };

      alvo.replaceOne = function (filtro, doc, opcoes) {
        exigirArgumento(filtro, 0, "replaceOne");
        exigirArgumento(doc, 1, "replaceOne");
        if (ehObjetoSimples(doc) && Object.keys(doc).some(function (k) { return k.charAt(0) === "$"; })) {
          throw erroMongo("MongoInvalidArgumentError", "Replacement document must not contain atomic operators");
        }
        return executarUpdate("replaceOne", filtro, doc, opcoes);
      };

      alvo.findOneAndUpdate = function (filtro, update, opcoes) {
        exigirArgumento(filtro, 0, "findOneAndUpdate");
        exigirArgumento(update, 1, "findOneAndUpdate");
        var f = validarFiltro(filtro);
        var op = opcoes || {};
        var c = obterColecao(estado.atual, nomeCol, true);
        var alvoDoc = c.docs.filter(function (d) { return casarDocumento(d, f); })[0];
        if (!alvoDoc) {
          if (op.upsert) {
            var r = executarUpdate("updateOne", f, update, { upsert: true });
            var criado = c.docs.filter(function (d) { return ehIgual(d._id, r.insertedId); })[0];
            return criado ? clonar(criado) : null;
          }
          return null;
        }
        var antes = clonar(alvoDoc);
        aplicarUpdate(alvoDoc, update, false, f);
        return op.returnDocument === "after" ? clonar(alvoDoc) : antes;
      };

      alvo.findOneAndReplace = function (filtro, doc, opcoes) {
        exigirArgumento(filtro, 0, "findOneAndReplace");
        exigirArgumento(doc, 1, "findOneAndReplace");
        var f = validarFiltro(filtro);
        var c = obterColecao(estado.atual, nomeCol, true);
        var alvoDoc = c.docs.filter(function (d) { return casarDocumento(d, f); })[0];
        if (!alvoDoc) return null;
        var antes = clonar(alvoDoc);
        aplicarUpdate(alvoDoc, doc, false);
        return (opcoes && opcoes.returnDocument === "after") ? clonar(alvoDoc) : antes;
      };

      alvo.findOneAndDelete = function (filtro, opcoes) {
        exigirArgumento(filtro, 0, "findOneAndDelete");
        var f = validarFiltro(filtro);
        var c = obterColecao(estado.atual, nomeCol, false);
        if (!c) return null;
        var indice = -1;
        c.docs.forEach(function (d, i) { if (indice === -1 && casarDocumento(d, f)) indice = i; });
        if (indice === -1) return null;
        var removido = c.docs.splice(indice, 1)[0];
        return clonar(removido);
      };

      function executarDelete(metodo, filtro, opcoes) {
        exigirArgumento(filtro, 0, metodo);
        var f = validarFiltro(filtro);
        var c = obterColecao(estado.atual, nomeCol, false);
        if (!c) return { acknowledged: true, deletedCount: 0 };
        var restantes = [], apagados = 0;
        c.docs.forEach(function (d) {
          if (casarDocumento(d, f) && (metodo === "deleteMany" || apagados === 0)) {
            apagados++;
            return;
          }
          restantes.push(d);
        });
        c.docs = restantes;
        return { acknowledged: true, deletedCount: apagados };
      }

      alvo.deleteOne = function (filtro, opcoes) { return executarDelete("deleteOne", filtro, opcoes); };
      alvo.deleteMany = function (filtro, opcoes) { return executarDelete("deleteMany", filtro, opcoes); };

      alvo.countDocuments = function (filtro, opcoes) {
        var f = validarFiltro(filtro);
        return docs().filter(function (d) { return casarDocumento(d, f); }).length;
      };
      alvo.estimatedDocumentCount = function () { return docs().length; };
      alvo.count = function (filtro) {
        var f = validarFiltro(filtro);
        return docs().filter(function (d) { return casarDocumento(d, f); }).length;
      };

      alvo.distinct = function (campo, filtro) {
        exigirArgumento(campo, 0, "distinct");
        var f = validarFiltro(filtro);
        var vistos = [], saida = [];
        docs().forEach(function (d) {
          if (!casarDocumento(d, f)) return;
          var v = lerCaminho(d, campo);
          (Array.isArray(v) ? v : [v]).forEach(function (x) {
            if (x === undefined) return;
            if (!vistos.some(function (y) { return ehIgual(y, x); })) { vistos.push(x); saida.push(x); }
          });
        });
        return saida.sort(compararValores);
      };

      alvo.aggregate = function (pipeline, opcoes) {
        exigirArgumento(pipeline, 0, "aggregate");
        var resultado = executarPipeline(docs(), pipeline);
        return new Cursor(resultado);
      };

      alvo.createIndex = function (keys, opcoes) {
        exigirArgumento(keys, 0, "createIndex");
        if (!ehObjetoSimples(keys) || !Object.keys(keys).length) {
          throw erroMongo("MongoInvalidArgumentError", "Index key pattern must be a non-empty object");
        }
        var op = opcoes || {};
        var nome = op.name || nomeDoIndice(keys);
        var c = obterColecao(estado.atual, nomeCol, true);
        if (op.unique) {
          var vistos = [], repetido = null;
          c.docs.forEach(function (d) {
            var chave = {};
            Object.keys(keys).forEach(function (k) { chave[k] = lerCaminho(d, k); });
            if (vistos.some(function (v) { return ehIgual(v, chave); })) repetido = chave;
            vistos.push(chave);
          });
          if (repetido) {
            throw erroMongo("MongoServerError", "E11000 duplicate key error collection: " + estado.atual +
              "." + nomeCol + " index: " + nome + " dup key: " + chaveDupKey(repetido));
          }
        }
        if (!c.indices.some(function (i) { return i.name === nome; })) {
          var indice = { v: 2, key: clonar(keys), name: nome };
          if (op.unique) indice.unique = true;
          c.indices.push(indice);
        }
        return nome;
      };

      alvo.createIndexes = function (lista, opcoes) {
        exigirArgumento(lista, 0, "createIndexes");
        return lista.map(function (spec) {
          return alvo.createIndex(spec.key, { name: spec.name, unique: spec.unique });
        });
      };

      alvo.getIndexes = function () {
        var c = obterColecao(estado.atual, nomeCol, false);
        return (c ? c.indices : [indiceId()]).map(clonar);
      };
      alvo.listIndexes = function () { return new Cursor(alvo.getIndexes()); };

      alvo.dropIndex = function (nome) {
        exigirArgumento(nome, 0, "dropIndex");
        var c = obterColecao(estado.atual, nomeCol, false);
        var antes = c ? c.indices.length : 1;
        if (!c || !c.indices.some(function (i) { return i.name === nome; })) {
          throw erroMongo("MongoServerError", "index not found with name [" + nome + "]", "IndexNotFound");
        }
        c.indices = c.indices.filter(function (i) { return i.name !== nome; });
        return { nIndexesWas: antes, ok: 1 };
      };

      alvo.dropIndexes = function () {
        var c = obterColecao(estado.atual, nomeCol, false);
        var antes = c ? c.indices.length : 1;
        if (c) c.indices = [indiceId()];
        return { nIndexesWas: antes, ok: 1 };
      };

      alvo.drop = function () {
        var cols = colecoesDoBanco(estado.atual);
        if (cols) delete cols[nomeCol];
        return true;
      };

      alvo.isCapped = function () { return false; };

      return new Proxy(alvo, {
        get: function (obj, prop) {
          if (prop in obj) return obj[prop];
          if (typeof prop === "symbol") return undefined;
          // `db.usuarios` sozinho imprime "loja.usuarios", como no mongosh real
          if (prop === "__mongosh") {
            return function () { return estado.atual + "." + nomeCol; };
          }
          // métodos que só existem no cursor: na coleção o mongosh real não tem nada,
          // então `db.colecao.limit(2)` dá TypeError: db.colecao.limit is not a function
          if (METODOS_SO_DE_CURSOR.indexOf(String(prop)) !== -1) return undefined;
          return function () { throw erroSimulador("db." + nomeCol + "." + String(prop)); };
        }
      });
    }

    /* ------------------------- banco (db) ------------------------- */

    function criarDb() {
      var alvo = {};
      alvo.getName = function () { return estado.atual; };
      alvo.getCollection = function (nome) { return criarColecao(String(nome)); };
      alvo.createCollection = function (nome) { obterColecao(estado.atual, String(nome), true); return { ok: 1 }; };
      alvo.dropDatabase = function () {
        var nome = estado.atual;
        delete estado.bancos[nome];
        pendente = null;
        return { ok: 1, dropped: nome };
      };
      alvo.getCollectionNames = function () { return nomesDeColecoes(); };
      alvo.getCollectionInfos = function () {
        return nomesDeColecoes().map(function (n) {
          return { name: n, type: "collection", options: {}, info: { readOnly: false }, idIndex: indiceId() };
        });
      };
      alvo.version = function () { return MONGO_VERSAO; };
      alvo.stats = function () {
        var cols = colecoesDoBanco(estado.atual) || {};
        var nomes = Object.keys(cols);
        var objetos = 0, indices = 0, bytes = 0;
        nomes.forEach(function (n) {
          objetos += cols[n].docs.length;
          indices += cols[n].indices.length;
          cols[n].docs.forEach(function (d) { bytes += formatar(d).length; });
        });
        return {
          db: estado.atual,
          collections: new Long(nomes.length),
          views: new Long(0),
          objects: new Long(objetos),
          avgObjSize: objetos ? Math.round((bytes / objetos) * 10) / 10 : 0,
          dataSize: bytes,
          storageSize: 4096 * Math.max(nomes.length, 1),
          indexes: new Long(indices),
          indexSize: 4096 * Math.max(indices, 1),
          totalSize: bytes + 4096 * Math.max(nomes.length, 1),
          scaleFactor: new Long(1),
          ok: 1
        };
      };
      return new Proxy(alvo, {
        get: function (obj, prop) {
          if (prop in obj) return obj[prop];
          if (typeof prop === "symbol") return undefined;
          if (prop === "toString") return function () { return estado.atual; };
          return criarColecao(String(prop));
        }
      });
    }

    /* ------------------------- impressão ------------------------- */

    function imprimirCursor(cursor) {
      var lista = cursor.toArray();
      if (lista.length > PAGINA_CURSOR) {
        pendente = { docs: lista, pos: PAGINA_CURSOR };
        return formatar(lista.slice(0, PAGINA_CURSOR)) + "\nType \"it\" for more";
      }
      pendente = null;
      return formatar(lista);
    }

    function imprimirIt() {
      if (!pendente) return "no cursor";
      var fatia = pendente.docs.slice(pendente.pos, pendente.pos + PAGINA_CURSOR);
      pendente.pos += fatia.length;
      var texto = formatar(fatia);
      if (pendente.pos < pendente.docs.length) texto += "\nType \"it\" for more";
      else pendente = null;
      return texto;
    }

    function formatarResultado(valor) {
      if (valor instanceof Cursor) return imprimirCursor(valor);
      if (valor === undefined) return "";            // o mongosh imprime uma linha vazia
      if (typeof valor === "string") return valor;   // o shell imprime texto sem aspas
      return formatar(valor);
    }

    function formatarErro(e) {
      if (e && e.name === "SyntaxError") {
        return "Uncaught:\nSyntaxError: " + e.message + "\n";
      }
      if (e && (e.doMongo || e.doSimulador)) {
        return "Uncaught " + e.name + (e.codigo ? "[" + e.codigo + "]" : "") + ": " + e.message + "\n";
      }
      if (e instanceof Error) return "Uncaught " + (e.name || "Error") + ": " + e.message + "\n";
      return "Uncaught " + formatar(e) + "\n";
    }

    function print() {
      var partes = [];
      for (var i = 0; i < arguments.length; i++) {
        var a = arguments[i];
        partes.push(typeof a === "string" ? a : formatar(a));
      }
      if (indiceAtual >= 0 && buffers[indiceAtual] !== undefined) {
        buffers[indiceAtual] += partes.join(" ") + "\n";
      }
      return undefined;
    }

    /* ------------------------- comandos do shell ------------------------- */

    function tabelaDbs() {
      var nomes = nomesDosBancos();
      var tamanhos = nomes.map(function (n) { return formatarTamanho(tamanhoDoBanco(n)); });
      var maiorNome = 0, maiorTam = 0, i;
      for (i = 0; i < nomes.length; i++) maiorNome = Math.max(maiorNome, nomes[i].length);
      for (i = 0; i < tamanhos.length; i++) maiorTam = Math.max(maiorTam, tamanhos[i].length);
      return nomes.map(function (n, i) {
        return n + repetir(" ", maiorNome - n.length) + "  " +
          repetir(" ", maiorTam - tamanhos[i].length) + tamanhos[i] + "\n";
      }).join("");
    }

    function textoAjuda() {
      return [
        "",
        "  Shell Help (simulador do Guia MongoDB):",
        "",
        "    use <banco>        troca o banco de dados atual",
        "    show dbs           lista os bancos de dados",
        "    show collections   lista as coleções do banco atual",
        "    db                 mostra o banco atual",
        "    it                 continua o cursor da última consulta",
        "    version            versão do mongosh",
        "    exit               sai do shell",
        "",
        "  Métodos de coleção: find, findOne, insertOne, insertMany, updateOne,",
        "  updateMany, replaceOne, deleteOne, deleteMany, countDocuments, distinct,",
        "  aggregate, createIndex, getIndexes, dropIndex, drop, findOneAndUpdate...",
        "",
        "  For more information on usage: https://mongodb.com/docs/manual/reference/method",
        ""
      ].join("\n");
    }

    // regra do servidor para nome de banco: sem espaço, aspas, $, /, \ e ponto
    function nomeDeBancoInvalido(nome) {
      return !nome || nome.length > 63 || /[\s"$\/\\.]/.test(nome);
    }

    function comandoShell(codigo) {
      var cmd = String(codigo).trim().replace(/;$/, "").trim();
      var m, saida = "";
      if (/^use(\s|$)/.test(cmd)) {
        var resto = cmd.slice(3).trim();
        var nome = (resto.split(/\s+/)[0] || "");
        if (!nome) {
          throw erroMongo("MongoshInvalidInputError", "[COMMON-10001] Missing required argument at position 0 (Mongo.use)");
        }
        if (nomeDeBancoInvalido(nome)) {
          throw erroMongo("MongoshInvalidInputError", "[COMMON-10001] Invalid database name: " + nome);
        }
        saida = (nome === estado.atual ? "already on db " : "switched to db ") + nome + "\n";
        estado.atual = nome;
      } else if (/^show(\s|$)/.test(cmd)) {
        var alvoShow = cmd.slice(4).trim().split(/\s+/)[0] || "";
        if (/^(dbs|databases)$/.test(alvoShow)) {
          saida = tabelaDbs();
        } else if (/^(collections|tables)$/.test(alvoShow)) {
          var nomes = nomesDeColecoes();
          saida = nomes.length ? nomes.join("\n") + "\n" : "";
        } else {
          throw erroMongo("MongoshInvalidInputError", "[COMMON-10001] '" +
            (alvoShow || "undefined") + "' is not a valid argument for \"show\".");
        }
      } else if (cmd === "db") {
        saida = estado.atual + "\n";
      } else if (cmd === "it") {
        saida = imprimirIt() + "\n";
      } else if (/^help(\(\))?$/.test(cmd)) {
        saida = textoAjuda();
      } else if (/^version(\(\))?$/.test(cmd)) {
        saida = MONGOSH_VERSAO + "\n";
      } else if (/^(exit|quit)(\(\))?$/.test(cmd) || /^(cls|console\.clear\(\))$/.test(cmd)) {
        saida = "";
      }
      if (indiceAtual >= 0) buffers[indiceAtual] += saida;
      return undefined;
    }

    /* ------------------------- execução ------------------------- */

    function valoresSandbox() {
      return [
        dbProxy,
        ObjectId,
        function (v) { return ISODate(v); },
        Long,
        function (v) { return new Long(v); },
        function (v) { return Math.trunc(Number(v)); },
        function (v) { return new Decimal128(v); },
        Decimal128,
        function (v) { return Number(v); },
        function (v) { return Math.trunc(Number(v)); },
        print,
        print,
        function () { return undefined; }
      ].concat(NOMES_SOMBRA.map(function () { return undefined; }));
    }

    function executar(codigo) {
      var texto = codigo === undefined || codigo === null ? "" : String(codigo);
      var comandos = separarComandos(texto);
      var blocos = [];
      buffers = [];
      renders = [];
      prompts = [];
      indiceAtual = -1;
      var i;
      for (i = 0; i < comandos.length; i++) { buffers.push(""); renders.push(null); }

      if (!comandos.length) {
        var soPrompt = promptAtual();
        return {
          ok: true, saida: "", erro: "", prompt: soPrompt, tudo: soPrompt,
          blocos: [{ tipo: "prompt", texto: soPrompt }]
        };
      }

      // troca let/const por var: no mongosh o valor continua na linha seguinte
      var codigos = comandos.map(function (c) {
        var t = c.codigo;
        t = t.replace(/^(\s*)(let|const)(\s)/, "$1var$3");
        return t;
      });

      var partes = comandos.map(function (c, indice) {
        if (c.tipo === "shell") {
          return "__msimAtual(" + indice + "); __msimShe[" + indice + "] = true; try { __msimRes[" + indice +
            "] = __msimShell(__msimC[" + indice + "]); } catch (__msimSE" + indice + ") { __msimFalhou[" + indice +
            "] = true; __msimRes[" + indice + "] = __msimSE" + indice + "; }";
        }
        return "__msimAtual(" + indice + ");\ntry { __msimRes[" + indice + "] = eval(__msimC[" + indice + "]); __msimPronto(" + indice + ", __msimRes[" + indice + "]); } catch (__msimE" + indice + ") { __msimFalhou[" + indice + "] = true; __msimRes[" + indice + "] = __msimE" + indice + "; }";
      });

      var corpo = "var __msimRes = [], __msimFalhou = [], __msimShe = [];\n" + partes.join("\n") +
        "\nreturn { res: __msimRes, falhou: __msimFalhou, she: __msimShe };";

      var nomes = NOMES_API.concat(NOMES_SOMBRA).concat(["__msimC", "__msimAtual", "__msimShell", "__msimPronto"]);
      var valores = valoresSandbox().concat([
        codigos,
        function (indice) { indiceAtual = indice; prompts[indice] = promptAtual(); },
        comandoShell,
        function (indice, valor) {
          if (valor instanceof Cursor) renders[indice] = imprimirCursor(valor);
        }
      ]);

      var resultado;
      try {
        var fn = new Function(nomes.join(","), corpo);
        resultado = fn.apply(null, valores);
      } catch (e) {
        // falha inesperada do próprio simulador: mostra como erro do shell
        resultado = { res: [], falhou: [], she: [] };
        blocos.push({ tipo: "erro", texto: formatarErro(e) });
      }

      comandos.forEach(function (c, indice) {
        var linhas = c.bruto.replace(/\s+$/, "").split("\n");
        var eco = (prompts[indice] || promptAtual()) + linhas[0];
        for (var k = 1; k < linhas.length; k++) eco += "\n... " + linhas[k];
        blocos.push({ tipo: "prompt", texto: eco + "\n" });
        if (resultado.falhou && resultado.falhou[indice]) {
          blocos.push({ tipo: "erro", texto: formatarErro(resultado.res[indice]) });
        } else if (c.tipo === "shell") {
          blocos.push({ tipo: "saida", texto: buffers[indice] || "" });
        } else if (resultado.falhou[indice]) {
          blocos.push({ tipo: "erro", texto: formatarErro(resultado.res[indice]) });
        } else {
          var corpo = renders[indice] !== null ? renders[indice] : formatarResultado(resultado.res[indice]);
          blocos.push({ tipo: "saida", texto: (buffers[indice] || "") + corpo + "\n" });
        }
      });

      var saida = "", erro = "", tudo = "";
      blocos.forEach(function (b) {
        tudo += b.texto;
        if (b.tipo === "erro") erro += b.texto;
        else if (b.tipo === "saida") saida += b.texto;
      });

      return {
        ok: erro === "",
        saida: saida,
        erro: erro,
        prompt: promptAtual(),
        tudo: tudo,
        blocos: blocos
      };
    }

    dbProxy = criarDb();
    resetar();

    return {
      executar: executar,
      resetar: resetar,
      banco: banco,
      prompt: promptAtual,
      estado: function () { return estado; }
    };
  }

  /* ==========================================================================
     13. Metas do data-goal (CONTRIBUINDO.md, seção 5)
        out:TEXTO  outre:REGEX  cmd:REGEX  semerro  erro:REGEX
     ========================================================================== */

  function normalizarEspacos(s) {
    return String(s === undefined || s === null ? "" : s).replace(/\s+/g, " ").trim();
  }

  function primeiraLinha(s) {
    var t = String(s || "").split("\n").filter(function (l) { return l.trim(); })[0] || "";
    return t.trim();
  }

  /* Mesma gramática do tools/testar-missoes.js: uma meta por espaço (o valor pode ter espaço,
     como em "outre:'nome': 'Ana'"), "semerro" sozinho e ";;" também separando. */
  function dividirTextosMetas(meta) {
    var partes = String(meta === undefined || meta === null ? "" : meta).split(";;");
    var lista = [];
    partes.forEach(function (parte) {
      var re = /(^|\s)(?:(out|outre|cmd|erro)\s*:|(semerro)(?=\s|$))/g;
      var cortes = [], m;
      while ((m = re.exec(parte))) cortes.push(m.index + m[1].length);
      if (!cortes.length) { if (parte.trim()) lista.push(parte.trim()); return; }
      if (cortes[0] > 0 && parte.slice(0, cortes[0]).trim()) lista.push(parte.slice(0, cortes[0]).trim());
      for (var i = 0; i < cortes.length; i++) {
        var fim = i + 1 < cortes.length ? cortes[i + 1] : parte.length;
        lista.push(parte.slice(cortes[i], fim).trim());
      }
    });
    return lista.filter(function (t) { return !!t; });
  }

  function separarMetas(texto) {
    return dividirTextosMetas(texto).map(function (g) {
      var i = g.indexOf(":");
      if (i < 0) return { tipo: g.trim(), valor: "" };
      return { tipo: g.slice(0, i).trim(), valor: g.slice(i + 1).trim() };
    });
  }

  function verificarMetas(metas, resultado, codigo) {
    var lista = separarMetas(metas);
    if (!lista.length) return { ok: true, motivo: "", metas: lista };
    var saida = resultado ? resultado.saida : "";
    var erro = resultado ? resultado.erro : "";
    var okRun = resultado ? resultado.ok : true;

    for (var i = 0; i < lista.length; i++) {
      var meta = lista[i], valor = meta.valor, re;
      if (meta.tipo === "semerro") {
        if (!okRun || erro) {
          return { ok: false, motivo: "a caixa mostrou um erro: " + primeiraLinha(erro), metas: lista };
        }
        continue;
      }
      if (meta.tipo === "out") {
        if (normalizarEspacos(saida).indexOf(normalizarEspacos(valor)) === -1) {
          return { ok: false, motivo: "a saída não contém " + JSON.stringify(valor), metas: lista };
        }
        continue;
      }
      if (meta.tipo === "outre" || meta.tipo === "cmd" || meta.tipo === "erro") {
        try {
          re = new RegExp(valor, "s");
        } catch (e) {
          return { ok: false, motivo: "a regex da meta não compila: " + valor, metas: lista };
        }
        if (meta.tipo === "outre" && !re.test(saida)) {
          return { ok: false, motivo: "a saída não casa com /" + valor + "/", metas: lista };
        }
        if (meta.tipo === "cmd" && !re.test(codigo)) {
          return { ok: false, motivo: "o comando não casa com /" + valor + "/", metas: lista };
        }
        if (meta.tipo === "erro" && (okRun || !re.test(erro))) {
          return { ok: false, motivo: okRun ? "a caixa rodou sem erro" : "o erro não casa com /" + valor + "/", metas: lista };
        }
        continue;
      }
      return { ok: false, motivo: "meta desconhecida: " + meta.tipo, metas: lista };
    }
    return { ok: true, motivo: "", metas: lista };
  }

  /* ==========================================================================
     14. Interface das caixas .trymongosh (só roda no navegador)
     ========================================================================== */

  function lerCodigo(editor) {
    var texto = typeof editor.innerText === "string" ? editor.innerText : editor.textContent;
    return String(texto === undefined || texto === null ? "" : texto)
      .replace(/\u00a0/g, " ")
      .replace(/\r\n?/g, "\n")
      .replace(/^\n+|\n+$/g, "");
  }

  function montarCaixa(caixa) {
    var editor = caixa.querySelector("pre.script");
    if (!editor) return;
    var solucao = caixa.querySelector("pre.solucao");
    var tarefa = caixa.querySelector(".try-task");
    var metas = caixa.getAttribute("data-goal") || "";

    editor.setAttribute("contenteditable", "true");
    editor.setAttribute("spellcheck", "false");
    editor.setAttribute("autocapitalize", "off");
    editor.setAttribute("autocomplete", "off");
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-multiline", "true");
    editor.setAttribute("aria-label", "comandos do mongosh");

    var barra = document.createElement("div");
    barra.className = "try-bar";

    function botao(rotulo, classe) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = classe;
      b.textContent = rotulo;
      barra.appendChild(b);
      return b;
    }

    var btnRodar = botao("▶ Rodar", "try-run");
    var btnReset = botao("↺ Resetar banco", "try-reset secondary");
    var btnCheck = metas ? botao("✔ Verificar missão", "try-check secondary") : null;
    var btnSolucao = solucao ? botao("Ver solução", "try-show secondary") : null;

    var status = document.createElement("span");
    status.className = "try-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");
    barra.appendChild(status);

    caixa.insertBefore(barra, editor);

    var saida = document.createElement("div");
    saida.className = "try-out";
    saida.setAttribute("aria-live", "polite");
    if (editor.nextSibling) caixa.insertBefore(saida, editor.nextSibling);
    else caixa.appendChild(saida);

    var sessao = criarSessao();

    function pintar(blocos) {
      saida.textContent = "";
      blocos.forEach(function (b) {
        var span = document.createElement("span");
        if (b.tipo === "prompt") span.className = "m-prompt";
        else if (b.tipo === "erro") span.className = "m-err";
        span.textContent = b.texto;
        saida.appendChild(span);
      });
      saida.scrollTop = 0;
    }

    function limparStatus() {
      status.textContent = "";
      if (tarefa) tarefa.classList.remove("ok");
      if (btnCheck) {
        btnCheck.textContent = "✔ Verificar missão";
        btnCheck.className = "try-check secondary";
        btnCheck.title = "";
      }
    }

    function rodar() {
      var r = sessao.executar(lerCodigo(editor));
      pintar(r.blocos);
      return r;
    }

    btnRodar.addEventListener("click", function () { limparStatus(); rodar(); });

    btnReset.addEventListener("click", function () {
      sessao.resetar();
      limparStatus();
      rodar();
    });

    if (btnCheck) {
      btnCheck.addEventListener("click", function () {
        sessao.resetar();           // a verificação sempre parte do banco padrão
        var codigo = lerCodigo(editor);
        var r = sessao.executar(codigo);
        pintar(r.blocos);
        var v = verificarMetas(metas, r, codigo);
        if (v.ok) {
          if (tarefa) tarefa.classList.add("ok");
          btnCheck.className = "try-check secondary ok";
          btnCheck.textContent = "✅ Missão cumprida!";
          btnCheck.title = "";
          status.textContent = "✅ Missão cumprida!";
          status.style.color = "var(--ok)";
        } else {
          if (tarefa) tarefa.classList.remove("ok");
          btnCheck.className = "try-check secondary falhou";
          btnCheck.textContent = "❌ Ainda não";
          btnCheck.title = v.motivo;
          status.textContent = "❌ Ainda não: " + v.motivo;
          status.style.color = "var(--bad)";
        }
      });
    }

    if (btnSolucao) {
      btnSolucao.addEventListener("click", function () {
        var visivel = solucao.style.display === "block";
        solucao.style.display = visivel ? "none" : "block";
        btnSolucao.textContent = visivel ? "Ver solução" : "Esconder solução";
      });
    }

    editor.addEventListener("keydown", function (ev) {
      if ((ev.ctrlKey || ev.metaKey) && (ev.key === "Enter" || ev.keyCode === 13)) {
        ev.preventDefault();
        limparStatus();
        rodar();
        return;
      }
      if (ev.key === "Tab") {  // Tab não deve sair da caixa
        ev.preventDefault();
        try {
          document.execCommand("insertText", false, "  ");
        } catch (e) {
          editor.textContent += "  ";
        }
      }
    });

    editor.addEventListener("paste", function (ev) {
      if (!ev.clipboardData || !document.execCommand) return;
      var texto = ev.clipboardData.getData("text/plain");
      if (texto === undefined || texto === null) return;
      ev.preventDefault();
      try {
        document.execCommand("insertText", false, texto.replace(/\r\n?/g, "\n"));
      } catch (e) { /* deixa o navegador colar */ }
    });

    editor.addEventListener("input", function () { limparStatus(); });

    // primeira execução: mostra na hora o que o script inicial faz
    rodar();
  }

  function montarCaixas() {
    if (typeof document === "undefined" || !document.querySelectorAll) return 0;
    var caixas = document.querySelectorAll(".trymongosh");
    var total = 0;
    for (var i = 0; i < caixas.length; i++) {
      var caixa = caixas[i];
      if (caixa.getAttribute("data-mongoshsim") === "pronto") continue;
      caixa.setAttribute("data-mongoshsim", "pronto");
      montarCaixa(caixa);
      total++;
    }
    return total;
  }

  /* ==========================================================================
     15. API pública
     ========================================================================== */

  var sessaoPadrao = criarSessao();

  var api = {
    executar: function (codigo) { return sessaoPadrao.executar(codigo); },
    resetar: function () { return sessaoPadrao.resetar(); },
    banco: function () { return sessaoPadrao.banco(); },
    versao: MONGOSH_VERSAO,
    mongo: MONGO_VERSAO,
    criarSessao: criarSessao,
    formatar: formatar,
    separarComandos: separarComandos,
    separarMetas: separarMetas,
    verificarMetas: verificarMetas,
    montar: montarCaixas
  };

  if (typeof module !== "undefined" && module && module.exports) module.exports = api;
  if (raiz) raiz.__mongoshsim = api;

  if (typeof document !== "undefined" && document.querySelectorAll) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", montarCaixas);
    } else {
      montarCaixas();
    }
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof self !== "undefined" ? self : this));
