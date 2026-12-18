import type { AnexoSimples, ApuracaoPgdas, CarteiraEmpresa, GuiaMensal, ReceitaMensal, SituacaoFiscal, StatusPagamento } from './types';
import { chaveCompetencia } from './apuracaoPgdas';
import { encontrarFaixa, LIMITE_SIMPLES_NACIONAL, TABELAS_SIMPLES } from './simplesTables';

const CHAVE = 'reforma-tributaria:carteira';
export const SUBLIMITE_ICMS_ISS = 3_600_000;

// ---------- Armazenamento (localStorage, por CNPJ) ----------

export function listarCarteira(): CarteiraEmpresa[] {
  try {
    const raw = localStorage.getItem(CHAVE);
    return raw ? (JSON.parse(raw) as CarteiraEmpresa[]) : [];
  } catch {
    return [];
  }
}

// Cópia na nuvem (conta Claude do usuário), registrada por ./nuvem.ts.
let aoGravar: ((lista: CarteiraEmpresa[]) => void) | null = null;
export function definirSincronizador(fn: ((lista: CarteiraEmpresa[]) => void) | null) {
  aoGravar = fn;
}

/** Grava só no navegador (sem disparar a cópia na nuvem). */
export function gravarLocal(lista: CarteiraEmpresa[]): CarteiraEmpresa[] {
  try {
    localStorage.setItem(CHAVE, JSON.stringify(lista));
  } catch {
    // Sem storage (aba anônima etc.): segue só em memória (e na nuvem, se ativa).
  }
  return lista;
}

export function gravarCarteira(lista: CarteiraEmpresa[]): CarteiraEmpresa[] {
  gravarLocal(lista);
  aoGravar?.(lista);
  return lista;
}

/**
 * Junta duas versões da mesma empresa sem perder nada: competências, guias e
 * parcelamentos ocultos são unidos; em conflito, prevalece a versão `a`.
 */
export function mesclarEmpresa(a: CarteiraEmpresa, b: CarteiraEmpresa): CarteiraEmpresa {
  const apuracoes = new Map(b.apuracoes.map((x) => [x.competencia, x]));
  for (const x of a.apuracoes) apuracoes.set(x.competencia, x);
  const guias = new Map((b.guias ?? []).map((g) => [g.id, g]));
  for (const g of a.guias ?? []) guias.set(g.id, g);
  const sfA = a.situacaoFiscal;
  const sfB = b.situacaoFiscal;
  return {
    ...b,
    ...a,
    razaoSocial: a.razaoSocial || b.razaoSocial,
    telefoneWhatsapp: a.telefoneWhatsapp || b.telefoneWhatsapp,
    observacoes: a.observacoes || b.observacoes,
    responsavel: a.responsavel || b.responsavel,
    apuracoes: ordenar([...apuracoes.values()]),
    guias: [...guias.values()],
    situacaoFiscal: sfA && sfB ? (sfA.dataReferencia >= sfB.dataReferencia ? sfA : sfB) : (sfA ?? sfB),
    parcelamentosOcultos: [...new Set([...(a.parcelamentosOcultos ?? []), ...(b.parcelamentosOcultos ?? [])])],
  };
}

/** Une duas carteiras (ex.: navegador + nuvem, ou backup importado), empresa por empresa. */
export function mesclarCarteiras(principal: CarteiraEmpresa[], outra: CarteiraEmpresa[]): CarteiraEmpresa[] {
  const resultado = principal.map((e) => ({ ...e }));
  for (const e of outra) {
    const i = resultado.findIndex((x) => raizCnpj(x.cnpj) === raizCnpj(e.cnpj));
    if (i >= 0) resultado[i] = mesclarEmpresa(resultado[i], e);
    else resultado.push(e);
  }
  return resultado;
}

/** CNPJ básico (8 dígitos): matriz e filiais ficam na mesma empresa. */
export function raizCnpj(cnpj: string): string {
  return cnpj.replace(/\D/g, '').slice(0, 8);
}

function ordenar(apuracoes: ApuracaoPgdas[]): ApuracaoPgdas[] {
  return [...apuracoes].sort((a, b) => chaveCompetencia(a.competencia).localeCompare(chaveCompetencia(b.competencia)));
}

/**
 * Inclui as declarações lidas na carteira. Uma competência já existente é
 * substituída (retificação), mas o status de pagamento já marcado é mantido.
 */
export function incluirApuracoes(lista: CarteiraEmpresa[], novas: ApuracaoPgdas[]): CarteiraEmpresa[] {
  const resultado = lista.map((e) => ({ ...e, apuracoes: [...e.apuracoes] }));
  for (const nova of novas) {
    const raiz = raizCnpj(nova.cnpj);
    let empresa = resultado.find((e) => raizCnpj(e.cnpj) === raiz);
    if (!empresa) {
      empresa = { cnpj: nova.cnpj, razaoSocial: nova.razaoSocial, apuracoes: [] };
      resultado.push(empresa);
    }
    if (nova.razaoSocial) empresa.razaoSocial = nova.razaoSocial;
    const existente = empresa.apuracoes.find((a) => a.competencia === nova.competencia);
    // Pagamento lido do extrato prevalece; sem ele, mantém o que já foi marcado à mão.
    const mesclada: ApuracaoPgdas =
      existente && !nova.dataPagamento
        ? { ...nova, status: existente.status, dataPagamento: existente.dataPagamento, valorPago: existente.valorPago }
        : nova;
    empresa.apuracoes = ordenar([...empresa.apuracoes.filter((a) => a.competencia !== nova.competencia), mesclada]);
  }
  return gravarCarteira(resultado);
}

/** Guarda o Relatório de Situação Fiscal mais recente da empresa (substitui o anterior). */
export function incluirSituacaoFiscal(lista: CarteiraEmpresa[], sf: SituacaoFiscal): CarteiraEmpresa[] {
  const raiz = raizCnpj(sf.cnpj);
  const existe = lista.some((e) => raizCnpj(e.cnpj) === raiz);
  const resultado = existe
    ? lista.map((e) =>
        raizCnpj(e.cnpj) === raiz ? { ...e, razaoSocial: e.razaoSocial || sf.razaoSocial, situacaoFiscal: sf } : e,
      )
    : [...lista, { cnpj: sf.cnpj, razaoSocial: sf.razaoSocial, apuracoes: [], situacaoFiscal: sf }];
  return gravarCarteira(resultado);
}

/** Inclui guias (DCTFWeb/FGTS). A mesma guia (mesmo nº) é substituída, mantendo o pagamento marcado. */
export function incluirGuias(lista: CarteiraEmpresa[], guias: GuiaMensal[]): CarteiraEmpresa[] {
  let resultado = lista.map((e) => ({ ...e, guias: [...(e.guias ?? [])] }));
  for (const g of guias) {
    const raiz = raizCnpj(g.cnpj);
    if (!resultado.some((e) => raizCnpj(e.cnpj) === raiz)) {
      resultado = [...resultado, { cnpj: g.cnpj, razaoSocial: g.razaoSocial, apuracoes: [], guias: [] }];
    }
    resultado = resultado.map((e) => {
      if (raizCnpj(e.cnpj) !== raiz) return e;
      const lista2 = e.guias ?? [];
      // Mesma guia, ou guia do mesmo tipo e competência gerada de novo.
      const codigos = (x: GuiaMensal) => x.composicao.map((c) => c.codigo).sort().join(',');
      const existente = lista2.find((x) => x.id === g.id || (x.tipo === g.tipo && x.competencia === g.competencia && codigos(x) === codigos(g)));
      const nova = existente ? { ...g, status: existente.status, dataPagamento: existente.dataPagamento } : g;
      return { ...e, guias: [...lista2.filter((x) => x !== existente), nova] };
    });
  }
  return gravarCarteira(resultado);
}

export function atualizarGuia(lista: CarteiraEmpresa[], cnpj: string, id: string, mudancas: Partial<GuiaMensal>): CarteiraEmpresa[] {
  return gravarCarteira(
    lista.map((e) => (e.cnpj === cnpj ? { ...e, guias: (e.guias ?? []).map((g) => (g.id === id ? { ...g, ...mudancas } : g)) } : e)),
  );
}

export function removerGuia(lista: CarteiraEmpresa[], cnpj: string, id: string): CarteiraEmpresa[] {
  return gravarCarteira(lista.map((e) => (e.cnpj === cnpj ? { ...e, guias: (e.guias ?? []).filter((g) => g.id !== id) } : e)));
}

export function atualizarEmpresa(lista: CarteiraEmpresa[], cnpj: string, mudancas: Partial<CarteiraEmpresa>): CarteiraEmpresa[] {
  return gravarCarteira(lista.map((e) => (e.cnpj === cnpj ? { ...e, ...mudancas } : e)));
}

export function atualizarApuracao(
  lista: CarteiraEmpresa[],
  cnpj: string,
  competencia: string,
  mudancas: Partial<ApuracaoPgdas>,
): CarteiraEmpresa[] {
  return gravarCarteira(
    lista.map((e) =>
      e.cnpj === cnpj
        ? { ...e, apuracoes: e.apuracoes.map((a) => (a.competencia === competencia ? { ...a, ...mudancas } : a)) }
        : e,
    ),
  );
}

export function removerApuracao(lista: CarteiraEmpresa[], cnpj: string, competencia: string): CarteiraEmpresa[] {
  return gravarCarteira(
    lista
      .map((e) => (e.cnpj === cnpj ? { ...e, apuracoes: e.apuracoes.filter((a) => a.competencia !== competencia) } : e))
      .filter((e) => e.apuracoes.length > 0 || e.situacaoFiscal || (e.guias ?? []).length > 0),
  );
}

// ---------- Responsável pelo relatório ----------

const CHAVE_RESPONSAVEL = 'reforma-tributaria:responsavel-padrao';
export const RESPONSAVEL_PADRAO = 'Kauane Gomes';

/** Último nome de responsável digitado: vira o padrão das empresas sem responsável definido. */
export function responsavelPadrao(): string {
  try {
    return localStorage.getItem(CHAVE_RESPONSAVEL) || RESPONSAVEL_PADRAO;
  } catch {
    return RESPONSAVEL_PADRAO;
  }
}

export function lembrarResponsavel(nome: string) {
  try {
    if (nome.trim()) localStorage.setItem(CHAVE_RESPONSAVEL, nome.trim());
  } catch {
    // sem storage: só esta empresa guarda o nome
  }
}

// ---------- Datas e vencimento ----------

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher). */
function pascoa(ano: number): Date {
  const a = ano % 19;
  const b = Math.floor(ano / 100);
  const c = ano % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

const chaveDia = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
const cacheFeriados = new Map<number, Set<string>>();

/**
 * Dias sem expediente bancário em todo o país: feriados nacionais (Lei 662/1949,
 * Lei 6.802/1980, Lei 14.759/2023 — Consciência Negra) mais Carnaval (segunda e
 * terça), Sexta-feira Santa e Corpus Christi. Feriados estaduais e municipais
 * não entram.
 */
function feriados(ano: number): Set<string> {
  const pronto = cacheFeriados.get(ano);
  if (pronto) return pronto;
  const p = pascoa(ano);
  const somar = (dias: number) => new Date(p.getFullYear(), p.getMonth(), p.getDate() + dias);
  const datas = [
    new Date(ano, 0, 1),
    somar(-48), // Carnaval (segunda)
    somar(-47), // Carnaval (terça)
    somar(-2), // Sexta-feira Santa
    new Date(ano, 3, 21),
    new Date(ano, 4, 1),
    somar(60), // Corpus Christi
    new Date(ano, 8, 7),
    new Date(ano, 9, 12),
    new Date(ano, 10, 2),
    new Date(ano, 10, 15),
    new Date(ano, 10, 20),
    new Date(ano, 11, 25),
  ];
  const conjunto = new Set(datas.map(chaveDia));
  cacheFeriados.set(ano, conjunto);
  return conjunto;
}

export function ehDiaUtil(d: Date): boolean {
  return d.getDay() !== 0 && d.getDay() !== 6 && !feriados(d.getFullYear()).has(chaveDia(d));
}

/** Dia 20 do mês seguinte à competência ("MM/AAAA"). */
function dia20MesSeguinte(competencia: string): Date {
  const [mes, ano] = competencia.split('/').map(Number);
  return new Date(ano, mes, 20); // mês 0-based: "mes" já é o mês seguinte
}

/**
 * Vencimento do DAS: dia 20 do mês seguinte ao PA (LC 123/2006, art. 21, III).
 * Sem expediente bancário no dia 20 (fim de semana ou feriado nacional), o
 * vencimento é PRORROGADO para o próximo dia útil (Res. CGSN 140/2018, art. 40).
 */
export function vencimentoDas(competencia: string): Date {
  const data = dia20MesSeguinte(competencia);
  while (!ehDiaUtil(data)) data.setDate(data.getDate() + 1);
  return data;
}

/**
 * Vencimento do INSS/IRRF da DCTFWeb e do FGTS Digital: dia 20 do mês seguinte;
 * se não for dia útil, é ANTECIPADO para o dia útil anterior (Lei 8.212/1991,
 * art. 30, I, "b"; Lei 8.036/1990, art. 15).
 */
export function vencimentoAntecipado(competencia: string): Date {
  const data = dia20MesSeguinte(competencia);
  while (!ehDiaUtil(data)) data.setDate(data.getDate() - 1);
  return data;
}

/** Último dia útil do mês da competência (parcela do parcelamento do Simples). */
export function ultimoDiaUtil(competencia: string): Date {
  const [mes, ano] = competencia.split('/').map(Number);
  const data = new Date(ano, mes, 0);
  while (!ehDiaUtil(data)) data.setDate(data.getDate() - 1);
  return data;
}

export function dataParaIso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatarData(data: Date): string {
  return data.toLocaleDateString('pt-BR');
}

export function isoParaBr(iso?: string): string {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

export function nomeMes(competencia: string, curto = true): string {
  const [mes, ano] = competencia.split('/').map(Number);
  const nome = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: curto ? 'short' : 'long' }).replace('.', '');
  return curto ? `${nome}/${String(ano).slice(2)}` : `${nome} de ${ano}`;
}

export type SituacaoDas = 'pago' | 'parcelado' | 'a-vencer' | 'aberto' | 'nao-confirmado';

export const ROTULO_SITUACAO: Record<SituacaoDas, string> = {
  pago: 'Pago',
  parcelado: 'Parcelado',
  'a-vencer': 'A vencer',
  aberto: 'Em aberto',
  'nao-confirmado': 'Não confirmado',
};

export const ROTULO_STATUS: Record<StatusPagamento, string> = {
  'nao-informado': 'Não informado',
  pago: 'Pago',
  aberto: 'Em aberto',
  parcelado: 'Parcelado',
};

/** Situação exibida ao cliente, combinando o status marcado com o vencimento. */
export function situacaoDas(apuracao: ApuracaoPgdas, devedoras?: Set<string>, hoje = new Date()): SituacaoDas {
  // O Relatório de Situação Fiscal da Receita prevalece sobre a marcação manual.
  if (devedoras?.has(apuracao.competencia)) return 'aberto';
  if (apuracao.valorDas <= 0 || apuracao.status === 'pago') return 'pago';
  if (apuracao.status === 'parcelado') return 'parcelado';
  const vencido = vencimentoDas(apuracao.competencia) < new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  if (!vencido) return 'a-vencer';
  return apuracao.status === 'aberto' ? 'aberto' : 'nao-confirmado';
}

// ---------- Indicadores ----------

/**
 * Série de faturamento mensal: receitas anteriores informadas nas declarações
 * + a receita do próprio PA de cada declaração (a mais recente prevalece).
 */
export function serieFaturamento(apuracoes: ApuracaoPgdas[]): ReceitaMensal[] {
  const mapa = new Map<string, number>();
  for (const a of ordenar(apuracoes)) {
    for (const r of a.receitasAnteriores) mapa.set(r.competencia, r.valor);
  }
  for (const a of apuracoes) mapa.set(a.competencia, a.receitaPA);
  return [...mapa.entries()]
    .map(([competencia, valor]) => ({ competencia, valor }))
    .sort((a, b) => chaveCompetencia(a.competencia).localeCompare(chaveCompetencia(b.competencia)));
}

function competenciaAnterior(competencia: string, meses: number): string {
  const [mes, ano] = competencia.split('/').map(Number);
  const d = new Date(ano, mes - 1 - meses, 1);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** RBT12 de cada mês com 12 meses anteriores conhecidos (soma dos 12 meses anteriores ao PA). */
export function serieRbt12(serie: ReceitaMensal[]): ReceitaMensal[] {
  const mapa = new Map(serie.map((r) => [r.competencia, r.valor]));
  const resultado: ReceitaMensal[] = [];
  for (const { competencia } of serie) {
    let soma = 0;
    let completo = true;
    for (let i = 1; i <= 12; i++) {
      const v = mapa.get(competenciaAnterior(competencia, i));
      if (v === undefined) {
        completo = false;
        break;
      }
      soma += v;
    }
    if (completo) resultado.push({ competencia, valor: soma });
  }
  return resultado;
}

/** RBT12 projetada para o mês seguinte: entra o PA atual, sai o mês mais antigo. */
export function rbt12ProximoMes(serie: ReceitaMensal[], competencia: string): number | undefined {
  const mapa = new Map(serie.map((r) => [r.competencia, r.valor]));
  let soma = 0;
  for (let i = 0; i < 12; i++) {
    const v = mapa.get(competenciaAnterior(competencia, i));
    if (v === undefined) return undefined;
    soma += v;
  }
  return soma;
}

export interface InfoFaixa {
  anexo: AnexoSimples;
  numero: number; // 1 a 6
  aliquotaNominal: number;
  limite: number;
  limiteAnterior: number;
  faltaParaProxima: number;
  aliquotaNominalProxima?: number;
}

export function infoFaixa(anexo: AnexoSimples, rbt12: number): InfoFaixa {
  const tabela = TABELAS_SIMPLES[anexo];
  const faixa = encontrarFaixa(anexo, rbt12);
  const idx = tabela.indexOf(faixa);
  return {
    anexo,
    numero: idx + 1,
    aliquotaNominal: faixa.aliquotaNominal,
    limite: faixa.ate,
    limiteAnterior: idx > 0 ? tabela[idx - 1].ate : 0,
    faltaParaProxima: Math.max(faixa.ate - rbt12, 0),
    aliquotaNominalProxima: tabela[idx + 1]?.aliquotaNominal,
  };
}

export { LIMITE_SIMPLES_NACIONAL };
