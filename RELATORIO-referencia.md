# Relatório — Grupo Referência (9 páginas)

Autor: redator do grupo Referência. Laboratório próprio: `~/lab-mongo`, porta **27034**
(`./lab-prof.sh 27034`), `COLUMNS=100`. Toda saída de `pre.term` foi colhida nesse `mongod`
(MongoDB **8.0.4**, `mongosh` **2.5.6**); nenhuma foi escrita de memória. As páginas de Mongoose
usaram o `mongoose@8.24.11` que já existe em `~/lab-mongo/node-lab` (rodei com
`NODE_PATH=.../node-lab/node_modules`, sem instalar nada).

## 1. O que foi entregue

| Arquivo | Título | Palavras | Caixas | h2 | Cenários | Tables |
|---|---|---|---|---|---|---|
| `ref-operadores.html` | Todos os Operadores | 5.636 | 2 | 18 | 6 | 13 |
| `ref-comandos.html` | Comandos do mongosh | 4.217 | 2 | 17 | 5 | 7 |
| `ref-tipos.html` | Tipos BSON | 4.239 | 2 | 16 | 5 | 5 |
| `ref-erros.html` | Erros Comuns | 4.131 | 2 | 15 | 15 | 6 |
| `ref-indices.html` | Índices | 4.100 | 2 | 16 | 5 | 9 |
| `ref-agregacao.html` | Operadores de Agregação | 3.800 | 2 | 14 | 6 | 5 |
| `ref-mongoose.html` | Mongoose | 3.651 | 2 | 15 | 4 | 8 |
| `ref-sql-mongo.html` | SQL × MongoDB | 3.587 | 2 | 14 | 6 | 8 |
| `ref-glossario.html` | Glossário | 4.588 | 2 | 16 | 4 | 3 |

Todas com 3 `.mc`, 1 `.exercise`, `<h2>Resumo</h2>`, 1–2 `dl.anatomy`, 2 `.trymongosh`
(a inicial falha a meta, a solução passa) e `<h2>` numerados ≥ 14.

`node tools/testar-missoes.js -q` nos nove arquivos: **88 ok, 5 FALHA, 1 aviso**. As 5 FALHAs são
todas do tipo permitido — link para página que ainda **não existe no disco** (`gridfs.html`,
`capped-collection.html`, `eleicao.html`, `change-streams.html`); todas estão na `NIVEIS`.
O único aviso é intencional: em `ref-erros.html` a caixa 1 começa com um comando que **dá erro de
propósito** (`$ggt`), porque a missão é justamente consertar o operador.

Commits locais (sem push), só os meus arquivos:

- `c2390d0` Nível 3: operadores e comandos do mongosh (Referência)
- `2123e99` Nível 3: tipos BSON e erros comuns (Referência)
- `077c7fd` Nível 3: índices e operadores de agregação (Referência)
- `e55a8f8` Nível 3: Mongoose e SQL x MongoDB (Referência)
- `ceef12c` Nível 3: glossário e revisão dos textos de referência

## 2. Coleções de teste (para reproduzir)

Banco `loja`, além das três padrão:

- `clientes` — 50.000 documentos, `pontos = i % 1000`, 5 cidades. Usada nas medições de índice:
  `COLLSCAN` examinou 50.000 documentos em 27 ms; depois de `createIndex({ email: 1 })`, 1 documento
  e 0 ms (`IXSCAN`). Com `sort({ pontos: 1 })` sem índice: estágio `SORT`, 50.000 lidos, 113 ms.
  `indexSizes` somou ~4 MB de índice (números reais no `pre.term`).
- `tipos` — um documento com um campo de cada tipo BSON, mais um `_id: 7` sem data (para mostrar
  `$dateToString → null`).
- `repetidos` — 3 documentos com duplicata em `cod`, para o `E11000` na construção de índice único.
- `vinhos` — coleção com `validator`/`$jsonSchema`, para o `Document failed validation` (código 121).
- `mg_clientes`, `mg_pedidos`, `mg_unico`, `teste_mg` — só para os testes de Mongoose.

Deixei o laboratório re-semeado no estado padrão (`3 usuarios, 3 produtos, 2 pedidos`) e apaguei as
coleções auxiliares; `db.stats()` volta `Long('3')`, `Long('8')`, `771` — os valores que aparecem no
`pre.term` de `ref-comandos.html`.

## 3. Achados para quem mantém `assets/mongoshsim.js`

Não editei nada em `assets/` nem em `tools/`. Segue o que medi, com reprodução.

### 3.1 A projeção é aplicada ANTES do `sort` (grave)

No MongoDB real, `find` filtra e ordena sobre o documento original e só depois projeta. No simulador,
o campo projetado fora some antes da ordenação, então o `sort` cai na ordem de inserção.

```js
const sim = require("./assets/mongoshsim.js").__mongoshsim;
sim.executar('db.usuarios.find({}, { nome: 1, _id: 0 }).sort({ idade: -1 }).limit(1)').saida
// simulador: "[ { nome: 'Ana' } ]"   ← errado
// mongod 8.0.4: [ { nome: 'Bruno' } ]  ← Bruno tem 34, é o mais velho
```

Por causa disso troquei a caixa 1 de `ref-comandos.html` para uma versão sem projeção
(`db.usuarios.find().sort({ idade: -1 }).limit(1)`), que funciona nos dois. Se o simulador for
corrigido, a caixa pode voltar a ter `.select`-like.

### 3.2 `upsert` está correto (registro para não abrir chamado à toa)

Testei o caso que costuma divergir — o `upsert` copiando os campos de igualdade do filtro — e o
simulador **acertou**:

```js
sim.executar('db.usuarios.updateOne({ nome: "Dora" }, { $set: { cidade: "Santos" } }, { upsert: true })\ndb.usuarios.find({ nome: "Dora" })').saida
// [ { nome: 'Dora', cidade: 'Santos', _id: ObjectId(...) } ]  ← nome veio do filtro, como no servidor
```

Um `null` que eu vi no começo era artefato do meu teste: eu chamava `resetar()` entre as duas
chamadas, e o estado do banco voltava ao padrão. Ou seja, o problema era do meu roteiro, não do
simulador (ver 3.3).

### 3.3 O estado persiste entre chamadas de `executar()` sem `resetar()`

```js
sim.executar('db.usuarios.insertOne({ _id: 99, nome: "Teste" })');
sim.executar('db.usuarios.findOne({ _id: 99 })');  // devolve o documento
```

Não é bug (o testador chama `resetar()` antes de cada meta), mas é bom saber ao depurar o simulador
à mão: sem `resetar()`, uma chamada enxerga o que a anterior gravou.

## 4. O que é ilustrativo (e está marcado como tal no texto)

- **Sharding, `mongos`, replica set, eleição, transações**: o laboratório é um `mongod` único. Em vez
  de inventar saída, mostrei o **erro real** que esses comandos dão nesse cenário —
  `sh.status()` → `[SHAPI-10003] This db does not have sharding enabled`,
  `rs.status()` → `not running with --replSet`,
  transação → `Transaction numbers are only allowed on a replica set member or mongos`.
- **SQL**: não há MySQL/PostgreSQL na máquina e eu não podia instalar. As caixas `data-file="sql"`
  mostram só a sintaxe equivalente; **nenhuma saída de SQL é exibida**. Isso está dito numa
  `div.note` no começo de `ref-sql-mongo.html`.
- **`GridFS`, `Change Streams`, `Atlas`, `Docker`**: só como ponteiro para a aula, sem saída.
- **`writeConcern: { w: "majority" }`** funcionou no servidor único (vira `w:1`), e eu preferi não
  usar isso como exemplo de "maioria" — a explicação ficou na página de Write Concern.

## 5. Pedidos para quem mantém o repositório

1. **Simulador**: corrigir só a ordem `project` → `sort` (item 3.1). Com isso, caixas de
   projeção + ordenação (o equivalente a `.select().sort()` do Mongoose) passam a ser possíveis.
2. Nada mais. Não precisei de mudança em `assets/site.js` nem em `tools/`.

## 6. Honestidade das medições

- Os tempos em ms (27 ms, 0 ms, 113 ms) e as contagens (`totalDocsExamined`, `indexSizes`) são de uma
  execução real nesta VPS; variam a cada rodada. O texto diz isso: o que não varia é a ordem de
  grandeza.
- Onde a medição não foi feita (por exemplo, "quanto o Mongoose é mais lento que o driver"), o texto
  **não dá número** — foi reescrito para não afirmar o que não medi.
- Datas como `ISODate('2026-11-25…')` são o relógio real da máquina de laboratório no momento da
  coleta; aparecem uma vez, em `ref-tipos.html`, para mostrar `new Date()`.
- Erros de privacidade: nenhum. Varri as nove páginas contra nome do dono, pasta pessoal real,
  `/root`, os IPs, `ip-172`, MAC e SSID — zero ocorrências. Só `ana@notebook` e `/home/ana`.
