/* mongoshsim.js — editor "Experimente" do Guia MongoDB.
   Simula o mongosh no navegador: um banco em memória com coleções
   usuarios / produtos / pedidos, aceitando comandos como
   db.usuarios.find({ nome: "Ana" }) e db.produtos.aggregate([...]). */
(function () {
  "use strict";

  // ---------- Banco em memória ----------
  var db = {};
  var meta = {}; // índices por coleção: meta[colecao] = { indices: [{ key, name, unique }] }
  function colecao(nome) {
    if (!db[nome]) { db[nome] = []; meta[nome] = { indices: [{ key: { _id: 1 }, name: "_id_", unique: true }] }; }
    return db[nome];
  }
  function resetar() {
    db = {
      usuarios: [
        { _id: 1, nome: "Ana", idade: 28, cidade: "São Paulo", tags: ["dev", "leitura"] },
        { _id: 2, nome: "Bruno", idade: 34, cidade: "Rio de Janeiro", tags: ["dev", "musica"] },
        { _id: 3, nome: "Carla", idade: 25, cidade: "São Paulo", tags: ["design"] }
      ],
      produtos: [
        { _id: 1, nome: "Camiseta", preco: 49.9, estoque: 10 },
        { _id: 2, nome: "Caneca", preco: 29.9, estoque: 0 },
        { _id: 3, nome: "Adesivo", preco: 5.0, estoque: 100 }
      ],
      pedidos: [
        { _id: 1, cliente: "Ana", status: "entregue", itens: [ { produto: "Camiseta", qtd: 1, preco: 49.9 }, { produto: "Adesivo", qtd: 3, preco: 5 } ] },
        { _id: 2, cliente: "Bruno", status: "pendente", itens: [ { produto: "Caneca", qtd: 2, preco: 29.9 } ] },
        { _id: 3, cliente: "Carla", status: "entregue", itens: [ { produto: "Camiseta", qtd: 2, preco: 49.9 } ] },
        { _id: 4, cliente: "Ana", status: "pendente", itens: [ { produto: "Caneca", qtd: 1, preco: 29.9 } ] }
      ]
    };
    meta = {};
    Object.keys(db).forEach(function (n) { meta[n] = { indices: [{ key: { _id: 1 }, name: "_id_", unique: true }] }; });
  }
  resetar();

  // ---------- utilidades ----------
  function getPath(obj, path) {
    return String(path).split(".").reduce(function (o, p) { return o == null ? undefined : o[p]; }, obj);
  }
  function setPath(obj, path, val) {
    var partes = String(path).split("."), o = obj;
    for (var i = 0; i < partes.length - 1; i++) {
      if (o[partes[i]] == null || typeof o[partes[i]] !== "object") o[partes[i]] = {};
      o = o[partes[i]];
    }
    o[partes[partes.length - 1]] = val;
  }
  function eqVal(a, b) {
    if (a === b) return true;
    if (a == null || b == null) return false;
    if (typeof a === "number" && typeof b === "number") return a === b;
    return false;
  }
  function typeName(v) {
    if (v === undefined) return "missing";
    if (v === null) return "null";
    if (Array.isArray(v)) return "array";
    if (typeof v === "number") return Number.isInteger(v) ? "int" : "double";
    return typeof v; // string, boolean, object
  }
  function typeMatch(v, t) {
    var tipos = Array.isArray(t) ? t : [t];
    var atual = typeName(v);
    return tipos.some(function (x) {
      x = String(x).toLowerCase();
      if (x === "number") return typeof v === "number";
      if (x === "missing") return v === undefined;
      return atual === x;
    });
  }

  // testa um conjunto de operadores { $gt: 5, $lt: 10 } contra um valor
  function matchOps(valor, ops) {
    for (var op in ops) {
      var ov = ops[op];
      if (op === "$eq") { if (!eqVal(valor, ov)) return false; }
      else if (op === "$ne") { if (eqVal(valor, ov)) return false; }
      else if (op === "$gt") { if (!(valor > ov)) return false; }
      else if (op === "$gte") { if (!(valor >= ov)) return false; }
      else if (op === "$lt") { if (!(valor < ov)) return false; }
      else if (op === "$lte") { if (!(valor <= ov)) return false; }
      else if (op === "$in") {
        var dentro = ov.some(function (x) { return eqVal(valor, x); }) ||
          (Array.isArray(valor) && valor.some(function (x) { return ov.some(function (y) { return eqVal(x, y); }); }));
        if (!dentro) return false;
      }
      else if (op === "$nin") {
        var dentro2 = ov.some(function (x) { return eqVal(valor, x); }) ||
          (Array.isArray(valor) && valor.some(function (x) { return ov.some(function (y) { return eqVal(x, y); }); }));
        if (dentro2) return false;
      }
      else if (op === "$exists") { if ((valor !== undefined) !== !!ov) return false; }
      else if (op === "$type") { if (!typeMatch(valor, ov)) return false; }
      else if (op === "$regex") {
        var re = ov instanceof RegExp ? ov : new RegExp(ov, ops.$options || "");
        if (valor == null || !re.test(String(valor))) return false;
      }
      else if (op === "$options") { /* tratado junto com $regex */ }
      else if (op === "$not") { if (matchField(valor, ov)) return false; }
      else if (op === "$all") {
        if (!Array.isArray(valor)) return false;
        if (!ov.every(function (x) { return valor.some(function (y) { return eqVal(x, y); }); })) return false;
      }
      else if (op === "$size") { if (!Array.isArray(valor) || valor.length !== ov) return false; }
      else if (op === "$elemMatch") {
        if (!Array.isArray(valor)) return false;
        var soOps = ov && typeof ov === "object" && !Array.isArray(ov) && Object.keys(ov).every(function (k) { return k[0] === "$"; });
        if (!valor.some(function (x) { return soOps ? matchOps(x, ov) : matchDoc(x, ov); })) return false;
      }
      // operador desconhecido: ignora (o mongosh real daria erro, aqui fica permissivo)
    }
    return true;
  }

  // testa a "condição de um campo": valor direto, RegExp ou objeto de operadores
  function matchField(valor, cond) {
    if (cond instanceof RegExp) return valor != null && cond.test(String(valor));
    if (cond !== null && typeof cond === "object" && !Array.isArray(cond) &&
        Object.keys(cond).length && Object.keys(cond).every(function (k) { return k[0] === "$"; })) {
      return matchOps(valor, cond);
    }
    // valor direto: se o campo é array, o MongoDB testa pertinência dentro do array
    if (Array.isArray(valor)) return valor.some(function (x) { return eqVal(x, cond); });
    return eqVal(valor, cond);
  }

  function matchDoc(doc, filtro) {
    if (!filtro || Object.keys(filtro).length === 0) return true;
    for (var k in filtro) {
      var v = filtro[k];
      if (k === "$and") { if (!v.every(function (f) { return matchDoc(doc, f); })) return false; continue; }
      if (k === "$or") { if (!v.some(function (f) { return matchDoc(doc, f); })) return false; continue; }
      if (k === "$nor") { if (v.some(function (f) { return matchDoc(doc, f); })) return false; continue; }
      if (k === "$not") { if (matchDoc(doc, v)) return false; continue; }
      if (k[0] === "$") continue;
      if (!matchField(getPath(doc, k), v)) return false;
    }
    return true;
  }

  function projetar(doc, proj) {
    if (!proj) return doc;
    var out = {}, incluir = null, k;
    for (k in proj) { if (proj[k] === 1 || proj[k] === true) { incluir = true; break; } }
    if (incluir) {
      for (k in proj) {
        if ((proj[k] === 1 || proj[k] === true)) {
          var v = getPath(doc, k);
          if (v !== undefined) setPath(out, k, v);
        }
      }
      if (proj._id !== 0 && proj._id !== false && doc._id !== undefined) out._id = doc._id;
    } else {
      out = JSON.parse(JSON.stringify(doc));
      for (k in proj) { if (proj[k] === 0 || proj[k] === false) delete out[k]; }
    }
    return out;
  }

  // ---------- cursor encadeável (sort/limit/skip/toArray/explain) ----------
  function cursor(nomeCol, docs, filtro) {
    var c = {
      _docs: docs,
      sort: function (s) {
        var keys = Object.keys(s);
        c._docs = c._docs.slice().sort(function (a, b) {
          for (var i = 0; i < keys.length; i++) {
            var k = keys[i], va = getPath(a, k), vb = getPath(b, k);
            if (va === vb) continue;
            if (va === undefined) return 1 * s[k];
            if (vb === undefined) return -1 * s[k];
            return (va > vb ? 1 : -1) * s[k];
          }
          return 0;
        });
        return c;
      },
      limit: function (n) { c._docs = c._docs.slice(0, n); return c; },
      skip: function (n) { c._docs = c._docs.slice(n); return c; },
      toArray: function () { return c._docs; },
      explain: function () {
        var campos = Object.keys(filtro || {}).filter(function (k) { return k[0] !== "$"; });
        return {
          explainVersion: "1",
          queryPlanner: {
            namespace: "test." + nomeCol,
            winningPlan: { stage: temIndice(nomeCol, campos) ? "IXSCAN" : "COLLSCAN" }
          },
          executionStats: {
            totalDocsExamined: colecao(nomeCol).length,
            nReturned: c._docs.length
          }
        };
      }
    };
    return c;
  }
  function temIndice(nomeCol, campos) {
    var m = meta[nomeCol];
    if (!m) return false;
    return m.indices.some(function (ix) { return Object.keys(ix.key).some(function (k) { return campos.indexOf(k) !== -1; }); });
  }

  // ---------- update ----------
  function aplicarUpdate(d, update, isInsert) {
    var ops = Object.keys(update).filter(function (k) { return k[0] === "$"; });
    if (!ops.length) {
      // sem operador: o documento inteiro é SUBSTITUÍDO (mantém o _id)
      if (update._id !== undefined && update._id !== d._id) {
        throw new Error("Performing an update on the path '_id' would modify the immutable field '_id'");
      }
      var id = d._id;
      for (var k in d) delete d[k];
      for (var k2 in update) d[k2] = update[k2];
      if (update._id === undefined) d._id = id;
      return true;
    }
    var mod = false, k;
    if (update.$set) for (k in update.$set) { setPath(d, k, update.$set[k]); mod = true; }
    if (update.$setOnInsert && isInsert) for (k in update.$setOnInsert) { setPath(d, k, update.$setOnInsert[k]); mod = true; }
    if (update.$unset) for (k in update.$unset) { var p = k.split("."); var o = d; for (var i = 0; i < p.length - 1; i++) { o = o && o[p[i]]; } if (o) delete o[p[p.length - 1]]; mod = true; }
    if (update.$inc) for (k in update.$inc) {
      var atual = getPath(d, k);
      if (atual !== undefined && typeof atual !== "number") {
        throw new Error("Cannot apply $inc to a value of non-numeric type. { _id: " + JSON.stringify(d._id) + " } has the field '" + k + "' of non-numeric type " + typeof atual);
      }
      setPath(d, k, (atual || 0) + update.$inc[k]); mod = true;
    }
    if (update.$mul) for (k in update.$mul) { setPath(d, k, (getPath(d, k) || 0) * update.$mul[k]); mod = true; }
    if (update.$min) for (k in update.$min) { var v1 = getPath(d, k); if (v1 === undefined || update.$min[k] < v1) setPath(d, k, update.$min[k]); mod = true; }
    if (update.$max) for (k in update.$max) { var v2 = getPath(d, k); if (v2 === undefined || update.$max[k] > v2) setPath(d, k, update.$max[k]); mod = true; }
    if (update.$rename) for (k in update.$rename) { var v3 = getPath(d, k); if (v3 !== undefined) { setPath(d, update.$rename[k], v3); setPath(d, k, undefined); var pp = k.split("."); var oo = d; for (var j = 0; j < pp.length - 1; j++) oo = oo && oo[pp[j]]; if (oo) delete oo[pp[pp.length - 1]]; } mod = true; }
    if (update.$push) for (k in update.$push) {
      var arr = getPath(d, k); if (!Array.isArray(arr)) { arr = []; setPath(d, k, arr); }
      var val = update.$push[k];
      if (val && typeof val === "object" && val.$each) { val.$each.forEach(function (x) { arr.push(x); }); }
      else arr.push(val);
      mod = true;
    }
    if (update.$addToSet) for (k in update.$addToSet) {
      var arr2 = getPath(d, k); if (!Array.isArray(arr2)) { arr2 = []; setPath(d, k, arr2); }
      var val2 = update.$addToSet[k];
      var lista = (val2 && typeof val2 === "object" && val2.$each) ? val2.$each : [val2];
      lista.forEach(function (x) { if (!arr2.some(function (y) { return JSON.stringify(y) === JSON.stringify(x); })) arr2.push(x); });
      mod = true;
    }
    if (update.$pull) for (k in update.$pull) {
      var arr3 = getPath(d, k);
      if (Array.isArray(arr3)) {
        var cond = update.$pull[k];
        setPath(d, k, arr3.filter(function (x) {
          if (cond && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof RegExp)) return !matchDoc(x, cond);
          return !eqVal(x, cond);
        }));
      }
      mod = true;
    }
    if (update.$pullAll) for (k in update.$pullAll) {
      var arr4 = getPath(d, k);
      if (Array.isArray(arr4)) setPath(d, k, arr4.filter(function (x) { return !update.$pullAll[k].some(function (y) { return eqVal(x, y); }); }));
      mod = true;
    }
    return mod;
  }

  // ---------- aggregation ----------
  function evalExpr(doc, expr) {
    if (typeof expr === "string" && expr[0] === "$") return getPath(doc, expr.slice(1));
    if (expr && typeof expr === "object" && !Array.isArray(expr)) {
      var ks = Object.keys(expr);
      if (ks.length === 1) {
        var op = ks[0], arg = expr[op];
        if (op === "$sum" || op === "$avg" || op === "$min" || op === "$max" || op === "$push" || op === "$addToSet") return evalExpr(doc, arg);
        if (op === "$add" || op === "$multiply" || op === "$subtract") {
          var vals = (Array.isArray(arg) ? arg : [arg]).map(function (x) { return evalExpr(doc, x); });
          if (op === "$add") return vals.reduce(function (a, b) { return a + b; }, 0);
          if (op === "$multiply") return vals.reduce(function (a, b) { return a * b; }, 1);
          if (op === "$subtract") return vals[0] - vals[1];
        }
      }
    }
    return expr;
  }
  function groupKey(doc, idExpr) {
    if (idExpr === null || idExpr === undefined) return null;
    var v = evalExpr(doc, idExpr);
    return JSON.stringify(v === undefined ? null : v);
  }
  function acumular(grupo, campo, spec, doc) {
    if (spec.$sum !== undefined) {
      var v = spec.$sum === 1 ? 1 : evalExpr(doc, spec.$sum);
      grupo[campo] = (grupo[campo] || 0) + (typeof v === "number" ? v : 0);
    }
    if (spec.$avg !== undefined) {
      var va = evalExpr(doc, spec.$avg);
      grupo.__soma = (grupo.__soma || 0) + (typeof va === "number" ? va : 0);
      grupo.__n = (grupo.__n || 0) + 1;
      grupo[campo] = grupo.__soma / grupo.__n;
    }
    if (spec.$min !== undefined) { var vm = evalExpr(doc, spec.$min); if (grupo[campo] === undefined || vm < grupo[campo]) grupo[campo] = vm; }
    if (spec.$max !== undefined) { var vM = evalExpr(doc, spec.$max); if (grupo[campo] === undefined || vM > grupo[campo]) grupo[campo] = vM; }
    if (spec.$push !== undefined) { if (!grupo[campo]) grupo[campo] = []; grupo[campo].push(evalExpr(doc, spec.$push)); }
    if (spec.$addToSet !== undefined) { if (!grupo[campo]) grupo[campo] = []; var vx = evalExpr(doc, spec.$addToSet); if (!grupo[campo].some(function (y) { return JSON.stringify(y) === JSON.stringify(vx); })) grupo[campo].push(vx); }
    if (spec.$first !== undefined) { if (grupo.__first === undefined) { grupo[campo] = evalExpr(doc, spec.$first); grupo.__first = 1; } }
    if (spec.$last !== undefined) { grupo[campo] = evalExpr(doc, spec.$last); }
  }
  function executarPipeline(nomeCol, pipeline) {
    if (!Array.isArray(pipeline)) throw new Error("MongoServerError: 'pipeline' option must be specified as an array");
    var docs = colecao(nomeCol).map(function (d) { return JSON.parse(JSON.stringify(d)); });
    pipeline.forEach(function (estagio) {
      var est = Object.keys(estagio)[0], val = estagio[est];
      if (est === "$match") docs = docs.filter(function (d) { return matchDoc(d, val); });
      else if (est === "$group") {
        if (!("_id" in val)) throw new Error("MongoServerError: a group specification must include an _id");
        var grupos = {}, ordem = [];
        docs.forEach(function (d) {
          var key = groupKey(d, val._id);
          if (!grupos[key]) { grupos[key] = { _id: key === "null" ? null : JSON.parse(key) }; ordem.push(key); }
          for (var f in val) { if (f !== "_id") acumular(grupos[key], f, val[f], d); }
        });
        docs = ordem.map(function (k) {
          var g = grupos[k];
          var out = { _id: g._id };
          for (var f2 in g) { if (f2 !== "_id" && f2.indexOf("__") !== 0) out[f2] = g[f2]; }
          return out;
        });
      }
      else if (est === "$project") {
        docs = docs.map(function (d) {
          var incluir = null, out = {}, k;
          for (k in val) { if (val[k] === 1 || val[k] === true) { incluir = true; break; } }
          if (incluir) {
            for (k in val) {
              if (val[k] === 1 || val[k] === true) { var vv = getPath(d, k); if (vv !== undefined) setPath(out, k, vv); }
              else if (typeof val[k] === "string" || (val[k] && typeof val[k] === "object")) { setPath(out, k, evalExpr(d, val[k])); }
            }
            if (val._id !== 0 && val._id !== false && d._id !== undefined) out._id = d._id;
          } else {
            out = JSON.parse(JSON.stringify(d));
            for (k in val) if (val[k] === 0 || val[k] === false) delete out[k];
          }
          return out;
        });
      }
      else if (est === "$addFields" || est === "$set") {
        docs = docs.map(function (d) { for (var k in val) setPath(d, k, evalExpr(d, val[k])); return d; });
      }
      else if (est === "$sort") {
        var keys = Object.keys(val);
        docs = docs.slice().sort(function (a, b) {
          for (var i = 0; i < keys.length; i++) {
            var va = getPath(a, keys[i]), vb = getPath(b, keys[i]);
            if (va === vb) continue;
            if (va === undefined) return 1 * val[keys[i]];
            if (vb === undefined) return -1 * val[keys[i]];
            return (va > vb ? 1 : -1) * val[keys[i]];
          }
          return 0;
        });
      }
      else if (est === "$limit") docs = docs.slice(0, val);
      else if (est === "$skip") docs = docs.slice(val);
      else if (est === "$count") docs = [{ [val]: docs.length }];
      else if (est === "$unwind") {
        var path = typeof val === "string" ? val : val.path;
        var campo = path[0] === "$" ? path.slice(1) : path, novo = [];
        docs.forEach(function (d) {
          var arr = getPath(d, campo);
          if (!Array.isArray(arr) || !arr.length) return;
          arr.forEach(function (x) { var c = JSON.parse(JSON.stringify(d)); setPath(c, campo, x); novo.push(c); });
        });
        docs = novo;
      }
    });
    return docs;
  }

  // ---------- índices ----------
  function nomeIndice(keys) {
    return Object.keys(keys).map(function (k) { return k + "_" + keys[k]; }).join("_");
  }

  // ---------- execução de comandos ----------
  function executar(comando) {
    var dbProxy = new Proxy({}, {
      get: function (_, nomeColecao) {
        if (nomeColecao === "getCollectionNames") return function () { return Object.keys(db); };
        if (nomeColecao === "getCollectionInfos") return function () { return Object.keys(db).map(function (n) { return { name: n, type: "collection" }; }); };
        var col = colecao(nomeColecao);
        return new Proxy({}, {
          get: function (_, metodo) {
            if (metodo === "find") return function (filtro, proj) {
              var docs = col.filter(function (d) { return matchDoc(d, filtro || {}); })
                            .map(function (d) { return projetar(JSON.parse(JSON.stringify(d)), proj); });
              return cursor(nomeColecao, docs, filtro);
            };
            if (metodo === "findOne") return function (filtro, proj) {
              var d = col.find(function (x) { return matchDoc(x, filtro || {}); });
              return d ? projetar(JSON.parse(JSON.stringify(d)), proj) : null;
            };
            if (metodo === "insertOne") return function (doc) {
              doc._id = doc._id || (col.reduce(function (m, d) { return Math.max(m, typeof d._id === "number" ? d._id : 0); }, 0) + 1);
              col.push(doc);
              return { acknowledged: true, insertedId: doc._id };
            };
            if (metodo === "insertMany") return function (arr) {
              var ids = {};
              arr.forEach(function (doc) {
                doc._id = doc._id || (col.reduce(function (m, d) { return Math.max(m, typeof d._id === "number" ? d._id : 0); }, 0) + 1);
                col.push(doc); ids[doc._id] = true;
              });
              return { acknowledged: true, insertedIds: ids };
            };
            if (metodo === "updateOne" || metodo === "updateMany") return function (filtro, update, options) {
              options = options || {};
              var matched = 0, modified = 0, upsertedId = null;
              for (var i = 0; i < col.length; i++) {
                if (matchDoc(col[i], filtro || {})) {
                  aplicarUpdate(col[i], update || {}, false);
                  matched++; modified++;
                  if (metodo === "updateOne") break;
                }
              }
              if (!matched && options.upsert) {
                var novo = {};
                // campos de igualdade simples do filtro viram campos do novo doc
                (function extrair(f) {
                  for (var k in f) {
                    if (k[0] === "$") { (f[k] || []).forEach(extrair); continue; }
                    var v = f[k];
                    if (v === null || typeof v !== "object" || v instanceof RegExp || Array.isArray(v)) setPath(novo, k, v);
                  }
                })(filtro || {});
                aplicarUpdate(novo, update || {}, true);
                novo._id = novo._id || (col.reduce(function (m, d) { return Math.max(m, typeof d._id === "number" ? d._id : 0); }, 0) + 1);
                col.push(novo);
                upsertedId = novo._id;
              }
              var r = { acknowledged: true, matchedCount: matched, modifiedCount: modified };
              if (upsertedId !== null) r.upsertedId = upsertedId;
              return r;
            };
            if (metodo === "replaceOne") return function (filtro, doc, options) {
              return this.updateOne ? null : null; // não usado; abaixo tratamos via updateOne sem operador
            };
            if (metodo === "deleteOne" || metodo === "deleteMany") return function (filtro) {
              var antes = col.length;
              for (var i = col.length - 1; i >= 0; i--) {
                if (matchDoc(col[i], filtro || {})) { col.splice(i, 1); if (metodo === "deleteOne") break; }
              }
              return { acknowledged: true, deletedCount: antes - col.length };
            };
            if (metodo === "countDocuments") return function (filtro) { return col.filter(function (d) { return matchDoc(d, filtro || {}); }).length; };
            if (metodo === "distinct") return function (campo, filtro) {
              var seen = [], out = [];
              col.forEach(function (d) {
                if (filtro && !matchDoc(d, filtro)) return;
                var v = getPath(d, campo);
                (Array.isArray(v) ? v : [v]).forEach(function (x) { var s = JSON.stringify(x); if (seen.indexOf(s) === -1) { seen.push(s); out.push(x); } });
              });
              return out;
            };
            if (metodo === "aggregate") return function (pipeline) {
              return cursor(nomeColecao, executarPipeline(nomeColecao, pipeline));
            };
            if (metodo === "createIndex") return function (keys, options) {
              options = options || {};
              meta[nomeColecao] = meta[nomeColecao] || { indices: [] };
              var name = options.name || nomeIndice(keys);
              // índice único: valida duplicados existentes
              if (options.unique) {
                var vistos = {};
                for (var i = 0; i < col.length; i++) {
                  var k = JSON.stringify(Object.keys(keys).map(function (kk) { return getPath(col[i], kk); }));
                  if (vistos[k]) throw new Error("E11000 duplicate key error collection: test." + nomeColecao + " index: " + name + " dup key: " + k);
                  vistos[k] = true;
                }
              }
              if (!meta[nomeColecao].indices.some(function (ix) { return ix.name === name; })) {
                meta[nomeColecao].indices.push({ key: keys, name: name, unique: !!options.unique });
              }
              return name;
            };
            if (metodo === "getIndexes") return function () {
              return (meta[nomeColecao] ? meta[nomeColecao].indices : []).map(function (ix) { return { key: ix.key, name: ix.name, unique: ix.unique || undefined }; });
            };
            if (metodo === "dropIndex") return function (name) {
              if (meta[nomeColecao]) meta[nomeColecao].indices = meta[nomeColecao].indices.filter(function (ix) { return ix.name !== name && ix.name !== "_id_"; });
              return { ok: 1 };
            };
            if (metodo === "drop") { delete db[nomeColecao]; delete meta[nomeColecao]; return true; };
            if (metodo === "count") return function (filtro) { return col.filter(function (d) { return matchDoc(d, filtro || {}); }).length; };
            return function () { return undefined; };
          }
        });
      }
    });
    var show = function () { return Object.keys(db).map(function (n) { return n + ": " + db[n].length + " docs"; }).join("\n"); };
    var resultado;
    try {
      var fn = new Function("db", "show", "return (" + comando + "\n);");
      resultado = fn(dbProxy, show);
    } catch (e) {
      if (e instanceof SyntaxError) {
        // tenta executar como vários comandos, um por linha, retornando o último resultado
        try {
          var linhas = comando.split("\n").map(function (l) { return l.trim(); })
            .filter(function (l) { return l && l.indexOf("//") !== 0; })
            .map(function (l) { return "__last = (" + l.replace(/;+\s*$/, "") + ");"; });
          var fn2 = new Function("db", "show", "var __last;\n" + linhas.join("\n") + "\nreturn __last;");
          resultado = fn2(dbProxy, show);
        } catch (e2) { throw e; }
      } else throw e;
    }
    if (resultado && typeof resultado === "object" && typeof resultado.toArray === "function") resultado = resultado.toArray();
    return resultado;
  }

  function traduzirErro(m) {
    if (/Unexpected token/i.test(m)) return "Erro de sintaxe. Verifique vírgulas e aspas.";
    if (/is not defined/i.test(m)) return "Nome não definido. Use db.nomeDaColecao.metodo().";
    if (/Cannot read propert/i.test(m)) return "Você tentou acessar algo que não existe. A coleção está vazia?";
    if (/must be specified as an array/i.test(m)) return "O pipeline do aggregate precisa ser um array: aggregate([ ... ]).";
    if (/must include an _id/i.test(m)) return "Todo $group precisa de um campo _id (use null para agrupar tudo).";
    if (/Cannot apply \$inc/i.test(m)) return "$inc só funciona em campo numérico. Esse campo é texto ou não existe como número.";
    if (/immutable field '_id'/i.test(m)) return "O _id não pode ser alterado depois da criação do documento.";
    if (/duplicate key/i.test(m)) return "Índice único violado: já existe um documento com esse valor.";
    if (/Invalid regular expression|Unterminated character class/i.test(m)) return "Regex inválida. Verifique colchetes e barras.";
    return m;
  }

  // ---------- interface do editor ----------
  document.querySelectorAll(".tryreact").forEach(function (caixa) {
    var script = caixa.querySelector("pre.script");
    var solucao = caixa.querySelector("pre.solucao");
    var goal = caixa.getAttribute("data-goal");
    var task = caixa.querySelector(".try-task");
    if (!script) return;
    script.setAttribute("contenteditable", "true");
    script.setAttribute("spellcheck", "false");

    var barra = document.createElement("div");
    barra.className = "try-bar";
    barra.innerHTML = '<button type="button" class="try-run">▶ Rodar</button>' +
      '<button type="button" class="try-reset">↺ Resetar banco</button>' +
      (goal ? '<button type="button" class="try-check">✔ Verificar missão</button>' : '') +
      (solucao ? '<button type="button" class="try-show">Ver solução</button>' : '');
    caixa.insertBefore(barra, script);

    var resultado = document.createElement("div");
    resultado.className = "try-out";
    resultado.style.cssText = "background:#0b0f0c;color:#a6e22e;padding:14px;font:14px/1.6 monospace;min-height:80px;white-space:pre-wrap;border-radius:0 0 6px 6px;max-height:400px;overflow:auto;";
    caixa.appendChild(resultado);

    var erro = document.createElement("div");
    erro.className = "try-err";
    erro.style.cssText = "display:none;padding:10px 14px;background:#3a1c18;color:#ff9a8a;font:13px monospace;";
    caixa.appendChild(erro);

    var original = script.textContent;

    function rodar() {
      erro.style.display = "none";
      var codigo = script.textContent;
      try {
        var r = executar(codigo);
        resultado.textContent = "test> " + codigo + "\n" + (r === undefined ? "undefined" : JSON.stringify(r, null, 2));
      } catch (e) {
        erro.style.display = "block";
        erro.textContent = "⚠ " + traduzirErro(e.message);
        resultado.textContent = "test> " + codigo;
      }
    }

    barra.querySelector(".try-run").addEventListener("click", rodar);
    barra.querySelector(".try-reset").addEventListener("click", function () { resetar(); script.textContent = original; rodar(); });
    if (goal) barra.querySelector(".try-check").addEventListener("click", function () {
      try {
        if (new RegExp(goal, "s").test(script.textContent)) { task && task.classList.add("ok"); barra.querySelector(".try-check").textContent = "✅ Missão cumprida!"; }
        else { task && task.classList.remove("ok"); barra.querySelector(".try-check").textContent = "❌ Ainda não."; }
      } catch (e) { if (script.textContent.indexOf(goal) !== -1) { task && task.classList.add("ok"); } }
    });
    if (solucao) { solucao.style.display = "none"; barra.querySelector(".try-show").addEventListener("click", function () { solucao.style.display = solucao.style.display === "none" ? "block" : "none"; }); }
    script.addEventListener("keydown", function (e) { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); rodar(); } });
    rodar();
  });

  // expõe para testes automatizados (não atrapalha o navegador)
  if (typeof globalThis !== "undefined") {
    globalThis.__mongoshsim = { executar: executar, resetar: resetar, banco: function () { return db; } };
  }
})();
