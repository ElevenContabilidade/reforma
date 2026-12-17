import * as pdfjsLib from 'pdfjs-dist';
// Importado como texto (não como URL de arquivo) para funcionar também em
// builds "single-file" (ex.: artifact), onde não há um servidor de assets.
import pdfjsWorkerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';
import type { AnexoSimples, DadosExtraidosPgdas, SetorAtividade } from './types';
import { normalizar } from './text';

const workerBlob = new Blob([pdfjsWorkerSource], { type: 'text/javascript' });
pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(workerBlob);

/** Converte "1.234.567,89" -> 1234567.89 */
function paraNumero(valor: string): number {
  const limpo = valor.replace(/[^\d,.-]/g, '').trim();
  const semMilhar = limpo.replace(/\./g, '').replace(',', '.');
  const num = parseFloat(semMilhar);
  return Number.isFinite(num) ? num : 0;
}

function escapeRegex(texto: string): string {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Constrói um regex que casa um rótulo tolerando espaçamento irregular entre
 * palavras — a extração do PDF insere múltiplos espaços entre palavras
 * distantes no layout original, então um espaço único literal nunca acharia
 * o texto real do extrato. */
function regexDoRotulo(rotuloNorm: string): RegExp {
  const padrao = rotuloNorm.split(/\s+/).map(escapeRegex).join('\\s+');
  return new RegExp(padrao);
}

function buscarValorAposRotulo(textoNormalizado: string, textoOriginal: string, rotulos: string[]): number | undefined {
  for (const rotulo of rotulos) {
    const match = textoNormalizado.match(regexDoRotulo(normalizar(rotulo)));
    if (!match || match.index === undefined) continue;
    const trecho = textoOriginal.slice(match.index, match.index + match[0].length + 120);
    const valor = trecho.match(/R?\$?\s*([\d.]{1,15},\d{2})/);
    if (valor) return paraNumero(valor[1]);
  }
  return undefined;
}

/**
 * Extrai o "Total do Débito Exigível (R$)" (valor do DAS a pagar). Essa
 * linha do extrato vem no formato padrão de 9 colunas do PGDAS-D — os
 * cabeçalhos (IRPJ, CSLL, COFINS, PIS/Pasep, INSS/CPP, ICMS, IPI, ISS,
 * Total) primeiro, e só depois os 9 valores na mesma ordem — então o valor
 * do Total é sempre o 9º número da sequência, nunca o primeiro.
 */
function detectarValorDas(textoNormalizado: string, textoOriginal: string): number | undefined {
  const rotulos = ['Total do Debito Exigivel', 'Valor total do debito', 'Total Geral do Debito'];
  for (const rotulo of rotulos) {
    const match = textoNormalizado.match(regexDoRotulo(normalizar(rotulo)));
    if (!match || match.index === undefined) continue;
    const janela = textoOriginal.slice(match.index, match.index + 600);
    const valores = [...janela.matchAll(/R?\$?\s*([\d.]{1,15},\d{2})/g)].slice(0, 9);
    if (valores.length === 9) return paraNumero(valores[8][1]);
  }
  return undefined;
}

/** Extratos mais antigos/alguns formatos citam o anexo por extenso; quando presente, é a fonte mais confiável. */
function detectarAnexoLiteral(textoNormalizado: string): AnexoSimples | undefined {
  // Prioriza a frase "tributados pelo Anexo X", que indica o anexo efetivamente
  // aplicado à atividade nessa apuração (evita pegar menções soltas à palavra "anexo").
  // Usa \s+ entre palavras porque a extração do PDF pode inserir múltiplos espaços
  // entre palavras distantes no layout original (alinhamento/justificação do texto).
  const especifico = textoNormalizado.match(/tributados\s+pelo\s+anexo\s*(i{1,3}v?|v)\b/);
  if (especifico) return especifico[1].toUpperCase() as AnexoSimples;

  const generico = textoNormalizado.match(/anexo\s*(i{1,3}v?|v)\b/);
  if (!generico) return undefined;
  const romano = generico[1].toUpperCase();
  if (['I', 'II', 'III', 'IV', 'V'].includes(romano)) return romano as AnexoSimples;
  return undefined;
}

// O extrato oficial do PGDAS-D normalmente NÃO imprime a palavra "Anexo" — só a
// descrição legal da atividade. Essas frases são o texto padrão usado pelo
// próprio sistema do Simples Nacional para identificar a natureza da receita.
// Usa \s+ entre palavras: a extração do PDF insere múltiplos espaços entre
// palavras distantes no layout original (ex.: "de   mercadorias"), então um
// espaço único literal no regex nunca casaria com o texto real do extrato.
const FRASES_ANEXO_I = [/revenda\s+de\s+mercadorias/];
const FRASES_ANEXO_II = [/venda\s+de\s+mercadorias\s+industrializadas/];
// Atividades de serviço com Anexo fixo por lei (não alternam por Fator R).
const FRASES_ANEXO_IV = [
  /servi[cç]os?\s+de\s+vigil[aâ]ncia/,
  /servi[cç]os?\s+de\s+limpeza/,
  /servi[cç]os?\s+de\s+conserva[cç][aã]o/,
  /constru[cç][aã]o\s+de\s+im[oó]veis/,
  /obras?\s+de\s+engenharia/,
  /servi[cç]os?\s+advocat[ií]cios?/,
];

/** Lê a linha "Fator r = ..." do próprio extrato (seção "Fator r" do PGDAS-D). */
function detectarFatorRTexto(textoNormalizado: string): { aplica: boolean } | undefined {
  const match = textoNormalizado.match(/fator\s*r\b[^\n%a-z0-9]{0,12}(nao\s+se\s+aplica|n\/a|[\d]+[.,]?\d*\s*%)/);
  if (!match) return undefined;
  return { aplica: !/nao\s+se\s+aplica|n\/a/.test(match[1]) };
}

/**
 * Determina o anexo do Simples Nacional e se a atividade está sujeita ao
 * Fator R a partir do texto do extrato — na ordem: menção literal ao anexo
 * (quando o extrato traz), depois a descrição da atividade (comércio,
 * indústria ou serviço com anexo fixo), e por fim a linha "Fator r" do
 * próprio PGDAS-D para diferenciar serviço com/sem Fator R.
 */
const SETOR_POR_ANEXO: Record<AnexoSimples, SetorAtividade> = {
  I: 'comercio',
  II: 'industria',
  III: 'servicos',
  IV: 'servicos',
  V: 'servicos',
};

function detectarAnexoEFatorR(textoNormalizado: string): {
  anexo?: AnexoSimples;
  atividadeSujeitaFatorR?: boolean;
  setor?: SetorAtividade;
} {
  const anexoLiteral = detectarAnexoLiteral(textoNormalizado);
  if (anexoLiteral) {
    return {
      anexo: anexoLiteral,
      atividadeSujeitaFatorR: anexoLiteral === 'III' || anexoLiteral === 'V',
      setor: SETOR_POR_ANEXO[anexoLiteral],
    };
  }

  if (FRASES_ANEXO_I.some((r) => r.test(textoNormalizado))) {
    return { anexo: 'I', atividadeSujeitaFatorR: false, setor: 'comercio' };
  }
  if (FRASES_ANEXO_II.some((r) => r.test(textoNormalizado))) {
    return { anexo: 'II', atividadeSujeitaFatorR: false, setor: 'industria' };
  }
  if (FRASES_ANEXO_IV.some((r) => r.test(textoNormalizado))) {
    return { anexo: 'IV', atividadeSujeitaFatorR: false, setor: 'servicos' };
  }

  const fatorRTexto = detectarFatorRTexto(textoNormalizado);
  if (fatorRTexto) return { anexo: 'III', atividadeSujeitaFatorR: fatorRTexto.aplica, setor: 'servicos' };

  return {};
}

function detectarCompetencia(textoOriginal: string): string | undefined {
  const match = textoOriginal.match(
    /(?:per[ií]odo\s+de\s+apura[çc][ãa]o|compet[êe]ncia)\D{0,15}(\d{2}\/\d{4})/i,
  );
  return match?.[1];
}

/** Extrai o CNPJ completo (matriz ou filial) do bloco "CNPJ Estabelecimento". */
function detectarCnpj(textoOriginal: string): string | undefined {
  const match = textoOriginal.match(/CNPJ\s+Estabelecimento:?\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i);
  return match?.[1];
}

function detectarRazaoSocial(textoOriginal: string): string | undefined {
  const match = textoOriginal.match(/Nome\s+Empresarial:?\s*(.+?)\s*(?:Data de Abertura|Data de abertura no CNPJ)/i);
  return match?.[1]?.replace(/\s+/g, ' ').trim();
}

export async function extrairDadosPgdas(arquivo: File): Promise<DadosExtraidosPgdas> {
  const buffer = await arquivo.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;

  let textoCompleto = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const pagina = await pdf.getPage(i);
    const conteudo = await pagina.getTextContent();
    textoCompleto += conteudo.items.map((item) => ('str' in item ? item.str : '')).join(' ') + '\n';
  }

  const textoNormalizado = normalizar(textoCompleto);

  const rbt12 = buscarValorAposRotulo(textoNormalizado, textoCompleto, [
    'RBT12',
    'Receita Bruta Total nos doze meses anteriores ao PA',
    'Receita Bruta Acumulada nos 12 meses anteriores',
  ]);

  const faturamentoMensal = buscarValorAposRotulo(textoNormalizado, textoCompleto, [
    'Receita Bruta do PA (RPA)',
    'Receita Bruta do PA',
    'Receita Bruta Informada',
  ]);

  const folhaPagamento12m = buscarValorAposRotulo(textoNormalizado, textoCompleto, [
    'FS12',
    'Total de Folhas de Salarios Anteriores',
    'Folha de Salarios incluidos encargos',
    'Massa Salarial',
  ]);

  const valorDas = detectarValorDas(textoNormalizado, textoCompleto);

  const { anexo, atividadeSujeitaFatorR, setor } = detectarAnexoEFatorR(textoNormalizado);
  const competencia = detectarCompetencia(textoCompleto);
  const cnpj = detectarCnpj(textoCompleto);
  const razaoSocial = detectarRazaoSocial(textoCompleto);

  const textoDetectado = Boolean(rbt12 || faturamentoMensal || folhaPagamento12m || valorDas || anexo || cnpj);

  return {
    cnpj,
    razaoSocial,
    rbt12,
    faturamentoMensal,
    folhaPagamento12m,
    anexo,
    atividadeSujeitaFatorR,
    setor,
    valorDas,
    competencia,
    textoDetectado,
  };
}
