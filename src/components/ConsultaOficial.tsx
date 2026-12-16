import { useMemo, useRef, useState } from 'react';
import { Search, PackageSearch, Info, Loader2, AlertTriangle, X, FileCode2, FileText, FileSpreadsheet } from 'lucide-react';
import { buscarNcm, buscarNbs, montarFicha, ncmConhecido } from '../lib/officialData';
import { extrairNotaFiscal, type ItemNotaFiscal, type NotaFiscalExtraida } from '../lib/xmlNfe';
import { montarRelatorioNcm, abrirPdfRelatorio, baixarCsvRelatorio } from '../lib/relatorioNcm';
import { classesReducaoBadge } from '../lib/reform';
import { formatarMoeda } from '../lib/format';
import { FichaTributaria } from './FichaTributaria';

interface Props {
  tipo: 'NCM' | 'NBS';
  titulo: string;
  subtitulo: string;
  placeholder: string;
  /** Nome do cliente atual, usado apenas para identificar o relatório gerado a partir dos XMLs importados. */
  nomeCliente?: string;
}

/** Reconhece o formato do CNAE (ex.: "7319-0/02" ou "7319002") para diferenciar de um código NBS (que usa pontos). */
const PARECE_CNAE = /^\d{4}-?\d\/?\d{0,2}$/;

interface NotaCarregada {
  id: string;
  arquivoNome: string;
  nota: NotaFiscalExtraida;
}

interface ItemComOrigem {
  chave: string;
  notaId: string;
  notaResumo: string;
  item: ItemNotaFiscal;
}

function resumoNota(nota: NotaFiscalExtraida): string {
  const numero = `NF-e ${nota.numero ?? '—'}${nota.serie ? `/${nota.serie}` : ''}`;
  return nota.emitenteNome ? `${numero} · ${nota.emitenteNome}` : numero;
}

export function ConsultaOficial({ tipo, titulo, subtitulo, placeholder, nomeCliente }: Props) {
  const [termo, setTermo] = useState('');
  const [selecionado, setSelecionado] = useState<{ codigo: string; descricao: string } | null>(null);

  const permiteXml = tipo === 'NCM';
  const [modoXml, setModoXml] = useState(false);
  const [carregandoXml, setCarregandoXml] = useState(false);
  const [errosXml, setErrosXml] = useState<string[]>([]);
  const [notasCarregadas, setNotasCarregadas] = useState<NotaCarregada[]>([]);
  const [itemSelecionadoChave, setItemSelecionadoChave] = useState<string | null>(null);
  const [itensDesmarcados, setItensDesmarcados] = useState<Set<string>>(new Set());
  const inputXmlRef = useRef<HTMLInputElement>(null);

  const resultados = useMemo(() => {
    if (tipo === 'NCM') return buscarNcm(termo);
    return buscarNbs(termo);
  }, [termo, tipo]);

  const pareceCnae = tipo === 'NBS' && PARECE_CNAE.test(termo.trim());

  const ficha = selecionado ? montarFicha(selecionado.codigo, selecionado.descricao, tipo) : null;

  const itensXml = useMemo<ItemComOrigem[]>(
    () =>
      notasCarregadas.flatMap((nc) =>
        nc.nota.itens.map((item) => ({
          chave: `${nc.id}::${item.nItem}::${item.cProd}`,
          notaId: nc.id,
          notaResumo: resumoNota(nc.nota),
          item,
        })),
      ),
    [notasCarregadas],
  );
  const totalItensXml = itensXml.length;
  const itemXmlSelecionado = itensXml.find((i) => i.chave === itemSelecionadoChave) ?? null;
  const fichaXmlItem = itemXmlSelecionado ? montarFicha(itemXmlSelecionado.item.ncm, itemXmlSelecionado.item.xProd, 'NCM') : null;
  const itensParaRelatorio = useMemo(
    () => itensXml.filter((i) => !itensDesmarcados.has(i.chave)),
    [itensXml, itensDesmarcados],
  );
  const relatorioNcm = useMemo(
    () => montarRelatorioNcm(itensParaRelatorio.map((i) => i.item)),
    [itensParaRelatorio],
  );
  const todosSelecionados = itensDesmarcados.size === 0;
  // Se o nome do cliente não foi preenchido em "Dados da empresa", usa o emitente das notas
  // importadas (quando todas vêm do mesmo emitente) para identificar o relatório.
  const nomesEmitentes = useMemo(
    () => Array.from(new Set(notasCarregadas.map((nc) => nc.nota.emitenteNome).filter((n): n is string => Boolean(n)))),
    [notasCarregadas],
  );
  const nomeRelatorio = nomeCliente?.trim() || (nomesEmitentes.length === 1 ? nomesEmitentes[0] : '');

  function alternarSelecaoItem(chave: string) {
    setItensDesmarcados((atual) => {
      const novo = new Set(atual);
      if (novo.has(chave)) novo.delete(chave);
      else novo.add(chave);
      return novo;
    });
  }

  function alternarSelecaoTodos() {
    setItensDesmarcados((atual) => (atual.size === 0 ? new Set(itensXml.map((i) => i.chave)) : new Set()));
  }

  async function processarXmls(arquivos: FileList | File[]) {
    const lista = Array.from(arquivos);
    if (lista.length === 0) return;
    setCarregandoXml(true);
    const novasNotas: NotaCarregada[] = [];
    const erros: string[] = [];
    for (const arquivo of lista) {
      if (!arquivo.name.toLowerCase().endsWith('.xml')) {
        erros.push(`${arquivo.name}: não é um arquivo .xml`);
        continue;
      }
      try {
        const resultado = await extrairNotaFiscal(arquivo);
        novasNotas.push({ id: crypto.randomUUID(), arquivoNome: arquivo.name, nota: resultado });
      } catch (e) {
        erros.push(`${arquivo.name}: ${e instanceof Error ? e.message : 'falha ao ler o XML'}`);
      }
    }
    setErrosXml(erros);
    if (novasNotas.length > 0) {
      setNotasCarregadas((atual) => [...atual, ...novasNotas]);
      setItemSelecionadoChave((atual) => atual ?? `${novasNotas[0].id}::${novasNotas[0].nota.itens[0]?.nItem}::${novasNotas[0].nota.itens[0]?.cProd}`);
    }
    setCarregandoXml(false);
    if (inputXmlRef.current) inputXmlRef.current.value = '';
  }

  function removerNota(id: string) {
    setNotasCarregadas((atual) => atual.filter((nc) => nc.id !== id));
    setItemSelecionadoChave((atual) => (atual?.startsWith(`${id}::`) ? null : atual));
    setItensDesmarcados((atual) => new Set(Array.from(atual).filter((chave) => !chave.startsWith(`${id}::`))));
  }

  function limparXml() {
    setNotasCarregadas([]);
    setItemSelecionadoChave(null);
    setItensDesmarcados(new Set());
    setErrosXml([]);
    if (inputXmlRef.current) inputXmlRef.current.value = '';
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <h2 className="mb-1 text-base font-semibold text-stone-900">{titulo}</h2>
      <p className="mb-5 text-sm text-stone-500">{subtitulo}</p>

      {permiteXml && (
        <div className="mb-5 flex gap-2 border-b border-stone-200">
          <button
            type="button"
            onClick={() => setModoXml(false)}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium transition ${
              !modoXml ? 'border-brand-600 text-brand-700' : 'border-transparent text-stone-400 hover:text-stone-600'
            }`}
          >
            Buscar manualmente
          </button>
          <button
            type="button"
            onClick={() => setModoXml(true)}
            className={`-mb-px border-b-2 px-1 pb-2 text-sm font-medium transition ${
              modoXml ? 'border-brand-600 text-brand-700' : 'border-transparent text-stone-400 hover:text-stone-600'
            }`}
          >
            Importar XML da nota
          </button>
        </div>
      )}

      {permiteXml && modoXml ? (
        <>
          {notasCarregadas.length === 0 && (
            <>
              <p className="mb-4 text-xs text-stone-400">
                Envie um ou mais XMLs de NF-e (modelo 55) recebidos ou emitidos pelo cliente. Cada produto de cada nota
                é classificado automaticamente pelo NCM, usando a mesma base oficial da busca manual — o valor de
                IBS/CBS eventualmente já preenchido pelo sistema emissor não é usado, a classificação é sempre
                recalculada aqui.
              </p>
              <div
                className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 px-6 py-10 text-center transition"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  processarXmls(e.dataTransfer.files);
                }}
              >
                {carregandoXml ? (
                  <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
                ) : (
                  <FileCode2 className="h-8 w-8 text-stone-400" />
                )}
                <div>
                  <p className="text-sm font-medium text-stone-700">Arraste um ou mais XMLs aqui ou clique para selecionar</p>
                  <p className="text-xs text-stone-400">Somente arquivos .xml de NF-e (modelo 55)</p>
                </div>
                <button
                  type="button"
                  onClick={() => inputXmlRef.current?.click()}
                  className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
                >
                  Selecionar arquivos
                </button>
              </div>
            </>
          )}

          <input
            ref={inputXmlRef}
            type="file"
            accept=".xml,text/xml,application/xml"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files) processarXmls(e.target.files);
            }}
          />

          {errosXml.length > 0 && (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                {errosXml.length === 1 ? (
                  <span>{errosXml[0]}</span>
                ) : (
                  <>
                    <p className="font-medium">{errosXml.length} arquivos não puderam ser lidos:</p>
                    <ul className="mt-1 list-inside list-disc">
                      {errosXml.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </div>
          )}

          {notasCarregadas.length > 0 && (
            <div className="mt-4">
              <div className="mb-4 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span className="font-medium text-stone-800">
                    {notasCarregadas.length} {notasCarregadas.length === 1 ? 'nota' : 'notas'} · {totalItensXml}{' '}
                    {totalItensXml === 1 ? 'item' : 'itens'} · {itensParaRelatorio.length} no relatório
                  </span>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={relatorioNcm.length === 0}
                      onClick={() => abrirPdfRelatorio(relatorioNcm, nomeRelatorio)}
                      className="flex items-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 transition hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
                      title="Gerar relatório em PDF com a classificação dos itens marcados"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Relatório em PDF
                    </button>
                    <button
                      type="button"
                      disabled={relatorioNcm.length === 0}
                      onClick={() => baixarCsvRelatorio(relatorioNcm, nomeRelatorio)}
                      className="flex items-center gap-1.5 rounded-lg border border-brand-300 bg-brand-50 px-3 py-1.5 text-xs font-medium text-brand-700 transition hover:bg-brand-100 disabled:cursor-not-allowed disabled:opacity-50"
                      title="Baixar planilha (.csv) com a classificação dos itens marcados"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      Planilha (CSV)
                    </button>
                    <button
                      type="button"
                      onClick={() => inputXmlRef.current?.click()}
                      className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-100"
                    >
                      Importar mais XMLs
                    </button>
                    <button
                      type="button"
                      onClick={limparXml}
                      className="flex items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-100"
                    >
                      <X className="h-3.5 w-3.5" />
                      Limpar tudo
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-xs text-stone-400">
                  Marque abaixo quais itens entram no relatório (todos vêm marcados por padrão). Produtos diferentes
                  com o mesmo NCM aparecem em linhas separadas; só o mesmo produto repetido em mais de uma nota é
                  agrupado numa única linha — pronto para enviar à equipe que parametriza o sistema emissor de notas
                  do cliente.{' '}
                  {nomeRelatorio ? (
                    <>
                      O relatório sairá identificado como <strong className="text-stone-600">{nomeRelatorio}</strong>.
                    </>
                  ) : (
                    <>Preencha o nome do cliente em "Dados da empresa", ou importe notas de um único emitente, para identificar o relatório.</>
                  )}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {notasCarregadas.map((nc) => (
                    <span
                      key={nc.id}
                      className="inline-flex items-center gap-1.5 rounded-md bg-white px-2 py-1 text-xs text-stone-600 shadow-sm"
                    >
                      {resumoNota(nc.nota)} · {nc.nota.itens.length} {nc.nota.itens.length === 1 ? 'item' : 'itens'}
                      <button
                        type="button"
                        onClick={() => removerNota(nc.id)}
                        className="text-stone-400 transition hover:text-rose-600"
                        title="Remover esta nota"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-sm font-medium text-stone-700">Itens · {totalItensXml}</p>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs text-stone-500 hover:text-stone-700">
                      <input
                        type="checkbox"
                        checked={todosSelecionados}
                        onChange={alternarSelecaoTodos}
                        className="h-3.5 w-3.5 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                      />
                      Selecionar todos para o relatório
                    </label>
                  </div>
                  <ul className="max-h-[36rem] space-y-1.5 overflow-y-auto pr-1">
                    {itensXml.map((entrada) => {
                      const fichaItem = montarFicha(entrada.item.ncm, entrada.item.xProd, 'NCM');
                      const reducaoItem = Math.max(fichaItem.classificacao.pRedIBS, fichaItem.classificacao.pRedCBS);
                      const conhecido = ncmConhecido(entrada.item.ncm);
                      const ativo = entrada.chave === itemSelecionadoChave;
                      const marcado = !itensDesmarcados.has(entrada.chave);
                      return (
                        <li key={entrada.chave}>
                          <div
                            className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-sm transition ${
                              ativo ? 'border-brand-400 bg-brand-50' : 'border-stone-200 hover:border-brand-200 hover:bg-brand-50/40'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={marcado}
                              onChange={() => alternarSelecaoItem(entrada.chave)}
                              className="mt-1 h-3.5 w-3.5 shrink-0 rounded border-stone-300 text-brand-600 focus:ring-brand-500"
                              title="Incluir este item no relatório"
                            />
                            <button
                              type="button"
                              onClick={() => setItemSelecionadoChave(entrada.chave)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span className="font-mono text-xs font-semibold text-stone-400">
                                  NCM {entrada.item.ncm || '—'}
                                </span>
                                <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${classesReducaoBadge(reducaoItem)}`}>
                                  {reducaoItem > 0 ? `−${reducaoItem}%` : 'cheia'}
                                </span>
                              </div>
                              <p className="text-stone-800">{entrada.item.xProd}</p>
                              <p className="mt-0.5 text-xs text-stone-400">
                                {entrada.item.qCom != null ? `${entrada.item.qCom} ${entrada.item.uCom ?? ''} · ` : ''}
                                {entrada.item.vProd != null ? formatarMoeda(entrada.item.vProd) : ''}
                                {!conhecido && <span className="ml-1 text-amber-600">· NCM não consta na tabela oficial carregada</span>}
                              </p>
                              {notasCarregadas.length > 1 && (
                                <p className="mt-0.5 truncate text-[11px] text-stone-400">{entrada.notaResumo}</p>
                              )}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div>{fichaXmlItem && <FichaTributaria ficha={fichaXmlItem} />}</div>
              </div>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="relative mb-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
            <input
              type="text"
              value={termo}
              onChange={(e) => {
                setTermo(e.target.value);
                setSelecionado(null);
              }}
              placeholder={placeholder}
              className="w-full rounded-lg border border-stone-300 bg-white py-2.5 pl-10 pr-3 text-sm text-stone-900 shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
            />
          </div>

          <p className="mb-4 text-xs text-stone-400">
            Base oficial: tabela {tipo} vigente + tabela de CST/cClassTrib do IBS/CBS (LC 214/2025, redação da LC
            227/2026). A lista de itens com redução carregada cobre os Anexos I, II, III, VII, VIII e IX — para os
            demais anexos a régua de redução é conhecida, mas o item específico pode não estar mapeado ainda.
          </p>

          {!termo.trim() && (
            <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-6 py-14 text-center">
              <PackageSearch className="h-8 w-8 text-stone-300" />
              <p className="text-sm text-stone-400">Digite um {tipo}, atividade ou palavra-chave para consultar o tratamento tributário.</p>
            </div>
          )}

          {termo.trim() && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-2 text-sm font-medium text-stone-700">Resultados · {resultados.length}</p>
                {resultados.length === 0 && pareceCnae && (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-6 py-10 text-center">
                    <Info className="h-8 w-8 text-amber-500" />
                    <p className="text-sm text-amber-800">
                      "{termo}" parece um código de CNAE, mas não foi encontrado na tabela de correlação CNAE × NBS
                      carregada nesta base.
                    </p>
                    <p className="text-xs text-amber-700">
                      Confira se o código está correto ou descreva a atividade da empresa em palavras (ex.: "advocacia",
                      "transporte de cargas", "consultoria em TI").
                    </p>
                  </div>
                )}
                {resultados.length === 0 && !pareceCnae && (
                  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-stone-300 bg-stone-50 px-6 py-14 text-center">
                    <PackageSearch className="h-8 w-8 text-stone-300" />
                    <p className="text-sm text-stone-400">Nenhum item encontrado para "{termo}".</p>
                  </div>
                )}
                <ul className="max-h-[32rem] space-y-1.5 overflow-y-auto pr-1">
                  {resultados.map((item) => (
                    <li key={`${item.codigo}::${item.descricao}`}>
                      <button
                        onClick={() => setSelecionado(item)}
                        className={`w-full rounded-lg border px-3 py-2.5 text-left text-sm transition ${
                          selecionado?.codigo === item.codigo && selecionado?.descricao === item.descricao
                            ? 'border-brand-400 bg-brand-50'
                            : 'border-stone-200 hover:border-brand-200 hover:bg-brand-50/40'
                        }`}
                      >
                        <span className="font-mono text-xs font-semibold text-stone-400">{item.codigo}</span>
                        <p className="text-stone-800">{item.descricao}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                {ficha ? (
                  <FichaTributaria ficha={ficha} />
                ) : (
                  <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-stone-300 bg-stone-50 px-6 py-14 text-center text-sm text-stone-400">
                    Selecione um resultado à esquerda para ver a ficha tributária completa.
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
