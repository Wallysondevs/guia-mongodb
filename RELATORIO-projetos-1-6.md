# Relatório — Projetos 1 a 6 (contatos, catálogo, carrinho, blog, biblioteca, API)

Autor: redator dos projetos 1 a 6. Laboratório próprio: `~/lab-mongo`, porta **27035**
(`./lab-prof.sh 27035`). Toda saída de `pre.term` foi colhida nesse `mongod` (MongoDB 8.0.4) ou, na
página da API, executada com o Node 22 e o Mongoose 8.24 de `~/lab-mongo/node-lab`; nenhuma foi
escrita de memória.

## 1. O que foi entregue

| Arquivo | Título | Palavras (texto visível) | Caixas | h2 numerados | Cenários | Tables |
|---|---|---|---|---|---|---|
| `projeto-contatos.html` | Agenda de Contatos | 5.632 | 3 | 14 | 4 | 4 |
| `projeto-catalogo.html` | Catálogo de Produtos | 4.932 | 3 | 14 | 4 | 4 |
| `projeto-carrinho.html` | Carrinho de Compras | 4.891 | 3 | 15 | 4 | 3 |
| `projeto-blog.html` | Blog com Comentários | 4.247 | 3 | 14 | 4 | 3 |
| `projeto-biblioteca.html` | Biblioteca | 3.991 | 3 | 13 | 4 | 4 |
| `projeto-api-node.html` | API com Node + Mongoose | 4.427 | 3 | 13 | 4 | 4 |

Todas com 1–2 `dl.anatomy`, 3 `.mc`, 1 `.exercise`, 2+ `pre.term` e `<h2>Resumo</h2>`.
`node tools/testar-missoes.js -q` nos seis arquivos: **66 ok, 0 FALHA, 0 aviso**.

Commits locais (sem push): `Nível 3: Agenda de contatos, catálogo e carrinho`,
`Nível 3: Blog com comentários`, `Nível 3: Biblioteca`, `Nível 3: API com Node + Mongoose`,
`Projetos: coerência de estados e drop() explicado` e
`API: porta padrão 27017 nas strings de conexão`.
**Atenção:** `projeto-contatos.html`, `projeto-catalogo.html` e `projeto-api-node.html` foram varridos
para dentro de commits de outro autor (`8323250` e `b5b310a`) antes de eu commitar — o conteúdo está
íntegro no repositório, mas o histórico não atribui esses arquivos aos meus commits. Vale conferir se
o hábito de `git add -A` na raiz continua; ele atropela a autoria dos outros autores.

## 2. Coleções criadas no laboratório (para reproduzir)

Banco `loja`: `contatos` (3 documentos na v3), `catalogo` (4 documentos na v3, com índice único em
`sku` e índice de texto em `nome`), `carrinhos` (1 carrinho com 2 itens, mais índices TTL e parcial),
`posts` + `comentarios` (1 post, 4 comentários e 1 resposta), `livros` + `socios` + `emprestimos` +
`exemplares` (3 livros, 3 sócios, 4 empréstimos, 4 exemplares) e `produtos` (gravada pelo Mongoose,
com índice `sku_1` criado pelo `unique: true` do schema).

Os scripts de semeadura e as consultas estão em `/tmp/s1*.txt` a `/tmp/s5*.txt` (mongosh) e em
`/tmp/api/*.js` (Node/Mongoose, incluindo `server.js`, `erros.js`, `bench.js` e `conexao-erro.js`).

## 3. Achados para quem mantém `assets/mongoshsim.js`

Não editei `assets/` nem `tools/`. O que segue foi medido contra o simulador desta rodada; o
`tools/DIFERENCAS.md` já lista vários destes operadores como ausentes (§5.4, §5.5, §5.13), então o
que trago são os casos em que a ausência **não dá erro** — os mais perigosos para quem escreve aula.

### 3.1 Atualização posicional `$` "funciona" mas não muda nada (grave)

```js
db.t.insertOne({ _id: 1, itens: [ { sku: "A", qtd: 1 }, { sku: "B", qtd: 2 } ] })
db.t.updateOne({ "itens.sku": "B" }, { $inc: { "itens.$.qtd": 1 } })
db.t.findOne({}, { _id: 0 })
```

Simulador: `{ acknowledged: true, …, modifiedCount: 1 }` e o documento **continua** com
`qtd: 2`. MongoDB real: `qtd` vira `3`. O §5.4 diz que o operador posicional não existe no motor,
mas o simulador não recusa o comando: devolve sucesso e `modifiedCount: 1`, como se tivesse aplicado.
Sugestão: ou lançar erro explícito de "não implementado", ou não reportar `modifiedCount` quando o
caminho não foi resolvido. Para o material, escrevi a atualização posicional só em `pre.term`
(colhida no laboratório) e desenhei as caixas com `$push`, `$pull` e agregação.

### 3.2 `sort` é ignorado quando o campo ordenado não está na projeção

```js
db.t.insertMany([{ _id: 1, d: ISODate("2024-05-01T00:00:00Z") }, { _id: 2, d: ISODate("2024-06-01T00:00:00Z") }])
db.t.find({}, { _id: 1 }).sort({ d: -1 })          // simulador: [ { _id: 1 }, { _id: 2 } ]
db.t.find({}, { _id: 1, d: 1 }).sort({ d: -1 })    // simulador: [ { _id: 2, d: … }, { _id: 1, d: … } ]
```

MongoDB real ordena nos dois casos (`_id: 2` primeiro). O simulador parece aplicar a projeção antes
da ordenação, e o campo descartado deixa de existir para o `sort`. Isso reprova a solução de quem
escreve a consulta certa e projeta só o que a tela mostra — um padrão comum. Foi o que me obrigou a
incluir `criadoEm` na projeção da caixa do blog. O §5.3 fala de comparação entre tipos, mas não
deste recorte.

### 3.3 Projeção com caminho pontuado devolve `[ {} ]`

```js
db.t.find({}, { "itens.sku": 1, _id: 0 })
```

Simulador: `[ {} ]`. MongoDB real: `[ { itens: [ { sku: 'A' }, { sku: 'B' } ] } ]`. Como o
`findOne`/`find` com caminho pontuado aparece em toda aula de documento aninhado, vale corrigir ou
recusar com erro. Nas caixas, projetei o array inteiro (`{ itens: 1 }`) e deixei o caminho pontuado
no texto, com saída do laboratório.

### 3.4 `$expr` com `$sum` sobre caminho de array devolve `[]` em silêncio

```js
db.t.find({ $expr: { $gt: [ { $sum: "$itens.qtd" }, 2 ] } })
```

Simulador: `[]`. Real: devolve o documento (soma 3). O `$expr` simples (`$gt: ["$d", 3]`) funciona,
então o problema é o `$sum` dentro dele. Não usei `$expr` em caixa nenhuma; fica o registro.

Confirmações do que já está no `DIFERENCAS.md`: `$lookup`, `$map`, `$facet` e `$setWindowFields`
seguem ausentes, com mensagens iguais às de erro de digitação (`Unrecognized pipeline stage name:
'$lookup'`); `partialFilterExpression`, `expireAfterSeconds`, `sparse` e índice de texto não existem
no simulador (por isso todo índice desse tipo aparece só em `pre.term`).

## 4. Achados para o `CONTRIBUINDO.md` / testador

### 4.1 A tabela de página "projeto" é mais frouxa que a encomenda

O testador pede, para `projeto`: `cenario: 0`, `resumo: 0`, `term: 1`, `ref: 1`, `mc: 0`,
`exercicio: 0`. A encomenda dos projetos 1 a 6 pede 3 `div.cenario`, `<h2>Resumo</h2>`, 2+
`pre.term`, 2+ `table.ref` e 3 `.mc` + 1 `.exercise`. Sugestão: subir esses números no tipo
`projeto` (o mesmo vale para 7 a 12, que já registraram isso no relatório deles). Enquanto a régua não
sobe, uma página "no mínimo" passa no testador e reprova na revisão humana.

### 4.2 `pre.out` não é isento de escape, e o CONTRIBUINDO não diz isso

O §3 do CONTRIBUINDO isenta `pre.term` de escapar `<`, `>` e `&`; o testador também isenta
`pre.script`, mas **não** isenta `pre.out` (o bloco de mensagem de erro das seções "Quando dá
errado"). Mensagens reais com `>=` ou `->` dentro de `pre.out` reprovam com
`">" sem escape dentro de <pre class="out">`. Aconteceu comigo em
`BSON field 'skip' value must be >= 0`. Ou se isenta o `pre.out`, ou o §3 diz para escapar. Usei
`&gt;=` e a mensagem aparece correta na tela.

### 4.3 `dt` longo no `dl.anatomy` estoura a largura em 375 px (confirmado)

O relatório dos projetos 7 a 12 já apontava isso e eu confirmei nos meus seis arquivos com
`node tools/testar-navegador.js`: com `<dt>` acima de ~26 caracteres (por exemplo
`{ cliente: "Ana", "itens.sku": "CAN-BRA-UNI" }`), o `span.anat-parte` empurra a página para
491–548 px numa janela de 375 px — e o testador lista `table.ref, tbody, tr`, o que engana quem lê o
relatório: a causa é o `<dt>`, não a tabela. Encurtei todos os `<dt>` para ≤ 26 caracteres e levei a
expressão completa para o `<dd>`; as seis páginas passaram a medir 375 px. Reforço a sugestão do
outro relatório: `span.anat-parte { max-width: 100%; overflow-wrap: anywhere }` no `style.css`
resolveria para todos os autores de uma vez.

### 4.4 `skip` negativo não é `SyntaxError`: é `BadValue` do servidor

Nada a corrigir; é elogio. A mensagem do laboratório
(`Uncaught MongoServerError[BadValue]: BSON field 'skip' value must be >= 0, actual value '-2'`)
está no material e é diferente da que o simulador daria — quem for escrever a mesma aula precisa
colher no laboratório, não deduzir.

## 5. Observações de escrita

- Nenhuma página usa palavra proibida; toda máquina é `ana@notebook` / `/home/ana` (o testador
  confirma na checagem de privacidade). As strings de conexão usam `127.0.0.1:27017`, a porta padrão
  do guia, e não a porta do meu laboratório.
- Todas as mensagens de erro vêm em inglês, copiadas como saíram, com a tradução e a explicação no
  parágrafo seguinte — inclusive a do Mongoose (`ValidationError`, `CastError`, `E11000`,
  `MongooseServerSelectionError`), que tem formato diferente das do `mongosh`.
- Coisas que não dão para rodar no laboratório estão marcadas como tal: **transação** no fechamento
  do carrinho (o `mongod` aqui é sozinho; a página mostra o erro real
  `Transaction numbers are only allowed on a replica set member or mongos` e explica que só se testa
  em replica set) e **Express** na página da API (não está instalado; as rotas usam `node:http`, e a
  `div.note` diz por quê).
- A página da API foi executada de ponta a ponta: o servidor subiu, recebeu `curl` de verdade
  (`GET`, `GET /:id`, `POST` válido, `POST` duplicado, `POST` inválido, id malformado, rota
  inexistente) e as respostas em `pre.term` são as que saíram. O comparativo `lean()` × documento
  hidratado foi medido (`21.6 ms` × `8.7 ms` por consulta em 1.000 documentos) e está na página como
  número medido, não como estimativa.
- Onde a saída depende de estado (carrinho, blog, biblioteca), refiz a sequência inteira do zero e
  conferi que os números de uma seção batem com os da seguinte; os `drop()` que separam as versões
  estão no código e explicados (o `drop` apaga os índices junto, e isso reaparece no erro de
  duplicata da agenda).
