# Como escrever uma aula do Guia MongoDB

Este guia é uma **escola**, no estilo W3Schools, para quem **nunca usou banco de dados**. O padrão
de referência é o **Guia Lua** (150 aulas) e o **Guia PowerShell** — o dono do projeto aprovou os
dois e rejeitou por inteiro um guia anterior deste tema, por ser raso. **Uma aula = um assunto.**

Regra de ouro: nada de código "seco". Toda aula mostra
- a **anatomia** de cada comando (`dl.anatomy`);
- a **saída real**, colhida no mongod de verdade (seção 6);
- o que acontece **quando dá errado**, com a mensagem real;
- **três** caixas "Experimente" com o simulador do mongosh.

Tamanho: **2.800 a 4.000 palavras** por aula (mediana do Guia Lua: 3.293). Menos que 2.200 é
rejeitado na revisão.

## 1. Esqueleto do arquivo

```html
<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>MongoDB find() — buscando documentos | Guia MongoDB</title>
<meta name="description" content="150–170 caracteres, específicos desta aula.">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="assets/style.css">
<script>try{var t=localStorage.getItem("tema");if(t)document.documentElement.setAttribute("data-theme",t)}catch(e){}</script>
</head>
<body>
<div class="layout">
<nav class="sidebar" id="sidebar" aria-label="Tópicos"></nav>
<main class="main">
<div class="content">

<div class="pager"></div>

<h1>MongoDB <span class="hl">find()</span></h1>
<p class="intro">…a Ana…</p>
<div class="note"><strong>Você vai aprender</strong><ul>…8 a 10 itens…</ul></div>

<hr>
<h2>1. …</h2>
…
<div class="pager"></div>
</div>
</main>
</div>
<script src="assets/site.js"></script>
</body>
</html>
```

Menu, selo de nível e Anterior/Próximo vêm de `assets/site.js` (`NIVEIS`) — **não mexa na NIVEIS**.
Links internos só para páginas que estão nela.

## 2. Ordem da aula (siga esta sequência)

1. **Intro** com a Ana e o problema concreto dela.
2. **"Você vai aprender"** — lista de 8 a 10 itens, um por parágrafo do corpo.
3. **A ideia antes do código**: analogia longa do dia a dia, **2 a 3 parágrafos**, com uma
   `table.ref` comparando "no dia a dia" × "no MongoDB".
4. Seções numeradas `<h2>1. …</h2>`, `<h2>2. …</h2>` — **uma novidade por seção**, do simples ao
   completo. Em cada uma: `pre.file` do código → `dl.anatomy` → `pre.term` com a saída real.
5. **Duas ou três caixas** `.trymongosh`: uma no meio, uma de missão no fim (mínimo 2, ideal 3).
6. **Formas diferentes de fazer a mesma coisa** + tabela "qual usar" (quando existir).
7. **"Quando dá errado"** (`div.cenario`): o comando errado e a **mensagem real** do mongosh,
   explicada linha por linha em português.
8. **`table.ref`** de referência rápida (parâmetro → o que faz).
9. **Exercícios**: 3 `.mc` + 1 `.exercise`.
10. **Resumo**: `<h2>Resumo</h2>` + `<ul>` com 5 a 8 marcadores do que ficou.

Páginas de **Projetos**: passo a passo (versão 1, 2, 3…), cada versão com um `.trymongosh`.
Páginas de **Referência**: tabelas grandes, 1 ou 2 `.trymongosh`.

## 3. Componentes

### Código para ler

```html
<pre class="file" data-file="consultas.js">db.usuarios.find({ cidade: "São Paulo" })</pre>
```

Dentro de `<pre>`, escape `<`, `>` e `&` (`&lt;`, `&gt;`, `&amp;`). O arquivo em `data-file` é o
nome que aparece na barra: use `mongosh` para comandos soltos e `nome.js` para scripts.

### Anatomia do comando

```html
<dl class="anatomy">
  <dt>db</dt><dd>o banco de dados atual…</dd>
  <dt>.usuarios</dt><dd>a coleção…</dd>
  <dt>.find()</dt><dd>o método que busca…</dd>
</dl>
```

Uma `dl.anatomy` por comando novo, com **todas** as partes (inclusive `.` e `( )`). Explique o que
cada parte faz e o que muda se ela faltar.

### Terminal (`pre.term`) — saída real

```html
<pre class="term">$ mongosh
test> use loja
switched to db loja
loja> db.usuarios.find({ cidade: "São Paulo" })
[ { _id: 1, nome: 'Ana', cidade: 'São Paulo' } ]
</pre>
```

- `$ ` = `ana@notebook:~$` (o prompt aparece sozinho);
- depois de `$ mongosh`, as linhas `test> `, `loja> ` são o **prompt do mongosh** (o site pinta);
- `... ` é a continuação de um comando de várias linhas;
- `«` = anotação (vira comentário cinza à direita);
- a máquina é fictícia: `ana@notebook`, `/home/ana`. **Nada** da máquina real.

### Experimente (`.trymongosh`) — simulador do mongosh

```html
<div class="trymongosh" data-goal="cmd:find\(\{\s*nome semerro">
<p class="try-task"><strong>Missão:</strong> busque só a Ana e clique em Rodar.</p>
<pre class="script" data-file="mongosh">db.usuarios.find({})</pre>
<pre class="solucao" data-file="mongosh">db.usuarios.find({ nome: "Ana" })</pre>
</div>
```

- A caixa começa com o **banco padrão** (seção 4) e o script precisa ser **autossuficiente**: se
  a aula altera dados, o script deve começar do estado padrão (não suponha o clique anterior).
- O código inicial **tem de falhar** a meta e a solução **tem de passar**. O testador confere.
- Sintaxe de `data-goal` (uma ou mais, separadas por espaço):
  - `out:TEXTO` — a saída contém o texto (comparação exata, depois de normalizar espaços);
  - `outre:REGEX` — a saída casa com a regex (sem flags; use `(?s)`? não — o testador já usa `s`);
  - `cmd:REGEX` — o comando digitado casa com a regex;
  - `semerro` — rodou sem erro;
  - `erro:REGEX` — a mensagem de erro casa com a regex.
- A caixa mostra o terminal do mongosh **com o prompt do banco** (`loja>`), a saída formatada
  como o mongosh formata (aspas **simples**, `ObjectId('…')`, `ISODate('…')`) e o erro em vermelho.

## 4. Banco padrão do simulador (fixo, não invente outro)

```js
// banco loja
usuarios: [
  { _id: 1, nome: "Ana",   idade: 28, cidade: "São Paulo",      tags: ["dev", "leitura"], vip: true  },
  { _id: 2, nome: "Bruno", idade: 34, cidade: "Rio de Janeiro", tags: ["dev", "musica"] },
  { _id: 3, nome: "Carla", idade: 25, cidade: "São Paulo",      tags: ["design"] }
]
produtos: [
  { _id: 1, nome: "Camiseta", preco: 49.9, estoque: 10, categoria: "roupa" },
  { _id: 2, nome: "Caneca",   preco: 29.9, estoque: 0,  categoria: "casa"  },
  { _id: 3, nome: "Adesivo",  preco: 5.0,  estoque: 100, categoria: "casa" }
]
pedidos: [
  { _id: 1, cliente: "Ana",   status: "entregue", itens: [ { produto: "Camiseta", qtd: 1, preco: 49.9 } ] },
  { _id: 2, cliente: "Bruno", status: "pendente", itens: [ { produto: "Caneca",   qtd: 2, preco: 29.9 } ] }
]
```

Coleções vazias podem ser criadas no próprio script (`db.nova.insertOne(...)`).

## 5. Metas: decida antes de escrever

Antes de escrever a caixa, decida qual **saída** prova que o aluno acertou. A meta olha a saída
(`out:`/`outre:`), não o código — exceto quando o que importa é o comando (`cmd:`). Exemplo bom:
`cmd:find\(\{\s*nome` (o comando tem de ser um find com filtro por `nome`) + `semerro`. Exemplo ruim: `outre:'nome': 'Ana'` — o código inicial `find({})` já mostra a Ana e o testador reprova com "o código INICIAL já cumpre a meta". Sempre rode o testador para ver se a sua meta separa o inicial da solução.

## 6. Fidelidade: o laboratório

`~/lab-mongo/` nesta VPS roda o **MongoDB 8.0.4 de verdade**:

```bash
cd ~/lab-mongo
./bin/mongod --dbpath ./data --port 27017 --bind_ip 127.0.0.1 --logpath ./log/mongod.log --fork
./bin/mongosh --quiet loja --eval 'db.usuarios.find({cidade:"São Paulo"})'
```

- Toda saída de `pre.term` sai daqui. **Nunca** escreva de memória.
- As mensagens de erro do Mongo vêm em **inglês**; copie como saíram e explique em português.
- O `mongosh` interativo só é necessário para prompts; para colher saída, use `--eval` ou um
  arquivo `.js` com `./bin/mongosh --quiet loja arquivo.js`.
- Se algo não deu para rodar, marque como **ilustrativo** numa `div.note`. Nunca invente saída.

## 7. Escrita

- Português do Brasil, frases curtas, "você". O leitor nunca viu um banco de dados.
- Traduza o termo na primeira vez: `find` = "buscar", `insert` = "inserir", `update` = "atualizar",
  `delete` = "remover", `collection` = "coleção (a gaveta)", `document` = "documento (a ficha)".
- A vida da Ana: a lojinha de camisetas, o fichário, o caderno de pedidos, a planilha que travou.
- Nomes de campos em português, sem acento: `nome`, `preco`, `cidade`.
- Sempre explique o **porquê** antes do como, e o custo (índice ocupa espaço, agregação é mais
  lenta que find em coleção pequena etc.).

## 8. Privacidade (reprova na hora)

Proibido no texto, no código e no `alt`: `wallyson`, `/home/wallyson`, `/root`, `155.138.199.189`,
`3.16.51.254`, `ip-172`, BSSID, MAC, nome de rede wifi, fuso real da máquina. Só `ana@notebook`,
`/home/ana`, `America/Sao_Paulo`.

## 9. Antes de entregar

```bash
cd ~/guia-mongodb-novo
export PATH=/home/wallyson/.local/node22/bin:$PATH
node tools/testar-missoes.js SUA-PAGINA.html     # contrato, metas, privacidade, placeholders
```

O testador reprova: placeholder (`@@`, `PREENCHER`, `ALT1`), meta que a solução não cumpre,
`<` sem escape em `pre`, link fora da NIVEIS, palavra proibida, caixa sem `data-goal`,
menos de 2 `.trymongosh`, menos de 3 `.mc`, sem `dl.anatomy`, sem `pre.term`, sem `Resumo`.

**Entregue só com o testador limpo.** Se não passar, conserte — não peça para o testador afrouxar.
