import { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Trophy, TrendingDown, Info, Printer } from 'lucide-react';
import type { DadosEmpresa, ResultadoRegime } from '../lib/types';
import { calcularTodosRegimes } from '../lib/calculators';
import { cronogramaTransicao, CORES_REGIME as CORES } from '../lib/reform';
import { formatarMoeda, formatarPercentual } from '../lib/format';
import { EleveIcon } from './EleveLogo';

interface Props {
  dados: DadosEmpresa;
}

export function Dashboard({ dados }: Props) {
  const resultados = useMemo(() => calcularTodosRegimes(dados), [dados]);
  const [selecionado, setSelecionado] = useState<ResultadoRegime['regime'] | null>(null);
  const [ocultarLogo, setOcultarLogo] = useState(false);
  const [ocultarRodape, setOcultarRodape] = useState(false);

  const melhor = resultados[0];
  const pior = resultados[resultados.length - 1];
  const economiaAnual = pior.totalAnual - melhor.totalAnual;
  const transicao = cronogramaTransicao(dados.anoSimulacao);

  const dadosGrafico = resultados.map((r) => ({
    nome: r.nomeExibicao,
    regime: r.regime,
    total: Number(r.totalMensal.toFixed(2)),
  }));

  const detalhado = resultados.find((r) => r.regime === selecionado) ?? melhor;
  const dataHoje = new Date().toLocaleDateString('pt-BR');

  function imprimir() {
    const printArea = document.querySelector('.print-area');
    if (!printArea) return;

    // Gera a página via Blob (em vez de navegar para a URL do claude.ai), pois
    // dentro do visualizador de Artifacts o navegador costuma bloquear a
    // reabertura da própria origem claude.ai numa nova aba.
    const clone = printArea.cloneNode(true) as HTMLElement;
    // Remove os elementos de tela (botão "Imprimir" etc.) do clone: na nova
    // aba eles seriam apenas HTML estático, sem o React por trás, então
    // cliques neles não fariam nada.
    clone.querySelectorAll('.no-print').forEach((el) => el.remove());

    // O gráfico (Recharts) é um SVG com largura/altura fixas em pixels,
    // medidas a partir do tamanho da tela no momento do clique — ao congelar
    // esse HTML como clone estático (sem React/JS rodando na nova aba), uma
    // página impressa mais estreita do que a tela original cortaria o
    // gráfico (barras/rótulos fora da borda). Não dá para resolver isso só
    // com CSS (width: 100%): o Recharts usa um contêiner interno de 0x0 com
    // overflow:visible para medir/posicionar o SVG via ResizeObserver, então
    // qualquer % de altura/largura através dele colapsa para zero sem o JS
    // do Recharts rodando. Em vez disso, reduz o próprio SVG (via atributos
    // width/height, preservando o viewBox e a proporção original) para uma
    // largura seguro para a página A4 impressa (210mm - 2×6mm de margem do
    // @page, com folga para o padding do card).
    const LARGURA_SEGURA_GRAFICO_IMPRESSAO = 680;
    clone.querySelectorAll<SVGSVGElement>('svg.recharts-surface').forEach((svg) => {
      const viewBox = svg.viewBox.baseVal;
      if (!viewBox || viewBox.width <= LARGURA_SEGURA_GRAFICO_IMPRESSAO) return;
      const escala = LARGURA_SEGURA_GRAFICO_IMPRESSAO / viewBox.width;
      const novaAltura = viewBox.height * escala;
      svg.setAttribute('width', String(LARGURA_SEGURA_GRAFICO_IMPRESSAO));
      svg.setAttribute('height', String(novaAltura));
      svg.style.width = `${LARGURA_SEGURA_GRAFICO_IMPRESSAO}px`;
      svg.style.height = `${novaAltura}px`;
    });

    // O href de um <link> precisa ser reescrito para a URL absoluta: copiar o
    // outerHTML original manteria o caminho relativo (ex.: "/assets/x.css"),
    // que não resolve dentro do documento blob: desta nova aba — o resultado
    // seria uma página sem nenhum estilo aplicado (logo e layout gigantes).
    const estilos = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'))
      .map((el) => (el instanceof HTMLLinkElement ? `<link rel="stylesheet" href="${el.href}">` : el.outerHTML))
      .join('\n');
    const titulo = `Simulador da Reforma Tributária - ${dados.nomeCliente || 'Cliente'}`.replace(/[<>&]/g, '');
    // O disparo do print() fica dentro da própria página gerada (em vez de a
    // aba original chamar novaAba.print()), porque chamar print() de fora da
    // janela costuma ser bloqueado ou simplesmente não disparar de forma
    // confiável entre abas.
    const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${titulo}</title>${estilos}</head><body>${clone.outerHTML}<script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 250); });</script></body></html>`;

    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank');
  }

  if (dados.faturamentoMensal <= 0) {
    return (
      <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center text-stone-500">
        Informe o faturamento mensal do cliente na aba "Dados da empresa" para ver a comparação de regimes.
      </div>
    );
  }

  return (
    <div className="space-y-6 print:space-y-2">
      {!ocultarLogo && (
        <div className="hidden items-center gap-3 border-b border-stone-200 pb-4 print:flex print:pb-2">
          <EleveIcon variant="brand" className="h-10 w-10 shrink-0 print:h-7 print:w-7" />
          <div>
            <p className="text-base font-semibold text-stone-900 print:text-sm">
              eleven<span className="text-brand-600">.</span> Contabilidade &amp; Consultoria
            </p>
            <p className="text-xs text-stone-500">
              Simulador da Reforma Tributária · {dados.nomeCliente || 'Cliente sem nome'} · {dataHoje}
            </p>
          </div>
        </div>
      )}

      <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-base font-semibold text-stone-900">Dashboard</h2>
        <div className="flex flex-col items-end gap-2">
          <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 text-xs text-stone-500">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={ocultarLogo}
                onChange={(e) => setOcultarLogo(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
              />
              Ocultar logo da Eleven
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={ocultarRodape}
                onChange={(e) => setOcultarRodape(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
              />
              Ocultar contato no rodapé
            </label>
          </div>
          <button
            onClick={imprimir}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 shadow-sm transition hover:bg-stone-50"
          >
            <Printer className="h-4 w-4" />
            Imprimir
          </button>
          <p className="max-w-xs text-right text-[11px] text-stone-400">
            Abre uma nova aba já pronta para impressão/PDF.
          </p>
        </div>
      </div>

      <div className="print-avoid-break rounded-2xl border border-gold-300 bg-gradient-to-br from-gold-50 to-white p-6 shadow-sm print:p-3">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between print:flex-row print:items-center print:gap-2">
          <div className="flex items-start gap-3 print:gap-2">
            <div className="rounded-full bg-brand-600 p-2 text-white print:hidden">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm text-stone-500 print:text-xs">Melhor opção para {dados.nomeCliente || 'este cliente'} em {dados.anoSimulacao}</p>
              <p className="text-xl font-semibold text-stone-900 print:text-base">{melhor.nomeExibicao}</p>
              <p className="text-sm text-stone-600 print:text-xs">
                {formatarMoeda(melhor.totalMensal)}/mês · alíquota efetiva de {formatarPercentual(melhor.aliquotaEfetivaTotal)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-xl bg-white px-4 py-3 shadow-sm print:px-2 print:py-1">
            <TrendingDown className="h-5 w-5 text-emerald-600 print:hidden" />
            <div>
              <p className="text-xs text-stone-500">Economia frente à pior opção ({pior.nomeExibicao})</p>
              <p className="text-base font-semibold text-emerald-700 print:text-sm">{formatarMoeda(economiaAnual)}/ano</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 print:grid-cols-4 print:gap-2">
        {resultados.map((r, idx) => (
          <button
            key={r.regime}
            onClick={() => setSelecionado(r.regime)}
            className={`rounded-2xl border p-5 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md print:rounded-lg print:p-2 ${
              detalhado.regime === r.regime ? 'border-brand-400 ring-2 ring-brand-500/20' : 'border-stone-200 bg-white'
            }`}
          >
            <div className="mb-2 flex items-center justify-between print:mb-1">
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CORES[r.regime] }} />
              {idx === 0 && (
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Recomendado
                </span>
              )}
            </div>
            <p className="text-sm text-stone-500 print:text-xs">{r.nomeExibicao}</p>
            <p className="mt-1 text-lg font-semibold text-stone-900 print:mt-0 print:text-sm">{formatarMoeda(r.totalMensal)}</p>
            <p className="text-xs text-stone-400 print:text-[10px]">{formatarMoeda(r.totalAnual)}/ano · {formatarPercentual(r.aliquotaEfetivaTotal)}</p>
          </button>
        ))}
      </div>

      <div className="print-avoid-break rounded-2xl border border-stone-200 bg-white p-6 shadow-sm print:p-3">
        <h3 className="mb-4 text-base font-semibold text-stone-900 print:mb-2 print:text-sm">Carga tributária mensal por regime</h3>
        {/* Altura fixa sem variante print: a impressão clona o SVG já renderizado
            (sem React), então o tamanho do gráfico fica "congelado" no tamanho
            de tela no momento do clone — encolher só o container por CSS
            cortaria rótulos/barras em vez de redesenhar o gráfico menor. */}
        <div className="h-72 w-full overflow-hidden">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={dadosGrafico} margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="nome" tick={{ fontSize: 12, fill: '#475569' }} interval={0} angle={-10} textAnchor="end" height={60} />
              <YAxis tickFormatter={(v) => formatarMoeda(v)} tick={{ fontSize: 11, fill: '#64748b' }} width={90} />
              <Tooltip formatter={(v) => formatarMoeda(Number(v ?? 0))} cursor={{ fill: '#f1f5f9' }} />
              <Bar dataKey="total" radius={[8, 8, 0, 0]}>
                {dadosGrafico.map((d) => (
                  <Cell key={d.regime} fill={CORES[d.regime]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {!ocultarRodape && (
        <div className="print-avoid-break hidden overflow-hidden rounded-lg border border-stone-200 print:block">
          <p className="border-b border-stone-200 bg-white py-2 text-center text-sm font-bold uppercase tracking-wide text-brand-800 print:py-1 print:text-xs">
            Regras do Simples Nacional — Opção e Exclusão
          </p>
          <div className="grid grid-cols-4 text-center text-white">
            <div className="bg-brand-700 px-2 py-3 print:py-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide">Janela de Opção</p>
              <p className="mt-1 text-sm font-bold print:mt-0 print:text-xs">01 a 30/09/2026</p>
            </div>
            <div className="bg-brand-700 px-2 py-3 print:py-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide">Início dos Efeitos</p>
              <p className="mt-1 text-sm font-bold print:mt-0 print:text-xs">1º de Janeiro/2027</p>
            </div>
            <div className="bg-brand-700 px-2 py-3 print:py-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide">Cancelamento/Desistência</p>
              <p className="mt-1 text-sm font-bold print:mt-0 print:text-xs">até 30/11/2026</p>
            </div>
            <div className="bg-gold-400 px-2 py-3 text-brand-900 print:py-1">
              <p className="text-[10px] font-semibold uppercase tracking-wide">Renovação</p>
              <p className="mt-1 text-sm font-bold print:mt-0 print:text-xs">Semestral</p>
            </div>
          </div>
          <p className="bg-white py-2 text-center text-[11px] italic text-stone-500 print:py-0.5">
            Contador(a) responsável: Kauane Gomes · Data da análise: {dataHoje}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 bg-brand-800 px-4 py-2 text-[11px] text-white print:py-1">
            <span>Tel: (85) 99427-6469</span>
            <span>Email: contabilidade@somoseleven.com</span>
            <span>@eleven.contabilidade</span>
          </div>
        </div>
      )}

      <div className="print-avoid-break rounded-2xl border border-stone-200 bg-white p-6 shadow-sm print:p-3">
        <div className="mb-4 flex flex-wrap items-center gap-2 print:mb-2 print:gap-1">
          {resultados.map((r) => (
            <button
              key={r.regime}
              onClick={() => setSelecionado(r.regime)}
              className={`rounded-full px-3 py-1.5 text-sm font-medium transition print:px-2 print:py-0.5 print:text-xs ${
                detalhado.regime === r.regime ? 'text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
              }`}
              style={detalhado.regime === r.regime ? { backgroundColor: CORES[r.regime] } : undefined}
            >
              {r.nomeExibicao}
            </button>
          ))}
        </div>

        <div className="mb-4 flex items-start gap-2 rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500 print:mb-2 print:py-1">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 print:hidden" />
          <span>{transicao.descricao}</span>
        </div>

        <table className="w-full text-sm print:text-xs">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="py-2 font-medium print:py-1">Tributo</th>
              <th className="py-2 font-medium print:py-1">Detalhe</th>
              <th className="py-2 text-right font-medium print:py-1">Mensal</th>
              <th className="py-2 text-right font-medium print:py-1">Anual</th>
            </tr>
          </thead>
          <tbody>
            {detalhado.linhas.map((l) => (
              <tr key={l.tributo} className="border-b border-stone-100 last:border-0">
                <td className="py-2.5 font-medium text-stone-800 print:py-1">{l.tributo}</td>
                <td className="py-2.5 text-stone-500 print:py-1">{l.descricao ?? '—'}</td>
                <td className="py-2.5 text-right text-stone-700 print:py-1">{formatarMoeda(l.valorMensal)}</td>
                <td className="py-2.5 text-right text-stone-700 print:py-1">{formatarMoeda(l.valorAnual)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-stone-200 font-semibold text-stone-900">
              <td className="py-3 print:py-1">Total</td>
              <td className="py-3 text-stone-500 font-normal print:py-1">{formatarPercentual(detalhado.aliquotaEfetivaTotal)} da receita</td>
              <td className="py-3 text-right print:py-1">{formatarMoeda(detalhado.totalMensal)}</td>
              <td className="py-3 text-right print:py-1">{formatarMoeda(detalhado.totalAnual)}</td>
            </tr>
          </tfoot>
        </table>

        {detalhado.observacoes.length > 0 && (
          <ul className="mt-5 space-y-2 border-t border-stone-100 pt-4 print:mt-2 print:space-y-1 print:pt-2">
            {detalhado.observacoes.map((obs, i) => (
              <li key={i} className="flex gap-2 text-xs text-stone-500 print:text-[10px]">
                <span className="mt-1 h-1 w-1 shrink-0 rounded-full bg-stone-400 print:hidden" />
                {obs}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
