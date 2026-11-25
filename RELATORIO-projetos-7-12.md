# Relatório — Projetos 7 a 12 (dashboard, chat, estoque, escola, delivery, portfólio)

Autor: redator dos projetos 7 a 12. Laboratório próprio: `~/lab-mongo`, porta **27036**
(`./lab-prof.sh 27036`). Toda saída dos `pre.term` foi colhida nesse mongod (MongoDB 8.0.4,
`mongosh` com `COLUMNS=100`); nenhuma foi escrita de memória.

## 1. O que foi entregue

| Arquivo | Título | Palavras (texto visível) | Caixas | h2 numerados | Cenários | Tables |
|---|---|---|---|---|---|---|
| `projeto-dashboard.html` | Dashboard de Vendas | 5.712 | 3 | 11 | 4 | 4 |
| `projeto-chat.html` | Chat | 5.052 | 3 | 11 | 3 | 3 |
| `projeto-estoque.html` | Controle de Estoque | 4.424 | 3 | 10 | 3 | 4 |
| `projeto-escola.html` | Sistema Escolar | 4.196 | 3 | 10 | 3 | 4 |
| `projeto-delivery.html` | Delivery | 4.027 | 3 | 10 | 3 | 4 |
| `projeto-portfolio.html` | Portfólio com CMS | 4.685 | 3 | 11 | 3 | 4 |

Todas com 2 `dl.anatomy`, 3 `.mc`, 1 `.exercise` e `<h2>Resumo</h2>`.

`node tools/testar-missoes.js -q` nos seis arquivos: **66 ok, 0 FALHA, 0 aviso**.

Commits locais (sem push): dashboard foi para o repositório dentro do commit de outro autor
(8323250, "Ajustes de fidelidade…", que varreu a raiz); os demais nos commits
`Nível 3: dashboard de vendas, chat e controle de estoque` e `Nível 3: sistema escolar e delivery`,
mais um terceiro com o portfólio.

## 2. Coleções criadas no laboratório (para reproduzir)

Banco `loja`: `vendas` (6 vendas), `salas` + `mensagens` (3 salas, 6 mensagens), `produtos` +
`movimentos` (4 produtos, 7 movimentos), `turmas` + `alunos` + `notas` (10 notas), `entregas`
(6 pedidos), `posts` (5 posts). Os scripts de semeadura e as consultas estão em `/tmp/aut12/`
(arquivos `*-seed.js` e `d-*`, `c-*`, `e-*`, `s-*`, `g-*`, `p-*.js`).

## 3. Achados para quem mantém `assets/mongoshsim.js`

Não editei nada em `assets/` nem em `tools/`. Segue o que medi, com reprodução.

### 3.1 `$dateToString` devolve `[]` sem erro (grave)

```js
db.vendas.aggregate([{ $group: { _id: { $dateToString: { format: "%Y", date: "$d" } } } }])
```
Simulador: `[]`, sem erro. MongoDB real: agrupa normalmente. É o tipo de diferença mais perigosa —
o autor acha que a aula funciona porque nada estourou e a saída é "só vazia". Sugestão: ou
implementar, ou lançar erro explícito de "não implementado" (como o `$facet` já faz). Enquanto isso,
todas as caixas de data do meu material usam hora em texto (`"10:30"`), e isso está explicado ao
leitor em cada página.

### 3.2 `$unwind` em campo que não é lista **descarta** o documento (real mantém)

```js
db.tmp.insertMany([{ _id: 1, tags: ["a","b"] }, { _id: 2, tags: "a" }])
db.tmp.aggregate([{ $unwind: "$tags" }])
```
Real: 3 documentos (`1/a`, `1/b`, `2/a`) — o MongoDB trata valor único como lista de um item.
Simulador: 2 documentos (`1/a`, `1/b`), o `_id: 2` desaparece. Quem ensinar "tag única também
aparece" com base no simulador ensina errado.

### 3.3 `$facet`, `$lookup` e `$text` respondem com a mensagem de "estágio desconhecido"

- `$facet` e `$lookup`: `Unrecognized pipeline stage name: '$lookup'` / `'$facet'`.
- `$text`: `unknown top level operator: $text. If you have a field name that starts with a '$'…`

São mensagens idênticas às de erro de digitação no MongoDB real, então o aluno (e o autor) conclui
que escreveu algo errado. Sugestão: mensagem própria, do tipo
`o simulador deste guia ainda não implementa $lookup`. As três páginas que precisam desses estágios
já avisam o leitor em `div.note` (dashboard §8, escola §6, portfólio §8).

### 3.4 `$project` com `_id: 0` junto de inclusões — hoje funciona

Na primeira metade do dia o simulador recusava (`Cannot do exclusion on field _id in inclusion
projection`), o que me obrigou a desenhar as caixas sem `_id: 0`. Retestei no fim: **já está
corrigido** (bate com o §5.18 do `tools/DIFERENCAS.md`). Registro só para histórico; minhas caixas
funcionam nos dois estados.

## 4. Achados para o `CONTRIBUINDO.md` / testador

### 4.1 Tabela de exigências de página "projeto" está mais frouxa que a encomenda

No testador (`linha 396`), `projeto` pede `cenario: 0, resumo: 0, term: 1, ref: 1`. A encomenda
destes seis projetos pede 3 `div.cenario`, `<h2>Resumo</h2>`, 2+ `pre.term` e 10+ `<h2>`. Sugestão:
subir `cenario` para 3 e `resumo` para 1 no tipo `projeto`, senão uma página de projeto "no mínimo"
passa sem os cenários que a revisão humana vai cobrar.

### 4.2 Aviso de TTL no §6 (laboratório)

Criar índice TTL sobre um campo de data **no passado** apaga os documentos em até ~60 s. Aconteceu
comigo: as datas de exemplo eram de março/2024, criei `expireAfterSeconds: 7776000` e
`countDocuments()` foi de 6 para 0 em 75 segundos, sem aviso. Transformei o susto em seção da aula
de chat (`projeto-chat.html` §9), mas vale uma linha no §6 do CONTRIBUINDO: "não crie TTL apontando
para datas de exemplo antigas".

### 4.3 `$unwind` em texto **não** é erro no MongoDB 8

Se alguém for escrever uma aula de "erro do `$unwind` quando o campo não é lista", vai errar: o
servidor real aceita e trata como item único. O único jeito de o `$unwind` "sumir" com documento é
campo ausente/`null` sem `preserveNullAndEmptyArrays`.


### 4.4 `dt` longo estoura a largura no celular (achado no `testar-navegador.js`)

O script `assets/site.js` monta a linha "Anatomia" com um `span.anat-parte` por `<dt>`, e esse span
não quebra linha. Um `<dt>` com mais de ~30 caracteres (por exemplo
`{ $match: { status: "publicado" } }`) empurra a página para 405–415 px numa janela de 375 px, e o
`testar-navegador.js` reprova a página por rolagem horizontal. Encontrei e corrigi nos meus dois
casos (delivery, portfólio) encurtando o `<dt>` e levando a expressão completa para o `<dd>`.
Sugestão: `span.anat-parte { max-width: 100%; overflow-wrap: anywhere }` no `style.css` (resolve para
todos os autores de uma vez) **ou** uma linha no `CONTRIBUINDO` §3 limitando o `<dt>` a ~30
caracteres. Como `assets/` é território de outro dono, não toquei.

## 4.5 Medição usada

Para achar o culpado sem editar `tools/`, subi um servidor estático e medi
`document.documentElement.scrollWidth` a 375 px, listando os elementos fora da borda que **não**
estão dentro de um container com `overflow-x`.

## 5. Observações de escrita

- Nenhuma página usa palavra proibida; toda máquina é `ana@notebook` / `/home/ana`
  (o testador confirma na checagem de privacidade).
- Toda saída de erro é cópia do mongosh 8.0.4, com o texto em inglês e a tradução no parágrafo
  seguinte. Onde a mensagem vem sem o prefixo `MongoServerError:`, isso está dito no texto.
- Coisas que não dão para testar no laboratório foram marcadas como tal: transações e replica set
  (estoque §6), Change Streams / capped collections (chat §9), Atlas Search (portfólio §8).
