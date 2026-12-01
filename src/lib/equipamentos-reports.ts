import * as XLSX from 'xlsx-js-style';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getBusatoLogoBase64 } from '@/lib/pdfLogo';
import {
  STATUS_OPERACIONAL_META,
  type EquipamentoPorto,
  type EquipamentoStatusLog,
  type FleetReliabilityDashboard,
  type StatusOperacionalEquipamento,
} from '@/lib/equipamentos-service';

// ============================================================================
// UTILITÁRIOS DE FORMATAÇÃO PT-BR
// ============================================================================

function formatBrDate(iso?: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

function formatNumBr(n: number | undefined | null, dec = 2): string {
  return Number(n || 0).toLocaleString('pt-BR', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  });
}

function nowTimestampBr(): string {
  const n = new Date();
  return `${n.toLocaleDateString('pt-BR')} às ${String(n.getHours()).padStart(2, '0')}:${String(
    n.getMinutes()
  ).padStart(2, '0')}`;
}

// ============================================================================
// PALETA E ESTILOS CORPORATIVOS BUSATO PARA EXCEL (.XLSX)
// ============================================================================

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

const STYLE_TOTAL = {
  fill: { patternType: 'solid', fgColor: { rgb: 'E0F2FE' } },
  font: { name: 'Calibri', sz: 10, bold: true, color: { rgb: '0F2744' } },
  alignment: { horizontal: 'center', vertical: 'center' },
  border: {
    top: { style: 'medium', color: { rgb: '0F2744' } },
    bottom: { style: 'double', color: { rgb: '0F2744' } },
    left: { style: 'thin', color: { rgb: 'CBD5E1' } },
    right: { style: 'thin', color: { rgb: 'CBD5E1' } },
  },
};

type BadgeTone = 'green' | 'red' | 'amber' | 'blue' | 'cyan' | 'purple' | 'gray';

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
  } else if (badge === 'cyan') {
    fillRgb = 'CFFAFE';
    fontRgb = '155E75';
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
    alignment: { horizontal: align, vertical: 'center', wrapText: true },
    border: BORDER_THIN,
    ...(numFmt ? { numFmt } : {}),
  };
}

function statusToBadgeTone(st: StatusOperacionalEquipamento): BadgeTone {
  switch (st) {
    case 'DISPONIVEL':
      return 'green';
    case 'RESERVA':
      return 'cyan';
    case 'MANUTENCAO_CORRETIVA':
      return 'red';
    case 'MANUTENCAO_PREVENTIVA':
      return 'blue';
    case 'AGUARDANDO_PECA':
      return 'amber';
    case 'SINISTRO_BLOQUEADO':
      return 'purple';
    default:
      return 'gray';
  }
}

function dfToBadgeTone(dfPct: number): BadgeTone {
  if (dfPct >= 95) return 'green';
  if (dfPct >= 90) return 'amber';
  return 'red';
}

function setCell(
  ws: XLSX.WorkSheet,
  r: number,
  c: number,
  value: string | number,
  style: Record<string, unknown>,
  type?: 'n' | 's'
) {
  const addr = XLSX.utils.encode_cell({ r, c });
  const t = type || (typeof value === 'number' ? 'n' : 's');
  ws[addr] = { v: value ?? '', t, s: style };
}

function fillBanner(
  ws: XLSX.WorkSheet,
  title: string,
  subtitle: string,
  colCount: number,
  merges: XLSX.Range[],
  rowHeights: { hpt: number }[]
) {
  for (let c = 0; c < colCount; c++) {
    setCell(ws, 0, c, c === 0 ? title : '', STYLE_BANNER, 's');
    setCell(ws, 1, c, c === 0 ? subtitle : '', STYLE_SUBBANNER, 's');
  }
  merges.push({ s: { r: 0, c: 0 }, e: { r: 0, c: colCount - 1 } });
  merges.push({ s: { r: 1, c: 0 }, e: { r: 1, c: colCount - 1 } });
  rowHeights[0] = { hpt: 30 };
  rowHeights[1] = { hpt: 20 };
  rowHeights[2] = { hpt: 10 };
}

function fillSectionRow(
  ws: XLSX.WorkSheet,
  r: number,
  title: string,
  colCount: number,
  merges: XLSX.Range[],
  rowHeights: { hpt: number }[]
) {
  for (let c = 0; c < colCount; c++) {
    setCell(ws, r, c, c === 0 ? title : '', STYLE_SECTION, 's');
  }
  merges.push({ s: { r, c: 0 }, e: { r, c: colCount - 1 } });
  rowHeights[r] = { hpt: 24 };
}

function finalizeSheet(
  ws: XLSX.WorkSheet,
  lastRow: number,
  colWidths: number[],
  merges: XLSX.Range[],
  rowHeights: { hpt: number }[],
  autofilterRef?: string
) {
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(lastRow, 2), c: colWidths.length - 1 },
  });
  ws['!cols'] = colWidths.map((wch) => ({ wch }));
  ws['!merges'] = merges;
  ws['!rows'] = rowHeights;
  if (autofilterRef) {
    ws['!autofilter'] = { ref: autofilterRef };
  }
}

// ============================================================================
// 1. EXCEL EXECUTIVO — STATUS, DISPONIBILIDADE, DF, MTTR & MTBF
// ============================================================================

export function exportStatusReliabilityExcelExecutive(
  dashboard: FleetReliabilityDashboard,
  logs: EquipamentoStatusLog[],
  periodLabel: string
): void {
  const wb = XLSX.utils.book_new();
  const emitidoEm = nowTimestampBr();
  const k = dashboard.kpis;

  // ── ABA 1: RESUMO EXECUTIVO ────────────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [30, 12, 14, 14, 15, 15, 14, 12, 13, 13];

    fillBanner(
      ws,
      'BUSATO TRANSPORTES — RELATÓRIO EXECUTIVO DE GESTÃO DE EQUIPAMENTOS (PORTO)',
      `Período Analisado: ${periodLabel}   |   Contrato Vale Porto 5900053644   |   Emitido em: ${emitidoEm}`,
      cols.length,
      merges,
      rowHeights
    );

    let r = 3;
    fillSectionRow(ws, r, '1. PAINEL EXECUTIVO DE INDICADORES (KPIs DA FROTA)', cols.length, merges, rowHeights);
    r++;

    // Cartões KPI em pares (5 colunas de 2 células cada)
    const kpiBlocks: { label: string; value: string; tone?: BadgeTone }[] = [
      {
        label: 'DISPONÍVEIS AGORA',
        value: `${k.disponiveisAgora} / ${k.totalAtivos} (${formatNumBr(k.disponibilidadeInstantaneaPct, 1)}%)`,
        tone: k.disponibilidadeInstantaneaPct >= 90 ? 'green' : 'amber',
      },
      {
        label: 'EM MANUTENÇÃO / PARADOS',
        value: `${k.emManutencaoAgora} equip. (${k.comPrevisaoLiberacao} c/ prev.)`,
        tone: k.emManutencaoAgora > 0 ? 'red' : 'green',
      },
      {
        label: 'DF MÉDIA FROTA (META 95%)',
        value: `${formatNumBr(k.dfMediaFrotaPct, 2)}%`,
        tone: dfToBadgeTone(k.dfMediaFrotaPct),
      },
      {
        label: 'MTTR MÉDIO (REPARO)',
        value: `${formatNumBr(k.mttrMedioHoras, 2)} h`,
        tone: k.mttrMedioHoras > 4 ? 'amber' : 'blue',
      },
      {
        label: 'MTBF MÉDIO (ENTRE FALHAS)',
        value: `${formatNumBr(k.mtbfMedioHoras, 1)} h`,
        tone: 'blue',
      },
    ];

    const lblStyle = {
      fill: { patternType: 'solid', fgColor: { rgb: 'F1F5F9' } },
      font: { name: 'Calibri', sz: 9, bold: true, color: { rgb: '475569' } },
      alignment: { horizontal: 'center', vertical: 'center' },
      border: BORDER_THIN,
    };

    kpiBlocks.forEach((b, i) => {
      const cStart = i * 2;
      setCell(ws, r, cStart, b.label, lblStyle, 's');
      setCell(ws, r, cStart + 1, '', lblStyle, 's');
      merges.push({ s: { r, c: cStart }, e: { r, c: cStart + 1 } });

      const vStyle = {
        ...makeCellStyle(false, 'center', true, b.tone),
        font: {
          name: 'Calibri',
          sz: 12,
          bold: true,
          color: (makeCellStyle(false, 'center', true, b.tone).font as { color: { rgb: string } }).color,
        },
      };
      setCell(ws, r + 1, cStart, b.value, vStyle, 's');
      setCell(ws, r + 1, cStart + 1, '', vStyle, 's');
      merges.push({ s: { r: r + 1, c: cStart }, e: { r: r + 1, c: cStart + 1 } });
    });
    rowHeights[r] = { hpt: 20 };
    rowHeights[r + 1] = { hpt: 28 };
    r += 3;

    // Seção 2: Por Tipo de Equipamento
    fillSectionRow(
      ws,
      r,
      '2. DISPONIBILIDADE FÍSICA (DF %), MTTR E MTBF POR TIPO DE EQUIPAMENTO',
      cols.length,
      merges,
      rowHeights
    );
    r++;

    const headersTipo = [
      'Tipo / Família de Equipamento',
      'Qtd Ativos',
      'Disponíveis',
      'Indisponíveis',
      'Horas Prog. (h)',
      'Horas Corretiva (h)',
      'Horas Disp. (h)',
      'Nº Falhas',
      'MTTR (h)',
      'MTBF (h) / DF%',
    ];
    // Ajustando para 10 colunas exatas com DF% próprio
    headersTipo[6] = 'DF (%)';
    headersTipo[7] = 'Nº Falhas';
    headersTipo[8] = 'MTTR (h)';
    headersTipo[9] = 'MTBF (h)';

    headersTipo.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    dashboard.byTipo.forEach((g, idx) => {
      const z = idx % 2 === 1;
      setCell(ws, r, 0, g.chave, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 1, g.qtdEquipamentos, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 2, g.disponiveisAgora, makeCellStyle(z, 'center', true, 'green', '#,##0'), 'n');
      setCell(
        ws,
        r,
        3,
        g.indisponiveisAgora,
        makeCellStyle(z, 'center', g.indisponiveisAgora > 0, g.indisponiveisAgora > 0 ? 'red' : undefined, '#,##0'),
        'n'
      );
      setCell(ws, r, 4, g.horasProgramadas, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(
        ws,
        r,
        5,
        g.horasCorretiva,
        makeCellStyle(z, 'right', g.horasCorretiva > 0, g.horasCorretiva > 0 ? 'amber' : undefined, '#,##0.0'),
        'n'
      );
      setCell(ws, r, 6, Number((g.dfPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(g.dfPct), '0.00%'), 'n');
      setCell(ws, r, 7, g.qtdFalhas, makeCellStyle(z, 'center', g.qtdFalhas > 0, undefined, '#,##0'), 'n');
      setCell(ws, r, 8, g.mttrHoras, makeCellStyle(z, 'right', false, undefined, '0.00'), 'n');
      setCell(ws, r, 9, g.mtbfHoras, makeCellStyle(z, 'right', true, 'blue', '#,##0.0'), 'n');
      rowHeights[r] = { hpt: 21 };
      r++;
    });

    // Total Geral Frota
    const totalProg = dashboard.byTipo.reduce((s, g) => s + g.horasProgramadas, 0);
    setCell(ws, r, 0, 'TOTAL / MÉDIA GERAL DA FROTA ATIVA', { ...STYLE_TOTAL, alignment: { horizontal: 'left', vertical: 'center' } }, 's');
    setCell(ws, r, 1, k.totalAtivos, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 2, k.disponiveisAgora, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 3, k.emManutencaoAgora, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 4, Number(totalProg.toFixed(1)), { ...STYLE_TOTAL, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '#,##0.0' }, 'n');
    setCell(ws, r, 5, k.totalHorasCorretivaPeriodo, { ...STYLE_TOTAL, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '#,##0.0' }, 'n');
    setCell(ws, r, 6, Number((k.dfMediaFrotaPct / 100).toFixed(4)), { ...STYLE_TOTAL, numFmt: '0.00%' }, 'n');
    setCell(ws, r, 7, k.totalFalhasPeriodo, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 8, k.mttrMedioHoras, { ...STYLE_TOTAL, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '0.00' }, 'n');
    setCell(ws, r, 9, k.mtbfMedioHoras, { ...STYLE_TOTAL, alignment: { horizontal: 'right', vertical: 'center' }, numFmt: '#,##0.0' }, 'n');
    rowHeights[r] = { hpt: 24 };
    r += 2;

    // Seção 3: Por Turno e por Setor
    fillSectionRow(
      ws,
      r,
      '3. CONSOLIDADO POR TURNO DE OPERAÇÃO E POR SETOR / FRENTE',
      cols.length,
      merges,
      rowHeights
    );
    r++;

    const headersTurno = [
      'Agrupamento (Turno / Setor)',
      'Ativos',
      'Disponíveis',
      'Indisponíveis',
      'Horas Prog. (h)',
      'Horas Corretiva (h)',
      'DF (%)',
      'Nº Falhas',
      'MTTR (h)',
      'MTBF (h)',
    ];
    headersTurno.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 25 };
    r++;

    const turnoSetorRows = [
      ...dashboard.byTurno.map((g) => ({ ...g, label: `Turno: ${g.chave}` })),
      ...dashboard.bySetor.map((g) => ({ ...g, label: `Setor / Frente: ${g.chave}` })),
    ];

    turnoSetorRows.forEach((g, idx) => {
      const z = idx % 2 === 1;
      setCell(ws, r, 0, g.label, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 1, g.qtdEquipamentos, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 2, g.disponiveisAgora, makeCellStyle(z, 'center', true, 'green', '#,##0'), 'n');
      setCell(ws, r, 3, g.indisponiveisAgora, makeCellStyle(z, 'center', g.indisponiveisAgora > 0, g.indisponiveisAgora > 0 ? 'red' : undefined, '#,##0'), 'n');
      setCell(ws, r, 4, g.horasProgramadas, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 5, g.horasCorretiva, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 6, Number((g.dfPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(g.dfPct), '0.00%'), 'n');
      setCell(ws, r, 7, g.qtdFalhas, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 8, g.mttrHoras, makeCellStyle(z, 'right', false, undefined, '0.00'), 'n');
      setCell(ws, r, 9, g.mtbfHoras, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      rowHeights[r] = { hpt: 20 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights);
    XLSX.utils.book_append_sheet(wb, ws, 'Resumo Executivo');
  }

  // ── ABA 2: STATUS & CONFIABILIDADE POR EQUIPAMENTO ─────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [13, 12, 22, 18, 9, 10, 22, 18, 22, 13, 18, 12, 12, 12, 11, 9, 10, 11, 30];

    fillBanner(
      ws,
      'CONTROLE DE DISPONIBILIDADE, DF%, MTTR E MTBF POR EQUIPAMENTO — FROTA PORTO',
      `Período: ${periodLabel}   |   Ordenado por Criticidade (Equipamentos Parados / Menor DF primeiro)   |   Emitido em: ${emitidoEm}`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Placa / ID',
      'TE + TAG',
      'Tipo / Família',
      'Modelo',
      'Setor',
      'Turno',
      'Status Operacional Atual',
      'Última Atualização',
      'Responsável Atualização',
      'Grupo Resp.',
      'Previsão Liberação',
      'H. Prog.',
      'H. Corret.',
      'H. Disp.',
      'DF (%)',
      'Falhas',
      'MTTR (h)',
      'MTBF (h)',
      'Motivo / OS / Plano de Ação',
    ];

    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 28 };
    r++;

    const sortedRows = [...dashboard.rows].sort((a, b) => {
      const aInd = STATUS_OPERACIONAL_META[a.equipamento.statusAtual]?.isIndisponivel ? 0 : 1;
      const bInd = STATUS_OPERACIONAL_META[b.equipamento.statusAtual]?.isIndisponivel ? 0 : 1;
      if (aInd !== bInd) return aInd - bInd;
      return a.dfPct - b.dfPct || a.equipamento.placa.localeCompare(b.equipamento.placa);
    });

    sortedRows.forEach((row, idx) => {
      const eq = row.equipamento;
      const z = idx % 2 === 1;
      const stMeta = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
      const stTone = statusToBadgeTone(eq.statusAtual);
      const dfTone = dfToBadgeTone(row.dfPct);

      const ultAt = eq.ultimaAtualizacaoData
        ? `${formatBrDate(eq.ultimaAtualizacaoData)} ${eq.ultimaAtualizacaoHora || ''}`.trim()
        : '—';
      const prevLib = eq.previsaoDisponibilidadeData
        ? `${formatBrDate(eq.previsaoDisponibilidadeData)} ${eq.previsaoDisponibilidadeHora || ''}`.trim()
        : stMeta.isDisponivel
        ? 'Disponível'
        : 'Sem previsão';
      const obs = [
        eq.osManutencaoAtual ? `OS ${eq.osManutencaoAtual}` : '',
        eq.ultimoMotivo || '',
        eq.ultimoPlanoAcao ? `Ação: ${eq.ultimoPlanoAcao}` : '',
      ]
        .filter(Boolean)
        .join(' | ');

      setCell(ws, r, 0, eq.placa, makeCellStyle(z, 'center', true), 's');
      setCell(ws, r, 1, eq.teTag || eq.tag || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 2, eq.tipoFamiliaCCO, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 3, eq.modelo || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 4, eq.setor || 'MFE', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 5, eq.ultimoTurnoAtualizacao || eq.turnoHabitual || '12h', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 6, stMeta.label, makeCellStyle(z, 'center', true, stTone), 's');
      setCell(ws, r, 7, ultAt, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 8, eq.ultimoResponsavel || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 9, eq.ultimoResponsavelGrupo || '—', makeCellStyle(z, 'center', false), 's');
      setCell(
        ws,
        r,
        10,
        prevLib,
        makeCellStyle(z, 'center', stMeta.isIndisponivel, stMeta.isIndisponivel ? 'amber' : undefined),
        's'
      );
      setCell(ws, r, 11, row.horasProgramadas, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(
        ws,
        r,
        12,
        row.horasParadaCorretiva,
        makeCellStyle(z, 'right', row.horasParadaCorretiva > 0, row.horasParadaCorretiva > 0 ? 'red' : undefined, '#,##0.0'),
        'n'
      );
      setCell(ws, r, 13, row.horasDisponiveis, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 14, Number((row.dfPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfTone, '0.00%'), 'n');
      setCell(ws, r, 15, row.qtdFalhas, makeCellStyle(z, 'center', row.qtdFalhas > 0, undefined, '#,##0'), 'n');
      setCell(ws, r, 16, row.mttrHoras, makeCellStyle(z, 'right', false, undefined, '0.00'), 'n');
      setCell(ws, r, 17, row.mtbfHoras, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 18, obs || '—', makeCellStyle(z, 'left', false), 's');
      rowHeights[r] = { hpt: 22 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:S${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Status e Confiabilidade');
  }

  // ── ABA 3: PARADOS AGORA & PLANO DE AÇÃO ───────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [13, 12, 22, 18, 22, 13, 18, 22, 13, 18, 14, 28, 32];

    fillBanner(
      ws,
      'QUADRO DE ATUAÇÃO IMEDIATA — EQUIPAMENTOS INDISPONÍVEIS / EM MANUTENÇÃO',
      `Snapshot Operacional em: ${emitidoEm}   |   Foco para Reunião Diária (Encarregados, CCO, Liderança & Manutenção)`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Placa / ID',
      'TE + TAG',
      'Tipo / Família',
      'Modelo',
      'Situação Atual',
      'Parado Há (h)',
      'Data/Hora Parada',
      'Responsável',
      'Grupo',
      'Previsão Liberação',
      'OS / Local',
      'Motivo / Falha',
      'Plano de Ação',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    const parados = dashboard.rows.filter(
      (row) => STATUS_OPERACIONAL_META[row.equipamento.statusAtual]?.isIndisponivel
    );

    if (parados.length === 0) {
      for (let c = 0; c < cols.length; c++) {
        setCell(
          ws,
          r,
          c,
          c === 0 ? '100% da frota operacional ativa encontra-se disponível no momento!' : '',
          makeCellStyle(false, 'center', true, 'green'),
          's'
        );
      }
      merges.push({ s: { r, c: 0 }, e: { r, c: cols.length - 1 } });
      rowHeights[r] = { hpt: 26 };
      r++;
    } else {
      parados.forEach((row, idx) => {
        const eq = row.equipamento;
        const z = idx % 2 === 1;
        const stMeta = STATUS_OPERACIONAL_META[eq.statusAtual];
        setCell(ws, r, 0, eq.placa, makeCellStyle(z, 'center', true), 's');
        setCell(ws, r, 1, eq.teTag || '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 2, eq.tipoFamiliaCCO, makeCellStyle(z, 'left', true), 's');
        setCell(ws, r, 3, eq.modelo || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 4, stMeta.label, makeCellStyle(z, 'center', true, statusToBadgeTone(eq.statusAtual)), 's');
        setCell(ws, r, 5, row.horasParadoAtual, makeCellStyle(z, 'right', true, 'red', '0.0'), 'n');
        setCell(ws, r, 6, `${formatBrDate(eq.ultimaAtualizacaoData)} ${eq.ultimaAtualizacaoHora || ''}`.trim(), makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 7, eq.ultimoResponsavel || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 8, eq.ultimoResponsavelGrupo || '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 9, eq.previsaoDisponibilidadeData ? `${formatBrDate(eq.previsaoDisponibilidadeData)} ${eq.previsaoDisponibilidadeHora || ''}`.trim() : 'Sem previsão', makeCellStyle(z, 'center', true, 'amber'), 's');
        setCell(ws, r, 10, [eq.osManutencaoAtual && `OS ${eq.osManutencaoAtual}`, eq.localAtual].filter(Boolean).join(' / ') || '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 11, eq.ultimoMotivo || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 12, eq.ultimoPlanoAcao || '—', makeCellStyle(z, 'left', false), 's');
        rowHeights[r] = { hpt: 24 };
        r++;
      });
    }

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:M${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Parados e Plano de Acao');
  }

  // ── ABA 4: DIÁRIO DE ATUALIZAÇÕES ──────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [12, 9, 13, 12, 22, 10, 20, 22, 24, 14, 18, 12, 14, 28, 30];

    fillBanner(
      ws,
      'HISTÓRICO CRONOLÓGICO DE ATUALIZAÇÕES DE STATUS DA FROTA',
      `Período: ${periodLabel}   |   Rastreabilidade Completa (Encarregado, CCO, Liderança & TST)`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Data',
      'Hora',
      'Placa',
      'TE + TAG',
      'Tipo Equipamento',
      'Turno',
      'Status Anterior',
      'Novo Status',
      'Responsável',
      'Grupo Resp.',
      'Previsão Liberação',
      'H. Indisp.',
      'OS / Local',
      'Motivo',
      'Plano de Ação',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    if (logs.length === 0) {
      for (let c = 0; c < cols.length; c++) {
        setCell(
          ws,
          r,
          c,
          c === 0 ? 'Nenhuma atualização manual registrada ainda neste período.' : '',
          makeCellStyle(false, 'center', true, 'gray'),
          's'
        );
      }
      merges.push({ s: { r, c: 0 }, e: { r, c: cols.length - 1 } });
      rowHeights[r] = { hpt: 24 };
      r++;
    } else {
      logs.forEach((l, idx) => {
        const z = idx % 2 === 1;
        setCell(ws, r, 0, formatBrDate(l.dataAtualizacao), makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 1, l.horaAtualizacao || '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 2, l.placa, makeCellStyle(z, 'center', true), 's');
        setCell(ws, r, 3, l.teTag || '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 4, l.tipoFamiliaCCO, makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 5, l.turno, makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 6, STATUS_OPERACIONAL_META[l.statusAnterior]?.shortLabel || l.statusAnterior, makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 7, STATUS_OPERACIONAL_META[l.statusNovo]?.label || l.statusNovo, makeCellStyle(z, 'center', true, statusToBadgeTone(l.statusNovo)), 's');
        setCell(ws, r, 8, l.responsavelNome, makeCellStyle(z, 'left', true), 's');
        setCell(ws, r, 9, l.responsavelGrupo, makeCellStyle(z, 'center', true, 'blue'), 's');
        setCell(ws, r, 10, l.previsaoDisponibilidadeData ? `${formatBrDate(l.previsaoDisponibilidadeData)} ${l.previsaoDisponibilidadeHora || ''}`.trim() : '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 11, l.horasIndisponivel || 0, makeCellStyle(z, 'right', false, undefined, '0.0'), 'n');
        setCell(ws, r, 12, [l.osManutencao && `OS ${l.osManutencao}`, l.localManutencao].filter(Boolean).join(' / ') || '—', makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 13, l.motivo || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 14, l.planoAcao || '—', makeCellStyle(z, 'left', false), 's');
        rowHeights[r] = { hpt: 22 };
        r++;
      });
    }

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:O${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Diario de Atualizacoes');
  }

  // ── ABA 5: FALHAS APONTADAS (DETALHAMENTO CCO + STATUS) ────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [12, 13, 22, 16, 11, 10, 10, 11, 11, 28, 18, 16, 22, 28];

    fillBanner(
      ws,
      'DETALHAMENTO DE FALHAS APONTADAS (CORRETIVAS CCO + STATUS DIÁRIO)',
      `Período: ${periodLabel}   |   Total de Falhas Computadas no MTTR/MTBF: ${(dashboard.allFalhas || []).length}`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Data',
      'Placa',
      'Tipo Equipamento',
      'Origem',
      'Turno',
      'Início',
      'Fim',
      'Dur. (min)',
      'Dur. (h)',
      'Defeito / Serviço / Motivo',
      'Tipo Manut.',
      'Local',
      'Operador / Responsável',
      'Solução / Plano de Ação',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    const falhas = dashboard.allFalhas || [];
    if (falhas.length === 0) {
      for (let c = 0; c < cols.length; c++) {
        setCell(
          ws,
          r,
          c,
          c === 0 ? 'Nenhuma falha apontada no período selecionado.' : '',
          makeCellStyle(false, 'center', true, 'green'),
          's'
        );
      }
      merges.push({ s: { r, c: 0 }, e: { r, c: cols.length - 1 } });
      rowHeights[r] = { hpt: 24 };
      r++;
    } else {
      falhas.forEach((f, idx) => {
        const z = idx % 2 === 1;
        const origLabel =
          f.origem === 'CCO_CORRETIVA'
            ? 'CCO Corretiva'
            : f.origem === 'CCO_ATRASO'
            ? 'CCO Atraso/Falta'
            : 'Status Diário';
        const origTone: BadgeTone =
          f.origem === 'CCO_CORRETIVA' ? 'red' : f.origem === 'CCO_ATRASO' ? 'amber' : 'blue';

        setCell(ws, r, 0, formatBrDate(f.data), makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 1, f.placa, makeCellStyle(z, 'center', true), 's');
        setCell(ws, r, 2, f.tipoFamiliaCCO, makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 3, origLabel, makeCellStyle(z, 'center', true, origTone), 's');
        setCell(ws, r, 4, f.turno, makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 5, f.horaInicio, makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 6, f.horaFim, makeCellStyle(z, 'center', f.emAberto, f.emAberto ? 'red' : undefined), 's');
        setCell(ws, r, 7, f.duracaoMin, makeCellStyle(z, 'right', false, undefined, '#,##0'), 'n');
        setCell(ws, r, 8, f.duracaoHoras, makeCellStyle(z, 'right', true, 'red', '0.00'), 'n');
        setCell(ws, r, 9, f.servicoDefeito, makeCellStyle(z, 'left', true), 's');
        setCell(ws, r, 10, f.tipoManutencao, makeCellStyle(z, 'center', false), 's');
        setCell(ws, r, 11, [f.localTipo, f.localDetalhe].filter(Boolean).join(' - ') || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 12, f.operadorResponsavel || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 13, f.solucaoAcao || '—', makeCellStyle(z, 'left', false), 's');
        rowHeights[r] = { hpt: 22 };
        r++;
      });
    }

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:N${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Falhas Apontadas');
  }

  XLSX.writeFile(
    wb,
    `Busato_Relatorio_Executivo_Equipamentos_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

// ============================================================================
// 2. RELATÓRIO EXECUTIVO PDF — STATUS, DF, MTTR & MTBF (PAISAGEM A4)
// ============================================================================

export async function exportStatusReliabilityPdfExecutive(
  dashboard: FleetReliabilityDashboard,
  periodLabel: string
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoBase64 = await getBusatoLogoBase64();
  const emitidoEm = nowTimestampBr();
  const k = dashboard.kpis;

  // Cabeçalho Corporativo Escuro + Barra Verde Busato
  doc.setFillColor(15, 39, 68); // #0F2744
  doc.rect(0, 0, pw, 25, 'F');
  doc.setFillColor(26, 138, 122); // #1A8A7A
  doc.rect(0, 25, pw, 2.2, 'F');

  if (logoBase64) {
    try {
      // Fundo claro sutil para o logo se destacar limpo
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(10, 4.5, 40, 15.5, 2, 2, 'F');
      doc.addImage(logoBase64, 'PNG', 12, 6, 36, 12.5);
    } catch {
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(14);
      doc.text('BUSATO', 12, 15);
    }
  } else {
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.text('BUSATO', 12, 15);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('RELATÓRIO EXECUTIVO — GESTÃO DE EQUIPAMENTOS & CONFIABILIDADE (PORTO)', 55, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Período: ${periodLabel}   •   Contrato Vale Porto 5900053644   •   Base: Frota Porto (DF, MTTR & MTBF)`,
    55,
    18.5
  );

  doc.setTextColor(226, 232, 240);
  doc.setFontSize(8);
  doc.text(`Emitido em: ${emitidoEm}`, pw - 10, 12, { align: 'right' });

  // 6 Cards de KPIs Executivos
  const cardY = 31;
  const cardH = 19;
  const gap = 3.5;
  const marginX = 10;
  const cardW = (pw - marginX * 2 - gap * 5) / 6;

  const kpiCards = [
    {
      title: 'DISPONÍVEIS AGORA',
      val: `${k.disponiveisAgora}/${k.totalAtivos}`,
      sub: `${formatNumBr(k.disponibilidadeInstantaneaPct, 1)}% prontos p/ operar`,
      accent: [16, 185, 129] as [number, number, number],
    },
    {
      title: 'EM MANUTENÇÃO',
      val: String(k.emManutencaoAgora),
      sub: `${k.comPrevisaoLiberacao} com previsão`,
      accent: k.emManutencaoAgora > 0 ? ([220, 38, 38] as [number, number, number]) : ([16, 185, 129] as [number, number, number]),
    },
    {
      title: 'DF MÉDIA FROTA',
      val: `${formatNumBr(k.dfMediaFrotaPct, 2)}%`,
      sub: 'Meta contratual: 95,0%',
      accent: k.dfMediaFrotaPct >= 95 ? ([16, 185, 129] as [number, number, number]) : ([220, 38, 38] as [number, number, number]),
    },
    {
      title: 'MTTR MÉDIO',
      val: `${formatNumBr(k.mttrMedioHoras, 2)}h`,
      sub: 'Tempo médio de reparo',
      accent: [217, 119, 6] as [number, number, number],
    },
    {
      title: 'MTBF MÉDIO',
      val: `${formatNumBr(k.mtbfMedioHoras, 1)}h`,
      sub: 'Tempo médio entre falhas',
      accent: [37, 99, 235] as [number, number, number],
    },
    {
      title: 'FALHAS / H. CORRET.',
      val: `${k.totalFalhasPeriodo} / ${formatNumBr(k.totalHorasCorretivaPeriodo, 1)}h`,
      sub: `${k.atualizacoesHoje} atualiz. hoje`,
      accent: [15, 39, 68] as [number, number, number],
    },
  ];

  kpiCards.forEach((c, idx) => {
    const x = marginX + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, cardY, cardW, cardH, 1.5, 1.5, 'FD');

    doc.setFillColor(...c.accent);
    doc.rect(x, cardY, cardW, 1.8, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(c.title, x + 2.5, cardY + 5.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(...c.accent);
    doc.text(c.val, x + 2.5, cardY + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(c.sub, x + 2.5, cardY + 16.6);
  });

  let curY = cardY + cardH + 6;

  // Bloco 1: Equipamentos Indisponíveis Agora (Atuação Imediata)
  const parados = dashboard.rows.filter(
    (r) => STATUS_OPERACIONAL_META[r.equipamento.statusAtual]?.isIndisponivel
  );

  doc.setFillColor(parados.length > 0 ? 254 : 220, parados.length > 0 ? 226 : 252, parados.length > 0 ? 226 : 231);
  doc.rect(marginX, curY, pw - marginX * 2, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(parados.length > 0 ? 153 : 22, parados.length > 0 ? 27 : 101, parados.length > 0 ? 27 : 52);
  doc.text(
    parados.length > 0
      ? `1. QUADRO DE ATUAÇÃO IMEDIATA — ${parados.length} EQUIPAMENTO(S) INDISPONÍVEL(IS) NO MOMENTO`
      : '1. DISPONIBILIDADE IMEDIATA — 100% DA FROTA ATIVA DISPONÍVEL PARA OPERAÇÃO',
    marginX + 3,
    curY + 4.5
  );
  curY += 8;

  if (parados.length > 0) {
    autoTable(doc, {
      startY: curY,
      margin: { left: marginX, right: marginX },
      head: [
        [
          'Placa / TAG',
          'Família / Modelo',
          'Status Atual',
          'Atualização',
          'Responsável (Grupo)',
          'Prev. Liberação',
          'OS / Local',
          'Motivo & Plano de Ação',
        ],
      ],
      body: parados.map((r) => {
        const eq = r.equipamento;
        return [
          `${eq.placa}\n${eq.teTag || ''}`,
          `${eq.tipoFamiliaCCO}\n${eq.modelo || ''}`,
          STATUS_OPERACIONAL_META[eq.statusAtual]?.shortLabel || eq.statusAtual,
          `${formatBrDate(eq.ultimaAtualizacaoData)} ${eq.ultimaAtualizacaoHora || ''}`,
          `${eq.ultimoResponsavel || '—'} (${eq.ultimoResponsavelGrupo || '—'})`,
          eq.previsaoDisponibilidadeData
            ? `${formatBrDate(eq.previsaoDisponibilidadeData)} ${eq.previsaoDisponibilidadeHora || ''}`
            : 'Sem previsão',
          [eq.osManutencaoAtual && `OS ${eq.osManutencaoAtual}`, eq.localAtual].filter(Boolean).join(' / ') || '—',
          [eq.ultimoMotivo, eq.ultimoPlanoAcao && `Ação: ${eq.ultimoPlanoAcao}`].filter(Boolean).join(' • ') || '—',
        ];
      }),
      styles: { fontSize: 7.2, cellPadding: 2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [153, 27, 27], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [255, 247, 247] },
    });
    curY = ((doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || curY) + 6;
  }

  // Bloco 2: Consolidado por Tipo de Equipamento
  doc.setFillColor(226, 232, 240);
  doc.rect(marginX, curY, pw - marginX * 2, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 39, 68);
  doc.text('2. INDICADORES DE CONFIABILIDADE POR TIPO DE EQUIPAMENTO (DF %, MTTR & MTBF)', marginX + 3, curY + 4.5);
  curY += 8;

  autoTable(doc, {
    startY: curY,
    margin: { left: marginX, right: marginX },
    head: [
      [
        'Tipo / Família de Equipamento',
        'Frota',
        'Disp.',
        'Indisp.',
        'Horas Prog.',
        'Horas Corret.',
        'DF (%)',
        'Falhas',
        'MTTR (h)',
        'MTBF (h)',
      ],
    ],
    body: dashboard.byTipo.map((g) => [
      g.chave,
      g.qtdEquipamentos,
      g.disponiveisAgora,
      g.indisponiveisAgora,
      `${formatNumBr(g.horasProgramadas, 1)}h`,
      `${formatNumBr(g.horasCorretiva, 1)}h`,
      `${formatNumBr(g.dfPct, 2)}%`,
      g.qtdFalhas,
      `${formatNumBr(g.mttrHoras, 2)}h`,
      `${formatNumBr(g.mtbfHoras, 1)}h`,
    ]),
    styles: { fontSize: 7.5, cellPadding: 2, halign: 'center' },
    columnStyles: { 0: { halign: 'left', fontStyle: 'bold' } },
    headStyles: { fillColor: [15, 39, 68], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 6) {
        const num = parseFloat(String(data.cell.raw || '100').replace(',', '.'));
        if (!isNaN(num)) {
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.textColor = num >= 95 ? [22, 101, 52] : [153, 27, 27];
          data.cell.styles.fillColor = num >= 95 ? [220, 252, 231] : [254, 226, 226];
        }
      }
    },
  });

  // Nova página: Detalhamento Completo da Frota
  doc.addPage();
  doc.setFillColor(15, 39, 68);
  doc.rect(0, 0, pw, 14, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('3. DETALHAMENTO INDIVIDUAL DA FROTA PORTO — STATUS, DF%, MTTR & MTBF', marginX, 9);

  const sortedAll = [...dashboard.rows].sort((a, b) => {
    const aInd = STATUS_OPERACIONAL_META[a.equipamento.statusAtual]?.isIndisponivel ? 0 : 1;
    const bInd = STATUS_OPERACIONAL_META[b.equipamento.statusAtual]?.isIndisponivel ? 0 : 1;
    if (aInd !== bInd) return aInd - bInd;
    return a.dfPct - b.dfPct || a.equipamento.placa.localeCompare(b.equipamento.placa);
  });

  autoTable(doc, {
    startY: 18,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      [
        'Placa / ID',
        'TE+TAG',
        'Tipo / Modelo',
        'Setor/Turno',
        'Status Atual',
        'Últ. Atualiz. / Resp.',
        'Previsão',
        'DF %',
        'MTTR',
        'MTBF',
        'Falhas',
      ],
    ],
    body: sortedAll.map((r) => {
      const eq = r.equipamento;
      const stMeta = STATUS_OPERACIONAL_META[eq.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
      return [
        eq.placa,
        eq.teTag || '—',
        `${eq.tipoFamiliaCCO} (${eq.modelo || '—'})`,
        `${eq.setor || 'MFE'} • ${eq.ultimoTurnoAtualizacao || eq.turnoHabitual}`,
        stMeta.shortLabel,
        eq.ultimaAtualizacaoData
          ? `${formatBrDate(eq.ultimaAtualizacaoData)} • ${eq.ultimoResponsavel || '—'} (${eq.ultimoResponsavelGrupo || '—'})`
          : '—',
        eq.previsaoDisponibilidadeData
          ? `${formatBrDate(eq.previsaoDisponibilidadeData)} ${eq.previsaoDisponibilidadeHora || ''}`
          : stMeta.isDisponivel
          ? 'Disponível'
          : '—',
        `${formatNumBr(r.dfPct, 1)}%`,
        r.mttrHoras > 0 ? `${formatNumBr(r.mttrHoras, 2)}h` : '—',
        `${formatNumBr(r.mtbfHoras, 1)}h`,
        r.qtdFalhas,
      ];
    }),
    styles: { fontSize: 6.8, cellPadding: 1.7, valign: 'middle' },
    headStyles: { fillColor: [15, 39, 68], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { fontStyle: 'bold', halign: 'center' },
      1: { halign: 'center' },
      4: { halign: 'center', fontStyle: 'bold' },
      7: { halign: 'center', fontStyle: 'bold' },
      8: { halign: 'right' },
      9: { halign: 'right' },
      10: { halign: 'center' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 7) {
        const num = parseFloat(String(data.cell.raw || '100').replace(',', '.'));
        if (!isNaN(num)) {
          data.cell.styles.textColor = num >= 95 ? [22, 101, 52] : [153, 27, 27];
          data.cell.styles.fillColor = num >= 95 ? [220, 252, 231] : [254, 226, 226];
        }
      }
    },
  });

  // Seção 4: Falhas Apontadas no Período (quando houver ocorrências)
  if (dashboard.allFalhas.length > 0) {
    doc.addPage();
    let fY = 16;

    doc.setFillColor(185, 28, 28);
    doc.rect(marginX, fY, pw - marginX * 2, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      `4. DETALHAMENTO DAS FALHAS APONTADAS NO PERÍODO (${dashboard.allFalhas.length} OCORRÊNCIAS)`,
      marginX + 3,
      fY + 4.8
    );

    autoTable(doc, {
      startY: fY + 9,
      margin: { left: marginX, right: marginX, bottom: 16 },
      head: [
        [
          'Data',
          'Placa',
          'Tipo / Família',
          'Origem',
          'Horário',
          'Duração',
          'Defeito / Serviço',
          'Tipo / OS',
          'Local / Operador',
          'Solução / Plano de Ação',
        ],
      ],
      body: dashboard.allFalhas.slice(0, 120).map((f) => [
        formatBrDate(f.data),
        f.placa,
        f.tipoFamiliaCCO,
        f.origem === 'CCO_CORRETIVA'
          ? 'CCO Corretiva'
          : f.origem === 'CCO_ATRASO'
          ? 'CCO Atraso'
          : 'Status Diário',
        f.horaInicio ? `${f.horaInicio}-${f.emAberto ? 'Aberto' : f.horaFim || '—'}` : f.turno,
        `${f.duracaoHoras.toFixed(2)}h (${f.duracaoMin}m)`,
        f.servicoDefeito || '—',
        [f.tipoManutencao, f.ordemServico ? `OS ${f.ordemServico}` : ''].filter(Boolean).join(' • ') || '—',
        [f.localDetalhe || f.localTipo, f.operadorResponsavel].filter(Boolean).join(' | ') || '—',
        f.solucaoAcao || '—',
      ]),
      styles: { fontSize: 6.5, cellPadding: 1.5, valign: 'middle', textColor: [30, 41, 59] },
      headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [254, 242, 242] },
      columnStyles: {
        0: { halign: 'center', cellWidth: 17 },
        1: { fontStyle: 'bold', halign: 'center', cellWidth: 18 },
        2: { cellWidth: 26 },
        3: { halign: 'center', cellWidth: 22 },
        4: { halign: 'center', cellWidth: 20 },
        5: { halign: 'right', fontStyle: 'bold', cellWidth: 20 },
        6: { cellWidth: 48 },
        7: { cellWidth: 24 },
        8: { cellWidth: 34 },
      },
    });
  }

  // Rodapé corporativo em todas as páginas
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(26, 138, 122);
    doc.setLineWidth(0.4);
    doc.line(marginX, ph - 11, pw - marginX, ph - 11);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `BUSATO TRANSPORTES E LOCAÇÕES • Operação Porto (Contrato 5900053644) • Emitido em ${emitidoEm}`,
      marginX,
      ph - 6.5
    );
    doc.text(`Página ${p} de ${totalPages}`, pw - marginX, ph - 6.5, { align: 'right' });
  }

  doc.save(`Busato_Relatorio_Executivo_Equipamentos_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// ============================================================================
// 3. EXCEL & PDF EXECUTIVO — CADASTRO OFICIAL FROTA PORTO
// ============================================================================

export function exportFrotaPortoExcelExecutive(equipamentos: EquipamentoPorto[]): void {
  const wb = XLSX.utils.book_new();
  const emitidoEm = nowTimestampBr();

  // Aba 1: Resumo da Frota por Família
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [28, 12, 12, 12, 12, 13, 13, 14, 14];

    fillBanner(
      ws,
      'BUSATO TRANSPORTES — INVENTÁRIO EXECUTIVO DA FROTA PORTO',
      `Base Oficial: Aba FROTA PORTO (RELEQUIP)   |   Total: ${equipamentos.length} equipamentos   |   Emitido em: ${emitidoEm}`,
      cols.length,
      merges,
      rowHeights
    );

    const famMap = new Map<
      string,
      {
        total: number;
        ativos: number;
        proprios: number;
        locados: number;
        corretivas: number;
        preventivas: number;
        disp: number;
      }
    >();
    equipamentos.forEach((e) => {
      const k = e.tipoFamiliaCCO || 'Outro';
      const cur = famMap.get(k) || {
        total: 0,
        ativos: 0,
        proprios: 0,
        locados: 0,
        corretivas: 0,
        preventivas: 0,
        disp: 0,
      };
      const stMeta = STATUS_OPERACIONAL_META[e.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
      cur.total++;
      if (e.situacao === 'Ativo') cur.ativos++;
      if (e.frota.toUpperCase().includes('PRÓP') || e.frota.toUpperCase().includes('PROP')) cur.proprios++;
      else cur.locados++;
      if (stMeta.isCorretiva) cur.corretivas++;
      else if (e.statusAtual === 'MANUTENCAO_PREVENTIVA') cur.preventivas++;
      if (stMeta.isDisponivel) cur.disp++;
      famMap.set(k, cur);
    });

    let r = 3;
    const headers = [
      'Família de Equipamento',
      'Qtd Total',
      'Ativos',
      'Próprios',
      'Locados',
      'Corretivas',
      'Preventivas',
      'Disponíveis',
      '% Disponível',
    ];
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    const totals = {
      total: 0,
      ativos: 0,
      proprios: 0,
      locados: 0,
      corretivas: 0,
      preventivas: 0,
      disp: 0,
    };

    Array.from(famMap.entries())
      .sort((a, b) => b[1].total - a[1].total)
      .forEach(([fam, st], idx) => {
        const z = idx % 2 === 1;
        const baseAtivo = st.ativos > 0 ? st.ativos : st.total;
        const pctDisp = baseAtivo > 0 ? st.disp / baseAtivo : 0;

        totals.total += st.total;
        totals.ativos += st.ativos;
        totals.proprios += st.proprios;
        totals.locados += st.locados;
        totals.corretivas += st.corretivas;
        totals.preventivas += st.preventivas;
        totals.disp += st.disp;

        setCell(ws, r, 0, fam, makeCellStyle(z, 'left', true), 's');
        setCell(ws, r, 1, st.total, makeCellStyle(z, 'center', true, undefined, '#,##0'), 'n');
        setCell(ws, r, 2, st.ativos, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
        setCell(ws, r, 3, st.proprios, makeCellStyle(z, 'center', false, 'blue', '#,##0'), 'n');
        setCell(ws, r, 4, st.locados, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
        setCell(
          ws,
          r,
          5,
          st.corretivas,
          makeCellStyle(z, 'center', st.corretivas > 0, st.corretivas > 0 ? 'red' : undefined, '#,##0'),
          'n'
        );
        setCell(
          ws,
          r,
          6,
          st.preventivas,
          makeCellStyle(z, 'center', st.preventivas > 0, st.preventivas > 0 ? 'amber' : undefined, '#,##0'),
          'n'
        );
        setCell(ws, r, 7, st.disp, makeCellStyle(z, 'center', true, 'green', '#,##0'), 'n');
        setCell(
          ws,
          r,
          8,
          Number(pctDisp.toFixed(4)),
          makeCellStyle(z, 'center', true, pctDisp >= 0.85 ? 'green' : pctDisp >= 0.7 ? 'amber' : 'red', '0.0%'),
          'n'
        );
        rowHeights[r] = { hpt: 21 };
        r++;
      });

    const totalBase = totals.ativos > 0 ? totals.ativos : totals.total;
    const totalPctDisp = totalBase > 0 ? totals.disp / totalBase : 0;
    setCell(ws, r, 0, 'TOTAL GERAL DA FROTA', { ...STYLE_TOTAL, alignment: { horizontal: 'left', vertical: 'center' } }, 's');
    setCell(ws, r, 1, totals.total, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 2, totals.ativos, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 3, totals.proprios, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 4, totals.locados, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 5, totals.corretivas, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 6, totals.preventivas, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 7, totals.disp, { ...STYLE_TOTAL, numFmt: '#,##0' }, 'n');
    setCell(ws, r, 8, Number(totalPctDisp.toFixed(4)), { ...STYLE_TOTAL, numFmt: '0.0%' }, 'n');
    rowHeights[r] = { hpt: 24 };
    r++;

    finalizeSheet(ws, r, cols, merges, rowHeights);
    XLSX.utils.book_append_sheet(wb, ws, 'Resumo Frota Porto');
  }

  // Aba 2: Cadastro Completo FROTA PORTO
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [13, 9, 13, 12, 11, 22, 22, 20, 18, 16, 15, 10, 10, 22, 16, 12, 10, 9, 9, 11];

    fillBanner(
      ws,
      'CADASTRO OFICIAL DE EQUIPAMENTOS — FROTA PORTO (INTEGRADO AO CCO)',
      `Emitido em: ${emitidoEm}   |   ${equipamentos.length} ativos registrados`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Placa / ID',
      'TAG',
      'TE + TAG',
      'Frota',
      'Situação',
      'Status Operacional',
      'Família CCO',
      'Descrição',
      'Modelo',
      'Fabricante',
      'Capacidade',
      'Setor',
      'Turno',
      'Chassi / Série',
      'Renavam',
      'Nota Fiscal',
      'Ano Fab.',
      'Ano Mod.',
      'UF',
      'Cor',
    ];

    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    equipamentos.forEach((e, idx) => {
      const z = idx % 2 === 1;
      const stMeta = STATUS_OPERACIONAL_META[e.statusAtual] || STATUS_OPERACIONAL_META.DISPONIVEL;
      setCell(ws, r, 0, e.placa, makeCellStyle(z, 'center', true), 's');
      setCell(ws, r, 1, e.tag || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 2, e.teTag || '—', makeCellStyle(z, 'center', true, 'blue'), 's');
      setCell(ws, r, 3, e.frota, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 4, e.situacao, makeCellStyle(z, 'center', true, e.situacao === 'Ativo' ? 'green' : 'gray'), 's');
      setCell(ws, r, 5, stMeta.label, makeCellStyle(z, 'center', true, statusToBadgeTone(e.statusAtual)), 's');
      setCell(ws, r, 6, e.tipoFamiliaCCO, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 7, e.descricao || e.tipoImplemento || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 8, e.modelo || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 9, e.fabricante || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 10, e.capacidade || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 11, e.setor || 'MFE', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 12, e.turnoHabitual || '12h', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 13, e.chassi || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 14, e.renavam || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 15, e.notaFiscal || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 16, e.anoFab || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 17, e.anoMod || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 18, e.estado || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 19, e.cor || '—', makeCellStyle(z, 'center', false), 's');
      rowHeights[r] = { hpt: 21 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:T${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'FROTA PORTO');
  }

  XLSX.writeFile(
    wb,
    `Busato_Inventario_Frota_Porto_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function exportFrotaPortoPdfExecutive(equipamentos: EquipamentoPorto[]): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoBase64 = await getBusatoLogoBase64();
  const emitidoEm = nowTimestampBr();
  const marginX = 10;

  doc.setFillColor(15, 39, 68);
  doc.rect(0, 0, pw, 24, 'F');
  doc.setFillColor(26, 138, 122);
  doc.rect(0, 24, pw, 2, 'F');

  if (logoBase64) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(10, 4, 40, 15, 2, 2, 'F');
      doc.addImage(logoBase64, 'PNG', 12, 5.5, 36, 12);
    } catch {
      // fallback
    }
  }

  const totalDisponiveis = equipamentos.filter((e) => STATUS_OPERACIONAL_META[e.statusAtual]?.isDisponivel).length;
  const totalCorretivas = equipamentos.filter((e) => STATUS_OPERACIONAL_META[e.statusAtual]?.isCorretiva).length;
  const totalPreventivas = equipamentos.filter((e) => e.statusAtual === 'MANUTENCAO_PREVENTIVA').length;

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('INVENTÁRIO EXECUTIVO DE EQUIPAMENTOS — FROTA PORTO', 55, 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Total: ${equipamentos.length} ativos   •   Disponíveis: ${totalDisponiveis}   •   Corretivas: ${totalCorretivas}   •   Preventivas: ${totalPreventivas}   •   Emitido em: ${emitidoEm}`,
    55,
    18
  );

  autoTable(doc, {
    startY: 30,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      [
        'Placa / ID',
        'TE+TAG',
        'Família CCO',
        'Modelo / Fabricante',
        'Capacidade',
        'Ano',
        'Frota',
        'Setor/Turno',
        'Chassi / Série',
        'Status',
      ],
    ],
    body: equipamentos.map((e) => [
      e.placa,
      e.teTag || '—',
      e.tipoFamiliaCCO,
      `${e.modelo || '—'} (${e.fabricante || '—'})`,
      e.capacidade || '—',
      e.anoFab ? `${e.anoFab}/${e.anoMod || e.anoFab}` : '—',
      e.frota,
      `${e.setor || 'MFE'} • ${e.turnoHabitual || '12h'}`,
      e.chassi || '—',
      STATUS_OPERACIONAL_META[e.statusAtual]?.shortLabel || e.statusAtual,
    ]),
    styles: { fontSize: 6.9, cellPadding: 1.7, valign: 'middle' },
    headStyles: { fillColor: [15, 39, 68], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { fontStyle: 'bold', halign: 'center' },
      1: { halign: 'center' },
      5: { halign: 'center' },
      6: { halign: 'center' },
      7: { halign: 'center' },
      9: { halign: 'center', fontStyle: 'bold' },
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(26, 138, 122);
    doc.setLineWidth(0.4);
    doc.line(marginX, ph - 11, pw - marginX, ph - 11);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`BUSATO TRANSPORTES E LOCAÇÕES • Inventário Oficial Frota Porto • ${emitidoEm}`, marginX, ph - 6.5);
    doc.text(`Página ${p} de ${totalPages}`, pw - marginX, ph - 6.5, { align: 'right' });
  }

  doc.save(`Busato_Inventario_Frota_Porto_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// ============================================================================
// 4. RELATÓRIOS EXECUTIVOS — ANÁLISE OPERACIONAL & DF DE GESTÃO DE FROTAS
//    (CCO × MEDIÇÃO PORTO × CONTRATOS QQP × CONFERÊNCIA DE OPERADORES)
// ============================================================================

export function exportAnaliseOperacionalExcelExecutive(
  dashboard: FleetReliabilityDashboard,
  periodLabel: string
): void {
  const wb = XLSX.utils.book_new();
  const emitidoEm = nowTimestampBr();
  const { kpis } = dashboard;

  // ── ABA 1: RESUMO DF DE GESTÃO DE FROTAS (CCO × MEDIÇÃO) ─────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [26, 10, 11, 13, 12, 10, 11, 11, 12, 13, 13, 12];

    fillBanner(
      ws,
      'BUSATO TRANSPORTES — ANÁLISE OPERACIONAL & DF DE GESTÃO DE FROTAS',
      `Operação Porto (Contrato 5900053644)   |   Período: ${periodLabel}   |   Emitido em: ${emitidoEm}`,
      cols.length,
      merges,
      rowHeights
    );

    let r = 3;
    setCell(ws, r, 0, '1. PAINEL EXECUTIVO — OPERAÇÃO CCO × MEDIÇÃO PORTO × OPERADORES', STYLE_SECTION, 's');
    for (let c = 1; c < cols.length; c++) setCell(ws, r, c, '', STYLE_SECTION, 's');
    merges.push({ s: { r, c: 0 }, e: { r, c: cols.length - 1 } });
    rowHeights[r] = { hpt: 22 };
    r++;

    const kpiBlocks = [
      {
        label: 'DF OPERAÇÃO CCO',
        val: kpis.dfMediaCcoPct !== null ? `${formatNumBr(kpis.dfMediaCcoPct, 2)}%` : '—',
        sub: `${kpis.totalTurnosCCO} turnos • ${formatNumBr(kpis.totalHorasCorretivaPeriodo, 1)}h parada`,
        tone: (kpis.dfMediaCcoPct !== null && kpis.dfMediaCcoPct < 95 ? 'red' : 'blue') as BadgeTone,
      },
      {
        label: 'DF ATENDIMENTO MEDIÇÃO',
        val: kpis.dfMediaMedicaoPct !== null ? `${formatNumBr(kpis.dfMediaMedicaoPct, 2)}%` : '—',
        sub: `${kpis.totalLinhasMedicao} linhas • ${formatNumBr(kpis.totalHorasExecutadasMedicao, 1)}h atend.`,
        tone: (kpis.dfMediaMedicaoPct !== null && kpis.dfMediaMedicaoPct < 95 ? 'red' : 'green') as BadgeTone,
      },
      {
        label: 'FALHAS CCO / MTTR',
        val: `${kpis.totalFalhasPeriodo} falhas`,
        sub: `MTTR: ${formatNumBr(kpis.mttrMedioHoras, 2)}h • MTBF: ${formatNumBr(kpis.mtbfMedioHoras, 1)}h`,
        tone: (kpis.totalFalhasPeriodo > 0 ? 'amber' : 'green') as BadgeTone,
      },
      {
        label: 'DIVERGÊNCIAS OPERADOR',
        val: `${kpis.divergenciasOperadorCount} placas`,
        sub: `${kpis.alertasFalhaOperacionalCount} c/ falha • ${kpis.trocasOperadorPeriodo} trocas`,
        tone: (kpis.divergenciasOperadorCount > 0 ? 'red' : 'green') as BadgeTone,
      },
    ];

    const rLbl = r;
    const rVal = r + 1;
    const rSub = r + 2;
    rowHeights[rLbl] = { hpt: 18 };
    rowHeights[rVal] = { hpt: 28 };
    rowHeights[rSub] = { hpt: 18 };

    kpiBlocks.forEach((b, i) => {
      const c0 = i * 3;
      const c1 = c0 + 2;
      for (let c = c0; c <= c1; c++) {
        setCell(ws, rLbl, c, c === c0 ? b.label : '', STYLE_TH, 's');
        setCell(ws, rVal, c, c === c0 ? b.val : '', {
          ...makeCellStyle(false, 'center', true, b.tone),
          font: { name: 'Calibri', sz: 14, bold: true, color: { rgb: b.tone === 'red' ? '991B1B' : b.tone === 'green' ? '166534' : b.tone === 'amber' ? '92400E' : '1E40AF' } },
        }, 's');
        setCell(ws, rSub, c, c === c0 ? b.sub : '', makeCellStyle(true, 'center', false), 's');
      }
      merges.push({ s: { r: rLbl, c: c0 }, e: { r: rLbl, c: c1 } });
      merges.push({ s: { r: rVal, c: c0 }, e: { r: rVal, c: c1 } });
      merges.push({ s: { r: rSub, c: c0 }, e: { r: rSub, c: c1 } });
    });

    r += 4;
    setCell(ws, r, 0, '2. DF DE GESTÃO DE FROTAS POR TIPO DE EQUIPAMENTO (CCO × MEDIÇÃO)', STYLE_SECTION, 's');
    for (let c = 1; c < cols.length; c++) setCell(ws, r, c, '', STYLE_SECTION, 's');
    merges.push({ s: { r, c: 0 }, e: { r, c: cols.length - 1 } });
    rowHeights[r] = { hpt: 22 };
    r++;

    const headersTipo = [
      'Tipo / Família',
      'Frota',
      'Turnos CCO',
      'H. Parada CCO',
      'DF % CCO',
      'Falhas',
      'MTTR (h)',
      'MTBF (h)',
      'Linhas Med.',
      'H. Demanda',
      'H. Atendido',
      'DF % Medição',
    ];
    headersTipo.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    dashboard.byTipo.forEach((g, idx) => {
      const z = idx % 2 === 1;
      setCell(ws, r, 0, g.chave, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 1, g.qtdEquipamentos, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 2, g.turnosCCO, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 3, g.horasCorretiva, makeCellStyle(z, 'right', g.horasCorretiva > 0, g.horasCorretiva > 0 ? 'red' : undefined, '#,##0.0'), 'n');
      if (g.dfCcoPct !== null) {
        setCell(ws, r, 4, Number((g.dfCcoPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(g.dfCcoPct), '0.00%'), 'n');
      } else {
        setCell(ws, r, 4, '—', makeCellStyle(z, 'center', false), 's');
      }
      setCell(ws, r, 5, g.qtdFalhas, makeCellStyle(z, 'center', g.qtdFalhas > 0, undefined, '#,##0'), 'n');
      setCell(ws, r, 6, g.mttrHoras, makeCellStyle(z, 'right', false, undefined, '0.00'), 'n');
      setCell(ws, r, 7, g.mtbfHoras, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 8, g.linhasMedicao, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 9, g.horasDemandaMedicao, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 10, g.horasExecutadasMedicao, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      if (g.dfMedicaoPct !== null) {
        setCell(ws, r, 11, Number((g.dfMedicaoPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(g.dfMedicaoPct), '0.00%'), 'n');
      } else {
        setCell(ws, r, 11, '—', makeCellStyle(z, 'center', false), 's');
      }
      rowHeights[r] = { hpt: 21 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights);
    XLSX.utils.book_append_sheet(wb, ws, 'Resumo DF Frota');
  }

  // ── ABA 2: LADO A LADO CCO × MEDIÇÃO (POR PLACA) ───────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [13, 12, 22, 9, 9, 11, 11, 9, 11, 10, 10, 10, 12, 12, 11, 12, 22, 16];

    fillBanner(
      ws,
      'COMPARATIVO LADO A LADO POR PLACA — OPERAÇÃO CCO × MEDIÇÃO PORTO',
      `Período: ${periodLabel}   |   CCO (Paradas & Falhas) × Medição (Demanda & Atendimento) × Operadores`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Placa',
      'TE + TAG',
      'Tipo / Família',
      'Setor',
      'Turnos CCO',
      'H. Prog CCO',
      'H. Parada CCO',
      'Falhas CCO',
      'DF % CCO',
      'MTTR (h)',
      'MTBF (h)',
      'Linhas Med.',
      'H. Demanda',
      'H. Atendido',
      'H. Perdas',
      'DF % Medição',
      'Operador (Status)',
      'Conf. Operador',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    const activeRows = dashboard.rows.filter(
      (x) => x.equipamento.situacao === 'Ativo' && x.equipamento.statusAtual !== 'INATIVO'
    );
    activeRows.forEach((row, idx) => {
      const z = idx % 2 === 1;
      const eq = row.equipamento;
      setCell(ws, r, 0, eq.placa, makeCellStyle(z, 'center', true), 's');
      setCell(ws, r, 1, eq.teTag || eq.tag || '—', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 2, eq.tipoFamiliaCCO, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 3, eq.setor || 'MFE', makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 4, row.turnosOperadosCCO, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 5, row.horasProgramadas, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 6, row.horasParadaCorretiva, makeCellStyle(z, 'right', row.horasParadaCorretiva > 0, row.horasParadaCorretiva > 0 ? 'red' : undefined, '#,##0.0'), 'n');
      setCell(ws, r, 7, row.qtdFalhas, makeCellStyle(z, 'center', row.qtdFalhas > 0, row.qtdFalhas > 0 ? 'red' : undefined, '#,##0'), 'n');
      if (row.dfPctCCO !== null) {
        setCell(ws, r, 8, Number((row.dfPctCCO / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(row.dfPctCCO), '0.00%'), 'n');
      } else {
        setCell(ws, r, 8, '—', makeCellStyle(z, 'center', false), 's');
      }
      setCell(ws, r, 9, row.mttrHoras, makeCellStyle(z, 'right', false, undefined, '0.00'), 'n');
      setCell(ws, r, 10, row.mtbfHoras, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 11, row.linhasAtendimentoMedicao, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 12, row.horasDemandaMedicao, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 13, row.horasExecutadasMedicao, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 14, row.horasPerdaMedicao, makeCellStyle(z, 'right', row.horasPerdaMedicao > 0, row.horasPerdaMedicao > 0 ? 'red' : undefined, '#,##0.0'), 'n');
      if (row.dfAtendimentoMedicaoPct !== null) {
        setCell(ws, r, 15, Number((row.dfAtendimentoMedicaoPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(row.dfAtendimentoMedicaoPct), '0.00%'), 'n');
      } else {
        setCell(ws, r, 15, '—', makeCellStyle(z, 'center', false), 's');
      }
      setCell(ws, r, 16, row.operadorStatusDiario || '—', makeCellStyle(z, 'left', false), 's');
      const opTone: BadgeTone | undefined =
        row.statusConferenciaOperador === 'DIVERGENCIA'
          ? 'red'
          : row.statusConferenciaOperador === 'TROCA_REGISTRADA'
          ? 'amber'
          : row.statusConferenciaOperador === 'CONFORME'
          ? 'green'
          : undefined;
      setCell(ws, r, 17, row.statusConferenciaOperador, makeCellStyle(z, 'center', Boolean(opTone), opTone), 's');
      rowHeights[r] = { hpt: 21 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:R${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'CCO x Medicao (Placas)');
  }

  // ── ABA 3: AUDITORIA DE OPERADORES & FALHAS OPERACIONAIS ───────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [13, 20, 24, 24, 24, 16, 10, 34];

    fillBanner(
      ws,
      'CONFERÊNCIA DE OPERADORES POR PLACA (STATUS DIÁRIO × CCO × MEDIÇÃO)',
      `Período: ${periodLabel}   |   Auditoria de Trocas de Pessoas & Falhas Operacionais`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Placa',
      'Tipo Equipamento',
      'Status Diário (Alocado)',
      'Operador(es) CCO',
      'Operador(es) Medição',
      'Conferência',
      'Falhas CCO',
      'Diagnóstico',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    dashboard.rows
      .filter((x) => x.operadorStatusDiario || x.operadoresCCO.length > 0 || x.operadoresMedicao.length > 0)
      .forEach((row, idx) => {
        const z = idx % 2 === 1;
        const tone: BadgeTone =
          row.statusConferenciaOperador === 'DIVERGENCIA'
            ? 'red'
            : row.statusConferenciaOperador === 'TROCA_REGISTRADA'
            ? 'amber'
            : 'green';
        setCell(ws, r, 0, row.equipamento.placa, makeCellStyle(z, 'center', true), 's');
        setCell(ws, r, 1, row.equipamento.tipoFamiliaCCO, makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 2, row.operadorStatusDiario || '—', makeCellStyle(z, 'left', true), 's');
        setCell(ws, r, 3, row.operadoresCCO.join(', ') || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 4, row.operadoresMedicao.join(', ') || '—', makeCellStyle(z, 'left', false), 's');
        setCell(ws, r, 5, row.statusConferenciaOperador, makeCellStyle(z, 'center', true, tone), 's');
        setCell(ws, r, 6, row.qtdFalhas, makeCellStyle(z, 'center', row.qtdFalhas > 0, row.qtdFalhas > 0 ? 'red' : undefined, '#,##0'), 'n');
        setCell(ws, r, 7, row.detalheConferenciaOperador, makeCellStyle(z, 'left', false), 's');
        rowHeights[r] = { hpt: 21 };
        r++;
      });

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:H${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Operadores e Divergencias');
  }

  // ── ABA 4: CONTRATOS QQP (MEDIÇÃO × CCO — OPERACIONAL) ─────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [42, 9, 9, 24, 11, 13, 14, 13, 13, 11];

    fillBanner(
      ws,
      'ANÁLISE OPERACIONAL POR LINHA CONTRATUAL (QQP) — MEDIÇÃO PORTO × CCO',
      `Período: ${periodLabel}   |   Aderência Operacional por Linha QQP`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Linha Contratual (QQP)',
      'Frente',
      'Turno',
      'Placas Alocadas',
      'Linhas Med.',
      'H. Meta (h)',
      'H. Trabalhadas (h)',
      'DF Contrato',
      'DF CCO',
      'Falhas CCO',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    dashboard.byContratoQqp.forEach((c, idx) => {
      const z = idx % 2 === 1;
      setCell(ws, r, 0, c.tipoQqp, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 1, c.frente, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 2, c.turno, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 3, c.placasAlocadas.join(', ') || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 4, c.linhasMedicao, makeCellStyle(z, 'center', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 5, c.horasMetaContrato, makeCellStyle(z, 'right', false, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 6, c.horasTrabalhadasMedicao, makeCellStyle(z, 'right', true, undefined, '#,##0.0'), 'n');
      setCell(ws, r, 7, Number((c.dfContratoMedicaoPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(c.dfContratoMedicaoPct), '0.00%'), 'n');
      if (c.dfCcoPct !== null) {
        setCell(ws, r, 8, Number((c.dfCcoPct / 100).toFixed(4)), makeCellStyle(z, 'center', true, dfToBadgeTone(c.dfCcoPct), '0.00%'), 'n');
      } else {
        setCell(ws, r, 8, '—', makeCellStyle(z, 'center', false), 's');
      }
      setCell(ws, r, 9, c.falhasCCO, makeCellStyle(z, 'center', c.falhasCCO > 0, c.falhasCCO > 0 ? 'red' : undefined, '#,##0'), 'n');
      rowHeights[r] = { hpt: 21 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:J${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Contratos QQP');
  }

  // ── ABA 5: FALHAS APONTADAS ────────────────────────────────────────────────
  {
    const ws: XLSX.WorkSheet = {};
    const merges: XLSX.Range[] = [];
    const rowHeights: { hpt: number }[] = [];
    const cols = [12, 13, 22, 16, 11, 10, 10, 11, 11, 28, 18, 16, 22, 28];

    fillBanner(
      ws,
      'DETALHAMENTO DE FALHAS APONTADAS (OPERAÇÃO CCO)',
      `Período: ${periodLabel}   |   Total de Falhas: ${dashboard.allFalhas.length}`,
      cols.length,
      merges,
      rowHeights
    );

    const headers = [
      'Data',
      'Placa',
      'Tipo Equipamento',
      'Origem',
      'Turno',
      'Início',
      'Fim',
      'Dur. (min)',
      'Dur. (h)',
      'Defeito / Serviço / Motivo',
      'Tipo Manut.',
      'Local',
      'Operador',
      'Solução / Plano de Ação',
    ];
    let r = 3;
    const headerRow = r;
    headers.forEach((h, c) => setCell(ws, r, c, h, STYLE_TH, 's'));
    rowHeights[r] = { hpt: 26 };
    r++;

    dashboard.allFalhas.forEach((f, idx) => {
      const z = idx % 2 === 1;
      setCell(ws, r, 0, formatBrDate(f.data), makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 1, f.placa, makeCellStyle(z, 'center', true), 's');
      setCell(ws, r, 2, f.tipoFamiliaCCO, makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 3, f.origem === 'CCO_CORRETIVA' ? 'CCO Corretiva' : 'CCO Atraso', makeCellStyle(z, 'center', true, f.origem === 'CCO_CORRETIVA' ? 'red' : 'amber'), 's');
      setCell(ws, r, 4, f.turno, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 5, f.horaInicio, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 6, f.horaFim, makeCellStyle(z, 'center', f.emAberto, f.emAberto ? 'red' : undefined), 's');
      setCell(ws, r, 7, f.duracaoMin, makeCellStyle(z, 'right', false, undefined, '#,##0'), 'n');
      setCell(ws, r, 8, f.duracaoHoras, makeCellStyle(z, 'right', true, 'red', '0.00'), 'n');
      setCell(ws, r, 9, f.servicoDefeito, makeCellStyle(z, 'left', true), 's');
      setCell(ws, r, 10, f.tipoManutencao, makeCellStyle(z, 'center', false), 's');
      setCell(ws, r, 11, [f.localTipo, f.localDetalhe].filter(Boolean).join(' - ') || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 12, f.operadorResponsavel || '—', makeCellStyle(z, 'left', false), 's');
      setCell(ws, r, 13, f.solucaoAcao || '—', makeCellStyle(z, 'left', false), 's');
      rowHeights[r] = { hpt: 21 };
      r++;
    });

    finalizeSheet(ws, r, cols, merges, rowHeights, `A${headerRow + 1}:N${r}`);
    XLSX.utils.book_append_sheet(wb, ws, 'Falhas Apontadas');
  }

  XLSX.writeFile(
    wb,
    `Busato_Analise_Operacional_DF_Frota_${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function exportAnaliseOperacionalPdfExecutive(
  dashboard: FleetReliabilityDashboard,
  periodLabel: string
): Promise<void> {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const logoBase64 = await getBusatoLogoBase64();
  const emitidoEm = nowTimestampBr();
  const marginX = 10;
  const { kpis } = dashboard;

  // Cabeçalho Corporativo Busato
  doc.setFillColor(15, 39, 68);
  doc.rect(0, 0, pw, 25, 'F');
  doc.setFillColor(26, 138, 122);
  doc.rect(0, 25, pw, 2.2, 'F');

  if (logoBase64) {
    try {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(10, 4.5, 42, 16, 2, 2, 'F');
      doc.addImage(logoBase64, 'PNG', 12, 6, 38, 13);
    } catch {
      // fallback
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.text('RELATÓRIO EXECUTIVO — ANÁLISE OPERACIONAL & DF DE GESTÃO DE FROTAS', 57, 11.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Operação Porto (Contrato 5900053644)  •  Período: ${periodLabel}  •  CCO × Medição Porto × Operadores  •  Emitido em: ${emitidoEm}`,
    57,
    18.5
  );

  // 5 Cards KPI lado a lado
  let y = 31;
  const kpiCards = [
    {
      title: 'DF OPERAÇÃO CCO',
      value: kpis.dfMediaCcoPct !== null ? `${formatNumBr(kpis.dfMediaCcoPct, 2)}%` : '—',
      sub: `${kpis.totalTurnosCCO} turnos • ${formatNumBr(kpis.totalHorasCorretivaPeriodo, 1)}h parada`,
      accent: kpis.dfMediaCcoPct !== null && kpis.dfMediaCcoPct < 95 ? [220, 38, 38] : [37, 99, 235],
    },
    {
      title: 'DF ATEND. MEDIÇÃO',
      value: kpis.dfMediaMedicaoPct !== null ? `${formatNumBr(kpis.dfMediaMedicaoPct, 2)}%` : '—',
      sub: `${kpis.totalLinhasMedicao} linhas • ${formatNumBr(kpis.totalHorasExecutadasMedicao, 1)}h`,
      accent: kpis.dfMediaMedicaoPct !== null && kpis.dfMediaMedicaoPct < 95 ? [220, 38, 38] : [16, 185, 129],
    },
    {
      title: 'FALHAS / MTTR',
      value: `${kpis.totalFalhasPeriodo} falhas`,
      sub: `MTTR ${formatNumBr(kpis.mttrMedioHoras, 2)}h • MTBF ${formatNumBr(kpis.mtbfMedioHoras, 1)}h`,
      accent: [217, 119, 6],
    },
    {
      title: 'ADERÊNCIA CONTRATOS',
      value: `${formatNumBr(kpis.aderenciaMediaContratosPct, 2)}%`,
      sub: `${dashboard.byContratoQqp.length} linhas QQP monitoradas`,
      accent: [15, 39, 68],
    },
    {
      title: 'DIVERG. OPERADORES',
      value: `${kpis.divergenciasOperadorCount} placas`,
      sub: `${kpis.alertasFalhaOperacionalCount} alerta(s) c/ falha • ${kpis.trocasOperadorPeriodo} trocas`,
      accent: kpis.divergenciasOperadorCount > 0 ? [220, 38, 38] : [16, 185, 129],
    },
  ];

  const cardGap = 3;
  const cardW = (pw - marginX * 2 - cardGap * (kpiCards.length - 1)) / kpiCards.length;
  const cardH = 19;

  kpiCards.forEach((c, idx) => {
    const x = marginX + idx * (cardW + cardGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, cardW, cardH, 2, 2, 'FD');
    doc.setFillColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.rect(x, y, cardW, 1.8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(c.title, x + 2.5, y + 6);
    doc.setFontSize(12);
    doc.setTextColor(c.accent[0], c.accent[1], c.accent[2]);
    doc.text(c.value, x + 2.5, y + 12.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.3);
    doc.setTextColor(100, 116, 139);
    doc.text(c.sub, x + 2.5, y + 16.8);
  });

  y += cardH + 5;

  // Seção 1: DF de Gestão de Frotas por Tipo (CCO × Medição)
  doc.setFillColor(15, 39, 68);
  doc.rect(marginX, y, pw - marginX * 2, 7, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('1. DF DE GESTÃO DE FROTAS POR TIPO DE EQUIPAMENTO — OPERAÇÃO CCO × MEDIÇÃO PORTO', marginX + 3, y + 4.8);
  y += 8.5;

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      ['Tipo / Família', 'Frota', 'Turnos CCO', 'H. Parada', 'Falhas', 'DF % CCO', 'MTTR', 'MTBF', 'Linhas Med.', 'H. Demanda', 'H. Atendido', 'DF % Medição'],
    ],
    body: dashboard.byTipo.map((g) => [
      g.chave,
      String(g.qtdEquipamentos),
      String(g.turnosCCO),
      `${formatNumBr(g.horasCorretiva, 1)}h`,
      String(g.qtdFalhas),
      g.dfCcoPct !== null ? `${formatNumBr(g.dfCcoPct, 2)}%` : '—',
      `${formatNumBr(g.mttrHoras, 2)}h`,
      `${formatNumBr(g.mtbfHoras, 1)}h`,
      String(g.linhasMedicao),
      `${formatNumBr(g.horasDemandaMedicao, 1)}h`,
      `${formatNumBr(g.horasExecutadasMedicao, 1)}h`,
      g.dfMedicaoPct !== null ? `${formatNumBr(g.dfMedicaoPct, 2)}%` : '—',
    ]),
    styles: { fontSize: 7.2, cellPadding: 1.8, valign: 'middle' },
    headStyles: { fillColor: [15, 39, 68], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // Seção 2: Comparativo Lado a Lado por Placa
  doc.addPage();
  let p2Y = 16;
  doc.setFillColor(15, 39, 68);
  doc.rect(marginX, p2Y, pw - marginX * 2, 7, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('2. COMPARATIVO LADO A LADO POR PLACA — OPERAÇÃO CCO × MEDIÇÃO PORTO × OPERADORES', marginX + 3, p2Y + 4.8);

  const platesWithData = dashboard.rows.filter(
    (r) =>
      r.equipamento.situacao === 'Ativo' &&
      r.equipamento.statusAtual !== 'INATIVO' &&
      (r.hasCcoData || r.hasMedicaoData || Boolean(r.operadorStatusDiario))
  );

  autoTable(doc, {
    startY: p2Y + 9,
    margin: { left: marginX, right: marginX, bottom: 16 },
    head: [
      ['Placa', 'Tipo', 'Turnos CCO', 'H. Parada', 'Falhas', 'DF % CCO', 'MTTR', 'Linhas Med.', 'Demanda', 'Atendido', 'DF % Med.', 'Operador (Status)', 'Conf.'],
    ],
    body: (platesWithData.length > 0 ? platesWithData : dashboard.rows).map((r) => [
      r.equipamento.placa,
      r.equipamento.tipoFamiliaCCO,
      r.turnosOperadosCCO > 0 ? String(r.turnosOperadosCCO) : '—',
      `${formatNumBr(r.horasParadaCorretiva, 1)}h`,
      String(r.qtdFalhas),
      r.dfPctCCO !== null ? `${formatNumBr(r.dfPctCCO, 1)}%` : '—',
      r.mttrHoras > 0 ? `${formatNumBr(r.mttrHoras, 2)}h` : '—',
      r.linhasAtendimentoMedicao > 0 ? String(r.linhasAtendimentoMedicao) : '—',
      r.hasMedicaoData ? `${formatNumBr(r.horasDemandaMedicao, 1)}h` : '—',
      r.hasMedicaoData ? `${formatNumBr(r.horasExecutadasMedicao, 1)}h` : '—',
      r.dfAtendimentoMedicaoPct !== null ? `${formatNumBr(r.dfAtendimentoMedicaoPct, 1)}%` : '—',
      r.operadorStatusDiario || r.operadoresCCO[0] || '—',
      r.statusConferenciaOperador === 'DIVERGENCIA'
        ? 'DIVERG.'
        : r.statusConferenciaOperador === 'TROCA_REGISTRADA'
        ? 'TROCA'
        : r.statusConferenciaOperador === 'CONFORME'
        ? 'OK'
        : '—',
    ]),
    styles: { fontSize: 6.6, cellPadding: 1.5, valign: 'middle' },
    headStyles: { fillColor: [15, 39, 68], textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [248, 250, 252] },
  });

  // Seção 3: Falhas Apontadas no Período
  if (dashboard.allFalhas.length > 0) {
    doc.addPage();
    doc.setFillColor(185, 28, 28);
    doc.rect(marginX, 16, pw - marginX * 2, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      `3. FALHAS APONTADAS NO PERÍODO — OPERAÇÃO CCO (${dashboard.allFalhas.length} OCORRÊNCIAS)`,
      marginX + 3,
      20.8
    );

    autoTable(doc, {
      startY: 25,
      margin: { left: marginX, right: marginX, bottom: 16 },
      head: [['Data', 'Placa', 'Tipo', 'Horário', 'Duração', 'Defeito / Serviço', 'Local', 'Operador', 'Solução / Ação']],
      body: dashboard.allFalhas.slice(0, 120).map((f) => [
        formatBrDate(f.data),
        f.placa,
        f.tipoFamiliaCCO,
        `${f.horaInicio}-${f.emAberto ? 'Aberto' : f.horaFim}`,
        `${f.duracaoHoras.toFixed(2)}h`,
        f.servicoDefeito,
        f.localDetalhe || f.localTipo || '—',
        f.operadorResponsavel || '—',
        f.solucaoAcao || '—',
      ]),
      styles: { fontSize: 6.6, cellPadding: 1.5, valign: 'middle' },
      headStyles: { fillColor: [185, 28, 28], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [254, 242, 242] },
    });
  }

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(26, 138, 122);
    doc.setLineWidth(0.4);
    doc.line(marginX, ph - 11, pw - marginX, ph - 11);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.setFont('helvetica', 'normal');
    doc.text(
      `BUSATO TRANSPORTES E LOCAÇÕES • Análise Operacional & DF Gestão de Frotas • Emitido em ${emitidoEm}`,
      marginX,
      ph - 6.5
    );
    doc.text(`Página ${p} de ${totalPages}`, pw - marginX, ph - 6.5, { align: 'right' });
  }

  doc.save(`Busato_Analise_Operacional_DF_Frota_${new Date().toISOString().slice(0, 10)}.pdf`);
}
