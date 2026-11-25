# Guia MongoDB

Curso de **MongoDB 8** em português, no estilo escola, para quem **nunca usou banco de dados**:
144 aulas, cada uma ensinando **um assunto só**, com a saída real do `mongosh`, o erro real
traduzido e um editor para praticar na própria página.

Publicado em **https://wallysondevs.github.io/guia-mongodb/**.

## O que tem dentro

| Parte | Aulas | Conteúdo |
|---|---|---|
| Nível 1 · Iniciante | 52 | o que é um banco, instalação, `mongosh`, CRUD completo, todos os operadores básicos |
| Nível 2 · Intermediário | 40 | índices, pipeline de agregação, modelagem, Mongoose, backup e transações |
| Nível 3 · Avançado | 30 | desempenho, replica set, sharding, segurança e operação |
| Projetos | 12 | apps completos, passo a passo |
| Referência | 10 | operadores, comandos, tipos BSON, erros, glossário |

## Estrutura

```
guia-mongodb-novo/
├── *.html                  todas as páginas na raiz (144)
├── assets/
│   ├── style.css           tema claro/escuro, componentes da escola
│   ├── site.js             NIVEIS (menu, selo de nível, Anterior/Próximo) e componentes
│   └── mongoshsim.js       editor "Experimente": simulador do mongosh no navegador
├── tools/
│   ├── testar-missoes.js   contrato da página, metas, links, privacidade, placeholders
│   ├── testar-navegador.js Chromium headless: caixas, console, 1280 px e 375 px
│   └── DIFERENCAS.md       onde o simulador difere do mongosh real
└── CONTRIBUINDO.md         o contrato de quem escreve uma aula
```

## Como testar

```bash
export PATH=/home/wallyson/.local/node22/bin:$PATH
node tools/testar-missoes.js --todas            # todas as páginas
export NODE_PATH=/home/wallyson/guia-react/node_modules
node tools/testar-navegador.js --todas          # todas no Chromium
node tools/testar-missoes.js --todas | grep -E "FALHA|TOTAL|por escrever"
```

## Laboratório (fonte das saídas reais)

`~/lab-mongo/` tem o **MongoDB 8.0.4**, o **mongosh 2.5.6** e o **database-tools** instalados por
tarball (sem root):

```bash
cd ~/lab-mongo
./bin/mongod --dbpath ./data --port 27017 --bind_ip 127.0.0.1 --logpath ./log/mongod.log --fork
./bin/mongosh --quiet loja seed.js                 # banco padrão do guia
./bin/mongosh --quiet loja --eval 'db.usuarios.find({cidade:"São Paulo"})'
```

## Publicação

```bash
cd ~/guia-mongodb-novo
gh repo delete Wallysondevs/guia-mongodb --yes     # irreversível: apaga repo, histórico e Pages
gh repo create Wallysondevs/guia-mongodb --public --source=. --push
gh api repos/Wallysondevs/guia-mongodb/pages -X POST -f source[branch]=master -f source[path]=/
```

O `.nojekyll` já está no repositório.

## Créditos

Conteúdo e revisão: Wallyson Lopes da Silva. Texto, laboratório e verificação: produzidos com
auxílio de agentes, com toda saída de terminal conferida no MongoDB real.
