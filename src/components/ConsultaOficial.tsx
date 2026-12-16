import { useMemo, useRef, useState } from 'react';
import { Search, PackageSearch, Info, Loader2, AlertTriangle, X, FileCode2 } from 'lucide-react';
import { buscarNcm, buscarNbs, montarFicha, ncmConhecido } from '../lib/officialData';
import { extrairNotaFiscal, type ItemNotaFiscal, type NotaFiscalExtraida } from '../lib/xmlNfe';
import { classesReducaoBadge } from '../lib/reform';
import { formatarMoeda } from '../lib/format';
import { FichaTributaria } from './FichaTributaria';

interface Props {
  tipo: 'NCM' | 'NBS';
  titulo: string;
  subtitulo: string;
  placeholder: string;
}

/** Reconhece o formato do CNAE (ex.: "7319-0/02" ou "7319002") para diferenciar de um código NBS (que usa pontos). */
const PARECE_CNAE = /^\d{4}-?\d\/?\d{0,2}$/;

function chaveItemXml(item: ItemNotaFiscal): string {
  return `${item.nItem}::${item.cProd}`;
}

export function ConsultaOficial({ tipo, titulo, subtitulo, placeholder }: Props) {
  const [termo, setTermo] = useState('');
  const [selecionado, setSelecionado] = useState<{ codigo: string; descricao: string } | null>(null);

  const permiteXml = tipo === 'NCM';
  const [modoXml, setModoXml] = useState(false);
  const [carregandoXml, setCarregandoXml] = useState(false);
  const [erroXml, setErroXml] = useState<string | null>(null);
  const [nota, setNota] = useState<NotaFiscalExtraida | null>(null);
  const [itemXmlSelecionado, setItemXmlSelecionado] = useState<ItemNotaFiscal | null>(null);
  const inputXmlRef = useRef<HTMLInputElement>(null);

  const resultados = useMemo(() => {
    if (tipo === 'NCM') return buscarNcm(termo);
    return buscarNbs(termo);
  }, [termo, tipo]);

  const pareceCnae = tipo === 'NBS' && PARECE_CNAE.test(termo.trim());

  const ficha = selecionado ? montarFicha(selecionado.codigo, selecionado.descricao, tipo) : null;
  const fichaXmlItem = itemXmlSelecionado ? montarFicha(itemXmlSelecionado.ncm, itemXmlSelecionado.xProd, 'NCM') : null;

  async function processarXml(arquivo: File | undefined) {
    if (!arquivo) return;
    if (!arquivo.name.toLowerCase().endsWith('.xml')) {
      setErroXml('Envie o arquivo XML da NF-e (modelo 55).');
      return;
    }
    setCarregandoXml(true);
    setErroXml(null);
    setNota(null);
    setItemXmlSelecionado(null);
    try {
      const resultado = await extrairNotaFiscal(arquivo);
      setNota(resultado);
      setItemXmlSelecionado(resultado.itens[0] ?? null);
    } catch (e) {
      setErroXml(e instanceof Error ? e.message : 'Falha ao ler o XML. Verifique se o arquivo não está corrompido.');
    } finally {
      setCarregandoXml(false);
    }
  }

  function limparXml() {
    setNota(null);
    setItemXmlSelecionado(null);
    setErroXml(null);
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
          {!nota && (
            <>
              <p className="mb-4 text-xs text-stone-400">
                Envie o XML da NF-e (modelo 55) recebida ou emitida pelo cliente. Cada produto da nota é classificado
                automaticamente pelo NCM, usando a mesma base oficial da busca manual — o valor de IBS/CBS eventualmente
                já preenchido pelo sistema emissor não é usado, a classificação é sempre recalculada aqui.
              </p>
              <div
                className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-stone-300 bg-stone-50 px-6 py-10 text-center transition"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  processarXml(e.dataTransfer.files[0]);
                }}
              >
                {carregandoXml ? (
                  <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
                ) : (
                  <FileCode2 className="h-8 w-8 text-stone-400" />
                )}
                <div>
                  <p className="text-sm font-medium text-stone-700">Arraste o XML aqui ou clique para selecionar</p>
                  <p className="text-xs text-stone-400">Somente arquivos .xml de NF-e (modelo 55)</p>
                </div>
                <button
                  type="button"
                  onClick={() => inputXmlRef.current?.click()}
                  className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
                >
                  Selecionar arquivo
                </button>
                <input
                  ref={inputXmlRef}
                  type="file"
                  accept=".xml,text/xml,application/xml"
                  className="hidden"
                  onChange={(e) => processarXml(e.target.files?.[0])}
                />
              </div>
              {erroXml && (
                <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{erroXml}</span>
                </div>
              )}
            </>
          )}

          {nota && (
            <div>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-stone-200 bg-stone-50 px-4 py-3 text-sm">
                <div className="text-stone-600">
                  <span className="font-medium text-stone-800">
                    NF-e {nota.numero ?? '—'}
                    {nota.serie ? `/${nota.serie}` : ''}
                  </span>
                  {nota.emitenteNome && <span> · {nota.emitenteNome}</span>}
                  {nota.dataEmissao && <span> · {nota.dataEmissao.slice(0, 10).split('-').reverse().join('/')}</span>}
                  <span> · {nota.itens.length} {nota.itens.length === 1 ? 'item' : 'itens'}</span>
                </div>
                <button
                  type="button"
                  onClick={limparXml}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium text-stone-600 transition hover:bg-stone-100"
                >
                  <X className="h-3.5 w-3.5" />
                  Importar outro XML
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div>
                  <p className="mb-2 text-sm font-medium text-stone-700">Itens da nota · {nota.itens.length}</p>
                  <ul className="max-h-[36rem] space-y-1.5 overflow-y-auto pr-1">
                    {nota.itens.map((item) => {
                      const fichaItem = montarFicha(item.ncm, item.xProd, 'NCM');
                      const reducaoItem = Math.max(fichaItem.classificacao.pRedIBS, fichaItem.classificacao.pRedCBS);
                      const conhecido = ncmConhecido(item.ncm);
                      const ativo = itemXmlSelecionado && chaveItemXml(itemXmlSelecionado) === chaveItemXml(item);
                      return (
                        <li key={chaveItemXml(item)}>
                          <button
                            onClick={() => setItemXmlSelecionado(item)}
                            className={`w-full rounded-lg border px-3 py-2.5 text-left text-sm transition ${
                              ativo ? 'border-brand-400 bg-brand-50' : 'border-stone-200 hover:border-brand-200 hover:bg-brand-50/40'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <span className="font-mono text-xs font-semibold text-stone-400">
                                NCM {item.ncm || '—'}
                              </span>
                              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${classesReducaoBadge(reducaoItem)}`}>
                                {reducaoItem > 0 ? `−${reducaoItem}%` : 'cheia'}
                              </span>
                            </div>
                            <p className="text-stone-800">{item.xProd}</p>
                            <p className="mt-0.5 text-xs text-stone-400">
                              {item.qCom != null ? `${item.qCom} ${item.uCom ?? ''} · ` : ''}
                              {item.vProd != null ? formatarMoeda(item.vProd) : ''}
                              {!conhecido && <span className="ml-1 text-amber-600">· NCM não consta na tabela oficial carregada</span>}
                            </p>
                          </button>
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
