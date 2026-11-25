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
`initializeUnorderedBulkOp`, `reIndex`, `getShardDistribution`.

Eles respondem com um erro **do simulador**, deixando claro que é limitação daqui:

```
loja> db.usuarios.explain()
Uncaught MongoshSimError: o simulador do Guia MongoDB não reproduz Cursor.explain() — a saída real
tem hostname, hashes e ~40 parâmetros do servidor
```

Um método que **nem existe** no mongosh (`db.usuarios.zzz()`) recebe a mesma mensagem, enquanto o
mongosh real diria `Uncaught TypeError: db.usuarios.zzz is not a function`. Não use os dois na mesma
aula.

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
{ nome: "Camiseta" }`, igual à do laboratório).

`insertMany` com documento repetido: o laboratório devolve um bloco grande (`Result: BulkWriteResult
{…}` + `Write Errors: [ WriteError {…} ]`) e deixa gravados os documentos anteriores ao erro; o
simulador devolve **uma linha** `Uncaught MongoServerError: E11000 …` e desfaz o lote inteiro. Se a
aula precisar mostrar o bloco, use `pre.term` com a saída do laboratório e marque como ilustrativo.

### 5.6 O shell

Suportados: `use`, `show dbs`, `show databases`, `show collections`, `show tables`, `db`, `it`,
`help`, `version`, `exit`, `quit`, `cls` (não limpa a tela: só não imprime nada), `print`,
`printjson`, `sleep` (não dorme).

Não suportados: `show profile`, `show users`, `show roles`, `show logs`, `load`, `connect`, `Mongo`,
`isInteractive`, `enableTelemetry`, `passwordPrompt`, `EJSON`, `loadBalanced`, `sp`.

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
