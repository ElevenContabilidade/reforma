import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CircleCheck, Copy, FileUp, Loader2, MessageCircle, Pencil, Printer, Trash2 } from 'lucide-react';
import type { AnexoSimples, ApuracaoPgdas, CarteiraEmpresa, GuiaMensal, ParcelamentoFiscal, PendenciaFiscal, SituacaoFiscal, StatusPagamento } from '../lib/types';
import { TRIBUTOS_DAS } from '../lib/types';
import { lerTextoPdf } from '../lib/pgdasParser';
import { interpretarDeclaracao, chaveCompetencia, paraNumero } from '../lib/apuracaoPgdas';
import { competenciasDasDevedoras, interpretarSituacaoFiscal, pareceTerDebitos } from '../lib/situacaoFiscal';
import { interpretarGuia } from '../lib/guias';
import { lerImagensDeGuias } from '../lib/leituraImagem';
import { iniciarNuvem, type EstadoNuvem } from '../lib/nuvem';
import {
  atualizarApuracao,
  atualizarEmpresa,
  formatarData,
  atualizarGuia,
  incluirApuracoes,
  incluirGuias,
  removerGuia,
  incluirSituacaoFiscal,
  lembrarResponsavel,
  responsavelPadrao,
  gravarCarteira,
  mesclarCarteiras,
  isoParaBr,
  listarCarteira,
  nomeMes,
  raizCnpj,
  removerApuracao,
  ROTULO_SITUACAO,
  ROTULO_STATUS,
  serieFaturamento,
  situacaoDas,
  SUBLIMITE_ICMS_ISS,
  dataParaIso,
  ultimoDiaUtil,
  vencimentoAntecipado,
  vencimentoDas,
  type SituacaoDas,
} from '../lib/relatorio';
import { formatarMoeda, formatarPercentual } from '../lib/format';
import { imprimirAreaImpressao } from '../lib/imprimir';
import { EleveIcon } from './EleveLogo';

// Paleta Eleven (bordô + dourado) para os gráficos.
const BRAND = '#6b1013';
const GOLD = '#c9922b';
const GRADE = '#e7e5e4';
const TEXTO_EIXO = '#78716c';
const CORES_TRIBUTOS = ['#290608', '#6b1013', '#8c2426', '#b3494b', '#d17f80', '#c9922b', '#e0ad42', '#eeca6d'];

const ESTILO_SITUACAO: Record<SituacaoDas, string> = {
  pago: 'bg-emerald-100 text-emerald-800',
  parcelado: 'bg-sky-100 text-sky-800',
  'a-vencer': 'bg-gold-100 text-brand-800',
  aberto: 'bg-rose-100 text-rose-800',
  'nao-confirmado': 'bg-stone-200 text-stone-700',
};

/** Rótulo curto para eixos de gráfico (sem "R$" para não quebrar linha). */
function eixoMoeda(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (v >= 1_000) return `${(v / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return v.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
}

/**
 * Gráfico em duas versões: na tela, responsivo; na impressão, desenhado já no
 * tamanho da folha (largura x altura fixas) e escalado pelo viewBox. Assim o
 * PDF não herda o tamanho da tela e os gráficos não saem comprimidos.
 */
function GraficoDuplo({
  classeTela,
  largura,
  altura,
  render,
}: {
  classeTela: string;
  largura: number;
  altura: number;
  render: (dim: { width?: number; height?: number }) => ReactNode;
}) {
  return (
    <>
      <div className={`w-full ${classeTela} impresso:hidden`}>
        <ResponsiveContainer width="100%" height="100%">
          {render({}) as React.ReactElement}
        </ResponsiveContainer>
      </div>
      <div className="grafico-impressao hidden w-full impresso:block">{render({ width: largura, height: altura })}</div>
    </>
  );
}

function Kpi({ rotulo, valor, detalhe, destaque }: { rotulo: string; valor: string; detalhe?: string; destaque?: boolean }) {
  return (
    <div className={`rounded-xl border p-4 ${destaque ? 'border-brand-700 bg-brand-700 text-white' : 'border-stone-200 bg-white'}`}>
      <p className={`text-[11px] font-semibold uppercase tracking-wide ${destaque ? 'text-gold-200' : 'text-stone-500'}`}>{rotulo}</p>
      <p className={`mt-1 text-xl font-semibold tabular-nums impresso:text-base ${destaque ? 'text-white' : 'text-stone-900'}`}>{valor}</p>
      {detalhe && <p className={`mt-0.5 text-xs ${destaque ? 'text-brand-100' : 'text-stone-500'}`}>{detalhe}</p>}
    </div>
  );
}

function Secao({ titulo, children, className }: { titulo: string; children: ReactNode; className?: string }) {
  return (
    <section className={`print-avoid-break rounded-xl border border-stone-200 bg-white p-5 impresso:p-3 ${className ?? ''}`}>
      <h3 className="mb-3 impresso:mb-2 border-l-4 border-gold-400 pl-2 text-sm font-semibold uppercase tracking-wide text-brand-800">{titulo}</h3>
      {children}
    </section>
  );
}

function CabecalhoDocumento({ titulo, empresa, linha }: { titulo: string; empresa: string; linha: ReactNode }) {
  return (
    <header className="print-avoid-break overflow-hidden rounded-xl bg-brand-900 text-white">
      <div className="flex flex-col gap-4 px-5 py-5 impresso:py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <EleveIcon className="h-12 w-12 shrink-0" />
          <div>
            <p className="text-lg font-semibold leading-tight text-gold-100">
              eleven<span className="text-gold-400">.</span>
            </p>
            <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-stone-400">Contabilidade &amp; Consultoria</p>
          </div>
        </div>
        <div className="sm:text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gold-300">Relatório Fiscal Mensal · Simples Nacional</p>
          <p className="text-xl font-semibold first-letter:uppercase">{titulo}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1 bg-brand-800 px-5 py-2.5 text-xs text-brand-100">
        <span className="font-semibold text-white">{empresa}</span>
        {linha}
      </div>
    </header>
  );
}

function RodapeDocumento({ fonte, responsavel }: { fonte: string; responsavel: string }) {
  return (
    <footer className="print-avoid-break overflow-hidden rounded-xl">
      <p className="bg-white py-2 text-center text-[11px] italic text-stone-500">Contador(a) responsável: {responsavel} · Fonte: {fonte}</p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-brand-800 px-4 py-2 text-[11px] text-white">
        <span>Tel: (85) 99427-6469</span>
        <span>Email: contabilidade@somoseleven.com</span>
        <span>@eleven.contabilidade</span>
      </div>
    </footer>
  );
}

function BannerSituacao({ ok, titulo, texto }: { ok: boolean; titulo: string; texto: string }) {
  return (
    <div className={`print-avoid-break flex items-start gap-3 rounded-xl border p-4 ${ok ? 'border-emerald-200 bg-emerald-50' : 'border-rose-200 bg-rose-50'}`}>
      {ok ? <CircleCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" /> : <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />}
      <div>
        <p className={`text-sm font-semibold ${ok ? 'text-emerald-800' : 'text-rose-800'}`}>{titulo}</p>
        <p className="text-xs text-stone-600">{texto}</p>
      </div>
    </div>
  );
}

function hojeIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Débito já vencido (os "a vencer" do relatório da Receita não contam como pendência). */
function pendenciaVencida(p: PendenciaFiscal): boolean {
  return p.origem === 'pgfn' || !p.vencimento || p.vencimento < hojeIso();
}

/** Multa lançada pela Receita (ex.: MAED, multa por atraso na entrega de declaração). */
function ehMulta(p: PendenciaFiscal): boolean {
  return p.origem === 'receita' && /MAED|MULTA/i.test(p.receita);
}

/** "21/02/2025" ou "02/2025" -> "02/2025". */
function mesAno(pa?: string): string | undefined {
  return pa?.match(/(\d{2}\/\d{4})$/)?.[1];
}

/** Nome do tributo em linguagem do cliente. */
function nomeTributo(p: PendenciaFiscal): string {
  const r = p.receita.toUpperCase();
  let nome = p.receita;
  if (ehMulta(p)) nome = /PGDAS/.test(r) ? 'Multa por atraso na entrega do PGDAS-D' : `Multa - ${p.receita.replace(/^\d{4}-\d{2} - /, '')}`;
  else if (/SIMPLES/.test(r)) nome = 'DAS - Simples Nacional';
  else if (/CP-SEGUR/.test(r)) nome = 'INSS - pró-labore/segurado';
  else if (/CP-PATRONAL|CP PATRONAL/.test(r)) nome = 'INSS - patronal';
  else if (/IRRF/.test(r)) nome = 'IRRF';
  return p.origem === 'pgfn' ? `Dívida ativa - ${nome}` : nome;
}

function situacaoPendencia(p: PendenciaFiscal): SituacaoDas {
  return pendenciaVencida(p) ? 'aberto' : 'a-vencer';
}

function totalPendencia(p: PendenciaFiscal): number {
  return p.total ?? p.saldoDevedor ?? p.valorOriginal ?? 0;
}


interface LinhaHistorico {
  chave: string;
  informativo?: boolean; // linha sem valor (ex.: parcelamento em andamento)
  competencia: string;
  tributo: string;
  detalhe?: string;
  imposto?: number;
  multa?: number;
  juros?: number;
  total: number;
  vencimento?: string;
  situacao: SituacaoDas;
  apuracao?: ApuracaoPgdas;
  guia?: GuiaMensal;
  pendencia?: PendenciaFiscal;
  parcelamento?: ParcelamentoFiscal; // linha informativa de parcelamento (ainda sem parcela lançada)
}

/** Dados editáveis de uma guia/parcela na própria tabela do histórico. */
interface DadosEdicao {
  descricao: string;
  competencia: string;
  vencimento: string; // AAAA-MM-DD
  valor: number;
}

interface AcoesHistorico {
  editar: (l: LinhaHistorico, dados: DadosEdicao) => void;
  status: (l: LinhaHistorico, s: StatusPagamento) => void;
  dataPagamento: (l: LinhaHistorico, d: string) => void;
  remover: (l: LinhaHistorico) => void;
  removerSituacao: () => void;
}

function situacaoGuia(g: GuiaMensal): SituacaoDas {
  if (g.status === 'pago') return 'pago';
  if (g.status === 'parcelado') return 'parcelado';
  if (g.vencimento >= hojeIso()) return 'a-vencer';
  return g.status === 'aberto' ? 'aberto' : 'nao-confirmado';
}

/** Código de receita (4 dígitos) do início do texto da Situação Fiscal, ex.: "1099-01 - CP-SEGUR." */
function codigoReceita(p: PendenciaFiscal): string | undefined {
  return p.receita.match(/^(\d{4})/)?.[1];
}

/**
 * Monta o histórico: DAS das declarações, guias da DCTFWeb/FGTS e débitos da
 * Situação Fiscal. O débito da Receita que corresponde a um DAS ou a uma guia
 * enviada (mesma competência e código) vira uma linha só, com multa e juros.
 */
function montarLinhas(
  apuracoes: ApuracaoPgdas[],
  guias: GuiaMensal[],
  pendencias: PendenciaFiscal[],
  parcelamentos: ParcelamentoFiscal[] = [],
  parcelamentosOcultos: string[] = [],
): LinhaHistorico[] {
  const usadas = new Set<PendenciaFiscal>();
  const linhas: LinhaHistorico[] = apuracoes.map((a) => {
    const p = pendencias.find((x) => x.origem === 'receita' && /SIMPLES/i.test(x.receita) && x.competencia === a.competencia);
    if (p) usadas.add(p);
    return {
      chave: `das-${a.competencia}`,
      competencia: a.competencia,
      tributo: 'DAS - Simples Nacional',
      imposto: p?.valorOriginal ?? a.valorDas,
      multa: p?.multa,
      juros: p?.juros,
      total: p ? totalPendencia(p) : a.valorDas,
      vencimento: formatarData(vencimentoDas(a.competencia)),
      situacao: p ? situacaoPendencia(p) : situacaoDas(a),
      apuracao: a,
      pendencia: p,
    };
  });
  for (const g of guias) {
    const codigos = new Set(g.composicao.map((c) => c.codigo));
    const ps = g.tipo === 'dctfweb' ? pendencias.filter((x) => x.origem === 'receita' && x.competencia === g.competencia && codigos.has(codigoReceita(x) ?? '')) : [];
    ps.forEach((x) => usadas.add(x));
    const vencidas = ps.filter(pendenciaVencida);
    const soma = (f: (x: PendenciaFiscal) => number | undefined) => vencidas.reduce((t, x) => t + (f(x) ?? 0), 0);
    linhas.push({
      chave: `guia-${g.id}`,
      competencia: g.competencia,
      tributo: g.descricao,
      detalhe: g.tipo === 'fgts' && g.trabalhadores ? `${g.trabalhadores} trabalhador(es)` : undefined,
      imposto: g.valor,
      multa: vencidas.length > 0 ? soma((x) => x.multa) : undefined,
      juros: vencidas.length > 0 ? soma((x) => x.juros) : undefined,
      total: vencidas.length > 0 ? g.valor + soma((x) => x.multa) + soma((x) => x.juros) : g.valor,
      vencimento: isoParaBr(g.vencimento),
      situacao: vencidas.length > 0 && g.status !== 'pago' ? 'aberto' : situacaoGuia(g),
      guia: g,
      pendencia: vencidas[0],
    });
  }
  // Multas (ex.: MAED de cada PGDAS-D entregue em atraso) viram uma linha só por tipo de multa.
  const multas = new Map<string, PendenciaFiscal[]>();
  for (const p of pendencias) {
    if (usadas.has(p) || !ehMulta(p)) continue;
    const chave = codigoReceita(p) ?? p.receita;
    multas.set(chave, [...(multas.get(chave) ?? []), p]);
    usadas.add(p);
  }
  for (const [chave, grupo] of multas) {
    const soma = (f: (x: PendenciaFiscal) => number | undefined) => grupo.reduce((t, x) => t + (f(x) ?? 0), 0);
    const meses = grupo.map((x) => mesAno(x.competencia)).filter((x): x is string => Boolean(x)).sort((a, b) => chaveCompetencia(a).localeCompare(chaveCompetencia(b)));
    const vencimentos = grupo.map((x) => x.vencimento).filter((x): x is string => Boolean(x)).sort();
    const nome = nomeTributo(grupo[0]);
    linhas.push({
      chave: `multa-${chave}`,
      competencia: meses.length > 1 && meses[0] !== meses[meses.length - 1] ? `${meses[0]} a ${meses[meses.length - 1]}` : (meses[0] ?? '—'),
      tributo: grupo.length > 1 ? nome.replace(/^Multa/, 'Multas') : nome,
      detalhe: grupo.length > 1 ? `${grupo.length} lançamentos somados` : undefined,
      imposto: soma((x) => x.valorOriginal),
      multa: soma((x) => x.multa) || undefined,
      juros: soma((x) => x.juros) || undefined,
      total: Math.round(soma(totalPendencia) * 100) / 100,
      vencimento: vencimentos[0] ? isoParaBr(vencimentos[0]) : undefined,
      situacao: grupo.some(pendenciaVencida) ? 'aberto' : 'a-vencer',
      pendencia: grupo[0],
    });
  }
  pendencias
    .filter((p) => !usadas.has(p))
    .forEach((p, i) =>
      linhas.push({
        chave: `rf-${i}`,
        competencia: p.competencia ?? '—',
        tributo: nomeTributo(p),
        imposto: p.valorOriginal,
        multa: p.multa,
        juros: p.juros,
        total: totalPendencia(p),
        vencimento: p.vencimento ? isoParaBr(p.vencimento) : undefined,
        situacao: situacaoPendencia(p),
        pendencia: p,
      }),
    );
  // Parcelamento em andamento (a Situação Fiscal não traz o valor da parcela):
  // linha informativa, editável, enquanto não houver parcela lançada para ele.
  parcelamentos
    .filter((pc) => !parcelamentosOcultos.includes(pc.sistema) && !guias.some((g) => g.sistemaParcelamento === pc.sistema))
    .forEach((pc, i) => {
      const nome = pc.descricao.replace(/ - EM PARCELAMENTO$/i, '').toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase());
      linhas.push({
        chave: `parc-${i}`,
        informativo: true,
        competencia: '—',
        tributo: `Parcelamento - ${nome === 'Em Parcelamento' ? pc.sistema : nome} (${pc.sistema})`,
        detalhe: pc.orgao === 'pgfn' ? 'Na Dívida Ativa (PGFN)' : 'Parcela mensal paga por DAS próprio do parcelamento',
        total: 0,
        situacao: 'parcelado',
        parcelamento: pc,
      });
    });
  // Ordem por vencimento: o mais antigo em cima. Linhas sem vencimento
  // (ex.: parcelamento informativo) vão para o fim.
  const venc = (l: LinhaHistorico) => (l.vencimento ? l.vencimento.split('/').reverse().join('-') : '9999-99-99');
  const peso = (l: LinhaHistorico) => (l.apuracao || /^DAS/.test(l.tributo) ? 0 : l.guia?.tipo === 'fgts' ? 2 : 1);
  return linhas.sort((x, y) => venc(x).localeCompare(venc(y)) || peso(x) - peso(y) || x.tributo.localeCompare(y.tributo));
}

const emAtraso = (l: LinhaHistorico) => l.situacao === 'aberto' || l.situacao === 'nao-confirmado';

/** Quadro "a pagar": guias da competência do relatório ainda não pagas + tudo que está em atraso. */
function QuadroAPagar({ linhas, competencia }: { linhas: LinhaHistorico[]; competencia: string }) {
  // Do mês: competência do relatório ou vencimento no mês de pagamento (mês seguinte), ex.: parcela que vence no último dia útil.
  const mesPagamento = /^\d{2}\/\d{4}$/.test(competencia) ? competenciaSeguinte(competencia).split('/').reverse().join('-') : '';
  const vencIso = (l: LinhaHistorico) => (l.vencimento ? l.vencimento.split('/').reverse().join('-') : '');
  const doMes = linhas.filter(
    (l) =>
      !l.informativo &&
      (l.competencia === competencia || (mesPagamento !== '' && vencIso(l).startsWith(mesPagamento))) &&
      l.situacao !== 'pago' &&
      l.situacao !== 'parcelado' &&
      !emAtraso(l),
  );
  const atrasadas = linhas.filter(emAtraso);
  if (doMes.length === 0 && atrasadas.length === 0) return null;
  const totalAtraso = atrasadas.reduce((t, l) => t + l.total, 0);
  const total = doMes.reduce((t, l) => t + l.total, 0) + totalAtraso;
  return (
    <div className="mb-4 impresso:mb-2 overflow-hidden rounded-lg border border-gold-300">
      <p className="bg-gold-50 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-brand-800">Para pagar{competencia ? ` · competência ${competencia}` : ''}</p>
      <div className="flex flex-wrap">
        {doMes.map((l) => (
          <div key={l.chave} className="min-w-[140px] flex-1 border-r border-t border-gold-100 px-3 py-2">
            <p className="text-[11px] text-stone-500">{l.tributo}</p>
            <p className="text-sm font-semibold tabular-nums text-stone-900">{formatarMoeda(l.total)}</p>
            <p className="text-[11px] text-stone-500">vence {l.vencimento}</p>
          </div>
        ))}
        {atrasadas.length > 0 && (
          <div className="min-w-[140px] flex-1 border-r border-t border-gold-100 bg-rose-50 px-3 py-2">
            <p className="text-[11px] text-rose-700">Em atraso ({atrasadas.length})</p>
            <p className="text-sm font-semibold tabular-nums text-rose-800">{formatarMoeda(totalAtraso)}</p>
            <p className="text-[11px] text-rose-700">pagar o quanto antes</p>
          </div>
        )}
        <div className="min-w-[140px] flex-1 border-t border-gold-100 bg-brand-700 px-3 py-2 text-white">
          <p className="text-[11px] text-gold-200">Total</p>
          <p className="text-base font-semibold tabular-nums">{formatarMoeda(total)}</p>
          <p className="text-[11px] text-brand-100">{doMes.length + atrasadas.length} item(ns)</p>
        </div>
      </div>
    </div>
  );
}

/** "10/2026" -> "11/2026" */
function competenciaSeguinte(competencia: string): string {
  const [mes, ano] = competencia.split('/').map(Number);
  const d = new Date(ano, mes, 1);
  return `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** Edição, na própria tabela, do nome, competência, vencimento e valor de uma guia ou parcela. */
function EditorGuia({
  linha,
  competenciaRelatorio,
  onSalvar,
  onCancelar,
}: {
  linha: LinhaHistorico;
  competenciaRelatorio: string;
  onSalvar: (d: DadosEdicao) => void;
  onCancelar: () => void;
}) {
  const g = linha.guia;
  // Parcela nova: vence no último dia útil do mês em que o cliente paga (mês seguinte à competência do relatório).
  const hoje = new Date();
  const mesAtual = `${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;
  const compPadrao = g?.competencia ?? (/^\d{2}\/\d{4}$/.test(competenciaRelatorio) ? competenciaSeguinte(competenciaRelatorio) : mesAtual);
  const [descricao, setDescricao] = useState(g?.descricao ?? linha.tributo);
  const [competencia, setCompetencia] = useState(compPadrao);
  const [vencimento, setVencimento] = useState(g?.vencimento ?? (compPadrao ? dataParaIso(ultimoDiaUtil(compPadrao)) : ''));
  const [valor, setValor] = useState(g ? g.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 }) : '');
  const [erro, setErro] = useState('');
  const campo = 'rounded border border-stone-300 bg-white px-2 py-1 text-xs';

  function salvar() {
    const v = paraNumero(valor.includes(',') ? valor : valor.replace('.', ','));
    if (!descricao.trim()) return setErro('Informe o nome.');
    if (!/^\d{2}\/\d{4}$/.test(competencia.trim())) return setErro('Competência no formato MM/AAAA.');
    if (!vencimento) return setErro('Informe o vencimento.');
    if (!(v > 0)) return setErro('Informe o valor da parcela.');
    onSalvar({ descricao: descricao.trim(), competencia: competencia.trim(), vencimento, valor: v });
  }

  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg bg-stone-50 p-2">
      <label className="flex min-w-[220px] flex-1 flex-col gap-0.5">
        <span className="text-[10px] text-stone-500">Nome</span>
        <input className={campo} value={descricao} onChange={(e) => setDescricao(e.target.value)} />
      </label>
      <label className="flex w-24 flex-col gap-0.5">
        <span className="text-[10px] text-stone-500">Competência</span>
        <input className={campo} value={competencia} onChange={(e) => setCompetencia(e.target.value)} placeholder="11/2026" />
      </label>
      <label className="flex flex-col gap-0.5">
        <span className="text-[10px] text-stone-500">Vencimento</span>
        <input type="date" className={campo} value={vencimento} onChange={(e) => setVencimento(e.target.value)} />
      </label>
      <label className="flex w-28 flex-col gap-0.5">
        <span className="text-[10px] text-stone-500">Valor da parcela (R$)</span>
        <input className={campo} value={valor} onChange={(e) => setValor(e.target.value)} placeholder="0,00" inputMode="decimal" />
      </label>
      <button onClick={salvar} className="rounded bg-brand-600 px-3 py-1 text-xs font-medium text-white hover:bg-brand-700">
        Salvar
      </button>
      <button onClick={onCancelar} className="rounded border border-stone-300 px-3 py-1 text-xs text-stone-600 hover:bg-white">
        Cancelar
      </button>
      {erro && <span className="text-xs text-rose-700">{erro}</span>}
    </div>
  );
}

function SecaoHistorico({
  linhas,
  competenciaDestaque,
  situacaoFiscal,
  acoes,
}: {
  linhas: LinhaHistorico[];
  competenciaDestaque: string;
  situacaoFiscal?: SituacaoFiscal;
  acoes: AcoesHistorico;
}) {
  const linhasHistorico = linhas;
  const [editando, setEditando] = useState<string | null>(null);
  const totalEmAberto = linhas.filter(emAtraso).reduce((t, l) => t + l.total, 0);
  return (
            <Secao titulo="Histórico de apurações e pagamentos">
      <QuadroAPagar linhas={linhas} competencia={competenciaDestaque} />
      <div className="overflow-x-auto impresso:overflow-visible">
        <table className="w-full min-w-[720px] text-xs impresso:min-w-0 impresso:whitespace-nowrap [&_td]:px-1.5 [&_th]:px-1.5 [&_td:first-child]:pl-0 [&_th:first-child]:pl-0">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="py-2 impresso:py-1 font-medium">Competência</th>
              <th className="py-2 impresso:py-1 font-medium">Tributo</th>
              <th className="py-2 impresso:py-1 text-right font-medium">Faturamento</th>
              <th className="py-2 impresso:py-1 text-right font-medium">Imposto</th>
              <th className="py-2 impresso:py-1 text-right font-medium">Multa</th>
              <th className="py-2 impresso:py-1 text-right font-medium">Juros</th>
              <th className="py-2 impresso:py-1 text-right font-medium">Total</th>
              <th className="py-2 impresso:py-1 pl-3 font-medium">Vencimento</th>
              <th className="py-2 impresso:py-1 font-medium">Situação</th>
              <th className="no-print py-2" />
            </tr>
          </thead>
          <tbody>
            {linhasHistorico.map((l) => {
              const a = l.apuracao;
              const editavel = Boolean(l.guia || l.parcelamento);
              return (
                <Fragment key={l.chave}>
                <tr className={`border-b border-stone-100 last:border-0 ${l.competencia === competenciaDestaque && (a || l.guia) ? 'bg-gold-50' : ''}`}>
                  <td className="py-2 impresso:py-1 font-medium text-stone-800 impresso:whitespace-normal">
                    {l.competencia}
                    {a?.retificadora && <span className="ml-1 text-[10px] text-stone-400">(retificada)</span>}
                  </td>
                  <td className="py-2 impresso:py-1 impresso:min-w-[170px] impresso:whitespace-normal">
                    {l.tributo}
                    {l.pendencia?.inscricao && <span className="block text-[10px] text-stone-400">Inscrição {l.pendencia.inscricao}</span>}
                    {l.detalhe && <span className="block text-[10px] text-stone-400">{l.detalhe}</span>}
                  </td>
                  <td className="py-2 impresso:py-1 text-right tabular-nums">{a ? formatarMoeda(a.receitaPA) : '—'}</td>
                  <td className="py-2 impresso:py-1 text-right tabular-nums">{l.imposto !== undefined ? formatarMoeda(l.imposto) : '—'}</td>
                  <td className="py-2 impresso:py-1 text-right tabular-nums">{l.multa ? formatarMoeda(l.multa) : '—'}</td>
                  <td className="py-2 impresso:py-1 text-right tabular-nums">{l.juros ? formatarMoeda(l.juros) : '—'}</td>
                  <td className={`py-2 impresso:py-1 text-right font-semibold tabular-nums ${l.situacao === 'aberto' ? 'text-rose-800' : 'text-stone-800'}`}>
                    {l.informativo ? '—' : formatarMoeda(l.total)}
                  </td>
                  <td className="py-2 impresso:py-1 pl-3 tabular-nums">{l.vencimento ?? '—'}</td>
                  <td className="py-2 impresso:py-1">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${ESTILO_SITUACAO[l.situacao]}`}>
                      {l.pendencia?.origem === 'pgfn' ? 'Dívida ativa' : l.informativo ? 'Em parcelamento' : ROTULO_SITUACAO[l.situacao]}
                      {l.situacao === 'pago' && a?.dataPagamento ? ` em ${isoParaBr(a.dataPagamento)}` : ''}
                    </span>
                    {a?.valorPago !== undefined && a.valorPago < a.valorDas - 0.05 && (
                      <span className="ml-1 text-[11px] text-stone-500">pago parcial: {formatarMoeda(a.valorPago)}</span>
                    )}
                  </td>
                  <td className="no-print py-2">
                    {(a || l.guia || l.parcelamento) && (
                      <div className="flex items-center justify-end gap-1.5">
                        {editavel && (
                          <button
                            onClick={() => setEditando(editando === l.chave ? null : l.chave)}
                            className="rounded p-1 text-stone-400 transition hover:bg-stone-100 hover:text-brand-700"
                            title={l.parcelamento ? 'Lançar a parcela (nome, valor e vencimento)' : 'Editar nome, valor e vencimento'}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {!l.parcelamento && !(l.pendencia && pendenciaVencida(l.pendencia)) && (
                          <>
                            <select
                              className="rounded border border-stone-300 bg-white px-1.5 py-1 text-xs"
                              value={(a ?? l.guia)!.status}
                              onChange={(e) => acoes.status(l, e.target.value as StatusPagamento)}
                              title="Situação do pagamento"
                            >
                              {(Object.keys(ROTULO_STATUS) as StatusPagamento[]).map((st) => (
                                <option key={st} value={st}>
                                  {ROTULO_STATUS[st]}
                                </option>
                              ))}
                            </select>
                            <input
                              type="date"
                              className="rounded border border-stone-300 bg-white px-1.5 py-0.5 text-xs"
                              value={(a ?? l.guia)!.dataPagamento ?? ''}
                              onChange={(e) => acoes.dataPagamento(l, e.target.value)}
                              title="Data do pagamento"
                            />
                          </>
                        )}
                        <button
                          onClick={() => acoes.remover(l)}
                          className="rounded p-1 text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
                          title="Remover"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
                {editando === l.chave && (
                  <tr className="no-print">
                    <td colSpan={10} className="pb-2">
                      <EditorGuia
                        linha={l}
                        competenciaRelatorio={competenciaDestaque}
                        onCancelar={() => setEditando(null)}
                        onSalvar={(d) => {
                          acoes.editar(l, d);
                          setEditando(null);
                        }}
                      />
                    </td>
                  </tr>
                )}
                </Fragment>
              );
            })}
          </tbody>
          {totalEmAberto > 0 && (
            <tfoot>
              <tr className="border-t-2 border-stone-200 font-semibold text-stone-900">
                <td className="py-2" colSpan={6}>
                  Total em aberto (vencido)
                </td>
                <td className="py-2 text-right tabular-nums text-rose-800">{formatarMoeda(totalEmAberto)}</td>
                <td colSpan={3} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <div className="mt-2 flex items-start justify-between gap-3">
        <p className="text-[11px] text-stone-500">
          {situacaoFiscal
            ? `Débitos conforme o Relatório de Situação Fiscal da Receita Federal, com multa e juros atualizados até ${isoParaBr(situacaoFiscal.dataReferencia)}; eles continuam correndo até o pagamento. `
            : ''}
          Pagamentos conferidos pelo extrato do PGDAS-D, pelo e-CAC e pelo FGTS Digital.
        </p>
        {situacaoFiscal && (
          <button
            onClick={acoes.removerSituacao}
            className="no-print shrink-0 rounded px-2 py-1 text-[11px] text-stone-400 transition hover:bg-rose-50 hover:text-rose-600"
            title="Remove os débitos lidos do Relatório de Situação Fiscal"
          >
            Remover situação fiscal
          </button>
        )}
      </div>
    </Secao>
  );
}

const OPCOES_GUIA_MANUAL = [
  { id: '1099', tipo: 'dctfweb', descricao: 'INSS - pró-labore', codigo: '1099', denominacao: 'INSS do pró-labore' },
  { id: '1082', tipo: 'dctfweb', descricao: 'INSS - empregados', codigo: '1082', denominacao: 'INSS dos empregados' },
  { id: 'patronal', tipo: 'dctfweb', descricao: 'INSS - patronal', codigo: '1138', denominacao: 'INSS patronal' },
  { id: 'irrf', tipo: 'dctfweb', descricao: 'IRRF', codigo: '0561', denominacao: 'IRRF' },
  { id: 'fgts', tipo: 'fgts', descricao: 'FGTS', codigo: 'FGTS', denominacao: 'FGTS mensal' },
  { id: 'parcsn', tipo: 'parcelamento', descricao: 'Parcela - parcelamento do Simples Nacional', codigo: 'PARC', denominacao: 'Parcela do parcelamento' },
] as const;

/** Inclusão manual de uma guia (ex.: débito visto na tela da DCTFWeb ou do FGTS Digital, sem PDF). */
function FormGuiaManual({ cnpjPadrao, razaoPadrao, onIncluir }: { cnpjPadrao: string; razaoPadrao: string; onIncluir: (g: GuiaMensal) => void }) {
  const [cnpj, setCnpj] = useState(cnpjPadrao);
  const [razao, setRazao] = useState(razaoPadrao);
  const [opcao, setOpcao] = useState<string>('1099');
  const [competencia, setCompetencia] = useState('');
  const [vencimento, setVencimento] = useState('');
  const [vencEditado, setVencEditado] = useState(false);
  const [valor, setValor] = useState('');
  const [status, setStatus] = useState<StatusPagamento>('nao-informado');
  const [erro, setErro] = useState('');
  const campo = 'rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-sm';

  /** Vencimento pela regra do tributo: INSS/IRRF/FGTS antecipam; parcela vence no último dia útil. */
  function vencimentoPadrao(idOpcao: string, comp: string): string {
    if (!/^\d{2}\/\d{4}$/.test(comp.trim())) return '';
    const o = OPCOES_GUIA_MANUAL.find((x) => x.id === idOpcao);
    return dataParaIso(o?.tipo === 'parcelamento' ? ultimoDiaUtil(comp.trim()) : vencimentoAntecipado(comp.trim()));
  }

  function incluir(e: React.FormEvent) {
    e.preventDefault();
    const o = OPCOES_GUIA_MANUAL.find((x) => x.id === opcao)!;
    const v = paraNumero(valor.includes(',') ? valor : valor.replace('.', ','));
    if (!/^\d{2}\.?\d{3}\.?\d{3}/.test(cnpj.trim())) return setErro('Informe o CNPJ (pode ser só a raiz, 8 dígitos).');
    if (!/^\d{2}\/\d{4}$/.test(competencia.trim())) return setErro('Competência no formato MM/AAAA, ex.: 09/2026.');
    const venc = vencimento || vencimentoPadrao(opcao, competencia);
    if (!venc) return setErro('Informe o vencimento.');
    if (!(v > 0)) return setErro('Informe o valor, ex.: 356,62.');
    setErro('');
    onIncluir({
      id: `manual-${o.id}-${competencia.trim()}`,
      tipo: o.tipo,
      cnpj: cnpj.trim(),
      razaoSocial: razao.trim(),
      descricao: o.descricao,
      competencia: competencia.trim(),
      vencimento: venc,
      valor: v,
      composicao: [{ codigo: o.codigo, denominacao: o.denominacao, valor: v }],
      status,
    });
    setValor('');
  }

  return (
    <details className="rounded-lg border border-stone-200 px-3 py-2 text-sm">
      <summary className="cursor-pointer font-medium text-stone-700">Adicionar guia manualmente (INSS, IRRF, FGTS ou parcela de parcelamento sem PDF)</summary>
      <form onSubmit={incluir} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
        <label className="flex flex-col gap-1 sm:col-span-1">
          <span className="text-xs text-stone-500">CNPJ</span>
          <input id="gm-cnpj" className={campo} value={cnpj} onChange={(e) => setCnpj(e.target.value)} placeholder="49.231.816/0001-15" />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-3">
          <span className="text-xs text-stone-500">Razão social</span>
          <input id="gm-razao" className={campo} value={razao} onChange={(e) => setRazao(e.target.value)} placeholder="Inova Quadros Ltda" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">Tributo</span>
          <select
            id="gm-tributo"
            className={campo}
            value={opcao}
            onChange={(e) => {
              setOpcao(e.target.value);
              if (!vencEditado) setVencimento(vencimentoPadrao(e.target.value, competencia));
            }}
          >
            {OPCOES_GUIA_MANUAL.map((o) => (
              <option key={o.id} value={o.id}>
                {o.descricao}
                {o.tipo === 'dctfweb' ? ` (${o.codigo})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">Competência</span>
          <input
            id="gm-comp"
            className={campo}
            value={competencia}
            onChange={(e) => {
              setCompetencia(e.target.value);
              if (!vencEditado) setVencimento(vencimentoPadrao(opcao, e.target.value));
            }}
            placeholder="09/2026"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">Vencimento (calculado; pode alterar)</span>
          <input
            id="gm-venc"
            type="date"
            className={campo}
            value={vencimento}
            onChange={(e) => {
              setVencimento(e.target.value);
              setVencEditado(Boolean(e.target.value));
            }}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">Valor (R$)</span>
          <input id="gm-valor" className={campo} value={valor} onChange={(e) => setValor(e.target.value)} placeholder="356,62" inputMode="decimal" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-stone-500">Situação</span>
          <select id="gm-status" className={campo} value={status} onChange={(e) => setStatus(e.target.value as StatusPagamento)}>
            {(Object.keys(ROTULO_STATUS) as StatusPagamento[]).map((st) => (
              <option key={st} value={st}>
                {st === 'nao-informado' ? 'A vencer / não informado' : ROTULO_STATUS[st]}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-end sm:col-span-3">
          <button type="submit" className="rounded-lg bg-brand-600 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-brand-700">
            Adicionar ao relatório
          </button>
          {erro && <span className="ml-3 text-xs text-rose-700">{erro}</span>}
        </div>
      </form>
    </details>
  );
}

export function RelatorioCliente({ cnpjSugerido }: { cnpjSugerido?: string }) {
  const [carteira, setCarteira] = useState<CarteiraEmpresa[]>(() => listarCarteira());
  const [cnpjSel, setCnpjSel] = useState<string | null>(() => {
    const lista = listarCarteira();
    const sugerida = cnpjSugerido ? lista.find((e) => raizCnpj(e.cnpj) === raizCnpj(cnpjSugerido)) : undefined;
    return (sugerida ?? lista[0])?.cnpj ?? null;
  });
  const [compSel, setCompSel] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [avisos, setAvisos] = useState<string[]>([]);
  const [copiado, setCopiado] = useState(false);
  const [arrastando, setArrastando] = useState(false);
  const [lendoImagem, setLendoImagem] = useState(false);
  const [estadoNuvem, setEstadoNuvem] = useState<{ estado: EstadoNuvem; detalhe?: string }>({ estado: 'conectando' });

  // Cópia na conta Claude: une o que está no navegador com o que já está salvo na conta.
  useEffect(() => {
    let ativo = true;
    iniciarNuvem(listarCarteira(), (estado, detalhe) => ativo && setEstadoNuvem({ estado, detalhe })).then((unida) => {
      if (!ativo || !unida) return;
      setCarteira(unida);
      setCnpjSel((atual) => atual ?? unida[0]?.cnpj ?? null);
    });
    return () => {
      ativo = false;
    };
  }, []);

  async function baixarBackup() {
    const downloads = (await (window as unknown as { claude?: { use: (n: string) => Promise<unknown> } }).claude?.use('downloads')) as
      | { save: (r: { filename: string; data: string }) => Promise<unknown> }
      | null
      | undefined;
    if (!downloads) {
      setAvisos(['Backup em arquivo indisponível nesta visualização.']);
      return;
    }
    try {
      const hoje = new Date().toISOString().slice(0, 10);
      await downloads.save({ filename: `backup-relatorios-eleven-${hoje}.json`, data: JSON.stringify(carteira, null, 1) });
    } catch (e) {
      const code = (e as { code?: string })?.code;
      if (code !== 'declined') setAvisos(['Não foi possível gerar o arquivo de backup.']);
    }
  }
  const inputRef = useRef<HTMLInputElement>(null);

  const empresa = carteira.find((e) => e.cnpj === cnpjSel) ?? carteira[0];
  const nomeResponsavel = empresa?.responsavel?.trim() || responsavelPadrao();
  const apuracoes = useMemo(() => empresa?.apuracoes ?? [], [empresa]);
  const atual = apuracoes.find((a) => a.competencia === compSel) ?? apuracoes[apuracoes.length - 1];
  const situacaoFiscal = empresa?.situacaoFiscal;
  const todasPendencias = situacaoFiscal?.pendencias ?? [];
  // Pendências = débitos vencidos; os "a vencer" aparecem só no histórico.
  const pendenciasFiscais = todasPendencias.filter(pendenciaVencida);
  const totalFiscal = pendenciasFiscais.reduce((s, p) => s + totalPendencia(p), 0);
  const devedoras = useMemo(() => competenciasDasDevedoras(situacaoFiscal), [situacaoFiscal]);
  const guiasEmpresa = useMemo(() => empresa?.guias ?? [], [empresa]);

  async function processarArquivos(arquivos: FileList | File[] | null | undefined) {
    if (!arquivos || arquivos.length === 0) return;
    setCarregando(true);
    setAvisos([]);
    const backups = Array.from(arquivos).filter((f) => f.name.toLowerCase().endsWith('.json'));
    if (backups.length > 0) {
      let unida = carteira;
      for (const f of backups) {
        try {
          const dados = JSON.parse(await f.text());
          if (Array.isArray(dados)) unida = mesclarCarteiras(unida, dados as CarteiraEmpresa[]);
        } catch {
          setAvisos([`${f.name}: arquivo de backup inválido.`]);
        }
      }
      setCarteira(gravarCarteira(unida));
      setCnpjSel((atual) => atual ?? unida[0]?.cnpj ?? null);
      arquivos = Array.from(arquivos).filter((f) => !f.name.toLowerCase().endsWith('.json'));
      if (arquivos.length === 0) {
        setCarregando(false);
        if (inputRef.current) inputRef.current.value = '';
        return;
      }
    }
    const imagens = Array.from(arquivos).filter((f) => f.type.startsWith('image/'));
    arquivos = Array.from(arquivos).filter((f) => !f.type.startsWith('image/'));
    const lidas: ApuracaoPgdas[] = [];
    const problemas: string[] = [];
    let carteiraAtual = carteira;
    let cnpjSituacao: string | undefined;
    const guiasLidas: GuiaMensal[] = [];
    for (const arquivo of Array.from(arquivos)) {
      if (arquivo.type !== 'application/pdf') {
        problemas.push(`${arquivo.name}: envie em PDF.`);
        continue;
      }
      try {
        const texto = await lerTextoPdf(arquivo);
        const situacao = interpretarSituacaoFiscal(texto);
        if (situacao) {
          carteiraAtual = incluirSituacaoFiscal(carteiraAtual, situacao);
          cnpjSituacao = situacao.cnpj;
          if (situacao.pendencias.length === 0) {
            problemas.push(
              pareceTerDebitos(texto)
                ? `${arquivo.name}: o relatório tem pendências, mas a tabela de débitos não pôde ser lida. Envie este PDF para ajuste do leitor.`
                : `${arquivo.name}: Relatório de Situação Fiscal lido, sem débitos em aberto.`,
            );
          }
          continue;
        }
        const guia = interpretarGuia(texto);
        if (guia) {
          guiasLidas.push(guia);
          continue;
        }
        const declaracao = interpretarDeclaracao(texto);
        if (declaracao) lidas.push(declaracao);
        else problemas.push(`${arquivo.name}: documento não reconhecido (aceita PGDAS-D, Situação Fiscal, DARF da DCTFWeb e guia do FGTS Digital).`);
      } catch (e) {
        console.error(e);
        problemas.push(`${arquivo.name}: falha ao ler o PDF (corrompido ou protegido por senha?).`);
      }
    }
    if (imagens.length > 0) {
      setLendoImagem(true);
      const { guias, aviso } = await lerImagensDeGuias(imagens, { cnpj: empresa?.cnpj, razaoSocial: empresa?.razaoSocial });
      setLendoImagem(false);
      guiasLidas.push(...guias);
      if (aviso) problemas.push(aviso);
      else if (guias.length > 0) problemas.push(`Imagem lida: ${guias.map((g) => `${g.descricao} ${g.competencia} (${formatarMoeda(g.valor)})`).join('; ')}. Confira os valores no histórico.`);
    }
    if (guiasLidas.length > 0) {
      carteiraAtual = incluirGuias(carteiraAtual, guiasLidas);
      cnpjSituacao = cnpjSituacao ?? guiasLidas[0].cnpj;
    }
    if (lidas.length === 0 && cnpjSituacao) {
      setCarteira(carteiraAtual);
      setCnpjSel(carteiraAtual.find((e) => raizCnpj(e.cnpj) === raizCnpj(cnpjSituacao))?.cnpj ?? null);
    }
    if (lidas.length > 0) {
      const nova = incluirApuracoes(carteiraAtual, lidas);
      setCarteira(nova);
      const ultima = lidas.reduce((a, b) => (chaveCompetencia(b.competencia) > chaveCompetencia(a.competencia) ? b : a));
      setCnpjSel(nova.find((e) => raizCnpj(e.cnpj) === raizCnpj(ultima.cnpj))?.cnpj ?? null);
      setCompSel(ultima.competencia);
    }
    setAvisos(problemas);
    setCarregando(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  // Ctrl+V de um print (ex.: tela da Dívida DCTFWeb) em qualquer lugar da página.
  const processarRef = useRef(processarArquivos);
  useEffect(() => {
    processarRef.current = processarArquivos;
  });
  useEffect(() => {
    function aoColar(e: ClipboardEvent) {
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA')) return;
      const imagens = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'));
      if (imagens.length === 0) return;
      e.preventDefault();
      processarRef.current(imagens);
    }
    document.addEventListener('paste', aoColar);
    return () => document.removeEventListener('paste', aoColar);
  }, []);

  const indicadores = useMemo(() => {
    if (!atual) return null;
    const ateAtual = (c: string) => chaveCompetencia(c) <= chaveCompetencia(atual.competencia);
    const serie = serieFaturamento(apuracoes).filter((r) => ateAtual(r.competencia));
    const ultimos13 = serie.slice(-13);
    const mediaFaturamento = ultimos13.length > 1 ? ultimos13.slice(0, -1).reduce((s, r) => s + r.valor, 0) / (ultimos13.length - 1) : 0;
    const ultimos12 = serie.slice(-12);
    const anteriores = apuracoes.filter((a) => ateAtual(a.competencia));
    const aliquota = atual.receitaPA > 0 ? (atual.valorDas / atual.receitaPA) * 100 : 0;
    const anterior = anteriores[anteriores.length - 2];
    const aliquotaAnterior = anterior && anterior.receitaPA > 0 ? (anterior.valorDas / anterior.receitaPA) * 100 : undefined;
    // Guias já listadas como devedoras pela Receita entram na tabela de pendências, não aqui.
    const pendentes = anteriores.filter((a) => {
      const s = situacaoDas(a, devedoras);
      return !devedoras.has(a.competencia) && (s === 'aberto' || s === 'nao-confirmado');
    });
    return { serie, ultimos13, mediaFaturamento, ultimos12, anteriores, aliquota, aliquotaAnterior, pendentes };
  }, [apuracoes, atual, devedoras]);

  const acoesHistorico: AcoesHistorico = {
    editar: (l, d) => {
      if (!empresa) return;
      if (l.guia) {
        const comp = l.guia.composicao;
        setCarteira(
          atualizarGuia(carteira, empresa.cnpj, l.guia.id, {
            ...d,
            composicao: comp.length === 1 ? [{ ...comp[0], valor: d.valor }] : comp,
          }),
        );
      } else if (l.parcelamento) {
        const sistema = l.parcelamento.sistema;
        setCarteira(
          incluirGuias(carteira, [
            {
              id: `parc-${sistema}-${d.competencia}`,
              tipo: 'parcelamento',
              cnpj: empresa.cnpj,
              razaoSocial: empresa.razaoSocial,
              descricao: d.descricao,
              competencia: d.competencia,
              vencimento: d.vencimento,
              valor: d.valor,
              composicao: [{ codigo: `PARC-${sistema}`, denominacao: 'Parcela do parcelamento', valor: d.valor }],
              sistemaParcelamento: sistema,
              status: 'nao-informado',
            },
          ]),
        );
      }
    },
    status: (l, status) => {
      if (!empresa) return;
      if (l.apuracao) setCarteira(atualizarApuracao(carteira, empresa.cnpj, l.apuracao.competencia, { status }));
      else if (l.guia) setCarteira(atualizarGuia(carteira, empresa.cnpj, l.guia.id, { status }));
    },
    dataPagamento: (l, data) => {
      if (!empresa) return;
      const mudanca = data ? { dataPagamento: data, status: 'pago' as const } : { dataPagamento: undefined };
      if (l.apuracao) setCarteira(atualizarApuracao(carteira, empresa.cnpj, l.apuracao.competencia, mudanca));
      else if (l.guia) setCarteira(atualizarGuia(carteira, empresa.cnpj, l.guia.id, mudanca));
    },
    remover: (l) => {
      if (!empresa) return;
      const ocultar = (lista: CarteiraEmpresa[], sistema: string) =>
        atualizarEmpresa(lista, empresa.cnpj, { parcelamentosOcultos: [...new Set([...(empresa.parcelamentosOcultos ?? []), sistema])] });
      if (l.parcelamento) {
        setCarteira(ocultar(carteira, l.parcelamento.sistema));
        return;
      }
      if (l.guia) {
        const semGuia = removerGuia(carteira, empresa.cnpj, l.guia.id);
        // Excluir a parcela de um parcelamento exclui o parcelamento do relatório (não volta a linha informativa).
        setCarteira(l.guia.sistemaParcelamento ? ocultar(semGuia, l.guia.sistemaParcelamento) : semGuia);
        return;
      }
      if (!l.apuracao) return;
      const competencia = l.apuracao.competencia;
      const nova = removerApuracao(carteira, empresa.cnpj, competencia);
      setCarteira(nova);
      if (compSel === competencia) setCompSel(null);
      if (!nova.some((e) => e.cnpj === empresa.cnpj)) setCnpjSel(nova[0]?.cnpj ?? null);
    },
    removerSituacao: () => empresa && setCarteira(atualizarEmpresa(carteira, empresa.cnpj, { situacaoFiscal: undefined })),
  };

  // Resumo para o WhatsApp no modelo da Eleven: guias que vencem antes do DAS
  // vêm primeiro (vencimento mais próximo em cima), valores em negrito (*...*).
  function textoResumo(): string {
    if (!empresa) return '';
    const rodape = ['', 'O relatório completo segue em PDF.', 'Qualquer dúvida, estou à disposição.', '', '*Eleven Contabilidade & Consultoria*'];
    const linhaFiscal =
      pendenciasFiscais.length > 0
        ? `* Débitos em aberto na Receita Federal: *${formatarMoeda(totalFiscal)}* (${pendenciasFiscais.length} lançamento(s), com multa e juros)`
        : undefined;
    type ItemResumo = { nome: string; valor: number; vencimento: string };
    const linhaItem = (i: ItemResumo) => `* ${i.nome}: *${formatarMoeda(i.valor)} - vence em ${isoParaBr(i.vencimento)}*`;
    const deGuia = (g: GuiaMensal): ItemResumo => ({ nome: g.descricao, valor: g.valor, vencimento: g.vencimento });
    // Guias da competência e as que vencem no mês de pagamento (ex.: parcela de
    // parcelamento, que vence no último dia útil do mês seguinte à competência).
    const guiasAbertas = (competencia?: string) => {
      const mesPagamento = competencia ? competenciaSeguinte(competencia).split('/').reverse().join('-') : '';
      return guiasEmpresa
        // Vencidas ficam de fora aqui: entram na linha de "em atraso".
        .filter((g) => (competencia ? g.competencia === competencia || g.vencimento.startsWith(mesPagamento) : true) && g.status !== 'pago' && g.vencimento >= hojeIso())
        .sort((x, y) => x.vencimento.localeCompare(y.vencimento));
    };
    // Débitos "a vencer" da Situação Fiscal (ex.: INSS da DCTFWeb já declarado) sem guia
    // enviada para eles; o mesmo tributo com o mesmo vencimento vira uma linha só.
    const aVencerFiscal = (competencia?: string): ItemResumo[] => {
      const mesPagamento = competencia ? competenciaSeguinte(competencia).split('/').reverse().join('-') : '';
      const itens = todasPendencias.filter((p) => {
        if (pendenciaVencida(p) || !p.vencimento || ehMulta(p)) return false;
        if (/SIMPLES/i.test(p.receita) && apuracoes.some((a) => a.competencia === p.competencia)) return false;
        if (competencia && p.competencia !== competencia && !p.vencimento.startsWith(mesPagamento)) return false;
        const cod = codigoReceita(p);
        return !guiasEmpresa.some((g) => g.competencia === p.competencia && g.composicao.some((c) => c.codigo === cod));
      });
      const somados = new Map<string, ItemResumo>();
      for (const p of itens) {
        const nome = nomeTributo(p);
        const chave = `${nome}|${p.vencimento}`;
        const atualItem = somados.get(chave);
        somados.set(chave, { nome, vencimento: p.vencimento!, valor: (atualItem?.valor ?? 0) + totalPendencia(p) });
      }
      return [...somados.values()];
    };
    const itensDoMes = (competencia?: string): ItemResumo[] =>
      [...guiasAbertas(competencia).map(deGuia), ...aVencerFiscal(competencia)].sort((x, y) => x.vencimento.localeCompare(y.vencimento));

    // Guias e parcelas já vencidas sem pagamento, agrupadas pelo nome (ex.: 3 parcelas do parcelamento).
    const atrasadasPorNome = new Map<string, GuiaMensal[]>();
    for (const g of guiasEmpresa) {
      if (g.status === 'pago' || g.status === 'parcelado' || g.vencimento >= hojeIso()) continue;
      atrasadasPorNome.set(g.descricao, [...(atrasadasPorNome.get(g.descricao) ?? []), g]);
    }
    const linhasGuiasAtrasadas = [...atrasadasPorNome.entries()].map(([nome, gs]) => {
      const comps = gs.map((g) => g.competencia).sort((a, b) => chaveCompetencia(a).localeCompare(chaveCompetencia(b)));
      const total = gs.reduce((t, g) => t + g.valor, 0);
      const qtd = gs.length > 1 ? `${gs.length} ${/^parcela/i.test(nome) ? 'parcelas' : 'guias'} em atraso` : 'em atraso';
      return `* ${nome} - ${qtd} (${comps.join(', ')}): *${formatarMoeda(total)}*`;
    });

    // Parcelamento da Situação Fiscal ainda sem parcela lançada: avisa que está em andamento.
    const ocultos = empresa.parcelamentosOcultos ?? [];
    const linhasParcelamentoSemParcela = (situacaoFiscal?.parcelamentos ?? [])
      .filter((pc) => !ocultos.includes(pc.sistema) && !guiasEmpresa.some((g) => g.sistemaParcelamento === pc.sistema))
      .map((pc) => `* Parcelamento ${pc.sistema}: em andamento (parcela mensal)`);

    if (!atual || !indicadores) {
      return [
        `Segue o resumo fiscal da *${empresa.razaoSocial}*:`,
        '',
        ...itensDoMes().map(linhaItem),
        ...linhasParcelamentoSemParcela,
        ...linhasGuiasAtrasadas,
        linhaFiscal ?? '* Débitos em aberto na Receita Federal: nenhum',
        ...rodape,
      ].join('\n');
    }

    const { pendentes, aliquota } = indicadores;
    const totalPendente = pendentes.reduce((t, a) => t + a.valorDas, 0);
    const situacao =
      pendentes.length === 0
        ? pendenciasFiscais.length > 0 || linhasGuiasAtrasadas.length > 0
          ? 'ver débitos abaixo'
          : 'em dia'
        : `${pendentes.length} guia(s) sem pagamento confirmado, total de ${formatarMoeda(totalPendente)} (${pendentes.map((a) => a.competencia).join(', ')})`;
    const vencDas = dataParaIso(vencimentoDas(atual.competencia));
    const itens = itensDoMes(atual.competencia);
    return [
      `Segue o resumo fiscal da *${empresa.razaoSocial}* - competência ${atual.competencia}:`,
      '',
      ...itens.filter((i) => i.vencimento <= vencDas).map(linhaItem),
      `* Faturamento do mês: ${formatarMoeda(atual.receitaPA)}`,
      `* Imposto do Simples (DAS): *${formatarMoeda(atual.valorDas)} - vence em ${formatarData(vencimentoDas(atual.competencia))}*`,
      ...itens.filter((i) => i.vencimento > vencDas).map(linhaItem),
      ...linhasParcelamentoSemParcela,
      `* Percentual de imposto: ${formatarPercentual(aliquota)} do faturamento`,
      `* Impostos anteriores: ${situacao}`,
      ...linhasGuiasAtrasadas,
      ...(linhaFiscal ? [linhaFiscal] : []),
      ...rodape,
    ].join('\n');
  }

  // Link real (e não window.open), pois o visualizador de Artifacts bloqueia
  // window.open para boa parte dos usuários.
  function linkWhatsapp(): string {
    const digitos = (empresa?.telefoneWhatsapp ?? '').replace(/\D/g, '');
    const numero = digitos.length >= 10 && !digitos.startsWith('55') ? `55${digitos}` : digitos;
    return `https://wa.me/${numero}?text=${encodeURIComponent(textoResumo())}`;
  }

  async function copiarResumo() {
    try {
      await navigator.clipboard.writeText(textoResumo());
      setCopiado(true);
      setTimeout(() => setCopiado(false), 1500);
    } catch {
      setAvisos(['Não foi possível copiar automaticamente. Use o botão do WhatsApp.']);
    }
  }

  const painel = (
    <div className="no-print space-y-4 rounded-2xl border border-stone-200 bg-white p-5 shadow-sm">
      <div>
        <h2 className="text-base font-semibold text-stone-900">Relatório mensal do cliente</h2>
        <p className="text-sm text-stone-500">
          Envie um ou mais PDFs da declaração ou do extrato do PGDAS-D (um por competência). Pelo extrato, a data e o valor
          pagos do DAS são preenchidos automaticamente. Também aceita o Relatório de Situação Fiscal do e-CAC (pendências na Receita e
          na Dívida Ativa), o DARF da DCTFWeb (INSS/IRRF) e a guia do FGTS Digital. Quanto mais meses enviar, mais completo fica o
          histórico de impostos. Os dados ficam salvos neste navegador, separados por CNPJ.
        </p>
      </div>

      <div
        className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-6 py-6 text-center transition ${
          arrastando ? 'border-brand-500 bg-brand-50' : 'border-stone-300 bg-stone-50'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setArrastando(true);
        }}
        onDragLeave={() => setArrastando(false)}
        onDrop={(e) => {
          e.preventDefault();
          setArrastando(false);
          processarArquivos(e.dataTransfer.files);
        }}
      >
        {carregando ? <Loader2 className="h-7 w-7 animate-spin text-brand-600" /> : <FileUp className="h-7 w-7 text-stone-400" />}
        <p className="text-sm font-medium text-stone-700">Arraste aqui PGDAS-D, Situação Fiscal, DARF do INSS, guia do FGTS ou um backup (.json)</p>
        <p className="text-xs text-stone-500">
          Também aceita print de tela (PNG/JPG): arraste a imagem ou cole com Ctrl+V. {lendoImagem && <strong className="text-brand-700">Lendo a imagem com o Claude…</strong>}
        </p>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
        >
          Selecionar arquivos
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,image/png,image/jpeg,image/webp,application/json,.json"
          multiple
          className="hidden"
          onChange={(e) => processarArquivos(e.target.files)}
        />
      </div>

      {avisos.length > 0 && (
        <div className="space-y-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-800">
          {avisos.map((a) => (
            <p key={a} className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {a}
            </p>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-stone-50 px-3 py-2 text-xs">
        <span
          className={
            estadoNuvem.estado === 'sincronizado' || estadoNuvem.estado === 'salvando'
              ? 'text-emerald-700'
              : estadoNuvem.estado === 'erro'
                ? 'text-rose-700'
                : 'text-stone-600'
          }
        >
          {estadoNuvem.estado === 'sincronizado' && 'Dados salvos na sua conta Claude: aparecem em qualquer computador e não somem se o navegador for limpo.'}
          {estadoNuvem.estado === 'salvando' && 'Salvando na sua conta Claude…'}
          {estadoNuvem.estado === 'conectando' && 'Conectando à sua conta Claude…'}
          {estadoNuvem.estado === 'indisponivel' && 'Dados salvos só neste navegador. Baixe um backup de vez em quando.'}
          {estadoNuvem.estado === 'erro' && (estadoNuvem.detalhe ?? 'Falha ao salvar na sua conta.')}
        </span>
        {carteira.length > 0 && (
          <button onClick={baixarBackup} className="rounded border border-stone-300 bg-white px-2 py-1 text-stone-700 hover:bg-stone-100">
            Baixar backup (.json)
          </button>
        )}
      </div>

      <FormGuiaManual
        key={empresa?.cnpj ?? 'nova'}
        cnpjPadrao={empresa?.cnpj ?? ''}
        razaoPadrao={empresa?.razaoSocial ?? ''}
        onIncluir={(g) => {
          const nova = incluirGuias(carteira, [g]);
          setCarteira(nova);
          setCnpjSel(nova.find((e) => raizCnpj(e.cnpj) === raizCnpj(g.cnpj))?.cnpj ?? null);
        }}
      />

      {empresa && (
        <>
          <p
            className={`rounded-lg px-3 py-2 text-xs ${
              situacaoFiscal ? (pendenciasFiscais.length > 0 ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800') : 'bg-stone-100 text-stone-600'
            }`}
          >
            {situacaoFiscal
              ? `Situação fiscal (e-CAC) de ${isoParaBr(situacaoFiscal.dataReferencia)}: ${
                  pendenciasFiscais.length > 0 ? `${pendenciasFiscais.length} débito(s) lido(s), total ${formatarMoeda(totalFiscal)}.` : 'nenhum débito em aberto.'
                }`
              : 'Débitos em aberto: suba também o PDF do Relatório de Situação Fiscal do e-CAC desta empresa. O PGDAS não informa débitos.'}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-stone-700">Empresa</span>
              <select
                className="rounded-lg border border-stone-300 bg-white px-3 py-2"
                value={empresa.cnpj}
                onChange={(e) => {
                  setCnpjSel(e.target.value);
                  setCompSel(null);
                }}
              >
                {carteira.map((e) => (
                  <option key={e.cnpj} value={e.cnpj}>
                    {e.razaoSocial || e.cnpj}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-stone-700">Competência do relatório</span>
              <select
                className="rounded-lg border border-stone-300 bg-white px-3 py-2"
                value={atual?.competencia ?? ''}
                onChange={(e) => setCompSel(e.target.value)}
                disabled={!atual}
              >
                {!atual && <option value="">Sem PGDAS enviado</option>}
                {[...apuracoes].reverse().map((a) => (
                  <option key={a.competencia} value={a.competencia}>
                    {a.competencia}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-stone-700">Contador(a) responsável</span>
              <input
                type="text"
                className="rounded-lg border border-stone-300 bg-white px-3 py-2"
                placeholder={responsavelPadrao()}
                value={empresa.responsavel ?? nomeResponsavel}
                onChange={(e) => {
                  lembrarResponsavel(e.target.value);
                  setCarteira(atualizarEmpresa(carteira, empresa.cnpj, { responsavel: e.target.value }));
                }}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-stone-700">WhatsApp do cliente</span>
              <input
                type="tel"
                className="rounded-lg border border-stone-300 bg-white px-3 py-2"
                placeholder="(85) 99999-9999"
                value={empresa.telefoneWhatsapp ?? ''}
                onChange={(e) => setCarteira(atualizarEmpresa(carteira, empresa.cnpj, { telefoneWhatsapp: e.target.value }))}
              />
            </label>
          </div>

          {atual && atual.anexos.length === 0 && (
            <label className="flex flex-wrap items-center gap-2 rounded-lg bg-gold-50 px-3 py-2 text-sm text-brand-800">
              O anexo não foi identificado no PGDAS. Informe o anexo desta empresa:
              <select
                className="rounded border border-stone-300 bg-white px-2 py-1 text-sm"
                value=""
                onChange={(e) => {
                  const anexo = e.target.value as AnexoSimples;
                  if (!anexo) return;
                  setCarteira(
                    atualizarEmpresa(carteira, empresa.cnpj, {
                      apuracoes: empresa.apuracoes.map((a) => (a.anexos.length === 0 ? { ...a, anexos: [anexo] } : a)),
                    }),
                  );
                }}
              >
                <option value="">Selecione</option>
                {(['I', 'II', 'III', 'IV', 'V'] as AnexoSimples[]).map((x) => (
                  <option key={x} value={x}>
                    Anexo {x}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => imprimirAreaImpressao(`Relatório ${atual?.competencia ?? 'situação fiscal'} - ${empresa.razaoSocial}`, { umaPagina: true })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-800"
            >
              <Printer className="h-4 w-4" />
              Imprimir / salvar PDF
            </button>
            <a
              href={linkWhatsapp()}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-700"
            >
              <MessageCircle className="h-4 w-4" />
              Enviar resumo no WhatsApp
            </a>
            <button
              onClick={copiarResumo}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 shadow-sm transition hover:bg-stone-50"
            >
              {copiado ? <CircleCheck className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copiado ? 'Copiado' : 'Copiar resumo'}
            </button>
          </div>
          <p className="text-xs text-stone-400">
            O WhatsApp recebe o resumo em texto. Para mandar o relatório completo, salve em PDF pelo botão de impressão e anexe na conversa.
          </p>
        </>
      )}
    </div>
  );

  if (!empresa || ((!atual || !indicadores) && !situacaoFiscal && guiasEmpresa.length === 0)) {
    return <div className="space-y-6">{painel}</div>;
  }

  if (!atual || !indicadores) {
    // Empresa sem PGDAS enviado: só guias e/ou Situação Fiscal.
    const linhas = montarLinhas([], guiasEmpresa, todasPendencias, situacaoFiscal?.parcelamentos, empresa.parcelamentosOcultos);
    const competenciaRef =
      linhas
        .map((l) => l.competencia)
        .filter((c) => /^\d{2}\/\d{4}$/.test(c))
        .sort((x, y) => chaveCompetencia(y).localeCompare(chaveCompetencia(x)))[0] ?? '';
    const atrasadas = linhas.filter(emAtraso);
    return (
      <div className="space-y-6">
        {painel}
        <article className="space-y-4 impresso:space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50 p-4 sm:p-6 impresso:border-0 impresso:bg-white impresso:p-0">
          <CabecalhoDocumento
            titulo={competenciaRef ? nomeMes(competenciaRef, false) : 'Situação fiscal'}
            empresa={empresa.razaoSocial}
            linha={
              <>
                <span>CNPJ {empresa.cnpj}</span>
                {situacaoFiscal && <span>Situação fiscal em {isoParaBr(situacaoFiscal.dataReferencia)}</span>}
                <span>Emitido em {new Date().toLocaleDateString('pt-BR')}</span>
              </>
            }
          />
          <BannerSituacao
            ok={atrasadas.length === 0}
            titulo={atrasadas.length === 0 ? 'Nenhum débito em atraso' : `${atrasadas.length} débito(s) em atraso: ${formatarMoeda(atrasadas.reduce((t, l) => t + l.total, 0))}`}
            texto={atrasadas.length === 0 ? 'As guias abaixo estão em dia ou a vencer.' : 'Detalhamento no histórico abaixo. Regularize o quanto antes para evitar o aumento de multa e juros.'}
          />
          <SecaoHistorico linhas={linhas} competenciaDestaque={competenciaRef} situacaoFiscal={situacaoFiscal} acoes={acoesHistorico} />
          <RodapeDocumento responsavel={nomeResponsavel} fonte={situacaoFiscal ? 'Relatório de Situação Fiscal (e-CAC) e guias do mês' : 'guias do mês (DCTFWeb / FGTS Digital)'} />
        </article>
      </div>
    );
  }

  const { ultimos13, mediaFaturamento, ultimos12, anteriores, aliquota, aliquotaAnterior, pendentes } = indicadores;
  const vencimento = vencimentoDas(atual.competencia);
  const dadosTributos = TRIBUTOS_DAS.filter((t) => (atual.tributos[t] ?? 0) > 0).map((t) => ({ nome: t, valor: atual.tributos[t] ?? 0 }));
  const dadosFaturamento = ultimos13.map((r) => ({ mes: nomeMes(r.competencia), valor: r.valor, atual: r.competencia === atual.competencia }));
  const dados12m = ultimos12.map((r) => ({ mes: nomeMes(r.competencia), valor: r.valor }));
  const total12m = ultimos12.reduce((s, r) => s + r.valor, 0);
  const media12m = ultimos12.length > 0 ? total12m / ultimos12.length : 0;
  const primeiro12m = ultimos12[0];
  const variacao12m = primeiro12m && primeiro12m.valor > 0 ? (atual.receitaPA / primeiro12m.valor - 1) * 100 : undefined;
  const dadosImposto = anteriores.slice(-12).map((a) => ({
    mes: nomeMes(a.competencia),
    das: a.valorDas,
    aliquota: a.receitaPA > 0 ? Number(((a.valorDas / a.receitaPA) * 100).toFixed(2)) : 0,
  }));
  const totalPendente = pendentes.reduce((s, a) => s + a.valorDas, 0);
  const historico = [...anteriores].reverse().slice(0, 12);

  // Guias até a competência do relatório e também as que vencem até o fim do mês
  // de pagamento (ex.: parcela de parcelamento da competência seguinte, vencendo
  // no último dia útil do mês em que o cliente paga o DAS).
  const fimMesPagamento = `${competenciaSeguinte(atual.competencia).split('/').reverse().join('-')}-31`;
  const guiasDoRelatorio = guiasEmpresa.filter(
    (g) => chaveCompetencia(g.competencia) <= chaveCompetencia(atual.competencia) || g.vencimento <= fimMesPagamento,
  );
  const linhasHistorico = montarLinhas(historico, guiasDoRelatorio, todasPendencias, situacaoFiscal?.parcelamentos, empresa.parcelamentosOcultos);
  const atrasadasHistorico = linhasHistorico.filter(emAtraso);

  const alertas: string[] = [];
  if ((atual.rba ?? 0) > SUBLIMITE_ICMS_ISS * 0.8) {
    alertas.push(`O faturamento acumulado no ano (${formatarMoeda(atual.rba ?? 0)}) se aproxima do sublimite de ${formatarMoeda(SUBLIMITE_ICMS_ISS)} para ICMS/ISS no DAS.`);
  }
  if (aliquotaAnterior !== undefined && aliquota - aliquotaAnterior >= 0.1) {
    alertas.push(`O percentual de imposto sobre o faturamento subiu de ${formatarPercentual(aliquotaAnterior)} para ${formatarPercentual(aliquota)} em relação ao mês anterior.`);
  }
  if (pendentes.length > 0) {
    alertas.push(
      `Há ${pendentes.length} guia(s) vencida(s) sem pagamento confirmado (${formatarMoeda(totalPendente)}). DAS pago em atraso tem multa de 0,33% ao dia (limitada a 20%) mais juros Selic, e débitos em aberto podem levar à exclusão do Simples Nacional.`,
    );
  }

  const dataHoje = new Date().toLocaleDateString('pt-BR');

  return (
    <div className="space-y-6">
      {painel}

      <article className="space-y-4 impresso:space-y-2.5 rounded-2xl border border-stone-200 bg-stone-50 p-4 sm:p-6 impresso:border-0 impresso:bg-white impresso:p-0">
        <CabecalhoDocumento
          titulo={nomeMes(atual.competencia, false)}
          empresa={empresa.razaoSocial}
          linha={
            <>
              <span>CNPJ {atual.cnpj}</span>
              {atual.municipio && (
                <span>
                  {atual.municipio}/{atual.uf}
                </span>
              )}
              <span>Anexo {atual.anexos.join(', ') || '—'}</span>
              <span>Emitido em {dataHoje}</span>
            </>
          }
        />

        {/* Indicadores */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Kpi rotulo="Faturamento do mês" valor={formatarMoeda(atual.receitaPA)} detalhe={`Competência ${atual.competencia}`} />
          <Kpi rotulo="Imposto (DAS)" valor={formatarMoeda(atual.valorDas)} detalhe={`Vence em ${formatarData(vencimento)}`} destaque />
          <Kpi
            rotulo="Imposto sobre o faturamento"
            valor={formatarPercentual(aliquota)}
            detalhe={aliquotaAnterior !== undefined ? `Mês anterior: ${formatarPercentual(aliquotaAnterior)}` : 'Percentual do faturamento'}
          />
          <Kpi
            rotulo="RBT12"
            valor={formatarMoeda(atual.rbt12)}
            detalhe={`Faturamento dos 12 meses antes de ${nomeMes(atual.competencia)} (base do cálculo do DAS)`}
          />
        </div>

        {/* Situação dos impostos */}
        <BannerSituacao
          ok={atrasadasHistorico.length === 0}
          titulo={
            atrasadasHistorico.length === 0
              ? 'Impostos anteriores em dia'
              : `${atrasadasHistorico.length} guia(s) em atraso: ${formatarMoeda(atrasadasHistorico.reduce((t, l) => t + l.total, 0))}`
          }
          texto={
            atrasadasHistorico.length === 0
              ? `Todas as guias vencidas constam como pagas ou parceladas. O DAS de ${atual.competencia} vence em ${formatarData(vencimento)}.`
              : `${atrasadasHistorico.map((l) => `${l.tributo} ${l.competencia}`).join(', ')}. Detalhes no histórico abaixo; regularize o quanto antes para evitar o aumento de multa e juros.`
          }
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Secao titulo="Faturamento mensal">
            <GraficoDuplo
              classeTela="h-56"
              largura={440}
              altura={230}
              render={(dim) => (
                <BarChart {...dim} data={dadosFaturamento} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRADE} vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: dim.width ? 12 : 10, fill: TEXTO_EIXO }} tickLine={false} axisLine={false} interval={0} angle={-35} textAnchor="end" height={40} />
                  <YAxis tickFormatter={eixoMoeda} tick={{ fontSize: dim.width ? 12 : 10, fill: TEXTO_EIXO }} tickLine={false} axisLine={false} width={dim.width ? 58 : 48} />
                  <Tooltip formatter={(v) => formatarMoeda(Number(v ?? 0))} cursor={{ fill: '#f5f5f4' }} />
                  {mediaFaturamento > 0 && <ReferenceLine y={mediaFaturamento} stroke={GOLD} strokeDasharray="4 4" />}
                  <Bar dataKey="valor" name="Faturamento" radius={[4, 4, 0, 0]} isAnimationActive={false}>
                    {dadosFaturamento.map((d) => (
                      <Cell key={d.mes} fill={d.atual ? GOLD : BRAND} />
                    ))}
                  </Bar>
                </BarChart>
              )}
            />
            <p className="mt-1 text-xs text-stone-500">
              Em dourado, o mês do relatório.{mediaFaturamento > 0 && ` Linha tracejada: média dos meses anteriores (${formatarMoeda(mediaFaturamento)}).`}
            </p>
          </Secao>

          <Secao titulo="Evolução do faturamento nos últimos 12 meses">
            {dados12m.length > 1 ? (
              <>
                <GraficoDuplo
                  classeTela="h-56"
                  largura={440}
                  altura={230}
                  render={(dim) => (
                    <LineChart {...dim} data={dados12m} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid stroke={GRADE} vertical={false} />
                      <XAxis dataKey="mes" tick={{ fontSize: dim.width ? 12 : 10, fill: TEXTO_EIXO }} tickLine={false} axisLine={false} interval={0} angle={-35} textAnchor="end" height={40} />
                      <YAxis
                        tickFormatter={eixoMoeda}
                        tick={{ fontSize: dim.width ? 12 : 10, fill: TEXTO_EIXO }}
                        tickLine={false}
                        axisLine={false}
                        width={dim.width ? 58 : 48}
                        domain={[(min: number) => Math.floor(min * 0.9), (max: number) => Math.ceil(max * 1.05)]}
                      />
                      <Tooltip formatter={(v) => formatarMoeda(Number(v ?? 0))} />
                      <ReferenceLine y={media12m} stroke={GOLD} strokeDasharray="4 4" />
                      <Line
                        type="monotone"
                        dataKey="valor"
                        name="Faturamento"
                        stroke={BRAND}
                        strokeWidth={2.5}
                        dot={{ r: 3, fill: BRAND }}
                        activeDot={{ r: 5, fill: GOLD }}
                        isAnimationActive={false}
                      />
                    </LineChart>
                  )}
                />
                <p className="mt-1 text-xs text-stone-500">
                  Total de {primeiro12m ? `${nomeMes(primeiro12m.competencia)} a ${nomeMes(atual.competencia)}` : '12 meses'}, já com o mês do relatório:{' '}
                  <strong className="text-stone-700">{formatarMoeda(total12m)}</strong>. Linha tracejada: média mensal (
                  {formatarMoeda(media12m)}).
                  {variacao12m !== undefined &&
                    ` Variação de ${nomeMes(primeiro12m.competencia)} para ${nomeMes(atual.competencia)}: ${variacao12m >= 0 ? '+' : ''}${formatarPercentual(variacao12m, 1)}.`}
                </p>
              </>
            ) : (
              <p className="text-sm text-stone-500">Histórico de receitas insuficiente para mostrar a evolução.</p>
            )}
          </Secao>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Secao titulo="Para onde vai o imposto do mês">
            <div className="flex items-center gap-3">
              <div className="h-40 w-40 shrink-0 impresso:h-28 impresso:w-28">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={dadosTributos} dataKey="valor" nameKey="nome" innerRadius="55%" outerRadius="95%" paddingAngle={1} isAnimationActive={false}>
                      {dadosTributos.map((d, i) => (
                        <Cell key={d.nome} fill={CORES_TRIBUTOS[i % CORES_TRIBUTOS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(v) => formatarMoeda(Number(v ?? 0))} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <table className="w-full whitespace-nowrap text-xs">
                <tbody>
                  {dadosTributos.map((d, i) => (
                    <tr key={d.nome} className="border-b border-stone-100 last:border-0">
                      <td className="py-1">
                        <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ backgroundColor: CORES_TRIBUTOS[i % CORES_TRIBUTOS.length] }} />
                        {d.nome}
                      </td>
                      <td className="py-1 text-right tabular-nums">{formatarMoeda(d.valor)}</td>
                      <td className="py-1 text-right tabular-nums text-stone-500">{formatarPercentual((d.valor / atual.valorDas) * 100, 1)}</td>
                    </tr>
                  ))}
                  <tr className="font-semibold">
                    <td className="pt-1.5">Total DAS</td>
                    <td className="pt-1.5 text-right tabular-nums">{formatarMoeda(atual.valorDas)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </Secao>

          <Secao titulo="Imposto pago por mês">
            <GraficoDuplo
              classeTela="h-48"
              largura={440}
              altura={200}
              render={(dim) => (
                <BarChart {...dim} data={dadosImposto} margin={{ top: 8, right: 0, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRADE} vertical={false} />
                  <XAxis dataKey="mes" tick={{ fontSize: dim.width ? 12 : 10, fill: TEXTO_EIXO }} tickLine={false} axisLine={false} />
                  <YAxis hide domain={[0, (max: number) => max * 1.05]} />
                  <Tooltip formatter={(v) => formatarMoeda(Number(v ?? 0))} cursor={{ fill: '#f5f5f4' }} />
                  <Bar dataKey="das" name="Imposto pago" fill={BRAND} radius={[4, 4, 0, 0]} maxBarSize={90} isAnimationActive={false}>
                    <LabelList
                      dataKey="das"
                      content={(props) => {
                        const { x, y, width, height, index } = props as { x: number; y: number; width: number; height: number; index: number };
                        const item = dadosImposto[index];
                        if (!item || height < 30) return null;
                        const cx = x + width / 2;
                        const cy = y + height / 2;
                        const compacto = width < 70;
                        return (
                          <g>
                            <text x={cx} y={cy - 5} textAnchor="middle" fill="#ffffff" fontSize={compacto ? 10 : 13} fontWeight={700}>
                              {formatarMoeda(item.das)}
                            </text>
                            <text x={cx} y={cy + 14} textAnchor="middle" fill="#f6dfa1" fontSize={compacto ? 10 : 12}>
                              {formatarPercentual(item.aliquota)}
                            </text>
                          </g>
                        );
                      }}
                    />
                  </Bar>
                </BarChart>
              )}
            />
          </Secao>
        </div>

        <SecaoHistorico
          linhas={linhasHistorico}
          competenciaDestaque={atual.competencia}
          situacaoFiscal={situacaoFiscal}
          acoes={acoesHistorico}
        />

        {alertas.length > 0 && (
          <Secao titulo="Pontos de atenção">
            <ul className="space-y-2">
              {alertas.map((a) => (
                <li key={a} className="flex gap-2 text-sm text-stone-700">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-600" />
                  {a}
                </li>
              ))}
            </ul>
          </Secao>
        )}

        <Secao titulo="Observações da contabilidade" className={empresa.observacoes?.trim() ? '' : 'impresso:hidden'}>
          <textarea
            className="no-print min-h-20 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-brand-500"
            placeholder="Escreva aqui uma orientação para o cliente (aparece no relatório impresso)."
            value={empresa.observacoes ?? ''}
            onChange={(e) => setCarteira(atualizarEmpresa(carteira, empresa.cnpj, { observacoes: e.target.value }))}
          />
          <p className="hidden whitespace-pre-line text-sm text-stone-700 impresso:block">
            {empresa.observacoes?.trim() || 'Sem observações adicionais para esta competência.'}
          </p>
        </Secao>

        <RodapeDocumento
          responsavel={nomeResponsavel}
          fonte={`declaração do PGDAS-D${atual.numeroDeclaracao ? ` nº ${atual.numeroDeclaracao}` : ''}${atual.dataTransmissao ? `, transmitida em ${atual.dataTransmissao}` : ''}${situacaoFiscal ? ' e Relatório de Situação Fiscal (e-CAC)' : ''}`}
        />
      </article>
    </div>
  );
}
