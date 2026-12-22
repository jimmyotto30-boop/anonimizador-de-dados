---
name: anonimizador-de-dados
description: Anonimizador de dados. Esconde nome, CPF, CNPJ, RG, endereço, CEP, telefone, e-mail e empresa de um documento jurídico antes de mandar para uma IA (ChatGPT, Claude, Gemini), trocando por nomes fictícios e marcadores, e depois devolve os dados reais na resposta para o documento oficial. Use quando pedirem "anonimizador de dados", "anonimizar", "pseudonimizar", "tirar os nomes antes de mandar pra IA", "esconder os dados do cliente", "passar a limpo com os nomes" ou ao colar petição, contrato ou autos para a IA analisar.
---

# Anonimizador de dados

A IA nunca vê o dado verdadeiro, nem para achá-lo: a troca é feita por padrões, no computador, sem IA.

## O que é trocado

| Dado | Vira | Exemplo |
|---|---|---|
| Nome de pessoa | nome fictício (texto continua legível) | MARIA DO SOCORRO LIMA → ANA RIBEIRO |
| Empresa | `[EMPRESA 1]` | Construtora Alfa Ltda |
| CPF, CNPJ, RG | `[CPF 1]`, `[CNPJ 1]`, `[RG 1]` | 123.456.789-09 |
| Endereço com bairro, CEP | `[ENDEREÇO 1]`, `[CEP 1]` | Rua X, 123, apto 4, Centro |
| Telefone, e-mail | `[TELEFONE 1]`, `[E-MAIL 1]` | (85) 99876-5432 |

Fica como está (a IA precisa e não identifica a pessoa): número do processo, OAB, valores, artigos de lei, tribunal, vara, comarca.
O mesmo nome vira sempre o mesmo fictício no documento todo. Um fictício que já aparece no texto nunca é usado.

## Como usar

Tudo fica num arquivo só: `scripts/anonimizar.js` (Node 18 ou mais novo, sem instalar nada).

1. Salve o texto do documento num `.txt` (PDF ou Word: extraia o texto antes).
2. Esconda os dados. Passe em `--nomes` os nomes que você já sabe (partes, cliente): eles saem mesmo escritos em minúsculas.
   ```
   node scripts/anonimizar.js esconder peticao.txt --nomes "Maria do Socorro Lima;José da Silva"
   ```
   Gera `peticao.para-ia.txt` (pode ir para a IA) e `peticao.tabela.json` (dados reais: fica no computador).
3. Confira o `.para-ia.txt` antes de enviar: nome raro em minúsculas ou apelido pode escapar dos padrões. Se escapou,
   rode de novo com esse nome em `--nomes`.
4. Mande só o `.para-ia.txt` para a IA. Peça para ela manter os marcadores (`[CPF 1]`) e os nomes como estão.
5. Salve a resposta da IA num `.txt` e passe a limpo:
   ```
   node scripts/anonimizar.js restaurar resposta.txt peticao.tabela.json
   ```
   Gera `resposta.oficial.txt` com os nomes e dados verdadeiros. Primeiro nome ou sobrenome sozinho ("a Sra. Ribeiro")
   também volta.

## Regras

- Nunca cole o `.tabela.json` numa IA, nem mande por e-mail: ele é a chave de volta, com os dados reais.
- Apague a tabela quando o documento oficial estiver pronto.
- Ao ajudar o usuário com esta skill, Claude roda os comandos e mostra só o texto pseudonimizado; não lê nem repete o
  conteúdo da tabela.

## Como biblioteca

```js
import { criarTabela, pseudonimizar, restaurar, resumoTabela } from './scripts/anonimizar.js';
const tabela = criarTabela();
const paraIa = pseudonimizar(texto, tabela, { nomes: ['Maria da Silva'] });
// ... envia paraIa para a IA ...
const oficial = restaurar(respostaDaIa, tabela);
```
