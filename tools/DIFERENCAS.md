# O que o simulador do mongosh faz — e o que ele não faz

Este documento é a prestação de contas do `assets/mongoshsim.js`. Ele existe para que nenhuma aula
prometa ao leitor algo que o simulador não entrega. Se você for escrever uma caixa
`div.trymongosh`, leia as seções 4 e 5 **antes** de escolher o comando da missão.

Referência de fidelidade: **mongosh 2.5.6** contra **mongod 8.0.4**, o mesmo par do laboratório
(`~/lab-mongo`), com o banco padrão da seção 4 do `CONTRIBUINDO.md`.

---

## 1. Como conferir (e reconferir) tudo

```bash
cd ~/guia-mongodb-novo
export PATH=~/.local/node22/bin:$PATH

node tools/testar-sim.js          # 43 casos, lado a lado: saída real do lab x simulador
node tools/testar-sim.js -q       # só as diferenças e o resumo
node tools/testar-sim.js --id X   # um caso (parte do nome basta)
```

As saídas esperadas estão versionadas em `tools/lab-fixtures.json`, colhidas pelo
`tools/coletar-lab.js`. Elas **não** foram escritas de memória: cada uma saiu de um mongosh
interativo de verdade (pty), com o banco recriado pelo `seed.js` antes de cada caso. Para refazer a
colheita contra o mongod agora:

```bash
cd ~/lab-mongo && ./bin/mongod --dbpath ./data --port 27017 --bind_ip 127.0.0.1 \
    --logpath ./log/mongod.log --fork
cd ~/guia-mongodb-novo && node tools/coletar-lab.js && node tools/testar-sim.js
```

O `tools/coletar-lab.js` aceita `LAB_MONGO` (pasta do laboratório) e `LAB_PORTA` (porta do mongod),
para o caso de a máquina estar com dois mongod ao mesmo tempo.

**Situação atual: 43 casos, 42 idênticos ao laboratório, 1 diferença conhecida (a moldura do
`SyntaxError`), 0 falhas.** O teste também roda 1.500 valores aleatórios pelo formatador e compara
com o `util.inspect` do Node — os 1.500 batem.

Fora das fixtures, o §5.11 a §5.15 registra cinco diferenças **relatadas pelos autores** (com o
comportamento real ao lado) e o §5.16 registra uma que foi corrigida. Nenhuma delas aparece nos 43
casos.

## 2. O que é cópia fiel (conferida linha a linha)

- **A formatação da saída** é um porte do `util.inspect` que o mongosh usa (`depth`, `maxArrayLength`
  e `maxStringLength` infinitos, `breakLength` 80, `compact` 3): quebra de linha no mesmo ponto,
  indentação de 2 espaços, `[ 1, 'x', null ]` numa linha quando cabe, uma linha por campo quando não
  cabe, alinhamento de arrays longos em colunas (o `Type "it" for more` sai em duas colunas quando
  os documentos são curtos).
- **Aspas**: simples por padrão (`'Ana'`); o Node troca para aspas duplas ou crase quando o texto tem
  aspas simples — o simulador troca igual.
- **Tipos**: `ObjectId('…')`, `ISODate('…')` (sempre com milissegundos e `Z`), `Long('42')`,
  `Decimal128('…')`, `NaN`, `Infinity`, `-0`, `null`, `undefined`, `[Circular *1]`.
- **Cursor**: até 20 documentos por página, `Type "it" for more` no fim da página, `it` continua,
  `it` sem cursor pendente responde `no cursor`.
- **Resultados de escrita**, na ordem dos campos: `insertOne` → `{ acknowledged: true, insertedId: … }`;
  `insertMany` → `insertedIds: { '0': 4, '1': 5 }`; `update*`/`replaceOne` →
  `{ acknowledged, insertedId, matchedCount, modifiedCount, upsertedCount }`;
  `delete*` → `{ acknowledged, deletedCount }`; `createIndex` → o nome do índice (`nome_1`);
  `getIndexes` → `[ { v: 2, key: { … }, name: '_id_' }, … ]` com `unique: true` quando é o caso;
  `dropIndex` → `{ nIndexesWas: 2, ok: 1 }`; `drop` → `true`; `createCollection` → `{ ok: 1 }`.
- **Contadores**: `matchedCount` conta quem casou; `modifiedCount` só conta quem mudou de verdade
  (`$set` do mesmo valor não modifica).
- **Prompt**: `loja> ` com o banco atual, `... ` nas continuações, troca imediata depois de `use`.
- **Textos de erro reais** (copiados do laboratório): `E11000 duplicate key error collection:
  loja.usuarios index: _id_ dup key: { _id: 1 }`, `Unknown modifier: $foo…`,
  `Performing an update on the path '_id' would modify the immutable field '_id'`,
  `Cannot apply $inc to a value of non-numeric type. {_id: 1} has the field 'nome' of non-numeric
  type string`, `Update document requires atomic operators`, `a group specification must include an
  _id`, `Unrecognized pipeline stage name: '$foo'`, `unknown operator: $maior`,
  `MongoServerError[Location31254]: Cannot do exclusion on field idade in inclusion projection`,
  `MongoServerError[IndexNotFound]: index not found with name [xyz]`,
  `MongoshInvalidInputError: [COMMON-10001] Missing required argument at position 0
  (Collection.deleteMany)`, `Query filter must be a plain object or ObjectId`,
  `ReferenceError: usuario is not defined`.
- **Detalhes que passam despercebidos**: texto no nível do shell sai sem aspas (`db.usuarios.
  findOne(...).nome` → `Ana`); um comando cujo valor final é `undefined` imprime **uma linha
  vazia** (é o que o mongosh faz com `let x = 5` e com `print('oi')`); `findOne` sem resultado
  imprime `null`; `show collections` mostra uma coleção por linha, em ordem alfabética;
  `show dbs` alinha nome (largura do maior) + 2 espaços + tamanho.

## 3. As três máscaras do teste (e por que elas existem)

O `tools/testar-sim.js` mascara três coisas **antes** de comparar, e informa quantas máscaras usou:

| Máscara | Por quê |
|---|---|
| `ObjectId('…24 hex…')` → `ObjectId('<24hex>')` | o hex tem data + 5 bytes de máquina + contador: muda a cada execução, até no laboratório. O formato é fiel; o valor não pode ser. |
| `ISODate('…')` → `ISODate('<data>')` | idem para `new Date()` e `$currentDate`, que usam o relógio. |
| `24.00 KiB` → `<tam>` (e o alinhamento da linha) | o tamanho em disco do `show dbs` é inventado (ver §5.7). |

Nada mais é mascarado: fora disso, o teste compara byte a byte, incluindo espaços e quebras de linha.

## 4. A diferença que sobrou nos 43 casos

**`SyntaxError` — só a mensagem, sem posição nem moldura.**

O mongosh compila o código com o parser do Babel e, quando a sintaxe está errada, imprime:

```
Uncaught:
SyntaxError: Missing semicolon. (1:33)

> 1 | db.usuarios.find({ nome: "Ana" }) )
    |                                  ^
  2 |
```

O simulador usa o `eval` do próprio motor JavaScript, então imprime:

```
Uncaught:
SyntaxError: Unexpected token ')'
```

Mesma natureza (o código **não** roda, o erro aparezce em vermelho, a linha `Uncaught:` está lá),
mas o texto é o do motor e não há moldura. **Ao escrever uma aula**, use o `pre.term` para mostrar a
mensagem do Babel e nunca uma meta do tipo `erro:Missing semicolon` — ela não passaria. Metas com
`erro:E11000`, `erro:unknown operator`, `erro:MongoInvalidArgumentError` funcionam.

## 5. Diferenças conhecidas fora dos 43 casos

Nenhuma delas aparece nas fixtures; todas foram provocadas de propósito para este documento.

### 5.1 Métodos que existem no mongosh e não no simulador

`Cursor.explain()`, `bulkWrite`, `watch`, `stats`, `validate`, `mapReduce`, `insert`, `remove`,
`findAndModify`, `renameCollection`, `aggregateRaw`, `latencyStats`, `initializeOrderedBulkOp`,
`initializeUnorderedBulkOp`, `reIndex`, `getShardDistribution` — e `db.adminCommand()`, que tem
seção própria (§5.11).

Eles respondem com um erro **do simulador**, deixando claro que é limitação daqui:

```
loja> db.usuarios.explain()
Uncaught MongoshSimError: o simulador do Guia MongoDB não reproduz Cursor.explain() — a saída real
tem hostname, hashes e ~40 parâmetros do servidor
```

Um método que **nem existe** no mongosh (`db.usuarios.zzz()`) recebe a mesma mensagem, enquanto o
mongosh real diria `Uncaught TypeError: db.usuarios.zzz is not a function`. Não use os dois na mesma
aula. A exceção são os cinco métodos de cursor chamados na coleção, que já dão o `TypeError` real
(§5.16).

### 5.2 `$group` não promete ordem — e o simulador também não

A ordem dos grupos não é garantida pelo MongoDB. No laboratório ela **muda entre execuções** (numa
colheita `$group: { _id: "$cliente" }` saiu `Ana, Bruno`; noutra, `Bruno, Ana`). O simulador mantém a
ordem em que os grupos aparecem.

Regra para as aulas: **se a ordem importar, ponha `{ $sort: { _id: 1 } }` depois do `$group`.** Foi o
que fizemos nas fixtures (`aggregate-avg` e `aggregate-unwind-group`) para que o teste seja estável.

### 5.3 Comparação e ordenação entre tipos diferentes

`sort`/`$gt`/`$lt` usam uma ordem de tipos aproximada: números < textos < objetos < arrays <
`null`/ausente < booleanos. O MongoDB tem uma ordem própria e mais fina (MinKey, Null, números,
texto, objeto, array, BinData, ObjectId, booleano, data, timestamp, regex, MaxKey). Ordenar por
arrays usa sempre o menor elemento (o MongoDB usa o menor ou o maior conforme a direção).

### 5.4 Operadores que o motor de consultas não tem

Consulta: `$where`, `$text`, `$jsonSchema`, `$bitsAllSet`/`$bitsAnySet`, `$geoWithin`/`$near`,
`$comment`, `$rand`, collation. Projeção: `$meta`, `$elemMatch` em projeção (`$slice` funciona).
Update: *arrayFilters*, operadores posicionais (`$`, `$[]`, `$[<id>]`), `$bit`, pipeline de
agregação no update. Agregação: `$lookup`, `$facet`, `$bucket`, `$bucketAuto`, `$graphLookup`,
`$setWindowFields`, `$map`, `$reduce`, `$function`, `$out`, `$merge`, `$sample`, `$unionWith`,
`$mergeObjects`, `$dateToString`, `$switch`, `$regexMatch`, `$text`, `$search`.

Nas consultas que o motor conhece, um operador desconhecido **dá o erro real** (`unknown operator:
$x`); numa agregação, um estágio desconhecido também (`Unrecognized pipeline stage name`). Nas
expressões de `$project`/`$addFields`, um operador fora da lista responde
`Unrecognized expression '$x'` — o código de erro real é `Location168`, mas a mensagem pode variar
com a versão.

### 5.5 Índices

Só existe o que as aulas precisam: `_id_`, índices simples/compostos, `unique`, `name`. Não há
`sparse`, `partialFilterExpression`, `expireAfterSeconds`, `collation`, texto, `2dsphere`,
`wildcard`, nem o custo real de escrita. O índice único **é** validado em `insertOne`, `insertMany`,
`updateOne`, `updateMany`, upsert e `createIndex` (com a mensagem `E11000 … index: nome_1 dup key:
{ nome: "Camiseta" }`, igual à do laboratório). Opção que chega e é **ignorada**: `sparse: true`
(ver §5.17).

`insertMany` com documento repetido: o laboratório devolve um bloco grande (`Result: BulkWriteResult
{…}` + `Write Errors: [ WriteError {…} ]`) e deixa gravados os documentos anteriores ao erro; o
simulador devolve **uma linha** `Uncaught MongoServerError: E11000 …` e desfaz o lote inteiro. Se a
aula precisar mostrar o bloco, use `pre.term` com a saída do laboratório e marque como ilustrativo.

### 5.6 O shell

Suportados: `use` (com a validação do real: `use` sem argumento e `use "loja"` dão
`MongoshInvalidInputError`, §5.18), `show dbs`, `show databases`, `show collections`, `show tables`,
`db`, `it`, `help`, `version`, `exit`, `quit`, `cls` (não limpa a tela: só não imprime nada), `print`,
`printjson`, `sleep` (não dorme). `show` com argumento inválido (`show db`) também dá o erro do real.

Não suportados: `show profile`, `show users`, `show roles`, `show logs`, `load`, `connect`, `Mongo`,
`isInteractive`, `enableTelemetry`, `passwordPrompt`, `EJSON`, `loadBalanced`, `sp`. E as formas de
sair/ajuda com ponto ou chamada — `.exit`, `.help`, `exit(3)`, `db.help()`, `db.colecao.help()` —
estão na §5.20.

O `help` do simulador é **curto e próprio** (lista o que funciona aqui, em ~15 linhas). O do mongosh
real é uma tabela de ~40 métodos com descrição; copiar aquilo para uma aula é legítimo, mas o texto
que o aluno vê na caixa é o curto.

`db.stats()` existe e tem o formato do real (`Long('3')` nos contadores), mas os números de tamanho
são estimados, não medidos: `avgObjSize`, `dataSize`, `storageSize`, `indexSize` e `totalSize` não
batem com o `mongod`. Já `collections` e `objects` contam o que está na memória (o real inclui
índices na conta de `objects`).

### 5.7 `show dbs` e o tamanho em disco

O tamanho é inventado (`8192 + 1024 × (documentos + coleções)` para o banco do aluno; `admin` 40.00
KiB, `config` 76.00 KiB, `local` 40.00 KiB, fixos). O **formato** é fiel: duas casas decimais, `KiB`,
nome alinhado à esquerda e tamanho à direita. No laboratório o número muda a cada escrita — por isso
a aula nunca deve pedir uma meta com o tamanho dentro.

### 5.8 Como o código do aluno é executado

Cada caixa tem a **própria sessão** (banco em memória independente), então uma caixa não vê o que a
outra gravou. `Rodar` continua a sessão daquela caixa (clicar duas vezes num `insertOne` insere duas
vezes, como num shell de verdade); `Resetar banco` recomeça do banco padrão; `Verificar missão`
**sempre** reseta antes de rodar, para a meta não depender de cliques anteriores.

O código roda com `eval` dentro de uma função cujo escopo tem `db` e os ajudantes (`ObjectId`,
`ISODate`, `Long`, `NumberLong`, `NumberInt`, `NumberDecimal`, `Double`, `print`, `printjson`,
`sleep`). `document`, `window`, `globalThis`, `fetch`, `XMLHttpRequest`, `localStorage`, `require`,
`process` e afins ficam `undefined` ali dentro — é o suficiente para o aluno não tropeçar em rede,
mas **não é uma caixa de areia de segurança**: é uma ferramenta de estudo, não coloque código de
terceiros nela.

`let`/`const` no começo de uma linha são trocados por `var` para o valor sobreviver à linha seguinte
(o mongosh mantém as duas formas no contexto do REPL). `const { nome } = obj` também funciona.

Um laço infinito **congela a aba**, como congelaria o mongosh (sem Ctrl+C).

### 5.9 O prompt de continuação

A decisão de continuar (`... `) vem de um scanner de parênteses, colchetes, chaves, strings, modelos
e comentários — não de um parser JavaScript completo. Consequências:

- parêntese/colchete/chave/string aberta → continua (`... `), igual ao mongosh;
- linha terminando em operador (`+`, `.`, `,`) **não** continua: o simulador trata a linha como
  comando completo. Se a aula precisar de um comando quebrado em várias linhas por causa do tamanho,
  quebre dentro de parênteses (é o que as caixas fazem).
- um `/` é regex ou divisão por heurística (o caractere anterior); `a / b` divide, `/^A/` é regex.

### 5.10 Detalhes pequenos que não valem uma aula

- `Cursor.next()` não avança; `hasNext()` olha a lista inteira; `count()` aplica `sort`/`skip`/
  `limit` (o real, não).
- `countDocuments()` ignora as opções `skip`/`limit`/`hint`.
- Cursor reaproveitado (`b = db.usuarios.find()` e depois `b.limit(1)`) funciona no simulador; o
  mongosh 2.5.6 responde `MongoCursorInUseError: Cursor is already initialized`.
- Não há limite de 16 MB por documento, nem validação de nome de coleção, nem `system.*`.
- `ObjectId()` sem argumento gera um hex com data + 5 bytes fixos por sessão + contador; `equals`,
  `toHexString`, `getTimestamp` e `ObjectId.isValid` existem.
- `NumberInt(5)` devolve o número 5 (igual ao mongosh); `NumberLong` imprime `Long('42')`;
  `Decimal128` imprime `Decimal128('…')`; não há aritmética de `Long`/`Decimal128`.
- Um documento com emoji pode quebrar de linha um caractere antes/depois do real: a largura é contada
  em unidades de código, não em colunas de tela.
- `show dbs` sempre lista `admin`, `config` e `local`; `db.dropDatabase()` apaga o banco da memória
  (e ele volta a existir se você escrever nele de novo).

### 5.11 `db.adminCommand()` não existe no simulador (relatado pelos autores)

| | |
|---|---|
| **Simulador** | `loja> db.adminCommand({ ping: 1 })` → `Uncaught TypeError: db.adminCommand is not a function` |
| **mongosh real** | `loja> db.adminCommand({ ping: 1 })` → `{ ok: 1 }` · `db.adminCommand({ serverStatus: 1 }).ok` → `1` (o documento do `serverStatus` é enorme: host, versão, contadores, memória) |

O `db` do simulador só tem `getName`, `getCollection`, `createCollection`, `dropDatabase`,
`getCollectionNames`, `getCollectionInfos`, `version` e `stats`. Comando administrativo não é
assunto de aula de MongoDB para quem nunca viu banco, e o `serverStatus` traria dado da máquina
para a saída — por isso ele não entrou. Quem quiser mostrar a versão do servidor tem `db.version()`
→ `8.0.4` nos dois.

**Na aula**: se precisar de `adminCommand` (ping, serverStatus), mostre num `pre.term` com a saída do
laboratório e um `div.note` dizendo que é ilustrativo. Não peça `adminCommand` numa caixa.

### 5.12 `$type: "decimal"` não casa com `NumberDecimal` (relatado pelos autores)

| | |
|---|---|
| **Simulador** | `db.ztipos.insertOne({ v: NumberDecimal("1.5") })` e `db.ztipos.find({ v: { $type: "decimal" } })` → `[]` (e `$type: "object"` casaria, errado) |
| **mongosh real** | `[ { _id: 1, v: Decimal128('1.5') } ]` para `"decimal"` e **nada** para `"object"` |

A **impressão** do valor está fiel (`Decimal128('1.5')`); o que não está é a classificação usada pelo
`$type`, que devolve `object` para o `Decimal128`. Funcionam: `string`, `int`, `double`, `number`,
`bool`, `array`, `object`, `objectId`, `date`, `null`, `regex` e `missing`.

**Na aula**: ensine `$type` com esses tipos; para `Decimal128`, mostre a saída no `pre.term` e não
use `$type` em meta.

### 5.13 `findOne(filtro, projeção, { sort })` ignora o terceiro argumento (relatado pelos autores)

| | |
|---|---|
| **Simulador** | `db.usuarios.findOne({}, { nome: 1, _id: 0 }, { sort: { idade: -1 } })` → `{ nome: 'Ana' }` |
| **mongosh real** | `{ nome: 'Bruno' }` (o mais velho, idade 34) |

O `findOne` do simulador aceita dois argumentos e ignora o terceiro — inclusive `{ sort }`. O
`find(...).sort(...).limit(1)` faz o mesmo trabalho e funciona nos dois.

**Na aula**: para "o documento mais velho", use `db.usuarios.find({}).sort({ idade: -1 }).limit(1)`
ou um filtro que já isole o documento; deixe o `findOne` com `{ sort }` para o `pre.term`.

### 5.14 `db.version` sem parênteses (relatado pelos autores)

| | |
|---|---|
| **Simulador** | `loja> db.version` → `[Function: (anonymous)]` |
| **mongosh real** | `[Function: version] AsyncFunction { apiVersions: [ 0, 0 ], returnsPromise: true, serverVersions: [ '0.0.0', '999.999.999' ], topologies: [ 'ReplSet', 'Sharded', 'LoadBalanced', 'Standalone' ], … }` (multilinha; abreviado aqui) |

O simulador imprime a função sem nome porque ela é criada como propriedade do objeto `db`
(`alvo.version = function () {…}`), sem a inferência de nome que o `util.inspect` do mongosh mostra.

**Na aula**: escreva sempre `db.version()` — devolve `8.0.4` nos dois. `db.version` sem parênteses
não é conteúdo de aula.

### 5.15 Resultado vazio: `[]` em vez de silêncio (relatado pelos autores; mantido de propósito)

| | |
|---|---|
| **Simulador** | `loja> db.usuarios.find({ nome: "Zeca" })` → `[]` |
| **mongosh real** | não imprime nada: a linha seguinte já é o prompt `loja>` |

O simulador mostra `[]` porque há páginas escritas contando com essa saída; o comportamento foi
mantido de propósito, a pedido dos autores. Efeito colateral a observar: uma meta como
`outre:^\s*\[\s*\]$` prova "nada encontrado" **no simulador**, mas no mongosh real a saída é uma
linha vazia.

**Na aula**: para "nada encontrado", prefira `countDocuments()` → `0` (igual nos dois) ou
`findOne()` → `null`. E cuidado com `outre:^\s*$` (passa no simulador e falha no real).

### 5.16 (corrigido) métodos de cursor chamados na coleção

Antes, `db.usuarios.limit(2)` caía no erro genérico do simulador
(`Uncaught MongoshSimError: o simulador do Guia MongoDB não reproduz db.usuarios.limit()`), enquanto o
laboratório responde `Uncaught TypeError: db.usuarios.limit is not a function`.

Agora os cinco métodos que só existem no cursor — **`limit`, `skip`, `sort`, `pretty`, `toArray`** —
chamados **na coleção** dão exatamente o erro do real:

```
loja> db.usuarios.limit(2)
Uncaught TypeError: db.usuarios.limit is not a function
```

No cursor (`db.usuarios.find({}).limit(2)`) eles continuam funcionando normalmente, e os outros
métodos desconhecidos seguem com a mensagem própria do simulador (§5.1).

### 5.17 `sparse: true` é aceito e ignorado (achado ao testar a página `indice-unico.html`)

| | |
|---|---|
| **Simulador** | `db.usuarios.createIndex({ email: 1 }, { unique: true, sparse: true })` → `Uncaught MongoServerError: E11000 duplicate key error collection: loja.usuarios index: email_1 dup key: { email: undefined }` (todo documento do banco padrão não tem `email`) |
| **mongosh real** | `email_1` — a criação passa, porque o índice *sparse* ignora os documentos sem o campo |

O `sparse` não é guardado no índice nem consultado na checagem de unicidade: o simulador trata
`sparse: true` como `false`. Duas consequências:

- a caixa de `indice-unico.html` que cria o índice único *sparse* falha com `E11000`, e a meta
  `semerro` não pode ser cumprida;
- a mensagem do simulador diz `{ email: undefined }`, enquanto o laboratório diz `{ email: null }` e,
  para erro **na construção** do índice, prefixa `Index build failed: <uuid>: Collection
  loja.usuarios ( <uuid> ) :: caused by :: ` antes do `E11000`. Nos erros de `insertOne` o
  laboratório não tem esse prefixo, e o simulador acerta nesse caso.

**Na aula**: para falar de índice único, use documentos que **tenham** o campo (o caso do
`nome` repetido, §5.5). Para `sparse`, mostre a saída do laboratório num `pre.term` e explique; não
peça `sparse` numa meta.

### 5.18 Corrigido nesta rodada (projeção com `_id: 0`, `$sum` de array, `db.colecao`, insert e shell)

Tudo aqui foi medido no `mongod` 8.0.4 / `mongosh` 2.5.6 e agora bate com o real.

**`_id: 0` junto com inclusão** (era o mais grave: a caixa da aula de projeção quebrava)

| | |
|---|---|
| **Antes** | `db.usuarios.find({}, { _id: 0, nome: 1 })` funcionava, mas `db.usuarios.aggregate([{ $project: { _id: 0, nome: 1 } }])` dava `MongoServerError[Location31254]: Invalid $project :: caused by :: Cannot do exclusion on field _id in inclusion projection` |
| **Real** | `[ { nome: 'Ana' }, { nome: 'Bruno' }, { nome: 'Carla' } ]` nos dois casos |
| **Agora** | igual ao real: `_id` é a exceção da regra, pode ser excluído de uma projeção de inclusão (e incluído numa de exclusão). Os outros campos continuam sem poder misturar: `{ nome: 1, idade: 0 }` segue dando `Cannot do exclusion on field idade in inclusion projection` |

De quebra: `$project: {}` agora dá `Invalid $project :: caused by :: projection specification must
have at least one field` (`[Location51272]`), como o real (antes devolvia o documento inteiro). E
`{ _id: 1 }` continua devolvendo **só** o `_id`, como no laboratório.

**`$sum`/`$avg`/`$min`/`$max` sobre caminho que atravessa array**

| | |
|---|---|
| **Antes** | `db.pedidos.aggregate([{ $project: { _id: 0, cliente: 1, s: { $sum: '$itens.qtd' } } }])` → `s: 0` |
| **Real** | `[ { cliente: 'Ana', s: 1 }, { cliente: 'Bruno', s: 2 } ]` |
| **Agora** | igual ao real |

A causa era o leitor de caminho: `$itens.qtd` devolvia `undefined` porque não atravessava o array.
O ajuste vale só para esses quatro acumuladores: `$itens.qtd` vira `[1]`, e com **uma** expressão o
servidor percorre o array. Com várias expressões (`$sum: ['$itens.qtd', 10]`) não percorre: dá `10`,
que já era o valor certo. `$min`/`$max` também passaram a comparar qualquer tipo pela ordem do BSON —
`$max: ['$itens.preco', 100]` → `[ 49.9 ]` (antes dava `100`) e `$min: '$tags'` → `'dev'` (antes dava
`null`). O caso do relato com strings (`$sum: '$tags'`, tags sendo `['dev', 'leitura']`) dá `0` **nos
dois** — ver §5.19.

**`db.<colecao>` sozinho derrubava o simulador**

| | |
|---|---|
| **Antes** | `loja> db.usuarios` → `MongoshSimError: o simulador do Guia MongoDB não reproduz db.usuarios.__mongosh()` (erro não capturado; a caixa toda falhava) |
| **Real** | `loja.usuarios` |
| **Agora** | `loja.usuarios` |

Era o comando ensinado na aula do prompt. A formatação também ficou à prova de Proxy: se um objeto não
tem representação própria, ela cai no formato genérico em vez de estourar.

**`insertOne`/`insertMany` com valor que não é documento**

| | |
|---|---|
| **Antes** | `db.t.insertOne('Ana')` → `Uncaught MongoInvalidArgumentError: Document to insert must be a plain object` |
| **Real** | aceita e grava `{ '0': 'A', '1': 'n', '2': 'a', _id: ObjectId('…') }` (copia as propriedades do valor; `42` e `null` viram só `{ _id: … }`, `[1, 2]` vira `{ '0': 1, '1': 2, _id: … }`) |
| **Agora** | igual ao real, com o `_id` no fim, como o servidor devolve |

Mensagens de `insertMany` que estavam diferentes e agora são as do real:
`insertMany([])` → `MongoInvalidArgumentError: Invalid BulkOperation, Batch cannot be empty` (antes o
simulador **aceitava**) e `insertMany({ a: 1 })` → `MongoInvalidArgumentError: Argument "docs" must be
an array of documents` (antes dizia só `documents must be an array`).

O `insertMany` com `_id` repetido **continua** devolvendo uma linha (item 8 do relato): o real
devolve `Uncaught:` + `MongoBulkWriteError: E11000 …` + `Result: BulkWriteResult { … }` +
`Write Errors: [ WriteError { … } ]`, e deixa gravados os documentos anteriores ao erro. O simulador
desfaz o lote inteiro. Isso está descrito na §5.5 e não mudou nesta rodada.

**`use` e `show` validam como o shell de verdade**

| comando | antes (simulador) | real e agora |
|---|---|---|
| `use "loja"` | aceitava e trocava o banco | `Uncaught MongoshInvalidInputError: [COMMON-10001] Invalid database name: "loja"` |
| `use` | `Uncaught ReferenceError: use is not defined` | `Uncaught MongoshInvalidInputError: [COMMON-10001] Missing required argument at position 0 (Mongo.use)` |
| `show db` | `Uncaught:` + quebra de linha + `SyntaxError: Unexpected identifier 'db'` | `Uncaught MongoshInvalidInputError: [COMMON-10001] 'db' is not a valid argument for "show".` |
| `show` | idem | `… 'undefined' is not a valid argument for "show".` |

A regra do nome de banco é a do servidor: sem espaço, `"`, `$`, `/`, `\` e ponto — `use a.b` e
`use a/b` dão `Invalid database name`. `use 1abc` e `use 'loja'` (aspas simples) são aceitos no real e
aqui também. E `use` no banco em que já se está imprime `already on db loja` (antes dizia
`switched to db loja`); `use admin` continua `switched to db admin`.

### 5.19 O que o relato apontou e NÃO é diferença (medido no laboratório)

Dois pontos do relato não se confirmaram no `mongosh` 2.5.6 com o `mongod` 8.0.4. Ficam registrados
para ninguém "corrigir" o que já está certo.

**O prefixo `[Location…]` existe no mongosh real.** O relato dizia que o real imprime
`MongoServerError: Invalid $project :: caused by :: …`, sem colchete. O que sai de verdade:

```
loja> db.usuarios.aggregate([{ $project: { nome: 1, idade: 0 } }])
Uncaught MongoServerError[Location31254]: Invalid $project :: caused by :: Cannot do exclusion on field idade in inclusion projection

loja> db.usuarios.find({ idade: { $maior: 30 } })
Uncaught MongoServerError[BadValue]: unknown operator: $maior
```

O simulador já imprime assim. O colchete traz o **código/codeName** do erro do servidor, e o mongosh só
o omite quando o erro não tem esse campo — é o caso do `E11000` do `insertOne`, que sai
`Uncaught MongoServerError: E11000 duplicate key error collection: …` nos dois. Ou seja: a regra é a
mesma, o simulador está fiel, nada a mudar.

**`$sum` de um array de strings dá `0` nos dois.** `db.usuarios.aggregate([{ $project: { _id: 0, nome:
1, b: { $sum: '$tags' } } }])` → `b: 0` no laboratório **e** aqui (strings são ignoradas; só números
somam). O que estava errado era `$sum` de um caminho que atravessa array de **números** (`$itens.qtd`),
corrigido na §5.18.

### 5.20 Sair e pedir ajuda: `.exit`, `.help`, `exit(3)`, `db.help()`, `db.colecao.help()`

| comando | simulador | mongosh real |
|---|---|---|
| `.exit` | `Uncaught:` + quebra de linha + `SyntaxError: Unexpected token '.'` | sai do shell |
| `.help` | o mesmo `SyntaxError` (com `Uncaught:` em outra linha) | tabela de comandos de REPL (`.break`, `.clear`, `.editor`, `.exit`, `.help`, `.load`, `.save`) |
| `exit` / `quit()` | não imprime nada (mesma saída visível) e a sessão continua | encerra o mongosh |
| `exit(3)` | `Uncaught ReferenceError: exit is not defined` | encerra com código 3 |
| `db.help()` | `Uncaught TypeError: db.help is not a function` | tabela "Database Class" com ~40 métodos (`getMongo`, `getName`, `runCommand`, `adminCommand`, `aggregate`, `getSiblingDB`…) |
| `db.usuarios.help()` | `Uncaught MongoshSimError: o simulador do Guia MongoDB não reproduz db.usuarios.help()` | tabela "Collection Class" com ~30 métodos |

Nada disso é conteúdo de aula introdutória, e o simulador não pode "sair" (a caixa continuaria na
página). O que a aula pode usar: `help` (sem ponto) imprime a ajuda curta do simulador e `version`
imprime a versão. `exit`/`quit()` continuam aceitos e sem saída, o que é indistinguível do real numa
transcrição. Se a aula quiser mostrar o `.help` de verdade, use `pre.term` com a saída do laboratório.

### 5.21 Ordem: o `sort` vem antes da projeção (corrigido)

| | |
|---|---|
| **Antes** | `db.usuarios.find({}, { nome: 1 }).sort({ idade: -1 })` → `[ { _id: 1, nome: 'Ana' }, { _id: 2, nome: 'Bruno' }, { _id: 3, nome: 'Carla' } ]` (ordem de inserção: a projeção era aplicada antes, e `idade` já não existia para ordenar) |
| **Real** | `[ { _id: 2, nome: 'Bruno' }, { _id: 1, nome: 'Ana' }, { _id: 3, nome: 'Carla' } ]` — ordena por `idade` mesmo que `idade` não esteja na projeção |
| **Agora** | igual ao real |

O cursor guarda os documentos inteiros e projeta na hora de imprimir, **depois** de `sort`, `skip` e
`limit` — a ordem do servidor é filtrar → ordenar → cortar → projetar. Vale para
`find(projeção).sort()`, `.skip()`, `.limit()`, `.toArray()` e `it`. O `aggregate` já respeitava a
ordem dos estágios.

### 5.22 Update posicional `$` (corrigido) e `$[]`/`$[id]` (recusados)

| | |
|---|---|
| **Antes** | `db.pedidos.updateOne({ "itens.produto": "Caneca" }, { $inc: { "itens.$.qtd": 1 } })` → `modifiedCount: 1` e o documento **igual** (o `$` era tratado como nome de campo) |
| **Real** | `modifiedCount: 1` e `itens: [ { produto: 'Caneca', qtd: 3, preco: 29.9 } ]` (era 2) |
| **Agora** | igual ao real |

O `$` vale pelo primeiro elemento do array que satisfaz as condições que o filtro impõe **àquele
array** — `"itens.produto": "Caneca"`, `"itens.qtd": { $gte: 2 }` ou `itens: { $elemMatch: { … } }`.
Sem condição sobre o array, o update inteiro falha, como no real:

```
loja> db.pedidos.updateOne({ cliente: "Bruno" }, { $inc: { "itens.$.qtd": 1 } })
Uncaught MongoServerError: The positional operator did not find the match needed from the query.
```

Funciona em `updateOne`, `updateMany` (o índice é resolvido por documento) e `findOneAndUpdate`, com
qualquer modificador (`$set`, `$inc`, `$unset`…).

**Não implementados**: `$[]` (todos os elementos) e `$[identificador]` (`arrayFilters`). O real faz
`{ $inc: { "itens.$[].qtd": 10 } }` somar 10 em todos os itens e
`{ $inc: { "itens.$[i].qtd": 1 } }` com `arrayFilters: [ { "i.qtd": 2 } ]` somar só nos filtrados;
aqui os dois respondem:

```
Uncaught MongoshSimError: o simulador do Guia MongoDB não reproduz o operador $[] ou $[identificador] no update()
```

Antes o `$[]` era aceito, respondia `modifiedCount: 1` e **não mudava nada** — pior do que o erro, e
foi trocado de propósito. Na aula: use `$` para "o item que casou", a posição explícita
(`"itens.0.qtd"`) quando precisar de um elemento certo, e deixe `$[]`/`arrayFilters` para um
`pre.term` com a saída do laboratório.

## 6. O que fazer quando a aula precisa de algo desta lista

1. **Saída real, sempre**: se a aula precisa mostrar `explain()`, `$lookup`, `bulkWrite` ou o bloco
   de `Write Errors`, coloque a saída do laboratório num `pre.term` e explique. Não peça isso na
   caixa.
2. **Missão que o simulador consegue provar**: prefira `outre:` com um trecho estável (um nome, um
   contador), `cmd:` quando o que importa é o comando, `erro:` para as mensagens reais da seção 2 e
   `semerro` para "tem de rodar limpo".
3. **Ordem não é conteúdo**: nada de meta que dependa da ordem de `$group`, do `ObjectId` gerado ou
   do tamanho em disco. Para a ordem que a aula quer mostrar, use `$sort` e diga isso no texto.
4. **Diga quando é ilustrativo**: `div.note` com "saída ilustrativa" é aceito pelo §6 do
   `CONTRIBUINDO.md`; inventar uma saída que o simulador não produz, não.

## 7. Histórico

- As 43 fixtures foram colhidas do mongosh 2.5.6 / mongod 8.0.4 com o `seed.js` da seção 4, cada caso
  num mongosh interativo recém-aberto (`tools/coletar-lab.js`).
- O formatador foi calibrado por medição, não por memória: a quebra de linha acontece em 72
  caracteres (71 cabem), o que corresponde ao `breakLength: 80` + `compact: 3` do `util.inspect` do
  Node 22 com os ajustes que o mongosh passa; o teste roda 1.500 valores aleatórios contra o
  `util.inspect` para garantir que continua batendo.
- O restante das mensagens de erro e formatos de resultado saiu de execuções no laboratório
  registradas em `tools/lab-fixtures.json` e nas seções acima.
- As seções §5.11 a §5.17 vieram do relato dos autores que já escrevem as páginas com o simulador
  (a §5.17 apareceu ao rodar `tools/testar-missoes.js --todas` sobre a página `indice-unico.html`).
  Só a §5.16 foi corrigida no código (é o `TypeError` do real); as outras ficaram documentadas de
  propósito, porque corrigi-las mudaria saída em que páginas já publicadas se apoiam.
- A rodada seguinte (relato do autor sobre `_id: 0`, `$sum`, prefixo de erro e nove itens de shell)
  foi medida caso a caso no `mongod` 8.0.4 com o `mongosh` 2.5.6 do laboratório: o que se confirmou
  está corrigido e descrito na §5.18; o que não se confirmou está na §5.19; o que ficou de fora
  (bloco de `Write Errors` e as formas de ajuda/saída) está na §5.5 e na §5.20. Em cada caso
  corrigido, a saída do simulador foi comparada com a do laboratório antes e depois.
- A rodada dos dois bugs de correção (§5.21 ordem × projeção, §5.22 update posicional) também foi
  medida no laboratório antes e depois. A ordem passou a ser a do servidor (filtrar → ordenar →
  cortar → projetar) e o `$` do update passou a resolver o índice pelo filtro; `$[]` e
  `$[identificador]`, que eram aceitos sem efeito, passaram a ser recusados com mensagem do
  simulador. Depois disso, `tools/testar-sim.js` seguia com 42/43 idênticos e as metas das páginas não
  mudaram (nenhuma "não cumpre").
