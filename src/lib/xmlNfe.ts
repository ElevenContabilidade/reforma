/**
 * Leitura do XML da NF-e (modelo 55) para extrair os itens da nota e
 * classificá-los automaticamente pela tabela oficial de NCM/cClassTrib
 * (ver officialData.ts), sem depender do grupo IBSCBS que o emissor possa
 * (ou não) ter preenchido — a classificação é sempre recalculada a partir
 * do NCM de cada item.
 */

export interface ItemNotaFiscal {
  nItem: string;
  cProd: string;
  xProd: string;
  /** NCM já formatado com pontos (ex.: "2203.00.00"), como na tabela oficial. */
  ncm: string;
  cfop: string | null;
  qCom: number | null;
  uCom: string | null;
  vProd: number | null;
}

export interface NotaFiscalExtraida {
  numero: string | null;
  serie: string | null;
  dataEmissao: string | null;
  emitenteNome: string | null;
  emitenteCnpj: string | null;
  destinatarioNome: string | null;
  itens: ItemNotaFiscal[];
}

/** Formata um NCM de 8 dígitos "puros" (como vem no XML) no padrão com pontos da tabela oficial. */
export function formatarNcm(digitos: string): string {
  const limpo = digitos.replace(/\D/g, '');
  if (limpo.length !== 8) return limpo;
  return `${limpo.slice(0, 4)}.${limpo.slice(4, 6)}.${limpo.slice(6, 8)}`;
}

function textoTag(el: Element, tag: string): string | null {
  const texto = el.getElementsByTagName(tag)[0]?.textContent?.trim();
  return texto ? texto : null;
}

function numeroTag(el: Element, tag: string): number | null {
  const texto = textoTag(el, tag);
  if (texto === null) return null;
  const numero = Number(texto);
  return Number.isFinite(numero) ? numero : null;
}

/** Lê um arquivo XML de NF-e e extrai o cabeçalho e os itens (com o NCM já formatado). */
export async function extrairNotaFiscal(arquivo: File): Promise<NotaFiscalExtraida> {
  const texto = await arquivo.text();
  const doc = new DOMParser().parseFromString(texto, 'application/xml');
  if (doc.getElementsByTagName('parsererror')[0]) {
    throw new Error('O arquivo não é um XML válido.');
  }

  const infNFe = doc.getElementsByTagName('infNFe')[0];
  if (!infNFe) {
    throw new Error('Não encontrei a tag <infNFe> — confirme se é o XML de uma NF-e (modelo 55).');
  }

  const ide = infNFe.getElementsByTagName('ide')[0];
  const emit = infNFe.getElementsByTagName('emit')[0];
  const dest = infNFe.getElementsByTagName('dest')[0];

  const itens: ItemNotaFiscal[] = Array.from(infNFe.getElementsByTagName('det')).map((det) => {
    const prod = det.getElementsByTagName('prod')[0];
    const ncmBruto = prod ? (textoTag(prod, 'NCM') ?? '') : '';
    return {
      nItem: det.getAttribute('nItem') ?? '',
      cProd: prod ? (textoTag(prod, 'cProd') ?? '') : '',
      xProd: prod ? (textoTag(prod, 'xProd') ?? 'Item sem descrição') : 'Item sem descrição',
      ncm: formatarNcm(ncmBruto),
      cfop: prod ? textoTag(prod, 'CFOP') : null,
      qCom: prod ? numeroTag(prod, 'qCom') : null,
      uCom: prod ? textoTag(prod, 'uCom') : null,
      vProd: prod ? numeroTag(prod, 'vProd') : null,
    };
  });

  if (itens.length === 0) {
    throw new Error('Não encontrei nenhum item (<det>) nessa NF-e.');
  }

  return {
    numero: ide ? textoTag(ide, 'nNF') : null,
    serie: ide ? textoTag(ide, 'serie') : null,
    dataEmissao: ide ? (textoTag(ide, 'dhEmi') ?? textoTag(ide, 'dEmi')) : null,
    emitenteNome: emit ? textoTag(emit, 'xNome') : null,
    emitenteCnpj: emit ? textoTag(emit, 'CNPJ') : null,
    destinatarioNome: dest ? textoTag(dest, 'xNome') : null,
    itens,
  };
}
