import * as XLSX from 'xlsx-js-style';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getBusatoLogoBase64 } from '@/lib/pdfLogo';
import { sanitizeSpreadsheetCell } from '@/lib/security';
import {
  formatIsoToBr,
  formatShortDayMonth,
  formatMinutesToHHMM,
  formatMinutesToHHMMSS,
  formatCurrencyBRL,
  formatPct,
  type MedicaoCycle,
  type BdLancamentoComputed,
  type BdValeRow,
  type MemoriaCalculoConsolidado,
  type computeDfTable,
  type computeValeComparison,
} from '@/lib/medicao-porto-service';

export type MedicaoExportMode = 'COMPLETO' | 'OPERACIONAL';

type DfTableResult = ReturnType<typeof computeDfTable>;
type ValeComparisonResult = ReturnType<typeof computeValeComparison>;

type BadgeTone = 'green' | 'red' | 'amber' | 'blue' | 'purple' | 'gray';

const BORDER_THIN = {
  top: { style: 'thin', color: { rgb: 'CBD5E1' } },
  bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
  left: { style: 'thin', color: { rgb: 'CBD5E1' } },
  right: { style: 'thin', color: { rgb: 'CBD5E1' } },
};

const BORDER_HEADER = {
  top: { style: 'thin', color: { rgb: '0F2744' } },
  bottom: { style: 'medium', color: { rgb: '1A8A7A' } },
  left: { style: 'thin', color: { rgb: '334155' } },
  right: { style: 'thin', color: { rgb: '334155' } },
};

const STYLE_BANNER = {
  fill: { patternType: 'solid', fgColor: { rgb: '0F2744' } },
  font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: 'FFFFFF' } },
  alignment: { horizontal: 'left', vertical: 'center' },
};

const STYLE_SUBBANNER = {
  fill: { patternType: 'solid', fgColor: { rgb: '1A8A7A' } },
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
  alignment: { horizontal: 'left', vertical: 'center' },
};

const STYLE_SECTION = {
  fill: { patternType: 'solid', fgColor: { rgb: 'E2E8F0' } },
  font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '0F2744' } },
  alignment: { horizontal: 'left', vertical: 'center' },
  border: {
    top: { style: 'medium', color: { rgb: '0F2744' } },
    bottom: { style: 'thin', color: { rgb: '94A3B8' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } },
  },
};

const STYLE_TH = {
  fill: { patternType: 'solid', fgColor: { rgb: '0F2744' } },
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: 'FFFFFF' } },
  alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  border: BORDER_HEADER,
};

function makeCellStyle(
  zebra: boolean,
  align: 'left' | 'center' | 'right' = 'left',
  bold = false,
  badge?: BadgeTone,
  numFmt?: string
) {
  let fillRgb = zebra ? 'F8FAFC' : 'FFFFFF';
  let fontRgb = '0F172A';

  if (badge === 'green') {
    fillRgb = 'DCFCE7';
    fontRgb = '166534';
    bold = true;
  } else if (badge === 'red') {
    fillRgb = 'FEE2E2';
    fontRgb = '991B1B';
    bold = true;
  } else if (badge === 'amber') {
    fillRgb = 'FEF3C7';
    fontRgb = '92400E';
    bold = true;
  } else if (badge === 'blue') {
    fillRgb = 'DBEAFE';
    fontRgb = '1E40AF';
    bold = true;
  } else if (badge === 'purple') {
    fillRgb = 'F3E8FF';
    fontRgb = '6B21A8';
    bold = true;
  } else if (badge === 'gray') {
    fillRgb = 'F1F5F9';
    fontRgb = '475569';
    bold = true;
  }

  return {
    fill: { patternType: 'solid', fgColor: { rgb: fillRgb } },
    font: { name: 'Calibri', sz: 10, bold, color: { rgb: fontRgb } },
    alignment: { horizontal: align, vertical: 'center', wrapText: false },
    border: BORDER_THIN,
    ...(numFmt ? { numFmt } : {}),
  };
}

function makeTotalStyle(
  align: 'left' | 'center' | 'right' = 'right',
  numFmt?: string,
  fontRgb = '0F2744'
) {
  return {
    fill: { patternType: 'solid', fgColor: { rgb: 'E0F2FE' } },
    font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: fontRgb } },
    alignment: { horizontal: align, vertical: 'center' },
    border: {
      top: { style: 'medium', color: { rgb: '0F2744' } },
      bottom: { style: 'double', color: { rgb: '0F2744' } },
      left: { style: 'thin', color: { rgb: 'CBD5E1' } },
      right: { style: 'thin', color: { rgb: 'CBD5E1' } },
    },
    ...(numFmt ? { numFmt } : {}),
  };
}

function nowBrStamp(): string {
  const n = new Date();
  return `${n.toLocaleDateString('pt-BR')} às ${String(n.getHours()).padStart(2, '0')}:${String(
    n.getMinutes()
  ).padStart(2, '0')}`;
}

function formatNumBr(n: number | undefined | null, dec = 2): string {
  return Number(n || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function setCell(
  ws: XLSX.WorkSheet,
  r: number,
  c: number,
  val: string | number | null | undefined,
  style: Record<string, unknown>
) {
  const addr = XLSX.utils.encode_cell({ r, c });
  if (val === null || val === undefined || val === '') {
    ws[addr] = { t: 's', v: '', s: style };
  } else if (typeof val === 'number') {
    ws[addr] = { t: 'n', v: val, s: style };
  } else {
    ws[addr] = { t: 's', v: String(sanitizeSpreadsheetCell(val) ?? ''), s: style };
  }
}

function fillMergedBanner(
  ws: XLSX.WorkSheet,
  merges: XLSX.Range[],
  r: number,
  maxCol: number,
  text: string,
  style: Record<string, unknown>
) {
  for (let c = 0; c <= maxCol; c++) {
    setCell(ws, r, c, c === 0 ? text : '', style);
  }
  merges.push({ s: { r, c: 0 }, e: { r, c: maxCol } });
}

function ratioToTone(ratio: number): BadgeTone {
  if (ratio >= 0.95) return 'green';
  if (ratio >= 0.9) return 'amber';
  return 'red';
}

// ============================================================================
// 1. EXCEL EXECUTIVO MULTI-ABAS (.XLSX) — COMPLETO OU OPERACIONAL HABITUAL
// ============================================================================

export function exportMedicaoPortoExcelExecutive(
  cycle: MedicaoCycle,
  lancamentos: BdLancamentoComputed[],
  dfResult: DfTableResult,
  valeResult: ValeComparisonResult,
  bdValeRaw: BdValeRow[],
  memoria: MemoriaCalculoConsolidado,
  mode: MedicaoExportMode = 'COMPLETO'
): void {
  const wb = XLSX.utils.book_new();
  const isCompleto = mode === 'COMPLETO';
  const emitidoEm = nowBrStamp();

  const okCount = memoria.rows.filter((r) => r.aderenciaConsideradaRatio >= 0.95).length;
  const glosaCount = memoria.rows.length - okCount;
  const totalHorasBdMin = lancamentos.reduce((s, l) => s + l.totalHorasMin, 0);
  const totalExecBdMin = lancamentos.reduce((s, l) => s + l.horasExecutadasMin, 0);

  // ────────────────────────────────────────────────────────────────────────────
  // ABA 1: RESUMO EXECUTIVO
  // ────────────────────────────────────────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const maxCol = isCompleto ? 7 : 5;
    let r = 0;

    fillMergedBanner(
      ws,
      merges,
      r++,
      maxCol,
      isCompleto
        ? 'BUSATO TRANSPORTES — RELATÓRIO EXECUTIVO DE FECHAMENTO CONTRATUAL PORTO'
        : 'BUSATO TRANSPORTES — BOLETIM EXECUTIVO OPERACIONAL DE MEDIÇÃO PORTO (HABITUAL)',
      STYLE_BANNER
    );
    fillMergedBanner(
      ws,
      merges,
      r++,
      maxCol,
      `Ciclo: ${cycle.fullLabel}   |   Dias de Medição: ${dfResult.diasMedicao} dias   |   Emitido em: ${emitidoEm}`,
      STYLE_SUBBANNER
    );
    r++;

    // Seção 1: Indicadores Executivos do Ciclo
    fillMergedBanner(ws, merges, r++, maxCol, '1. PLACAR EXECUTIVO DO FECHAMENTO', STYLE_SECTION);

    const kpiPairs: [string, string | number, BadgeTone | undefined, string | undefined][] = [
      ['Lançamentos Diários Apurados (BD)', lancamentos.length, 'blue', '#,##0'],
      ['Horas Totais Apontadas / Executadas', `${formatMinutesToHHMM(totalHorasBdMin)}h  /  ${formatMinutesToHHMM(totalExecBdMin)}h`, undefined, undefined],
      ['Horímetro Total Realizado no Ciclo', Number(memoria.totalHorimetroFrota.toFixed(2)), 'blue', '#,##0.00" h"'],
      ['Perdas / Indisponibilidade Total (DF)', formatMinutesToHHMMSS(dfResult.totalPerdasMin), dfResult.totalPerdasMin > 0 ? 'amber' : 'green', undefined],
      ['Aderência Média Contratual (DF %)', memoria.aderenciaMediaConsideradaRatio, ratioToTone(memoria.aderenciaMediaConsideradaRatio), '0.00%'],
      ['Equipamentos na Meta Contratual (≥ 95%)', `${okCount} Sem Glosa (100%)   |   ${glosaCount} Abaixo de 95%`, glosaCount > 0 ? 'amber' : 'green', undefined],
    ];

    if (isCompleto) {
      kpiPairs.push(
        ['Valor Esperado Frota (Base Cheia)', Number(memoria.totalEsperadoFrota.toFixed(2)), undefined, '"R$ "#,##0.00'],
        ['Descontos / Variação de Medição', Number(memoria.totalDescontosFrota.toFixed(2)), memoria.totalDescontosFrota > 0 ? 'amber' : 'green', '"R$ "#,##0.00'],
        ['Itens Complementares / Eventuais', Number(memoria.totalComplementares.toFixed(2)), undefined, '"R$ "#,##0.00'],
        ['VALOR TOTAL DO FECHAMENTO GERAL', Number(memoria.valorTotalFechamentoGeral.toFixed(2)), 'green', '"R$ "#,##0.00']
      );
    }

    for (let i = 0; i < kpiPairs.length; i += 2) {
      const left = kpiPairs[i];
      const right = kpiPairs[i + 1];
      const zebra = (i / 2) % 2 === 1;

      setCell(ws, r, 0, left[0], makeCellStyle(zebra, 'left', true));
      setCell(ws, r, 1, '', makeCellStyle(zebra, 'left', true));
      merges.push({ s: { r, c: 0 }, e: { r, c: 1 } });
      setCell(ws, r, 2, left[1], makeCellStyle(zebra, 'right', true, left[2], left[3]));

      if (right) {
        const rightStart = isCompleto ? 4 : 3;
        const rightValCol = maxCol;
        for (let c = rightStart; c < rightValCol; c++) {
          setCell(ws, r, c, c === rightStart ? right[0] : '', makeCellStyle(zebra, 'left', true));
        }
        if (rightValCol - 1 > rightStart) {
          merges.push({ s: { r, c: rightStart }, e: { r, c: rightValCol - 1 } });
        }
        setCell(ws, r, rightValCol, right[1], makeCellStyle(zebra, 'right', true, right[2], right[3]));
      }
      r++;
    }

    r++;

    // Seção 2: Consolidação por Grupo Contratual
    fillMergedBanner(
      ws,
      merges,
      r++,
      maxCol,
      '2. CONSOLIDAÇÃO POR GRUPO CONTRATUAL DE EQUIPAMENTOS',
      STYLE_SECTION
    );

    const grpHeaders = isCompleto
      ? [
          'Grupo Contratual',
          'Qtd. Equip.',
          'Horímetro Somado (h)',
          'Qnt Aderência Somada',
          'Aderência Média',
          'Valor Esperado (R$)',
          'Descontos / Variação (R$)',
          'Valor Fechamento (R$)',
        ]
      : [
          'Grupo Contratual',
          'Qtd. Equip.',
          'Horímetro Somado (h)',
          'Qnt Aderência Somada',
          'Aderência Média',
          'Status Meta 95%',
        ];

    grpHeaders.forEach((h, idx) => setCell(ws, r, idx, h, STYLE_TH));
    r++;

    memoria.grupos.forEach((g, idx) => {
      const zebra = idx % 2 === 1;
      const tone = ratioToTone(g.aderenciaMediaRatio);
      setCell(ws, r, 0, g.grupo, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, 1, g.qtdEquipamentos, makeCellStyle(zebra, 'center', false, undefined, '#,##0'));
      setCell(ws, r, 2, Number(g.horasSomadas.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '#,##0.00'));
      setCell(ws, r, 3, Number(g.qntAderenciaSomada.toFixed(3)), makeCellStyle(zebra, 'right', false, undefined, '0.000'));
      setCell(ws, r, 4, g.aderenciaMediaRatio, makeCellStyle(zebra, 'right', true, tone, '0.00%'));

      if (isCompleto) {
        setCell(ws, r, 5, Number(g.valorEsperadoGrupo.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 6, Number(g.descontosGrupo.toFixed(2)), makeCellStyle(zebra, 'right', false, g.descontosGrupo > 0 ? 'amber' : undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 7, Number(g.valorFechamentoGrupo.toFixed(2)), makeCellStyle(zebra, 'right', true, 'blue', '"R$ "#,##0.00'));
      } else {
        setCell(
          ws,
          r,
          5,
          g.aderenciaMediaRatio >= 0.95 ? 'NA META (≥ 95%)' : 'ATENÇÃO (< 95%)',
          makeCellStyle(zebra, 'center', true, tone)
        );
      }
      r++;
    });

    if (isCompleto && memoria.totalComplementares > 0) {
      setCell(ws, r, 0, 'ITENS COMPLEMENTARES / EVENTUAIS / CUSTO INDIRETO', makeCellStyle(false, 'left', true, 'purple'));
      for (let c = 1; c <= 6; c++) setCell(ws, r, c, '', makeCellStyle(false, 'center'));
      setCell(ws, r, 7, Number(memoria.totalComplementares.toFixed(2)), makeCellStyle(false, 'right', true, 'purple', '"R$ "#,##0.00'));
      r++;
    }

    // Total Geral Grupos
    const totalQntAder = memoria.rows.reduce((s, x) => s + x.qntAderencia, 0);
    setCell(ws, r, 0, 'TOTAL GERAL DO CICLO', makeTotalStyle('left'));
    setCell(ws, r, 1, memoria.rows.length, makeTotalStyle('center', '#,##0'));
    setCell(ws, r, 2, Number(memoria.totalHorimetroFrota.toFixed(2)), makeTotalStyle('right', '#,##0.00'));
    setCell(ws, r, 3, Number(totalQntAder.toFixed(3)), makeTotalStyle('right', '0.000'));
    setCell(ws, r, 4, memoria.aderenciaMediaConsideradaRatio, makeTotalStyle('right', '0.00%'));
    if (isCompleto) {
      setCell(ws, r, 5, Number(memoria.totalEsperadoFrota.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00'));
      setCell(ws, r, 6, Number(memoria.totalDescontosFrota.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00', '92400E'));
      setCell(ws, r, 7, Number(memoria.valorTotalFechamentoGeral.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00', '166534'));
    } else {
      setCell(
        ws,
        r,
        5,
        memoria.aderenciaMediaConsideradaRatio >= 0.95 ? 'DENTRO DA META' : 'ABAIXO DA META',
        makeTotalStyle('center')
      );
    }
    r += 2;

    // Seção 3: Resumo por Frente (MFE vs TPM)
    fillMergedBanner(ws, merges, r++, maxCol, '3. DESEMPENHO POR FRENTE CONTRATUAL (MFE × TPM)', STYLE_SECTION);
    const frentesHeaders = isCompleto
      ? ['Frente', 'Qtd. Linhas', 'Horímetro (h)', 'Perdas Apuradas', 'Aderência Média', 'Abaixo 95%', 'Esperado (R$)', 'Fechamento (R$)']
      : ['Frente', 'Qtd. Linhas', 'Horímetro (h)', 'Perdas Apuradas', 'Aderência Média', 'Linhas Abaixo 95%'];
    frentesHeaders.forEach((h, idx) => setCell(ws, r, idx, h, STYLE_TH));
    r++;

    (['MFE', 'TPM'] as const).forEach((fr, idx) => {
      const mRows = memoria.rows.filter((x) => x.frente === fr);
      const hor = mRows.reduce((s, x) => s + x.somaHorimetro, 0);
      const perd = mRows.reduce((s, x) => s + x.somaManutMin, 0);
      const ader = mRows.length > 0 ? mRows.reduce((s, x) => s + x.aderenciaConsideradaRatio, 0) / mRows.length : 1;
      const abx = mRows.filter((x) => x.aderenciaConsideradaRatio < 0.95).length;
      const esp = mRows.reduce((s, x) => s + x.valorEsperado, 0);
      const fech = mRows.reduce((s, x) => s + x.valorFechamento, 0);
      const zebra = idx % 2 === 1;

      setCell(ws, r, 0, `Frente ${fr}`, makeCellStyle(zebra, 'left', true, fr === 'TPM' ? 'purple' : 'blue'));
      setCell(ws, r, 1, mRows.length, makeCellStyle(zebra, 'center', true, undefined, '#,##0'));
      setCell(ws, r, 2, Number(hor.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '#,##0.00'));
      setCell(ws, r, 3, formatMinutesToHHMMSS(perd), makeCellStyle(zebra, 'right', false));
      setCell(ws, r, 4, ader, makeCellStyle(zebra, 'right', true, ratioToTone(ader), '0.00%'));
      setCell(ws, r, 5, abx, makeCellStyle(zebra, 'center', true, abx > 0 ? 'red' : 'green', '#,##0'));
      if (isCompleto) {
        setCell(ws, r, 6, Number(esp.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 7, Number(fech.toFixed(2)), makeCellStyle(zebra, 'right', true, undefined, '"R$ "#,##0.00'));
      }
      r++;
    });

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 1, c: maxCol } });
    ws['!merges'] = merges;
    ws['!cols'] = isCompleto
      ? [{ wch: 36 }, { wch: 13 }, { wch: 20 }, { wch: 20 }, { wch: 16 }, { wch: 20 }, { wch: 22 }, { wch: 24 }]
      : [{ wch: 38 }, { wch: 14 }, { wch: 22 }, { wch: 22 }, { wch: 18 }, { wch: 22 }];
    ws['!rows'] = [{ hpt: 28 }, { hpt: 20 }];
    XLSX.utils.book_append_sheet(wb, ws, 'Resumo Executivo');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // ABA 2: MEMORIAL DE CÁLCULO (Cabeçalho na Linha 2 p/ 100% compatibilidade de re-importação)
  // ────────────────────────────────────────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];

    const headers = isCompleto
      ? [
          'FROTA (QQP)',
          'Turno',
          'Frente',
          'Soma de Manut.',
          'Soma de Horí.',
          'Meta de Horas Mês',
          'Horas Trabalhadas Mês',
          'Aderência Busato',
          'Aderência VALE',
          'Aderência',
          'Qnt Aderência',
          'Valor Unitário EQ (R$)',
          'Valor Unitário HR (R$)',
          'Valor Unitário EQ Real (R$)',
          'Valor Medição HR Real (R$)',
          'Valor Unitário MO (R$)',
          'Valor Medição HR Cheia (R$)',
          'Valor Medição MO Real (R$)',
          'Valor Esperado (R$)',
          'Valor Fechamento (R$)',
          'Descontos (R$)',
          'GRUPOS',
        ]
      : [
          'FROTA (QQP)',
          'Turno',
          'Frente',
          'Soma de Manut.',
          'Soma de Horí.',
          'Meta de Horas Mês',
          'Horas Trabalhadas Mês',
          'Aderência',
          'Qnt Aderência',
          'Status Regra 95%',
          'GRUPOS',
        ];

    const maxCol = headers.length - 1;

    // Linha 1 (r=0): Banner Corporativo
    fillMergedBanner(
      ws,
      merges,
      0,
      maxCol,
      `MEMORIAL DE CÁLCULO ${isCompleto ? 'CONTRATUAL' : 'HABITUAL'} — ${cycle.fullLabel.toUpperCase()}`,
      STYLE_BANNER
    );

    // Linha 2 (r=1): Cabeçalhos (mantém A2="FROTA (QQP)" p/ reimportação automática!)
    headers.forEach((h, idx) => setCell(ws, 1, idx, h, STYLE_TH));

    let r = 2;
    memoria.rows.forEach((m, idx) => {
      const zebra = idx % 2 === 1;
      const tone = ratioToTone(m.aderenciaConsideradaRatio);

      setCell(ws, r, 0, m.tipoQqp, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, 1, m.turno, makeCellStyle(zebra, 'center'));
      setCell(ws, r, 2, m.frente, makeCellStyle(zebra, 'center', true, m.frente === 'TPM' ? 'purple' : 'blue'));
      setCell(ws, r, 3, formatMinutesToHHMMSS(m.somaManutMin), makeCellStyle(zebra, 'right', m.somaManutMin > 0, m.somaManutMin > 0 ? 'amber' : undefined));
      setCell(ws, r, 4, Number(m.somaHorimetro.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '#,##0.00'));
      setCell(ws, r, 5, formatMinutesToHHMMSS(m.metaHorasMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, 6, formatMinutesToHHMMSS(m.horasTrabalhadasMin), makeCellStyle(zebra, 'right'));

      if (isCompleto) {
        setCell(ws, r, 7, m.aderenciaBusatoRatio, makeCellStyle(zebra, 'right', false, undefined, '0.00%'));
        setCell(
          ws,
          r,
          8,
          m.aderenciaValeRatio !== null ? m.aderenciaValeRatio : '-',
          makeCellStyle(zebra, 'right', false, undefined, m.aderenciaValeRatio !== null ? '0.00%' : undefined)
        );
        setCell(ws, r, 9, m.aderenciaConsideradaRatio, makeCellStyle(zebra, 'right', true, tone, '0.00%'));
        setCell(ws, r, 10, Number(m.qntAderencia.toFixed(3)), makeCellStyle(zebra, 'right', true, tone, '0.000'));
        setCell(ws, r, 11, Number(m.valorUnitEq.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 12, Number(m.valorUnitHr.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 13, Number(m.valorEqReal.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 14, Number(m.valorMedicaoHrReal.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 15, Number(m.valorUnitMo.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 16, Number(m.valorMedicaoHrCheia.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 17, Number(m.valorMedicaoMoReal.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 18, Number(m.valorEsperado.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 19, Number(m.valorFechamento.toFixed(2)), makeCellStyle(zebra, 'right', true, 'blue', '"R$ "#,##0.00'));
        setCell(ws, r, 20, Number(m.descontosVariacao.toFixed(2)), makeCellStyle(zebra, 'right', false, m.descontosVariacao > 0 ? 'amber' : undefined, '"R$ "#,##0.00'));
        setCell(ws, r, 21, m.grupo, makeCellStyle(zebra, 'left', false));
      } else {
        setCell(ws, r, 7, m.aderenciaConsideradaRatio, makeCellStyle(zebra, 'right', true, tone, '0.00%'));
        setCell(ws, r, 8, Number(m.qntAderencia.toFixed(3)), makeCellStyle(zebra, 'right', true, tone, '0.000'));
        setCell(
          ws,
          r,
          9,
          m.aderenciaConsideradaRatio >= 0.95 ? 'TAXA CHEIA (1,000)' : 'COM GLOSA (< 95%)',
          makeCellStyle(zebra, 'center', true, tone)
        );
        setCell(ws, r, 10, m.grupo, makeCellStyle(zebra, 'left', false));
      }
      r++;
    });

    if (isCompleto) {
      for (const comp of memoria.itensComplementares) {
        if (!comp.valor && comp.categoria === 'CUSTO_INDIRETO') continue;
        setCell(ws, r, 0, comp.descricao, makeCellStyle(false, 'left', true, 'gray'));
        for (let c = 1; c <= 18; c++) {
          setCell(ws, r, c, c === 4 && comp.horas ? comp.horas : '', makeCellStyle(false, 'right'));
        }
        setCell(ws, r, 19, Number((comp.valor || 0).toFixed(2)), makeCellStyle(false, 'right', true, 'purple', '"R$ "#,##0.00'));
        setCell(ws, r, 20, '', makeCellStyle(false, 'right'));
        setCell(ws, r, 21, comp.categoria, makeCellStyle(false, 'left', true, 'gray'));
        r++;
      }
    }

    // Linha TOTAL FECHAMENTO
    const totalManutMin = memoria.rows.reduce((s, x) => s + x.somaManutMin, 0);
    const totalMetaMin = memoria.rows.reduce((s, x) => s + x.metaHorasMin, 0);
    const totalTrabMin = memoria.rows.reduce((s, x) => s + x.horasTrabalhadasMin, 0);
    const totalQntAd = memoria.rows.reduce((s, x) => s + x.qntAderencia, 0);

    setCell(ws, r, 0, `TOTAL FECHAMENTO (${cycle.shortRangeLabel})`, makeTotalStyle('left'));
    setCell(ws, r, 1, `${memoria.rows.length} eq.`, makeTotalStyle('center'));
    setCell(ws, r, 2, '', makeTotalStyle('center'));
    setCell(ws, r, 3, formatMinutesToHHMMSS(totalManutMin), makeTotalStyle('right'));
    setCell(ws, r, 4, Number(memoria.totalHorimetroFrota.toFixed(2)), makeTotalStyle('right', '#,##0.00'));
    setCell(ws, r, 5, formatMinutesToHHMMSS(totalMetaMin), makeTotalStyle('right'));
    setCell(ws, r, 6, formatMinutesToHHMMSS(totalTrabMin), makeTotalStyle('right'));

    if (isCompleto) {
      setCell(ws, r, 7, memoria.aderenciaMediaBusatoRatio, makeTotalStyle('right', '0.00%'));
      setCell(
        ws,
        r,
        8,
        memoria.aderenciaMediaValeRatio !== null ? memoria.aderenciaMediaValeRatio : '-',
        makeTotalStyle('right', memoria.aderenciaMediaValeRatio !== null ? '0.00%' : undefined)
      );
      setCell(ws, r, 9, memoria.aderenciaMediaConsideradaRatio, makeTotalStyle('right', '0.00%'));
      setCell(ws, r, 10, Number(totalQntAd.toFixed(3)), makeTotalStyle('right', '0.000'));
      setCell(ws, r, 11, '', makeTotalStyle('right'));
      setCell(ws, r, 12, '', makeTotalStyle('right'));
      setCell(ws, r, 13, Number(memoria.totalLocacaoEqReal.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00'));
      setCell(ws, r, 14, Number(memoria.totalLocacaoHrReal.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00'));
      setCell(ws, r, 15, '', makeTotalStyle('right'));
      setCell(ws, r, 16, '', makeTotalStyle('right'));
      setCell(ws, r, 17, Number(memoria.totalMaoDeObraReal.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00'));
      setCell(ws, r, 18, Number(memoria.totalEsperadoFrota.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00'));
      setCell(ws, r, 19, Number(memoria.valorTotalFechamentoGeral.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00', '166534'));
      setCell(ws, r, 20, Number(memoria.totalDescontosFrota.toFixed(2)), makeTotalStyle('right', '"R$ "#,##0.00', '92400E'));
      setCell(ws, r, 21, 'TOTAL GERAL', makeTotalStyle('center'));
    } else {
      setCell(ws, r, 7, memoria.aderenciaMediaConsideradaRatio, makeTotalStyle('right', '0.00%'));
      setCell(ws, r, 8, Number(totalQntAd.toFixed(3)), makeTotalStyle('right', '0.000'));
      setCell(ws, r, 9, `${okCount}/${memoria.rows.length} NA META`, makeTotalStyle('center'));
      setCell(ws, r, 10, 'TOTAL GERAL', makeTotalStyle('center'));
    }

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: maxCol } });
    ws['!merges'] = merges;
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 1, c: 0 }, e: { r, c: maxCol } }) };
    ws['!rows'] = [{ hpt: 28 }, { hpt: 26 }];
    ws['!cols'] = isCompleto
      ? [
          { wch: 50 },
          { wch: 8 },
          { wch: 8 },
          { wch: 14 },
          { wch: 14 },
          { wch: 16 },
          { wch: 18 },
          { wch: 14 },
          { wch: 14 },
          { wch: 13 },
          { wch: 13 },
          { wch: 18 },
          { wch: 16 },
          { wch: 20 },
          { wch: 20 },
          { wch: 18 },
          { wch: 20 },
          { wch: 20 },
          { wch: 18 },
          { wch: 22 },
          { wch: 17 },
          { wch: 25 },
        ]
      : [
          { wch: 50 },
          { wch: 8 },
          { wch: 9 },
          { wch: 15 },
          { wch: 15 },
          { wch: 17 },
          { wch: 19 },
          { wch: 14 },
          { wch: 14 },
          { wch: 18 },
          { wch: 25 },
        ];
    XLSX.utils.book_append_sheet(wb, ws, 'Memorial de Cálculo');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // ABA 3: DF - SOMENTE (Matriz Diária 21..20 + Franquia 5% e Aderência)
  // ────────────────────────────────────────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];

    const fixedStartHeaders = ['Tipo | QQP', 'LOCAL', 'TURNO'];
    const dayHeaders = cycle.dates.map((dt) => formatShortDayMonth(dt));
    const fixedEndHeaders = [
      'Horas dia',
      'Total de horas (Meta)',
      'Limite Perda 5%',
      'Perdas horas',
      'RESTANTE EM 95%',
      'RESTANTE TOTAL',
      '% Saldo 95%',
      'ADERÊNCIA TOTAL',
    ];
    const allHeaders = [...fixedStartHeaders, ...dayHeaders, ...fixedEndHeaders];
    const maxCol = allHeaders.length - 1;

    // Mantém cabeçalho na linha 1 (r=0) com A2..A35 contendo o QQP e C2..C35 contendo 12h/24h (compatível c/ reimportação!)
    allHeaders.forEach((h, idx) => setCell(ws, 0, idx, h, STYLE_TH));

    let r = 1;
    dfResult.rows.forEach((row, idx) => {
      const zebra = idx % 2 === 1;
      const tone = ratioToTone(row.aderenciaTotalRatio);
      let c = 0;
      setCell(ws, r, c++, row.tipoQqp, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, c++, row.frente, makeCellStyle(zebra, 'center', true, row.frente === 'TPM' ? 'purple' : 'blue'));
      setCell(ws, r, c++, row.regimeDf, makeCellStyle(zebra, 'center'));

      for (const dt of cycle.dates) {
        const loss = row.perdasPorDiaMin[dt] || 0;
        setCell(
          ws,
          r,
          c++,
          loss > 0 ? formatMinutesToHHMM(loss, false) : '',
          makeCellStyle(zebra, 'center', loss > 0, loss > 0 ? 'red' : undefined)
        );
      }

      setCell(ws, r, c++, formatMinutesToHHMM(row.horasDiaMin), makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, formatMinutesToHHMMSS(row.totalHorasMetaMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMMSS(row.limitePerda5PctMin), makeCellStyle(zebra, 'right', false, 'purple'));
      setCell(ws, r, c++, formatMinutesToHHMMSS(row.perdasMin), makeCellStyle(zebra, 'right', row.perdasMin > 0, row.perdasMin > 0 ? 'amber' : undefined));
      setCell(ws, r, c++, formatMinutesToHHMMSS(row.restanteEm95Min), makeCellStyle(zebra, 'right', true, row.restanteEm95Min < 0 ? 'red' : 'green'));
      setCell(ws, r, c++, formatMinutesToHHMMSS(row.restanteTotalMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, row.saldoLimite95Ratio, makeCellStyle(zebra, 'right', false, row.saldoLimite95Ratio < 0 ? 'red' : undefined, '0%'));
      setCell(ws, r, c++, row.aderenciaTotalRatio, makeCellStyle(zebra, 'right', true, tone, '0.00%'));
      r++;
    });

    // Linha Total DF
    let tc = 0;
    const totLim5 = dfResult.rows.reduce((s, x) => s + x.limitePerda5PctMin, 0);
    const totRest95 = totLim5 - dfResult.totalPerdasMin;
    setCell(ws, r, tc++, `CONSOLIDADO FROTA (${dfResult.rows.length} LINHAS)`, makeTotalStyle('left'));
    setCell(ws, r, tc++, '', makeTotalStyle('center'));
    setCell(ws, r, tc++, '', makeTotalStyle('center'));
    for (const dt of cycle.dates) {
      const daySum = dfResult.rows.reduce((s, x) => s + (x.perdasPorDiaMin[dt] || 0), 0);
      setCell(ws, r, tc++, daySum > 0 ? formatMinutesToHHMM(daySum, false) : '', makeTotalStyle('center'));
    }
    setCell(ws, r, tc++, '', makeTotalStyle('center'));
    setCell(ws, r, tc++, formatMinutesToHHMMSS(dfResult.totalMetaMin), makeTotalStyle('right'));
    setCell(ws, r, tc++, formatMinutesToHHMMSS(totLim5), makeTotalStyle('right'));
    setCell(ws, r, tc++, formatMinutesToHHMMSS(dfResult.totalPerdasMin), makeTotalStyle('right', undefined, '92400E'));
    setCell(ws, r, tc++, formatMinutesToHHMMSS(totRest95), makeTotalStyle('right', undefined, totRest95 < 0 ? '991B1B' : '166534'));
    setCell(ws, r, tc++, formatMinutesToHHMMSS(dfResult.totalTrabalhadoMin), makeTotalStyle('right'));
    setCell(ws, r, tc++, totLim5 > 0 ? totRest95 / totLim5 : 1, makeTotalStyle('right', '0%'));
    setCell(ws, r, tc++, dfResult.mediaAderenciaRatio, makeTotalStyle('right', '0.00%'));

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: maxCol } });
    ws['!merges'] = merges;
    ws['!rows'] = [{ hpt: 26 }];
    ws['!cols'] = [
      { wch: 48 },
      { wch: 8 },
      { wch: 8 },
      ...cycle.dates.map(() => ({ wch: 6.5 })),
      { wch: 10 },
      { wch: 16 },
      { wch: 15 },
      { wch: 14 },
      { wch: 16 },
      { wch: 15 },
      { wch: 11 },
      { wch: 15 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'DF - somente');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // ABA 4: BD (Lançamentos Diários — Cabeçalho na Linha 1 p/ reimportação direta)
  // ────────────────────────────────────────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const bdHeaders = [
      'O.S + COMPLEMENTAR',
      'PDE',
      'Tipo | QQP',
      'Placa / Tag',
      'Matrícula',
      'Data',
      'Hora Inicial',
      'Hora Final',
      'H.E 50%',
      'H.E 100%',
      'Intervalo',
      'Manut.',
      'Desvios/Atrasos',
      'Subtotal',
      'Total Horas',
      'Horímetro Inicial',
      'Horímetro Final',
      'Horímetro Realizado',
      'Horímetro Disponível',
      'CC / PA Vale',
      'Local Vale',
      'Observação',
      '% Aderência',
      'h/exec',
    ];
    const maxCol = bdHeaders.length - 1;
    bdHeaders.forEach((h, idx) => setCell(ws, 0, idx, h, STYLE_TH));

    let r = 1;
    lancamentos.forEach((l, idx) => {
      const zebra = idx % 2 === 1;
      const hasLoss = l.perdaTotalMin > 0;
      const tone = ratioToTone(l.aderenciaLinhaRatio);

      setCell(ws, r, 0, l.os, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, 1, l.pde, makeCellStyle(zebra, 'center'));
      setCell(ws, r, 2, l.tipoQqp, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, 3, l.placaTag, makeCellStyle(zebra, 'center', true));
      setCell(ws, r, 4, l.matricula, makeCellStyle(zebra, 'center'));
      setCell(ws, r, 5, formatIsoToBr(l.data), makeCellStyle(zebra, 'center'));
      setCell(ws, r, 6, l.horaInicial, makeCellStyle(zebra, 'center'));
      setCell(ws, r, 7, l.horaFinal, makeCellStyle(zebra, 'center'));
      setCell(ws, r, 8, l.horaExtra50 || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, 9, l.horaExtra100 || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, 10, l.intervalo || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, 11, l.manutencao || '', makeCellStyle(zebra, 'center', Boolean(l.manutencao), l.manutencao ? 'amber' : undefined));
      setCell(ws, r, 12, l.desviosAtrasos || '', makeCellStyle(zebra, 'center', hasLoss, hasLoss ? 'red' : undefined));
      setCell(ws, r, 13, formatMinutesToHHMM(l.subtotalMin), makeCellStyle(zebra, 'center'));
      setCell(ws, r, 14, formatMinutesToHHMM(l.totalHorasMin), makeCellStyle(zebra, 'center', true));
      setCell(ws, r, 15, l.horimetroInicial ?? '', makeCellStyle(zebra, 'right', false, undefined, l.horimetroInicial != null ? '#,##0.0' : undefined));
      setCell(ws, r, 16, l.horimetroFinal ?? '', makeCellStyle(zebra, 'right', false, undefined, l.horimetroFinal != null ? '#,##0.0' : undefined));
      setCell(ws, r, 17, Number(l.horimetroRealizado.toFixed(2)), makeCellStyle(zebra, 'right', true, 'blue', '#,##0.00'));
      setCell(ws, r, 18, Number(l.horimetroDisponivel.toFixed(2)), makeCellStyle(zebra, 'right', false, undefined, '#,##0.00'));
      setCell(ws, r, 19, l.ccVale || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, 20, l.localVale || '', makeCellStyle(zebra, 'left'));
      setCell(ws, r, 21, l.observacao || '', makeCellStyle(zebra, 'left'));
      setCell(ws, r, 22, l.aderenciaLinhaRatio, makeCellStyle(zebra, 'right', true, tone, '0.00%'));
      setCell(ws, r, 23, formatMinutesToHHMM(l.horasExecutadasMin), makeCellStyle(zebra, 'center', true));
      r++;
    });

    if (lancamentos.length === 0) {
      setCell(ws, r++, 0, 'Nenhum lançamento BD registrado neste ciclo.', makeCellStyle(false, 'left'));
    } else {
      const sumHor = lancamentos.reduce((s, l) => s + l.horimetroRealizado, 0);
      const sumDesv = lancamentos.reduce((s, l) => s + l.desviosMin, 0);
      const avgAd = lancamentos.reduce((s, l) => s + l.aderenciaLinhaRatio, 0) / lancamentos.length;
      setCell(ws, r, 0, `TOTAL BD (${lancamentos.length} LANÇAMENTOS)`, makeTotalStyle('left'));
      for (let c = 1; c <= 23; c++) setCell(ws, r, c, '', makeTotalStyle('center'));
      setCell(ws, r, 12, formatMinutesToHHMM(sumDesv), makeTotalStyle('center', undefined, '991B1B'));
      setCell(ws, r, 14, formatMinutesToHHMM(totalHorasBdMin), makeTotalStyle('center'));
      setCell(ws, r, 17, Number(sumHor.toFixed(2)), makeTotalStyle('right', '#,##0.00'));
      setCell(ws, r, 22, avgAd, makeTotalStyle('right', '0.00%'));
      setCell(ws, r, 23, formatMinutesToHHMM(totalExecBdMin), makeTotalStyle('center'));
    }

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: maxCol } });
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(1, r - 1), c: maxCol } }) };
    ws['!rows'] = [{ hpt: 25 }];
    ws['!cols'] = [
      { wch: 20 },
      { wch: 10 },
      { wch: 48 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 11 },
      { wch: 11 },
      { wch: 9 },
      { wch: 9 },
      { wch: 10 },
      { wch: 10 },
      { wch: 14 },
      { wch: 10 },
      { wch: 11 },
      { wch: 14 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 20 },
      { wch: 28 },
      { wch: 12 },
      { wch: 11 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'BD');
  }

  // ────────────────────────────────────────────────────────────────────────────
  // ABA 5 & 6: CONCILIAÇÃO VALE & BD REAL (quando houver BD Vale importado)
  // ────────────────────────────────────────────────────────────────────────────
  if (valeResult.byOs.length > 0 && bdValeRaw.length > 0) {
    const wsConc: XLSX.WorkSheet = {};
    const concHeaders = [
      'Status Conciliação',
      'O.S.',
      'Data',
      'Equipamento (QQP)',
      'Placa Busato',
      'Exec. Busato',
      'Perda Busato',
      'Prog. Vale',
      'Exec. Vale',
      'Perda Vale',
      'Diferença Exec.',
      'Status Vale',
      'Justificativa Vale',
    ];
    concHeaders.forEach((h, idx) => setCell(wsConc, 0, idx, h, STYLE_TH));
    valeResult.byOs.forEach((c, idx) => {
      const r = idx + 1;
      const zebra = idx % 2 === 1;
      const tone: BadgeTone =
        c.statusConciliacao === 'OK'
          ? 'green'
          : c.statusConciliacao === 'DIVERGENCIA_HORAS'
          ? 'amber'
          : 'red';
      setCell(wsConc, r, 0, c.statusConciliacao, makeCellStyle(zebra, 'center', true, tone));
      setCell(wsConc, r, 1, c.osDisplay, makeCellStyle(zebra, 'left', true));
      setCell(wsConc, r, 2, formatIsoToBr(c.data), makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 3, c.equipamento, makeCellStyle(zebra, 'left'));
      setCell(wsConc, r, 4, c.placaBusato, makeCellStyle(zebra, 'center', true));
      setCell(wsConc, r, 5, formatMinutesToHHMM(c.horasBusatoExecMin), makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 6, formatMinutesToHHMM(c.perdaBusatoMin), makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 7, formatMinutesToHHMM(c.horasValeProgMin), makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 8, formatMinutesToHHMM(c.horasValeExecMin), makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 9, formatMinutesToHHMM(c.perdaValeMin), makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 10, formatMinutesToHHMM(c.diffExecMin), makeCellStyle(zebra, 'center', c.diffExecMin !== 0, c.diffExecMin !== 0 ? 'amber' : undefined));
      setCell(wsConc, r, 11, c.aderenciaValeStatus, makeCellStyle(zebra, 'center'));
      setCell(wsConc, r, 12, c.justificativaVale, makeCellStyle(zebra, 'left'));
    });
    wsConc['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: valeResult.byOs.length, c: concHeaders.length - 1 },
    });
    wsConc['!autofilter'] = { ref: wsConc['!ref'] };
    wsConc['!cols'] = [
      { wch: 18 },
      { wch: 22 },
      { wch: 12 },
      { wch: 48 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 14 },
      { wch: 14 },
      { wch: 32 },
    ];
    XLSX.utils.book_append_sheet(wb, wsConc, 'Conciliação Vale');
  }

  if (bdValeRaw.length > 0) {
    const wsVale: XLSX.WorkSheet = {};
    const vHeaders = [
      'OS',
      'Tipo',
      'Dono',
      'GA',
      'Data',
      'Hora Início',
      'Hora Fim',
      'Duração',
      'Lib. Parcial',
      'Justificativa Lib.',
      'Equipamento',
      'Início Execução',
      'Final Execução',
      'Duração Exec.',
      'Aderência',
      '% Aderência Vale',
    ];
    vHeaders.forEach((h, idx) => setCell(wsVale, 0, idx, h, STYLE_TH));
    bdValeRaw.forEach((v, idx) => {
      const r = idx + 1;
      const zebra = idx % 2 === 1;
      setCell(wsVale, r, 0, v.os, makeCellStyle(zebra, 'center', true));
      setCell(wsVale, r, 1, v.tipo, makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 2, v.dono, makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 3, v.ga, makeCellStyle(zebra, 'left'));
      setCell(wsVale, r, 4, formatIsoToBr(v.dataProg), makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 5, v.horaInicioProg, makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 6, v.horaFimProg, makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 7, formatMinutesToHHMM(v.duracaoProgMin), makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 8, formatMinutesToHHMM(v.duracaoLibParcialMin, false), makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 9, v.justificativaLibParcial || '', makeCellStyle(zebra, 'left'));
      setCell(wsVale, r, 10, v.equipamento, makeCellStyle(zebra, 'left', true));
      setCell(wsVale, r, 11, v.inicioExec, makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 12, v.fimExec, makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 13, formatMinutesToHHMM(v.duracaoExecMin), makeCellStyle(zebra, 'center'));
      setCell(wsVale, r, 14, v.aderenciaStatus, makeCellStyle(zebra, 'center'));
      if (v.hasAderenciaValor === false) {
        setCell(wsVale, r, 15, '-', makeCellStyle(zebra, 'center', true, 'purple'));
      } else {
        setCell(
          wsVale,
          r,
          15,
          v.aderenciaRatio,
          makeCellStyle(zebra, 'right', true, ratioToTone(v.aderenciaRatio), '0.00%')
        );
      }
    });
    wsVale['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: bdValeRaw.length, c: vHeaders.length - 1 },
    });
    wsVale['!autofilter'] = { ref: wsVale['!ref'] };
    wsVale['!cols'] = [
      { wch: 15 },
      { wch: 10 },
      { wch: 10 },
      { wch: 24 },
      { wch: 12 },
      { wch: 11 },
      { wch: 11 },
      { wch: 10 },
      { wch: 11 },
      { wch: 26 },
      { wch: 48 },
      { wch: 13 },
      { wch: 13 },
      { wch: 12 },
      { wch: 12 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsVale, 'BD Real');
  }

  const suffix = isCompleto ? 'Executivo' : 'Operacional_Habitual';
  XLSX.writeFile(wb, `Fechamento_Medicao_Porto_${cycle.key}_${suffix}.xlsx`);
}

// ============================================================================
// 2. RELATÓRIO EXECUTIVO EM PDF A4 PAISAGEM (.PDF) — COMPLETO OU OPERACIONAL
// ============================================================================

export async function exportMedicaoPortoPdfExecutive(
  cycle: MedicaoCycle,
  lancamentos: BdLancamentoComputed[],
  dfResult: DfTableResult,
  memoria: MemoriaCalculoConsolidado,
  mode: MedicaoExportMode = 'COMPLETO'
): Promise<void> {
  const isCompleto = mode === 'COMPLETO';
  const logoBase64 = await getBusatoLogoBase64();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const emitidoEm = nowBrStamp();

  const drawPageHeader = (subtitleRight?: string) => {
    doc.setFillColor(15, 39, 68);
    doc.rect(0, 0, pageW, 20, 'F');
    doc.setFillColor(26, 138, 122);
    doc.rect(0, 20, pageW, 2.2, 'F');

    let textX = 12;
    if (logoBase64) {
      try {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(10, 3, 28, 14, 1.5, 1.5, 'F');
        doc.addImage(logoBase64, 'PNG', 11.5, 4.2, 25, 11.5);
        textX = 42;
      } catch {
        textX = 12;
      }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(
      isCompleto
        ? 'BUSATO TRANSPORTES — FECHAMENTO CONTRATUAL DE MEDIÇÃO PORTO'
        : 'BUSATO TRANSPORTES — BOLETIM OPERACIONAL DE MEDIÇÃO PORTO (HABITUAL)',
      textX,
      9.5
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Ciclo: ${cycle.fullLabel}  •  Dias no Ciclo: ${dfResult.diasMedicao}  •  Emitido em ${emitidoEm}`,
      textX,
      15.5
    );

    if (subtitleRight) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(110, 231, 183);
      doc.text(subtitleRight, pageW - 12, 12.5, { align: 'right' });
    }
  };

  const okCount = memoria.rows.filter((r) => r.aderenciaConsideradaRatio >= 0.95).length;
  const glosaCount = memoria.rows.length - okCount;
  const metaOk = memoria.aderenciaMediaConsideradaRatio >= 0.95;

  // ── PÁGINA 1: PLACAR EXECUTIVO & RESUMO POR GRUPOS CONTRATUAIS ──
  drawPageHeader(isCompleto ? 'VISÃO EXECUTIVA & FINANCEIRA' : 'VISÃO OPERACIONAL & ADERÊNCIA');

  const kpiCards = isCompleto
    ? [
        {
          label: 'FECHAMENTO TOTAL DO CICLO',
          val: formatCurrencyBRL(memoria.valorTotalFechamentoGeral),
          sub: `Esperado: ${formatCurrencyBRL(memoria.totalEsperadoFrota)}`,
          accent: [22, 163, 74] as const,
        },
        {
          label: 'ADERÊNCIA MÉDIA (DF %)',
          val: formatPct(memoria.aderenciaMediaConsideradaRatio),
          sub: `${okCount} na meta (≥95%) • ${glosaCount} <95%`,
          accent: metaOk ? ([22, 163, 74] as const) : ([220, 38, 38] as const),
        },
        {
          label: 'HORÍMETRO REALIZADO FROTA',
          val: `${formatNumBr(memoria.totalHorimetroFrota, 1)} h`,
          sub: `${lancamentos.length} lançamentos BD no ciclo`,
          accent: [2, 132, 199] as const,
        },
        {
          label: 'PERDAS / DESCONTOS',
          val: formatCurrencyBRL(memoria.totalDescontosFrota),
          sub: `Indisp. DF: ${formatMinutesToHHMM(dfResult.totalPerdasMin)}h`,
          accent: memoria.totalDescontosFrota > 0 ? ([217, 119, 6] as const) : ([22, 163, 74] as const),
        },
      ]
    : [
        {
          label: 'ADERÊNCIA MÉDIA (DF %)',
          val: formatPct(memoria.aderenciaMediaConsideradaRatio),
          sub: metaOk ? 'DENTRO DA META (≥ 95%)' : 'ATENÇÃO: ABAIXO DE 95%',
          accent: metaOk ? ([22, 163, 74] as const) : ([220, 38, 38] as const),
        },
        {
          label: 'HORAS TRABALHADAS MÊS',
          val: `${formatMinutesToHHMM(dfResult.totalTrabalhadoMin)} h`,
          sub: `Meta Mês: ${formatMinutesToHHMM(dfResult.totalMetaMin)} h`,
          accent: [15, 39, 68] as const,
        },
        {
          label: 'HORÍMETRO REALIZADO FROTA',
          val: `${formatNumBr(memoria.totalHorimetroFrota, 1)} h`,
          sub: `${lancamentos.length} lançamentos diários BD`,
          accent: [2, 132, 199] as const,
        },
        {
          label: 'PERDAS DF • STATUS 95%',
          val: `${formatMinutesToHHMM(dfResult.totalPerdasMin)} h`,
          sub: `${okCount} equipamentos OK  •  ${glosaCount} <95%`,
          accent: glosaCount > 0 ? ([217, 119, 6] as const) : ([22, 163, 74] as const),
        },
      ];

  const cardW = (pageW - 24 - 12) / 4;
  kpiCards.forEach((c, idx) => {
    const x = 12 + idx * (cardW + 4);
    const y = 26;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, cardW, 20, 1.8, 1.8, 'FD');
    doc.setFillColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.rect(x, y, 1.8, 20, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 4.5, y + 5.2);

    doc.setFontSize(12);
    doc.setTextColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.text(c.val, x + 4.5, y + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(c.sub, x + 4.5, y + 17.5);
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 39, 68);
  doc.text('1. RESUMO CONSOLIDADO POR GRUPO CONTRATUAL DE EQUIPAMENTOS', 12, 53);

  const totalQntAd = memoria.rows.reduce((s, x) => s + x.qntAderencia, 0);

  autoTable(doc, {
    startY: 55.5,
    margin: { left: 12, right: 12 },
    head: [
      isCompleto
        ? [
            'Grupo Contratual',
            'Equip.',
            'Horímetro (h)',
            'Qnt Aderência',
            'Aderência Média',
            'Valor Esperado',
            'Descontos / Var.',
            'Valor Fechamento',
          ]
        : [
            'Grupo Contratual',
            'Qtd. Equipamentos',
            'Horímetro Somado (h)',
            'Qnt Aderência Somada',
            'Aderência Média (%)',
            'Status Meta Contratual',
          ],
    ],
    body: [
      ...memoria.grupos.map((g) =>
        isCompleto
          ? [
              g.grupo,
              g.qtdEquipamentos,
              formatNumBr(g.horasSomadas, 2),
              formatNumBr(g.qntAderenciaSomada, 3),
              formatPct(g.aderenciaMediaRatio),
              formatCurrencyBRL(g.valorEsperadoGrupo),
              formatCurrencyBRL(g.descontosGrupo),
              formatCurrencyBRL(g.valorFechamentoGrupo),
            ]
          : [
              g.grupo,
              g.qtdEquipamentos,
              formatNumBr(g.horasSomadas, 2),
              formatNumBr(g.qntAderenciaSomada, 3),
              formatPct(g.aderenciaMediaRatio),
              g.aderenciaMediaRatio >= 0.95 ? 'NA META (≥ 95%)' : 'ATENÇÃO (< 95%)',
            ]
      ),
      ...(isCompleto && memoria.totalComplementares > 0
        ? [
            [
              'ITENS COMPLEMENTARES / CUSTO INDIRETO / EVENTUAIS',
              '—',
              '—',
              '—',
              '—',
              '—',
              '—',
              formatCurrencyBRL(memoria.totalComplementares),
            ],
          ]
        : []),
    ],
    foot: [
      isCompleto
        ? [
            `TOTAL GERAL DO FECHAMENTO (${memoria.rows.length} equipamentos)`,
            memoria.rows.length,
            formatNumBr(memoria.totalHorimetroFrota, 2),
            formatNumBr(totalQntAd, 3),
            formatPct(memoria.aderenciaMediaConsideradaRatio),
            formatCurrencyBRL(memoria.totalEsperadoFrota),
            formatCurrencyBRL(memoria.totalDescontosFrota),
            formatCurrencyBRL(memoria.valorTotalFechamentoGeral),
          ]
        : [
            `TOTAL CONSOLIDADO FROTA (${memoria.rows.length} equipamentos)`,
            memoria.rows.length,
            formatNumBr(memoria.totalHorimetroFrota, 2),
            formatNumBr(totalQntAd, 3),
            formatPct(memoria.aderenciaMediaConsideradaRatio),
            `${okCount}/${memoria.rows.length} EQUIPAMENTOS NA META`,
          ],
    ],
    styles: { fontSize: 8, cellPadding: 2, lineColor: [203, 213, 225], lineWidth: 0.1 },
    headStyles: { fillColor: [15, 39, 68], textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: [224, 242, 254], textColor: [15, 39, 68], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: isCompleto
      ? {
          0: { fontStyle: 'bold' },
          1: { halign: 'center' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right', fontStyle: 'bold' },
          5: { halign: 'right' },
          6: { halign: 'right' },
          7: { halign: 'right', fontStyle: 'bold' },
        }
      : {
          0: { fontStyle: 'bold' },
          1: { halign: 'center' },
          2: { halign: 'right' },
          3: { halign: 'right' },
          4: { halign: 'right', fontStyle: 'bold' },
          5: { halign: 'center', fontStyle: 'bold' },
        },
  });

  // ── PÁGINA 2: MEMORIAL DE CÁLCULO DETALHADO POR EQUIPAMENTO (34 LINHAS QQP) ──
  doc.addPage();
  drawPageHeader('MEMORIAL DE CÁLCULO POR LINHA CONTRATUAL (QQP)');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 39, 68);
  doc.text(`2. MEMORIAL DETALHADO POR LINHA DE ATENDIMENTO (${memoria.rows.length} EQUIPAMENTOS)`, 12, 28);

  autoTable(doc, {
    startY: 30.5,
    margin: { left: 10, right: 10 },
    head: [
      isCompleto
        ? [
            '#',
            'Frota / Linha Contratual (QQP)',
            'Fr.',
            'Turno',
            'Manut.',
            'Horím.',
            'Aderência',
            'Fator',
            'Loc. EQ Real',
            'Horím. Real',
            'Mão Obra Real',
            'Descontos',
            'Fechamento',
          ]
        : [
            '#',
            'Frota / Linha Contratual (QQP)',
            'Frente',
            'Turno',
            'Grupo Contratual',
            'Meta Mês',
            'Perdas Manut.',
            'Trabalhado Mês',
            'Horímetro (h)',
            'Aderência %',
            'Qnt Ader.',
          ],
    ],
    body: memoria.rows.map((m) =>
      isCompleto
        ? [
            m.ordem,
            m.tipoQqp.replace(/^BUSATO_/, '').replace(/\s*-\s*TERCEIROS/i, ''),
            m.frente,
            m.turno,
            formatMinutesToHHMM(m.somaManutMin),
            formatNumBr(m.somaHorimetro, 1),
            formatPct(m.aderenciaConsideradaRatio),
            formatNumBr(m.qntAderencia, 3),
            formatCurrencyBRL(m.valorEqReal),
            formatCurrencyBRL(m.valorMedicaoHrReal),
            formatCurrencyBRL(m.valorMedicaoMoReal),
            formatCurrencyBRL(m.descontosVariacao),
            formatCurrencyBRL(m.valorFechamento),
          ]
        : [
            m.ordem,
            m.tipoQqp.replace(/^BUSATO_/, '').replace(/\s*-\s*TERCEIROS/i, ''),
            m.frente,
            m.turno,
            m.grupo,
            formatMinutesToHHMM(m.metaHorasMin),
            formatMinutesToHHMM(m.somaManutMin),
            formatMinutesToHHMM(m.horasTrabalhadasMin),
            formatNumBr(m.somaHorimetro, 2),
            formatPct(m.aderenciaConsideradaRatio),
            formatNumBr(m.qntAderencia, 3),
          ]
    ),
    foot: [
      isCompleto
        ? [
            '',
            'TOTAL CONSOLIDADO FROTA',
            '',
            '',
            formatMinutesToHHMM(dfResult.totalPerdasMin),
            formatNumBr(memoria.totalHorimetroFrota, 1),
            formatPct(memoria.aderenciaMediaConsideradaRatio),
            formatNumBr(totalQntAd, 3),
            formatCurrencyBRL(memoria.totalLocacaoEqReal),
            formatCurrencyBRL(memoria.totalLocacaoHrReal),
            formatCurrencyBRL(memoria.totalMaoDeObraReal),
            formatCurrencyBRL(memoria.totalDescontosFrota),
            formatCurrencyBRL(memoria.totalFechamentoFrota),
          ]
        : [
            '',
            'TOTAL CONSOLIDADO FROTA',
            '',
            '',
            '',
            formatMinutesToHHMM(dfResult.totalMetaMin),
            formatMinutesToHHMM(dfResult.totalPerdasMin),
            formatMinutesToHHMM(dfResult.totalTrabalhadoMin),
            formatNumBr(memoria.totalHorimetroFrota, 2),
            formatPct(memoria.aderenciaMediaConsideradaRatio),
            formatNumBr(totalQntAd, 3),
          ],
    ],
    styles: { fontSize: 6.8, cellPadding: 1.35, lineColor: [226, 232, 240], lineWidth: 0.1 },
    headStyles: { fillColor: [15, 39, 68], textColor: 255, fontStyle: 'bold', fontSize: 6.8 },
    footStyles: { fillColor: [224, 242, 254], textColor: [15, 39, 68], fontStyle: 'bold', fontSize: 7 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (hook) => {
      if (hook.section === 'body') {
        const row = memoria.rows[hook.row.index];
        if (!row) return;
        const aderColIdx = isCompleto ? 6 : 9;
        if (hook.column.index === aderColIdx) {
          hook.cell.styles.fontStyle = 'bold';
          if (row.aderenciaConsideradaRatio < 0.95) {
            hook.cell.styles.fillColor = [254, 226, 226];
            hook.cell.styles.textColor = [153, 27, 27];
          } else {
            hook.cell.styles.fillColor = [220, 252, 231];
            hook.cell.styles.textColor = [22, 101, 52];
          }
        }
      }
    },
    columnStyles: isCompleto
      ? {
          0: { halign: 'center', cellWidth: 7 },
          1: { fontStyle: 'bold', cellWidth: 62 },
          2: { halign: 'center', cellWidth: 10 },
          3: { halign: 'center', cellWidth: 11 },
          4: { halign: 'right', cellWidth: 14 },
          5: { halign: 'right', cellWidth: 15 },
          6: { halign: 'right', cellWidth: 18 },
          7: { halign: 'right', cellWidth: 13 },
          8: { halign: 'right', cellWidth: 25 },
          9: { halign: 'right', cellWidth: 24 },
          10: { halign: 'right', cellWidth: 25 },
          11: { halign: 'right', cellWidth: 24 },
          12: { halign: 'right', fontStyle: 'bold', cellWidth: 28 },
        }
      : {
          0: { halign: 'center', cellWidth: 8 },
          1: { fontStyle: 'bold', cellWidth: 78 },
          2: { halign: 'center', cellWidth: 15 },
          3: { halign: 'center', cellWidth: 14 },
          4: { cellWidth: 44 },
          5: { halign: 'right', cellWidth: 20 },
          6: { halign: 'right', cellWidth: 20 },
          7: { halign: 'right', cellWidth: 22 },
          8: { halign: 'right', cellWidth: 20 },
          9: { halign: 'right', cellWidth: 20 },
          10: { halign: 'right', fontStyle: 'bold', cellWidth: 16 },
        },
  });

  // Rodapé paginado em todas as páginas
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.2);
    doc.line(10, pageH - 9, pageW - 10, pageH - 9);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Busato Transportes • Fechamento Medição Porto (${cycle.label}) • Meta Contratual ≥ 95,00%`,
      12,
      pageH - 4.8
    );
    doc.text(`Página ${i} de ${totalPages}`, pageW - 12, pageH - 4.8, { align: 'right' });
  }

  const suffix = isCompleto ? 'Executivo' : 'Operacional_Habitual';
  doc.save(`Relatorio_Fechamento_Porto_${cycle.key}_${suffix}.pdf`);
}

// ============================================================================
// 3. EXPORTAÇÃO DEDICADA DE AUDITORIA & VERIFICAÇÕES DO MOB DA VALE (.XLSX)
// ============================================================================

export function exportMobValeAuditExcel(
  cycle: MedicaoCycle,
  valeResult: ValeComparisonResult
): void {
  const wb = XLSX.utils.book_new();
  const emitidoEm = nowBrStamp();
  const { summary, byEquipment, evaluatedMobRows } = valeResult;
  const modoLabel =
    summary.modoSemApontamento === 'RIGOROSO_PERDA'
      ? 'Simulação Rigorosa (O.S. Sem AG contadas como Perda)'
      : 'Oficial Coluna AG (Ignora O.S. Sem Fechamento no MOB)';

  // ── ABA 1: RESUMO ADERÊNCIA MOB POR LINHA ──
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const headers = [
      '#',
      'Linha Contratual (FROTA QQP)',
      'Modalidade',
      'Frente',
      'Turno',
      'Dias MOB',
      'O.S. MOB',
      'Prev. 1h',
      'Meta Ciclo',
      'Franquia 5%',
      'Prog. MOB (X)',
      'Exec. Reconhecida',
      'Perda Confirmada (c/ AG)',
      'Sem Fechamento (AG Branco)',
      'Saldo Franquia 95%',
      'DF Vale Oficial (Col. AG)',
      'DF Vale Rigorosa (c/ Sem AG)',
      'Fator Medição Vale',
      'Fonte Interna',
      'Perda Interna',
      'DF Interna %',
      'Dif. (p.p.)',
      'Status Meta 95%',
    ];
    const maxCol = headers.length - 1;

    fillMergedBanner(
      ws,
      merges,
      0,
      maxCol,
      `BUSATO TRANSPORTES — AUDITORIA DE ADERÊNCIA MOB DA VALE (${cycle.fullLabel.toUpperCase()})`,
      STYLE_BANNER
    );
    fillMergedBanner(
      ws,
      merges,
      1,
      maxCol,
      `Registros MOB: ${summary.totalRows} (${summary.spotRowsCount} Spot • ${summary.extraRowsCount} Extra)   |   Critério Ativo: ${modoLabel}   |   Emitido em: ${emitidoEm}`,
      STYLE_SUBBANNER
    );

    headers.forEach((h, idx) => setCell(ws, 2, idx, h, STYLE_TH));

    let r = 3;
    byEquipment.forEach((eq, idx) => {
      const zebra = idx % 2 === 1;
      const adAtiva = eq.aderenciaValeCalculadaRatio;
      const toneVale: BadgeTone =
        adAtiva === null ? 'gray' : ratioToTone(adAtiva);

      let c = 0;
      setCell(ws, r, c++, eq.ordem, makeCellStyle(zebra, 'center', false, undefined, '#,##0'));
      setCell(ws, r, c++, eq.tipoQqp, makeCellStyle(zebra, 'left', true));
      setCell(
        ws,
        r,
        c++,
        eq.modalidade === 'HABITUAL' ? 'HABITUAL' : 'EXTRA / EVENTUAL',
        makeCellStyle(zebra, 'center', true, eq.modalidade === 'HABITUAL' ? 'blue' : 'purple')
      );
      setCell(ws, r, c++, eq.frente, makeCellStyle(zebra, 'center', true));
      setCell(ws, r, c++, eq.turno, makeCellStyle(zebra, 'center'));
      setCell(
        ws,
        r,
        c++,
        `${eq.diasCobertosVale}/${eq.diasEsperadosCiclo}`,
        makeCellStyle(
          zebra,
          'center',
          eq.diasFaltantesVale.length > 0,
          eq.diasFaltantesVale.length > 0 ? 'amber' : undefined
        )
      );
      setCell(ws, r, c++, eq.osCountVale, makeCellStyle(zebra, 'center', false, undefined, '#,##0'));
      setCell(ws, r, c++, eq.diasPreventiva1hCount, makeCellStyle(zebra, 'center', false, undefined, '#,##0'));
      setCell(ws, r, c++, formatMinutesToHHMM(eq.metaContratualMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(eq.limitePerda5PctMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(eq.horasProgValeMin), makeCellStyle(zebra, 'right', true));
      setCell(ws, r, c++, formatMinutesToHHMM(eq.horasExecValeMin), makeCellStyle(zebra, 'right', true, 'green'));
      setCell(
        ws,
        r,
        c++,
        formatMinutesToHHMM(eq.perdasConfirmadasValeMin),
        makeCellStyle(
          zebra,
          'right',
          eq.perdasConfirmadasValeMin > 0,
          eq.perdasConfirmadasValeMin > 0 ? 'amber' : undefined
        )
      );
      setCell(
        ws,
        r,
        c++,
        formatMinutesToHHMM(eq.horasSemApontamentoValeMin),
        makeCellStyle(
          zebra,
          'right',
          eq.horasSemApontamentoValeMin > 0,
          eq.horasSemApontamentoValeMin > 0 ? 'purple' : undefined
        )
      );
      setCell(
        ws,
        r,
        c++,
        formatMinutesToHHMM(eq.saldoFranquia95ValeMin),
        makeCellStyle(
          zebra,
          'right',
          true,
          eq.saldoFranquia95ValeMin < 0 ? 'red' : 'green'
        )
      );
      setCell(
        ws,
        r,
        c++,
        eq.aderenciaDfOficialRatio !== null ? eq.aderenciaDfOficialRatio : '-',
        makeCellStyle(
          zebra,
          'right',
          true,
          eq.aderenciaDfOficialRatio !== null ? ratioToTone(eq.aderenciaDfOficialRatio) : undefined,
          eq.aderenciaDfOficialRatio !== null ? '0.00%' : undefined
        )
      );
      setCell(
        ws,
        r,
        c++,
        eq.aderenciaDfRigorosaRatio !== null ? eq.aderenciaDfRigorosaRatio : '-',
        makeCellStyle(
          zebra,
          'right',
          false,
          eq.aderenciaDfRigorosaRatio !== null ? ratioToTone(eq.aderenciaDfRigorosaRatio) : undefined,
          eq.aderenciaDfRigorosaRatio !== null ? '0.00%' : undefined
        )
      );
      setCell(
        ws,
        r,
        c++,
        Number(eq.qntAderenciaMedicaoVale.toFixed(3)),
        makeCellStyle(zebra, 'right', true, toneVale, '0.000')
      );
      setCell(ws, r, c++, eq.fonteInternaAtiva, makeCellStyle(zebra, 'center', true));
      setCell(ws, r, c++, formatMinutesToHHMM(eq.perdasInternasAtivasMin), makeCellStyle(zebra, 'right'));
      setCell(
        ws,
        r,
        c++,
        eq.aderenciaInternaAtivaRatio,
        makeCellStyle(zebra, 'right', true, undefined, '0.00%')
      );
      setCell(
        ws,
        r,
        c++,
        adAtiva !== null ? eq.deltaAderenciaPctPoints / 100 : '-',
        makeCellStyle(
          zebra,
          'right',
          Math.abs(eq.deltaAderenciaPctPoints) > 0.5,
          Math.abs(eq.deltaAderenciaPctPoints) > 0.5 ? 'amber' : undefined,
          adAtiva !== null ? '+0.00%;-0.00%;0.00%' : undefined
        )
      );
      setCell(
        ws,
        r,
        c++,
        adAtiva === null
          ? 'SEM DADOS'
          : adAtiva >= 0.95
          ? 'NA META (≥ 95%)'
          : 'GLOSA (< 95%)',
        makeCellStyle(zebra, 'center', true, toneVale)
      );
      r++;
    });

    ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: r - 1, c: maxCol } });
    ws['!merges'] = merges;
    ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: 2, c: 0 }, e: { r: r - 1, c: maxCol } }) };
    ws['!rows'] = [{ hpt: 26 }, { hpt: 20 }, { hpt: 26 }];
    ws['!cols'] = [
      { wch: 5 },
      { wch: 50 },
      { wch: 16 },
      { wch: 8 },
      { wch: 8 },
      { wch: 10 },
      { wch: 9 },
      { wch: 9 },
      { wch: 12 },
      { wch: 12 },
      { wch: 13 },
      { wch: 15 },
      { wch: 16 },
      { wch: 16 },
      { wch: 15 },
      { wch: 16 },
      { wch: 16 },
      { wch: 13 },
      { wch: 12 },
      { wch: 13 },
      { wch: 13 },
      { wch: 12 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Resumo Aderência MOB');
  }

  // ── ABA 2: OCORRÊNCIAS, PERDAS & CONTESTAÇÕES ──
  {
    const ws: XLSX.WorkSheet = {};
    const auditRows = evaluatedMobRows.filter(
      (x) =>
        x.classificacaoMob !== 'INTEGRAL_100' ||
        x.isExecMaiorQueProg ||
        x.temDivergenciaBaseProg ||
        x.modalidadeLinha === 'EXTRA_EVENTUAL' ||
        String(x.tipo || '').toUpperCase() === 'EXTRA'
    );

    const headers = [
      'Classificação MOB',
      'OS',
      'Tipo',
      'Data Prog.',
      'Equipamento',
      'Baseline Início/Fim',
      'Prog. Início/Fim',
      'Dur. Prog.',
      'Exec. Início/Fim',
      'Dur. Exec. Bruta',
      'Exec. Reconhecida',
      'Perda Confirmada',
      'Pendente Sem AG',
      '% Aderência Vale',
      'Atraso Início',
      'Parada Interna',
      'Saída Antecip.',
      'Excedente Fora Janela',
      'Placa CCO',
      'Operador CCO',
      'Contestável?',
      'Diagnóstico / Motivo Contestação',
    ];
    headers.forEach((h, idx) => setCell(ws, 0, idx, h, STYLE_TH));

    auditRows.forEach((ev, idx) => {
      const r = idx + 1;
      const zebra = idx % 2 === 1;
      const tone: BadgeTone =
        ev.classificacaoMob === 'GLOSA_ZERO'
          ? 'red'
          : ev.classificacaoMob === 'SEM_APONTAMENTO_VALE'
          ? 'purple'
          : ev.classificacaoMob === 'PARCIAL'
          ? 'amber'
          : 'blue';

      let c = 0;
      setCell(ws, r, c++, ev.classificacaoMob, makeCellStyle(zebra, 'center', true, tone));
      setCell(ws, r, c++, ev.os, makeCellStyle(zebra, 'center', true));
      setCell(ws, r, c++, ev.tipo, makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, formatIsoToBr(ev.dataProg), makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, ev.equipamento, makeCellStyle(zebra, 'left', true));
      setCell(
        ws,
        r,
        c++,
        ev.horaInicioBase ? `${ev.horaInicioBase}–${ev.horaFimBase}` : '—',
        makeCellStyle(zebra, 'center')
      );
      setCell(ws, r, c++, `${ev.horaInicioProg}–${ev.horaFimProg}`, makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, formatMinutesToHHMM(ev.duracaoProgMin), makeCellStyle(zebra, 'right'));
      setCell(
        ws,
        r,
        c++,
        ev.inicioExec ? `${ev.inicioExec}–${ev.fimExec}` : '—',
        makeCellStyle(zebra, 'center')
      );
      setCell(ws, r, c++, formatMinutesToHHMM(ev.duracaoExecMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(ev.execReconhecidaMin), makeCellStyle(zebra, 'right', true));
      setCell(
        ws,
        r,
        c++,
        formatMinutesToHHMM(ev.perdaConfirmadaMin, false),
        makeCellStyle(zebra, 'right', ev.perdaConfirmadaMin > 0, ev.perdaConfirmadaMin > 0 ? 'red' : undefined)
      );
      setCell(
        ws,
        r,
        c++,
        formatMinutesToHHMM(ev.pendenteSemApontamentoMin, false),
        makeCellStyle(zebra, 'right', ev.pendenteSemApontamentoMin > 0, ev.pendenteSemApontamentoMin > 0 ? 'purple' : undefined)
      );
      setCell(
        ws,
        r,
        c++,
        ev.hasAgPreenchido ? ev.aderenciaRatio : 'SEM AG',
        makeCellStyle(
          zebra,
          ev.hasAgPreenchido ? 'right' : 'center',
          true,
          ev.hasAgPreenchido ? ratioToTone(ev.aderenciaRatio) : 'purple',
          ev.hasAgPreenchido ? '0.00%' : undefined
        )
      );
      setCell(ws, r, c++, formatMinutesToHHMM(ev.atrasoInicioMin, false), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(ev.paradaInternaMin, false), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(ev.saidaAntecipadaMin, false), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(ev.excedenteForaJanelaMin, false), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, ev.ccoPlaca || '', makeCellStyle(zebra, 'center', true));
      setCell(ws, r, c++, ev.ccoOperador || '', makeCellStyle(zebra, 'left'));
      setCell(
        ws,
        r,
        c++,
        ev.contestavel ? 'SIM — CONTESTAR' : '',
        makeCellStyle(zebra, 'center', ev.contestavel, ev.contestavel ? 'amber' : undefined)
      );
      setCell(
        ws,
        r,
        c++,
        ev.motivoContestacao
          ? `${ev.diagnosticoCurto} | ${ev.motivoContestacao}`
          : ev.diagnosticoCurto,
        makeCellStyle(zebra, 'left')
      );
    });

    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(1, auditRows.length), c: headers.length - 1 },
    });
    ws['!autofilter'] = { ref: ws['!ref'] };
    ws['!cols'] = [
      { wch: 22 },
      { wch: 14 },
      { wch: 9 },
      { wch: 12 },
      { wch: 48 },
      { wch: 15 },
      { wch: 15 },
      { wch: 11 },
      { wch: 15 },
      { wch: 13 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 15 },
      { wch: 12 },
      { wch: 22 },
      { wch: 16 },
      { wch: 56 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Auditoria & Contestações');
  }

  // ── ABA 3: MATRIZ DIÁRIA MOB (21..20) ──
  {
    const ws: XLSX.WorkSheet = {};
    const headers = [
      'Linha Contratual (QQP)',
      'Frente',
      'Turno',
      ...cycle.dates.map((d) => formatShortDayMonth(d)),
      'Perda Confirmada',
      'Sem AG',
      'DF Oficial %',
    ];
    headers.forEach((h, idx) => setCell(ws, 0, idx, h, STYLE_TH));

    byEquipment.forEach((eq, idx) => {
      const r = idx + 1;
      const zebra = idx % 2 === 1;
      let c = 0;
      setCell(ws, r, c++, eq.tipoQqp, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, c++, eq.frente, makeCellStyle(zebra, 'center', true));
      setCell(ws, r, c++, eq.turno, makeCellStyle(zebra, 'center'));

      for (const dt of cycle.dates) {
        const prog = eq.progValePorDiaMin[dt] || 0;
        const loss = eq.perdasValePorDiaMin[dt] || 0;
        const semAg = eq.semApontamentoPorDiaMin[dt] || 0;
        if (prog === 0) {
          setCell(
            ws,
            r,
            c++,
            eq.modalidade === 'HABITUAL' ? 'FALTA' : '',
            makeCellStyle(zebra, 'center', eq.modalidade === 'HABITUAL', eq.modalidade === 'HABITUAL' ? 'amber' : undefined)
          );
        } else if (semAg > 0) {
          setCell(ws, r, c++, 'S/AG', makeCellStyle(zebra, 'center', true, 'purple'));
        } else if (loss > 0) {
          setCell(ws, r, c++, formatMinutesToHHMM(loss), makeCellStyle(zebra, 'center', true, 'red'));
        } else {
          setCell(ws, r, c++, 'OK', makeCellStyle(zebra, 'center', false, 'green'));
        }
      }

      setCell(ws, r, c++, formatMinutesToHHMM(eq.perdasConfirmadasValeMin), makeCellStyle(zebra, 'right', true));
      setCell(ws, r, c++, formatMinutesToHHMM(eq.horasSemApontamentoValeMin), makeCellStyle(zebra, 'right'));
      setCell(
        ws,
        r,
        c++,
        eq.aderenciaDfOficialRatio !== null ? eq.aderenciaDfOficialRatio : '-',
        makeCellStyle(
          zebra,
          'right',
          true,
          eq.aderenciaDfOficialRatio !== null ? ratioToTone(eq.aderenciaDfOficialRatio) : undefined,
          eq.aderenciaDfOficialRatio !== null ? '0.00%' : undefined
        )
      );
    });

    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(1, byEquipment.length), c: headers.length - 1 },
    });
    ws['!cols'] = [
      { wch: 48 },
      { wch: 8 },
      { wch: 8 },
      ...cycle.dates.map(() => ({ wch: 6.5 })),
      { wch: 15 },
      { wch: 12 },
      { wch: 13 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Cobertura Diária 21 a 20');
  }

  // ── ABA 4: ESPELHO COMPLETO MOB (1.611 LINHAS) ──
  {
    const ws: XLSX.WorkSheet = {};
    const headers = [
      'OS',
      'Tipo',
      'Semana',
      'Dur. Solic. (I)',
      'Base Início/Fim',
      'Dur. Base (N)',
      'Data Prog. (U)',
      'Prog. Início (V)',
      'Prog. Fim (W)',
      'Dur. Prog. (X)',
      'Equipamento (Y)',
      'Exec. Início (AA)',
      'Exec. Fim (AB)',
      'Dur. Exec. (AC)',
      'Exec. Reconhecida',
      'Atendimento (AD)',
      'Aderência (AG)',
      'Classificação',
      'Diagnóstico',
    ];
    headers.forEach((h, idx) => setCell(ws, 0, idx, h, STYLE_TH));

    evaluatedMobRows.forEach((v, idx) => {
      const r = idx + 1;
      const zebra = idx % 2 === 1;
      let c = 0;
      setCell(ws, r, c++, v.os, makeCellStyle(zebra, 'center', true));
      setCell(ws, r, c++, v.tipo, makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, v.semana || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, formatMinutesToHHMM(v.duracaoSolicMin ?? v.duracaoProgMin), makeCellStyle(zebra, 'right'));
      setCell(
        ws,
        r,
        c++,
        v.horaInicioBase ? `${v.horaInicioBase}–${v.horaFimBase}` : '',
        makeCellStyle(zebra, 'center')
      );
      setCell(ws, r, c++, formatMinutesToHHMM(v.duracaoBaseMin ?? v.duracaoProgMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatIsoToBr(v.dataProg), makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, v.horaInicioProg, makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, v.horaFimProg, makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, formatMinutesToHHMM(v.duracaoProgMin), makeCellStyle(zebra, 'right', true));
      setCell(ws, r, c++, v.equipamento, makeCellStyle(zebra, 'left', true));
      setCell(ws, r, c++, v.inicioExec || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, v.fimExec || '', makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, formatMinutesToHHMM(v.duracaoExecMin), makeCellStyle(zebra, 'right'));
      setCell(ws, r, c++, formatMinutesToHHMM(v.execReconhecidaMin), makeCellStyle(zebra, 'right', true));
      setCell(ws, r, c++, v.aderenciaStatus, makeCellStyle(zebra, 'center'));
      if (!v.hasAgPreenchido) {
        setCell(ws, r, c++, 'SEM AG', makeCellStyle(zebra, 'center', true, 'purple'));
      } else {
        setCell(
          ws,
          r,
          c++,
          v.aderenciaRatio,
          makeCellStyle(zebra, 'right', true, ratioToTone(v.aderenciaRatio), '0.00%')
        );
      }
      setCell(ws, r, c++, v.classificacaoMob, makeCellStyle(zebra, 'center'));
      setCell(ws, r, c++, v.diagnosticoCurto, makeCellStyle(zebra, 'left'));
    });

    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(1, evaluatedMobRows.length), c: headers.length - 1 },
    });
    ws['!autofilter'] = { ref: ws['!ref'] };
    ws['!cols'] = [
      { wch: 14 },
      { wch: 9 },
      { wch: 8 },
      { wch: 13 },
      { wch: 14 },
      { wch: 13 },
      { wch: 12 },
      { wch: 12 },
      { wch: 12 },
      { wch: 13 },
      { wch: 48 },
      { wch: 13 },
      { wch: 13 },
      { wch: 13 },
      { wch: 14 },
      { wch: 14 },
      { wch: 14 },
      { wch: 20 },
      { wch: 48 },
    ];
    XLSX.utils.book_append_sheet(wb, ws, 'Espelho MOB Completo');
  }

  XLSX.writeFile(wb, `Auditoria_MOB_Vale_${cycle.key}_${cycle.startIso}_a_${cycle.endIso}.xlsx`);
}
