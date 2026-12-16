import type { ItemNotaFiscal } from './xmlNfe';
import { montarFicha, ncmConhecido } from './officialData';

export interface LinhaRelatorioNcm {
  ncm: string;
  descricao: string;
  conhecido: boolean;
  cst: string;
  cstDescricao: string;
  cClassTrib: string;
  nomeClassTrib: string;
  pRedIBS: number;
  pRedCBS: number;
  tipoAliquota: string;
  baseLegalTexto: string;
  link: string;
  documentosAceitos: string;
  dIniVig: string;
  dFimVig: string;
}

/**
 * Monta uma linha por produto único (NCM + descrição) a partir dos itens
 * selecionados pelo usuário — produtos diferentes com o mesmo NCM (regra
 * tributária igual, nome diferente) aparecem em linhas separadas; só
 * ocorrências repetidas do mesmo produto (mesmo NCM e mesma descrição, ex.:
 * a mesma mercadoria em notas diferentes) são agrupadas numa única linha.
 */
export function montarRelatorioNcm(itens: ItemNotaFiscal[]): LinhaRelatorioNcm[] {
  const porProduto = new Map<string, ItemNotaFiscal>();
  for (const item of itens) {
    const chave = `${item.ncm}::${item.xProd}`;
    if (!porProduto.has(chave)) porProduto.set(chave, item);
  }
  return Array.from(porProduto.values())
    .sort((a, b) => a.ncm.localeCompare(b.ncm) || a.xProd.localeCompare(b.xProd))
    .map((item) => {
      const ficha = montarFicha(item.ncm, item.xProd, 'NCM');
      const c = ficha.classificacao;
      return {
        ncm: item.ncm,
        descricao: item.xProd,
        conhecido: Boolean(ncmConhecido(item.ncm)),
        cst: String(c.cst).padStart(3, '0'),
        cstDescricao: c.cstDescricao,
        cClassTrib: String(c.cClassTrib).padStart(6, '0'),
        nomeClassTrib: c.nome,
        pRedIBS: c.pRedIBS,
        pRedCBS: c.pRedCBS,
        tipoAliquota: c.tipoAliquota ?? '',
        baseLegalTexto: c.baseLegalTexto ?? '',
        link: c.link ?? '',
        documentosAceitos: c.documentosAceitos.join('; '),
        dIniVig: c.dIniVig ?? '',
        dFimVig: c.dFimVig ?? '',
      };
    });
}

const CABECALHO_CSV = [
  'NCM',
  'Descrição do produto',
  'CST IBS/CBS',
  'Descrição do CST',
  'cClassTrib',
  'Nome da situação tributária',
  '% Redução IBS',
  '% Redução CBS',
  'Tipo de alíquota',
  'Base legal',
  'Link da base legal',
  'Documentos fiscais aceitos',
  'Início de vigência',
  'Fim de vigência',
  'Observação',
];

function escaparCsv(valor: string): string {
  if (/[";\n]/.test(valor)) return `"${valor.replace(/"/g, '""')}"`;
  return valor;
}

/**
 * Gera o texto do CSV (separador ";", com BOM) — Excel, Sheets e LibreOffice
 * abrem nativamente, sem precisar de uma biblioteca de .xlsx no navegador.
 */
export function gerarCsvRelatorio(linhas: LinhaRelatorioNcm[]): string {
  const corpo = linhas.map((l) =>
    [
      l.ncm,
      l.descricao,
      l.cst,
      l.cstDescricao,
      l.cClassTrib,
      l.nomeClassTrib,
      `${l.pRedIBS}%`,
      `${l.pRedCBS}%`,
      l.tipoAliquota,
      l.baseLegalTexto,
      l.link,
      l.documentosAceitos,
      l.dIniVig,
      l.dFimVig,
      l.conhecido ? '' : 'NCM não consta na tabela oficial carregada',
    ]
      .map((v) => escaparCsv(String(v)))
      .join(';'),
  );
  return ['﻿' + CABECALHO_CSV.map(escaparCsv).join(';'), ...corpo].join('\r\n');
}

function escaparHtml(valor: string): string {
  return valor.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Gera o HTML autônomo (com o disparo de impressão embutido) do relatório, para abrir em nova aba e salvar/imprimir como PDF. */
export function gerarHtmlRelatorio(linhas: LinhaRelatorioNcm[], nomeCliente: string): string {
  const tituloBase = 'Relatório de classificação tributária por NCM';
  const tituloAba = `${tituloBase}${nomeCliente ? ` - ${nomeCliente}` : ''}`.replace(/[<>&]/g, '');
  const linhasHtml = linhas
    .map(
      (l) => `
    <tr>
      <td class="mono">${escaparHtml(l.ncm)}</td>
      <td>${escaparHtml(l.descricao)}</td>
      <td class="mono">${escaparHtml(l.cst)}<br><span class="sub">${escaparHtml(l.cstDescricao)}</span></td>
      <td class="mono">${escaparHtml(l.cClassTrib)}<br><span class="sub">${escaparHtml(l.nomeClassTrib)}</span></td>
      <td class="num">${l.pRedIBS}%</td>
      <td class="num">${l.pRedCBS}%</td>
      <td>${escaparHtml(l.tipoAliquota)}</td>
      <td class="legal">${escaparHtml(l.baseLegalTexto)}${l.link ? `<br><a href="${escaparHtml(l.link)}">${escaparHtml(l.link)}</a>` : ''}</td>
      <td class="sub">${escaparHtml(l.documentosAceitos)}</td>
      <td>${l.conhecido ? '' : '<span class="aviso">NCM não consta na tabela oficial carregada — confira manualmente antes de parametrizar</span>'}</td>
    </tr>`,
    )
    .join('');

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<title>${tituloAba}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1c1917; margin: 24px; font-size: 12px; }
  h1 { font-size: 16px; margin: 0 0 4px; }
  p.empresa { font-size: 13px; font-weight: bold; margin: 0 0 8px; color: #44403c; }
  p.subtitulo { color: #57534e; margin: 0 0 16px; font-size: 11px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #d6d3d1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #f5f5f4; font-size: 10.5px; text-transform: uppercase; letter-spacing: 0.02em; color: #44403c; }
  td { font-size: 11px; }
  .mono { font-family: "Courier New", monospace; white-space: nowrap; }
  .sub { color: #78716c; font-size: 10px; }
  .num { text-align: right; white-space: nowrap; }
  .legal { max-width: 220px; }
  .legal a { color: #0369a1; word-break: break-all; }
  .aviso { color: #b45309; font-weight: bold; }
  footer { margin-top: 16px; color: #a8a29e; font-size: 10px; }
  @media print {
    body { margin: 10mm; }
    table { font-size: 10px; }
  }
</style>
</head>
<body>
  <h1>${tituloBase}</h1>
  ${nomeCliente ? `<p class="empresa">${escaparHtml(nomeCliente)}</p>` : ''}
  <p class="subtitulo">
    ${linhas.length} NCM(s) único(s) classificado(s) automaticamente pela base oficial de CST/cClassTrib do IBS/CBS
    (LC 214/2025, redação da LC 227/2026). Gerado para parametrização no sistema emissor de notas fiscais.
  </p>
  <table>
    <thead>
      <tr>
        <th>NCM</th>
        <th>Produto</th>
        <th>CST IBS/CBS</th>
        <th>cClassTrib</th>
        <th>Red. IBS</th>
        <th>Red. CBS</th>
        <th>Tipo de alíquota</th>
        <th>Base legal</th>
        <th>Documentos aceitos</th>
        <th>Observação</th>
      </tr>
    </thead>
    <tbody>${linhasHtml}</tbody>
  </table>
  <footer>Gerado em ${new Date().toLocaleDateString('pt-BR')} pelo Simulador da Reforma Tributária — Eleven Contabilidade.</footer>
  <script>window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 250); });</script>
</body>
</html>`;
}

/** Abre o relatório em PDF (via impressão do navegador) numa nova aba. */
export function abrirPdfRelatorio(linhas: LinhaRelatorioNcm[], nomeCliente: string): void {
  const html = gerarHtmlRelatorio(linhas, nomeCliente);
  const blob = new Blob([html], { type: 'text/html' });
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
}

function nomeArquivo(nomeCliente: string): string {
  const slug = nomeCliente
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return slug ? `relatorio-classificacao-ncm-${slug}.csv` : 'relatorio-classificacao-ncm.csv';
}

/** Baixa o relatório como um arquivo .csv. */
export function baixarCsvRelatorio(linhas: LinhaRelatorioNcm[], nomeCliente = ''): void {
  const csv = gerarCsvRelatorio(linhas);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo(nomeCliente);
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
