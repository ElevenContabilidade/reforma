import { useRef, useState } from 'react';
import { FileUp, Loader2, CheckCircle2, AlertTriangle, Eraser } from 'lucide-react';
import { extrairDadosPgdas } from '../lib/pgdasParser';
import type { DadosEmpresa, DadosExtraidosPgdas, SetorAtividade } from '../lib/types';
import { formatarMoeda } from '../lib/format';
import { novaDadosEmpresa } from '../lib/defaults';

interface Props {
  dados: DadosEmpresa;
  onChange: (dados: DadosEmpresa) => void;
  onAplicado?: () => void;
}

const SETOR_LABEL: Record<SetorAtividade, string> = {
  comercio: 'Comércio',
  industria: 'Indústria',
  servicos: 'Serviços',
};

export function UploadPgdas({ dados, onChange, onAplicado }: Props) {
  const [carregando, setCarregando] = useState(false);
  const [extraido, setExtraido] = useState<DadosExtraidosPgdas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [arrastando, setArrastando] = useState(false);
  const [aplicado, setAplicado] = useState(false);
  const [confirmandoLimpeza, setConfirmandoLimpeza] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function limparDados() {
    onChange(novaDadosEmpresa());
    setExtraido(null);
    setErro(null);
    setConfirmandoLimpeza(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  async function processarArquivo(arquivo: File | undefined) {
    if (!arquivo) return;
    if (arquivo.type !== 'application/pdf') {
      setErro('Envie o extrato do PGDAS-D em formato PDF.');
      return;
    }
    setCarregando(true);
    setErro(null);
    setExtraido(null);
    try {
      const resultado = await extrairDadosPgdas(arquivo);
      setExtraido(resultado);
      if (!resultado.textoDetectado) {
        setErro(
          'Não foi possível localizar automaticamente os campos no PDF (pode ser um PDF escaneado/imagem). Preencha os dados manualmente na aba "Dados da empresa".',
        );
      }
    } catch (e) {
      console.error(e);
      setErro('Falha ao ler o PDF. Verifique se o arquivo não está corrompido ou protegido por senha.');
    } finally {
      setCarregando(false);
    }
  }

  function aplicarDados() {
    if (!extraido) return;
    onChange({
      ...dados,
      cnpj: extraido.cnpj ?? dados.cnpj,
      nomeCliente: extraido.razaoSocial ?? dados.nomeCliente,
      rbt12: extraido.rbt12 ?? dados.rbt12,
      faturamentoMensal: extraido.faturamentoMensal ?? dados.faturamentoMensal,
      folhaPagamento12m: extraido.folhaPagamento12m ?? dados.folhaPagamento12m,
      anexoSimples: extraido.anexo ?? dados.anexoSimples,
      atividadeSujeitaFatorR: extraido.atividadeSujeitaFatorR ?? dados.atividadeSujeitaFatorR,
      setor: extraido.setor ?? dados.setor,
    });
    setAplicado(true);
    setTimeout(() => {
      setAplicado(false);
      onAplicado?.();
    }, 700);
  }

  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm">
      <div className="mb-1 flex items-start justify-between gap-4">
        <h2 className="text-base font-semibold text-stone-900">Upload do extrato PGDAS-D</h2>
        {confirmandoLimpeza ? (
          <div className="flex shrink-0 items-center gap-2 text-sm">
            <span className="text-stone-600">Limpar todos os campos?</span>
            <button
              type="button"
              onClick={limparDados}
              className="rounded-lg bg-rose-600 px-3 py-1.5 font-medium text-white transition hover:bg-rose-700"
            >
              Sim, limpar
            </button>
            <button
              type="button"
              onClick={() => setConfirmandoLimpeza(false)}
              className="rounded-lg border border-stone-300 px-3 py-1.5 font-medium text-stone-600 transition hover:bg-stone-50"
            >
              Cancelar
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmandoLimpeza(true)}
            className="flex shrink-0 items-center gap-1.5 rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-600 transition hover:bg-stone-50"
            title="Zera todos os campos do formulário antes de importar um novo PGDAS-D"
          >
            <Eraser className="h-3.5 w-3.5" />
            Limpar dados
          </button>
        )}
      </div>
      <p className="mb-5 text-sm text-stone-500">
        Envie o PDF do extrato do PGDAS-D (Programa Gerador do DAS) para preencher automaticamente CNPJ, nome
        empresarial, RBT12, faturamento do período, folha de pagamento e o anexo do Simples Nacional. Confira sempre
        os valores extraídos antes de simular.
      </p>

      <div
        className={`flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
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
          processarArquivo(e.dataTransfer.files[0]);
        }}
      >
        {carregando ? (
          <Loader2 className="h-8 w-8 animate-spin text-brand-600" />
        ) : (
          <FileUp className="h-8 w-8 text-stone-400" />
        )}
        <div>
          <p className="text-sm font-medium text-stone-700">Arraste o PDF aqui ou clique para selecionar</p>
          <p className="text-xs text-stone-400">Somente arquivos PDF do extrato PGDAS-D</p>
        </div>
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-brand-700"
        >
          Selecionar arquivo
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={(e) => processarArquivo(e.target.files?.[0])}
        />
      </div>

      {erro && (
        <div className="mt-4 flex items-start gap-2 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm text-brand-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{erro}</span>
        </div>
      )}

      {extraido && extraido.textoDetectado && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium text-emerald-800">
            <CheckCircle2 className="h-4 w-4" />
            Dados encontrados no PDF
          </div>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-stone-500">CNPJ</dt>
              <dd className="font-medium text-stone-800">{extraido.cnpj ?? '—'}</dd>
            </div>
            <div className="col-span-2">
              <dt className="text-stone-500">Nome empresarial</dt>
              <dd className="font-medium text-stone-800">{extraido.razaoSocial ?? '—'}</dd>
            </div>
            <div>
              <dt className="text-stone-500">RBT12</dt>
              <dd className="font-medium text-stone-800">{extraido.rbt12 ? formatarMoeda(extraido.rbt12) : '—'}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Faturamento do período</dt>
              <dd className="font-medium text-stone-800">
                {extraido.faturamentoMensal ? formatarMoeda(extraido.faturamentoMensal) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Folha (FS12)</dt>
              <dd className="font-medium text-stone-800">
                {extraido.folhaPagamento12m ? formatarMoeda(extraido.folhaPagamento12m) : '—'}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Anexo</dt>
              <dd className="font-medium text-stone-800">
                {extraido.anexo ? `Anexo ${extraido.anexo}` : '—'}
                {extraido.anexo && (extraido.anexo === 'III' || extraido.anexo === 'V') && (
                  <span className="ml-1 font-normal text-stone-400">
                    ({extraido.atividadeSujeitaFatorR ? 'sujeito ao Fator R' : 'Fator R não se aplica'})
                  </span>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-stone-500">Setor</dt>
              <dd className="font-medium text-stone-800">{extraido.setor ? SETOR_LABEL[extraido.setor] : '—'}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Valor do DAS</dt>
              <dd className="font-medium text-stone-800">{extraido.valorDas ? formatarMoeda(extraido.valorDas) : '—'}</dd>
            </div>
            <div>
              <dt className="text-stone-500">Competência</dt>
              <dd className="font-medium text-stone-800">{extraido.competencia ?? '—'}</dd>
            </div>
          </dl>
          <button
            type="button"
            onClick={aplicarDados}
            disabled={aplicado}
            className="mt-4 flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-80"
          >
            {aplicado ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                Aplicado! Indo para Dados da empresa…
              </>
            ) : (
              'Aplicar dados ao formulário'
            )}
          </button>
        </div>
      )}
    </section>
  );
}
