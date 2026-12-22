# Anonimizador de dados

Skill para Claude Code que esconde nome, CPF, CNPJ, RG, endereço, CEP, telefone, e-mail e empresa de um documento
(petição, contrato, autos) antes de mandar para uma IA, e devolve os dados reais na resposta.

- Nome de pessoa vira nome fictício (MARIA DO SOCORRO LIMA → ANA RIBEIRO); os outros dados viram marcadores (`[CPF 1]`).
- A troca é feita por padrões, no seu computador, sem IA: a IA nunca vê o dado verdadeiro.
- Número de processo, OAB, valores e artigos de lei ficam, porque a IA precisa deles.

## Instalar

Copie esta pasta para `~/.claude/skills/anonimizador-de-dados/`. Depois é só pedir ao Claude para "anonimizar" um documento.

## Usar sem o Claude

```
node scripts/anonimizar.js esconder peticao.txt --nomes "Maria do Socorro Lima"
node scripts/anonimizar.js restaurar resposta.txt peticao.tabela.json
```

O arquivo `.tabela.json` tem os dados reais: ele fica no seu computador e nunca vai para a IA.

Detalhes em [SKILL.md](SKILL.md).

## Licença

MIT. Veja [LICENSE](LICENSE).
