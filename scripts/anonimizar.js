// Anonimizador de dados: pseudonimização do que vai para uma IA de nuvem (ChatGPT, Claude, Gemini).
//
// Antes de enviar: nome de pessoa vira nome fictício (o texto continua legível para a IA); empresa vira [EMPRESA n];
// CPF, CNPJ, RG, endereço, CEP, telefone e e-mail viram marcadores ([CPF 1], [ENDEREÇO 1]...). A tabela real ↔ fictício
// fica só na memória do servidor, durante a chamada: não vai para o banco, nem para log, nem para a IA.
// Na volta: restaurar() troca os fictícios pelos dados reais, e o advogado recebe o texto oficial com os nomes certos.
//
// Detecção sem IA (a IA não pode ver o dado nem para achá-lo): padrões de documento, endereço e contato, sequências de
// palavras com inicial maiúscula (ou tudo em maiúsculas, como nos autos) que não são termo de instituição/processo, e os
// nomes que o chamador já conhece (partes do processo, cliente), passados em { nomes }.
// Processo CNJ, número de OAB, artigo de lei e valores não são mascarados: a IA precisa deles e não identificam a pessoa.
//
// Uso no terminal:
//   node anonimizar.js esconder peticao.txt [--nomes "Maria da Silva;José Souza"]
//     → peticao.para-ia.txt (pode ir para a IA)   → peticao.tabela.json (DADOS REAIS: fica no computador)
//   node anonimizar.js restaurar resposta.txt peticao.tabela.json   → resposta.oficial.txt
// Uso como biblioteca: import { criarTabela, pseudonimizar, restaurar, resumoTabela } from './anonimizar.js'
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NOMES_FICTICIOS = [
  'Ana Ribeiro', 'Bruno Tavares', 'Carla Menezes', 'Diego Fontana', 'Elisa Queiroz', 'Fábio Arantes', 'Gabriela Lins',
  'Heitor Vasconcelos', 'Irene Barbalho', 'Júlio Valadares', 'Karina Moura', 'Lucas Bittencourt', 'Marta Saldanha',
  'Nelson Camargo', 'Olívia Paranhos', 'Paulo Rezende', 'Regina Sampaio', 'Rafael Dantas', 'Sílvia Albuquerque',
  'Tiago Monteiro', 'Úrsula Pimentel', 'Vítor Guimarães', 'Wanda Lacerda', 'Yara Castelo',
];

const semAcento = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const L = '\\p{L}';
// palavra inteira, com letras acentuadas (o \b do JS não entende "ç", "ã")
const palavra = (s, flags = 'gu') => new RegExp(`(?<![${L}\\d])${escapar(s)}(?![${L}\\d])`, flags);

// termos que aparecem com inicial maiúscula e não são nome de pessoa: a sequência é quebrada neles
const INSTITUCIONAL = new Set(semAcento(`
  tribunal justica federal estadual estado ministerio publico publica defensoria vara juizo juizado camara turma secao
  comarca foro forum codigo civil penal processo processual lei leis decreto constituicao republica supremo superior
  regional trabalho uniao municipio prefeitura governo policia delegacia nucleo custodia garantias cartorio oficio
  banco caixa economica receita instituto nacional seguro social inss previdencia conselho ordem advogados oab brasil
  brasileira brasileiro poder judiciario executivo legislativo auto autos prisao flagrante acao recurso apelacao agravo
  embargos mandado seguranca habeas corpus sumula tema artigo art inciso paragrafo alinea sentenca decisao despacho
  acordao peticao inicial contestacao replica memoriais excelentissimo excelentissima senhor senhora sr sra dr dra
  doutor doutora meritissimo juiz juiza desembargador desembargadora relator relatora ministro ministra promotor
  promotora procurador procuradora defensor defensora delegado delegada escrivao perito perita autor autora reu re
  requerente requerido requerida reclamante reclamado reclamada exequente executado executada impetrante impetrado
  apelante apelado apelada agravante agravado agravada embargante embargado parte partes cliente testemunha vitima
  ativo passivo polo cpf cnpj rg cep ctps pis nis jurisol pje djen datajud esaj seeu stf stj tst tse trf trt tj tjsp
  janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro segunda terca quarta quinta
  sexta sabado domingo feira diante exposto termos nestes pede deferimento atenciosamente cordialmente prezado prezada
  ola bom dia boa tarde noite assunto ref referente anexo anexos documento documentos procuracao declaracao contrato
  clausula multa honorarios valor causa justica gratuita urgencia tutela liminar audiencia conciliacao instrucao
  acre alagoas amapa amazonas bahia ceara distrito espirito goias maranhao mato grosso minas gerais paraiba parana
  pernambuco piaui rondonia roraima sergipe tocantins sao rio janeiro norte sul belo horizonte porto alegre fortaleza
  salvador recife curitiba manaus belem goiania brasilia teresina natal maceio aracaju florianopolis vitoria cuiaba
  palmas macapa boa vista campo grande capital interior centro bairro cidade
  depois entao assim porem contudo ainda conforme segundo apos antes quando como ademais portanto logo todavia outrossim
  nesse neste nessa nesta desse deste dessa desta isso isto este esta essa esse aquele aquela o a os as um uma no na nos
  nas pelo pela pelos pelas ao aos com sem para por em se mas ou que foi era sendo consta cabe trata ocorre verifica requer
  diz alega afirma informa declara narra sustenta aduz entende ve vem veio disse sim nao hoje ontem amanha aqui ali
  meu minha seu sua nosso nossa caro cara querido querida obrigado obrigada att
`).split(/\s+/).filter(Boolean));
const CONECTORES = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'del', 'di']);
const EMPRESA = new Set(['ltda', 'eireli', 'epp', 'me', 'sa', 'cia', 'companhia', 'comercio', 'servicos', 'industria',
  'construtora', 'transportes', 'incorporadora', 'distribuidora', 'holding', 'participacoes', 'empreendimentos']);

// ---------- padrões de documento e contato (aplicados antes dos nomes) ----------
const PADROES = [
  ['E-MAIL', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g],
  ['CNPJ', /(?<![\dA-Za-z])[0-9A-Z]{2}\.[0-9A-Z]{3}\.[0-9A-Z]{3}\/[0-9A-Z]{4}-\d{2}(?![\dA-Za-z])/g],
  ['CNPJ', /(?<=\bCNPJ\D{0,15})\d{14}(?!\d)/gi],
  ['CPF', /(?<![\d.])\d{3}\.\d{3}\.\d{3}-\d{2}(?![\d-])/g],
  ['CPF', /(?<=\bCPF\D{0,15})\d{11}(?!\d)/gi],
  ['RG', /(?<=\b(?:RG|R\.G\.|identidade)\D{0,15})\d[\d.\-]{4,13}[\dXx](?![\d])/gi],
  ['CEP', /(?<=\bCEP\D{0,5})\d{2}\.?\d{3}-?\d{3}(?!\d)/gi],
  ['CEP', /(?<![\d.-])\d{5}-\d{3}(?![\d.-])/g],
  // telefone: com DDD entre parênteses, +55, ou depois de "tel/telefone/celular/whatsapp/fone"
  ['TELEFONE', /(?:\+55\s?)?\(\d{2}\)\s?9?\d{4}[-\s]?\d{4}(?!\d)/g],
  ['TELEFONE', /\+55\s?\d{2}\s?9?\d{4}[-\s]?\d{4}(?!\d)/g],
  ['TELEFONE', /(?<=\b(?:tel|telefone|celular|cel|whatsapp|whats|fone|contato)\.?:?\s{0,3})\d{2}\s?9?\d{4}[-\s]?\d{4}(?!\d)/gi],
  // endereço: logradouro + nome + número/complemento, até a vírgula do bairro ou fim da linha
  ['ENDEREÇO', /\b(?:Rua|R\.|Avenida|Av\.|Travessa|Tv\.|Alameda|Al\.|Rodovia|Rod\.|Estrada|Est\.|Praça|Pça\.|Largo|Quadra|Qd\.|Conjunto|Vila|Beco|Servidão|Loteamento)\s+[^,\n;]{2,60}(?:,\s*(?:n[º°o.]?\s*|número\s*)?\d+[A-Za-z]?)?(?:,?\s*(?:apto\.?|apartamento|casa|bloco|bl\.?|sala|lote|lt\.?|quadra|qd\.?|fundos)\s*[\w-]+)*(?:,\s*[\p{L} ]{3,30}(?=,?\s*(?:CEP|-\s*\p{Lu}{2}(?!\p{L})|\/\s*\p{Lu}{2}(?!\p{L}))))?/giu],
];

/** Cria a tabela de uma chamada. Use a mesma tabela para o sistema e para a mensagem, e para restaurar a resposta. */
export function criarTabela() {
  return { reais: new Map(), ficticios: new Map(), contagem: {}, nomes: 0, parciais: [] };
}

function marcador(tabela, tipo, real) {
  const chave = `${tipo}:${real}`;
  if (tabela.reais.has(chave)) return tabela.reais.get(chave);
  tabela.contagem[tipo] = (tabela.contagem[tipo] || 0) + 1;
  const m = `[${tipo} ${tabela.contagem[tipo]}]`;
  tabela.reais.set(chave, m);
  tabela.ficticios.set(m, real);
  return m;
}

const tudoMaiusculo = (s) => s === s.toUpperCase() && s !== s.toLowerCase();
const capitalizado = (s) => s.split(/(\s+)/).map((p) => (CONECTORES.has(p.toLowerCase()) ? p.toLowerCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())).join('');

function nomeFicticio(tabela, real, textoOriginal) {
  const chave = `NOME:${semAcento(real)}`;
  if (tabela.reais.has(chave)) {
    const f = tabela.reais.get(chave);
    return tudoMaiusculo(real) ? f.toUpperCase() : f;
  }
  const original = semAcento(textoOriginal);
  let f;
  while (!f) {
    const i = tabela.nomes++;
    const cand = i < NOMES_FICTICIOS.length ? NOMES_FICTICIOS[i] : `Pessoa Fictícia ${i + 1}`;
    // nunca usa um fictício que já existe no texto (a volta trocaria o nome errado)
    if (!cand.split(' ').some((p) => palavra(semAcento(p), 'u').test(original))) f = cand;
  }
  tabela.reais.set(chave, f);
  tabela.ficticios.set(f, capitalizado(real));
  tabela.ficticios.set(f.toUpperCase(), real.toUpperCase());
  // "Ana" sozinha ou "Sra. Ribeiro" na resposta também voltam: primeiro nome e último sobrenome
  const pr = real.split(/\s+/).filter((p) => !CONECTORES.has(p.toLowerCase()));
  const pf = f.split(' ');
  if (pr.length >= 2) tabela.parciais.push([pf[0], capitalizado(pr[0])], [pf[pf.length - 1], capitalizado(pr[pr.length - 1])]);
  return tudoMaiusculo(real) ? f.toUpperCase() : f;
}

// sequências de palavras com inicial maiúscula (ou TODAS MAIÚSCULAS), quebradas nos termos institucionais
const SEQ_MISTA = /(?<![\p{L}\d])\p{Lu}[\p{Ll}'´]+(?:[ \t]+(?:(?:de|da|do|das|dos|e|del|di)[ \t]+)?\p{Lu}[\p{Ll}'´]+)+(?![\p{L}\d])/gu;
const SEQ_CAIXA = /(?<![\p{L}\d])\p{Lu}{2,}(?:[ \t]+(?:(?:DE|DA|DO|DAS|DOS|E|DEL|DI)[ \t]+)?\p{Lu}{2,})+(?![\p{L}\d])/gu;

function candidatos(texto) {
  const achados = [];
  for (const re of [SEQ_CAIXA, SEQ_MISTA]) {
    for (const m of texto.matchAll(re)) {
      // divide em trechos sem termo institucional; conector nas pontas sai
      const partes = [...m[0].matchAll(/[\p{L}'´]+/gu)];
      let trecho = [];
      const fechar = () => {
        while (trecho.length && CONECTORES.has(trecho[trecho.length - 1][0].toLowerCase())) trecho.pop();
        while (trecho.length && CONECTORES.has(trecho[0][0].toLowerCase())) trecho.shift();
        const fortes = trecho.filter((p) => !CONECTORES.has(p[0].toLowerCase()));
        if (fortes.length >= 2) {
          const ini = trecho[0].index, fim = trecho[trecho.length - 1].index + trecho[trecho.length - 1][0].length;
          achados.push(m[0].slice(ini, fim));
        }
        trecho = [];
      };
      for (const p of partes) {
        const n = semAcento(p[0]);
        if (INSTITUCIONAL.has(n)) fechar(); else trecho.push(p);
      }
      fechar();
    }
  }
  return achados;
}

/**
 * Troca dados pessoais por fictícios. `nomes`: nomes já conhecidos (partes, cliente), que entram mesmo sozinhos
 * ou em minúsculas. Devolve o texto que pode ir para a IA; a tabela guarda o caminho de volta.
 */
export function pseudonimizar(texto, tabela = criarTabela(), { nomes = [] } = {}) {
  if (texto == null) return texto;
  const original = String(texto);
  let t = original;
  for (const [tipo, re] of PADROES) t = t.replace(re, (m) => marcador(tabela, tipo, m.trim()));

  const conhecidos = nomes.map((n) => String(n || '').trim().replace(/\s+/g, ' ')).filter((n) => n.split(' ').length >= 2 || n.length >= 4);
  const todos = [...new Set([...conhecidos, ...candidatos(t)])].sort((a, b) => b.length - a.length);
  for (const nome of todos) {
    const ehEmpresa = nome.split(/\s+/).some((p) => EMPRESA.has(semAcento(p).replace(/\./g, '')));
    const re = new RegExp(`(?<![\\p{L}\\d])${escapar(nome).replace(/ /g, '\\s+')}(?![\\p{L}\\d])`, 'giu');
    t = t.replace(re, (m) => (ehEmpresa ? marcador(tabela, 'EMPRESA', m) : nomeFicticio(tabela, m.replace(/\s+/g, ' '), original)));
  }
  return t;
}

/** Troca os fictícios da resposta da IA pelos dados reais (o texto oficial). */
export function restaurar(texto, tabela) {
  if (texto == null || !tabela) return texto;
  let t = String(texto);
  // marcadores: aceita "[CPF 1]", "[ CPF 1 ]", "[cpf 1]"
  t = t.replace(/\[\s*([A-ZÇÃÉÊa-zçãéê-]+)\s+(\d+)\s*\]/g, (m, tipo, n) => tabela.ficticios.get(`[${tipo.toUpperCase()} ${n}]`) ?? m);
  const nomes = [...tabela.ficticios.keys()].filter((k) => !k.startsWith('[')).sort((a, b) => b.length - a.length);
  for (const f of nomes) t = t.replace(palavra(f), tabela.ficticios.get(f));
  // primeiro nome ou sobrenome sozinho, só se não for ambíguo
  const vistos = new Map();
  for (const [f, r] of tabela.parciais) vistos.set(f, vistos.has(f) && vistos.get(f) !== r ? null : r);
  for (const [f, r] of vistos) {
    if (!r) continue;
    t = t.replace(palavra(f), r).replace(palavra(f.toUpperCase()), r.toUpperCase());
  }
  return t;
}

/** Quantos dados foram trocados (para o aviso na tela; nunca os dados em si). */
export function resumoTabela(tabela) {
  const r = { nomes: 0 };
  for (const k of tabela.reais.keys()) {
    const tipo = k.slice(0, k.indexOf(':'));
    if (tipo === 'NOME') r.nomes++; else r[tipo] = (r[tipo] || 0) + 1;
  }
  return r;
}

// ---------- comando ----------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
const [acao, ...resto] = process.argv.slice(2);
const opcao = (nome) => { const i = resto.indexOf(nome); return i >= 0 ? resto.splice(i, 2)[1] : null; };
const saidaDe = (arq, fim) => { const p = parse(arq); return join(p.dir, `${p.name}.${fim}`); };
const sair = (msg) => { console.error(msg); process.exit(1); };

if (acao === 'esconder') {
  const nomes = (opcao('--nomes') || '').split(';').map((n) => n.trim()).filter(Boolean);
  const [arq] = resto;
  if (!arq || !existsSync(arq)) sair('Uso: esconder <arquivo.txt> [--nomes "Nome 1;Nome 2"]');
  const tabela = criarTabela();
  const texto = pseudonimizar(readFileSync(arq, 'utf8'), tabela, { nomes });
  const paraIa = saidaDe(arq, 'para-ia.txt'), arqTabela = saidaDe(arq, 'tabela.json');
  writeFileSync(paraIa, texto);
  writeFileSync(arqTabela, JSON.stringify({ aviso: 'DADOS REAIS. Não envie este arquivo para nenhuma IA.', reais: [...tabela.reais],
    ficticios: [...tabela.ficticios], contagem: tabela.contagem, nomes: tabela.nomes, parciais: tabela.parciais }, null, 2));
  const r = resumoTabela(tabela);
  console.log(`Trocados: ${Object.entries(r).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')}.`);
  console.log(`Para a IA: ${paraIa}\nTabela (fica aqui, dados reais): ${arqTabela}`);
} else if (acao === 'restaurar') {
  const [arq, arqTabela] = resto;
  if (!arq || !arqTabela || !existsSync(arq) || !existsSync(arqTabela)) sair('Uso: restaurar <resposta.txt> <arquivo.tabela.json>');
  const j = JSON.parse(readFileSync(arqTabela, 'utf8'));
  const tabela = { reais: new Map(j.reais), ficticios: new Map(j.ficticios), contagem: j.contagem, nomes: j.nomes, parciais: j.parciais };
  const oficial = saidaDe(arq, 'oficial.txt');
  writeFileSync(oficial, restaurar(readFileSync(arq, 'utf8'), tabela));
  console.log(`Texto oficial, com os dados reais: ${oficial}`);
} else {
  sair('Uso: pseudonimizar.js esconder <arquivo> [--nomes "..."]  |  pseudonimizar.js restaurar <resposta> <tabela.json>');
}
}
