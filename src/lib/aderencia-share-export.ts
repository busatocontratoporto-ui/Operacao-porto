import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export interface CleanAderenciaRowInput {
  ordem?: number;
  linhaNome: string;
  frente?: string;
  regime: string; // "12h" | "24h"
  previstaMin: number;
  possoPerderMin: number;
  perdidoMin: number;
  saldo95Min: number;
  aderenciaRatio: number; // 0..1
}

export interface CleanAderenciaReportPayload {
  titulo: string;
  subtitulo: string;
  cicloLabel: string;
  mediaAderenciaRatio: number;
  totalPrevistaMin: number;
  totalPossoPerderMin: number;
  totalPerdidoMin: number;
  linhasOkCount: number;
  linhasAbaixoCount: number;
  rows: CleanAderenciaRowInput[];
  fileBaseName: string;
}

export interface CleanBoletimDiaPayload {
  dataBr: string;
  aderenciaPct: number;
  horasContratadas: string;
  horasAtendimento: string;
  horasPerdidas: string;
  totalEquipamentos: number;
  totalOcorrencias: number;
  ocorrencias: {
    placa: string;
    equipamento: string;
    local: string;
    horario: string;
    perda: string;
    motivo: string;
  }[];
  fileBaseName: string;
}

export function fmtCleanHM(totalMin: number, withPlus = false): string {
  const rounded = Math.round(totalMin || 0);
  const sign = rounded < 0 ? "-" : withPlus && rounded > 0 ? "+" : "";
  const abs = Math.abs(rounded);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function fmtCleanPct(ratio: number): string {
  return `${((ratio || 0) * 100).toFixed(2).replace(".", ",")}%`;
}

function nowStampBr(): string {
  const d = new Date();
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}/${mm}/${yy} às ${hh}:${mi}`;
}

function cleanLineLabel(raw: string): string {
  return String(raw || "")
    .replace(/^BUSATO_/i, "")
    .replace(/\s*-\s*TERCEIROS/gi, "")
    .replace(/_/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function triggerCanvasPngDownload(canvas: HTMLCanvasElement, filename: string) {
  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename.endsWith(".png") ? filename : `${filename}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, "image/png");
}

// ============================================================================
// 1. EXPORTAÇÃO CLEAN POR LINHA DE ATENDIMENTO / DF (PDF & PNG)
// ============================================================================

export function exportAderenciaLinhasPdf(payload: CleanAderenciaReportPayload): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();

  // Cabeçalho Clean Executivo
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 22, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(payload.titulo.toUpperCase(), 12, 10);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`${payload.cicloLabel}   •   ${payload.subtitulo}`, 12, 16.5);

  // 4 Cards Resumo Minimalistas
  const metaOk = payload.mediaAderenciaRatio >= 0.95;
  const kpis = [
    {
      label: "ADERÊNCIA MÉDIA",
      val: fmtCleanPct(payload.mediaAderenciaRatio),
      color: metaOk ? ([22, 163, 74] as const) : ([220, 38, 38] as const),
    },
    {
      label: "HORA PREVISTA MÊS",
      val: `${fmtCleanHM(payload.totalPrevistaMin)}h`,
      color: [15, 23, 42] as const,
    },
    {
      label: "LIMITE 5% (SEM GLOSA)",
      val: `${fmtCleanHM(payload.totalPossoPerderMin)}h`,
      color: [71, 85, 105] as const,
    },
    {
      label: "PERDIDO  •  STATUS 95%",
      val: `${fmtCleanHM(payload.totalPerdidoMin)}h  (${payload.linhasOkCount} OK / ${payload.linhasAbaixoCount} <95%)`,
      color: payload.linhasAbaixoCount > 0 ? ([217, 119, 6] as const) : ([22, 163, 74] as const),
    },
  ];

  const cardW = (pageW - 24 - 9) / 4;
  kpis.forEach((k, i) => {
    const x = 12 + i * (cardW + 3);
    const y = 26;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, 15, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, y + 5);

    doc.setFontSize(9.5);
    doc.setTextColor(k.color[0], k.color[1], k.color[2]);
    doc.text(k.val, x + 3, y + 11.5);
  });

  const bodyRows = payload.rows.map((r) => [
    cleanLineLabel(r.linhaNome),
    r.regime,
    fmtCleanHM(r.previstaMin),
    fmtCleanHM(r.possoPerderMin),
    r.perdidoMin > 0 ? fmtCleanHM(r.perdidoMin) : "—",
    fmtCleanHM(r.saldo95Min, true),
    fmtCleanPct(r.aderenciaRatio),
  ]);

  const totalSaldo = payload.totalPossoPerderMin - payload.totalPerdidoMin;

  autoTable(doc, {
    startY: 45,
    margin: { left: 12, right: 12 },
    head: [
      [
        "Linha de Atendimento",
        "Turno",
        "Prevista",
        "Posso Perder",
        "Perdido",
        "Saldo 95%",
        "Aderência",
      ],
    ],
    body: bodyRows,
    foot: [
      [
        `CONSOLIDADO (${payload.rows.length} linhas)`,
        "",
        fmtCleanHM(payload.totalPrevistaMin),
        fmtCleanHM(payload.totalPossoPerderMin),
        fmtCleanHM(payload.totalPerdidoMin),
        fmtCleanHM(totalSaldo, true),
        fmtCleanPct(payload.mediaAderenciaRatio),
      ],
    ],
    styles: {
      fontSize: 7.5,
      cellPadding: { top: 1.7, bottom: 1.7, left: 2, right: 2 },
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [30, 41, 59],
      textColor: 255,
      fontStyle: "bold",
      fontSize: 7.2,
    },
    footStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: [249, 250, 251] },
    columnStyles: {
      0: { halign: "left", cellWidth: 74, fontStyle: "bold" },
      1: { halign: "center", cellWidth: 14 },
      2: { halign: "right", cellWidth: 19 },
      3: { halign: "right", cellWidth: 21 },
      4: { halign: "right", cellWidth: 18 },
      5: { halign: "right", cellWidth: 20 },
      6: { halign: "right", cellWidth: 20, fontStyle: "bold" },
    },
    didParseCell: (hook) => {
      if (hook.section === "body") {
        const r = payload.rows[hook.row.index];
        if (!r) return;
        if (hook.column.index === 4 && r.perdidoMin > 0) {
          hook.cell.styles.textColor = r.saldo95Min < 0 ? [185, 28, 28] : [180, 83, 9];
          hook.cell.styles.fontStyle = "bold";
        }
        if (hook.column.index === 5) {
          hook.cell.styles.textColor = r.saldo95Min < 0 ? [185, 28, 28] : [21, 128, 61];
          hook.cell.styles.fontStyle = "bold";
        }
        if (hook.column.index === 6) {
          if (r.aderenciaRatio < 0.95) {
            hook.cell.styles.fillColor = [254, 226, 226];
            hook.cell.styles.textColor = [153, 27, 27];
          } else {
            hook.cell.styles.fillColor = [220, 252, 231];
            hook.cell.styles.textColor = [22, 101, 52];
          }
        }
      }
    },
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const pageH = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Busato Transportes • Operação Porto (Meta Contratual 95%) • Emitido em ${nowStampBr()} • Pág. ${p}/${totalPages}`,
      12,
      pageH - 6
    );
  }

  doc.save(`${payload.fileBaseName}.pdf`);
}

export function exportAderenciaLinhasPng(payload: CleanAderenciaReportPayload): void {
  const scale = 2.5;
  const W = 980;
  const padX = 28;
  const headerH = 74;
  const kpiSectionH = 78;
  const tableHeadH = 34;
  const rowH = 29;
  const footRowH = 34;
  const bottomFooterH = 38;

  const rowsCount = Math.max(1, payload.rows.length);
  const H = headerH + kpiSectionH + tableHeadH + rowsCount * rowH + footRowH + bottomFooterH + 18;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);

  const fontSans = "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif";
  const fontMono = "'JetBrains Mono', 'Consolas', monospace";

  // Fundo limpo
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);

  // Banner Superior Clean
  ctx.fillStyle = "#0F172A";
  ctx.fillRect(0, 0, W, headerH);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 18px ${fontSans}`;
  ctx.textBaseline = "middle";
  ctx.fillText(payload.titulo.toUpperCase(), padX, 28);

  ctx.fillStyle = "#CBD5E1";
  ctx.font = `500 12px ${fontSans}`;
  ctx.fillText(`${payload.cicloLabel}   •   ${payload.subtitulo}`, padX, 51);

  // Badge Meta no topo direito
  const metaOk = payload.mediaAderenciaRatio >= 0.95;
  const badgeTxt = metaOk ? "META ≥ 95% ATINGIDA" : "ATENÇÃO: LINHAS < 95%";
  ctx.font = `700 11px ${fontSans}`;
  const bw = ctx.measureText(badgeTxt).width + 24;
  drawRoundRect(ctx, W - padX - bw, 22, bw, 28, 14);
  ctx.fillStyle = metaOk ? "rgba(16, 185, 129, 0.2)" : "rgba(244, 63, 94, 0.24)";
  ctx.fill();
  ctx.fillStyle = metaOk ? "#6EE7B7" : "#FDA4AF";
  ctx.fillText(badgeTxt, W - padX - bw + 12, 36);

  // 4 KPIs Minimalistas
  const kpiY = headerH + 14;
  const gap = 12;
  const cardW = (W - padX * 2 - gap * 3) / 4;
  const kpiItems = [
    {
      label: "ADERÊNCIA MÉDIA",
      val: fmtCleanPct(payload.mediaAderenciaRatio),
      color: metaOk ? "#15803D" : "#DC2626",
    },
    {
      label: "HORA PREVISTA MÊS",
      val: `${fmtCleanHM(payload.totalPrevistaMin)}h`,
      color: "#0F172A",
    },
    {
      label: "POSSO PERDER (5%)",
      val: `${fmtCleanHM(payload.totalPossoPerderMin)}h`,
      color: "#475569",
    },
    {
      label: "PERDIDO  •  LINHAS 95%",
      val: `${fmtCleanHM(payload.totalPerdidoMin)}h  (${payload.linhasOkCount}/${payload.rows.length} OK)`,
      color: payload.linhasAbaixoCount > 0 ? "#B45309" : "#15803D",
    },
  ];

  kpiItems.forEach((k, i) => {
    const cx = padX + i * (cardW + gap);
    drawRoundRect(ctx, cx, kpiY, cardW, 52, 8);
    ctx.fillStyle = "#F8FAFC";
    ctx.fill();
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#64748B";
    ctx.font = `700 10px ${fontSans}`;
    ctx.fillText(k.label, cx + 12, kpiY + 16);

    ctx.fillStyle = k.color;
    ctx.font = `800 16px ${fontMono}`;
    ctx.fillText(k.val, cx + 12, kpiY + 37);
  });

  // Cabeçalho da Tabela
  const tableX = padX;
  const tableW = W - padX * 2;
  let curY = headerH + kpiSectionH;

  drawRoundRect(ctx, tableX, curY, tableW, tableHeadH, 6);
  ctx.fillStyle = "#1E293B";
  ctx.fill();

  const cols = [
    { label: "LINHA DE ATENDIMENTO", x: tableX + 14, align: "left" as const },
    { label: "TURNO", x: tableX + 430, align: "center" as const },
    { label: "PREVISTA", x: tableX + 535, align: "right" as const },
    { label: "LIMITE 5%", x: tableX + 635, align: "right" as const },
    { label: "PERDIDO", x: tableX + 728, align: "right" as const },
    { label: "SALDO 95%", x: tableX + 822, align: "right" as const },
    { label: "ADERÊNCIA", x: tableX + tableW - 14, align: "right" as const },
  ];

  ctx.fillStyle = "#F8FAFC";
  ctx.font = `700 10.5px ${fontSans}`;
  for (const c of cols) {
    ctx.textAlign = c.align;
    ctx.fillText(c.label, c.x, curY + tableHeadH / 2);
  }

  curY += tableHeadH;

  // Linhas
  if (payload.rows.length === 0) {
    ctx.fillStyle = "#64748B";
    ctx.font = `500 12px ${fontSans}`;
    ctx.textAlign = "center";
    ctx.fillText("Nenhuma linha encontrada para o filtro atual.", W / 2, curY + 16);
    curY += rowH;
  } else {
    payload.rows.forEach((r, idx) => {
      const below = r.aderenciaRatio < 0.95;
      if (below) {
        ctx.fillStyle = "#FFF1F2";
        ctx.fillRect(tableX, curY, tableW, rowH);
      } else if (idx % 2 === 1) {
        ctx.fillStyle = "#F8FAFC";
        ctx.fillRect(tableX, curY, tableW, rowH);
      }

      ctx.strokeStyle = "#E2E8F0";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(tableX, curY + rowH);
      ctx.lineTo(tableX + tableW, curY + rowH);
      ctx.stroke();

      const midY = curY + rowH / 2;

      // Col 0: Linha
      ctx.textAlign = "left";
      ctx.fillStyle = "#0F172A";
      ctx.font = `600 11.5px ${fontSans}`;
      const nomeClean = cleanLineLabel(r.linhaNome);
      ctx.fillText(nomeClean.length > 48 ? `${nomeClean.slice(0, 47)}…` : nomeClean, cols[0].x, midY);

      // Col 1: Turno
      ctx.textAlign = "center";
      ctx.fillStyle = "#475569";
      ctx.font = `600 11px ${fontMono}`;
      ctx.fillText(r.regime, cols[1].x, midY);

      // Col 2: Prevista
      ctx.textAlign = "right";
      ctx.fillStyle = "#334155";
      ctx.font = `500 11.5px ${fontMono}`;
      ctx.fillText(fmtCleanHM(r.previstaMin), cols[2].x, midY);

      // Col 3: Limite 5%
      ctx.fillStyle = "#64748B";
      ctx.fillText(fmtCleanHM(r.possoPerderMin), cols[3].x, midY);

      // Col 4: Perdido
      ctx.font = `700 11.5px ${fontMono}`;
      ctx.fillStyle =
        r.perdidoMin <= 0 ? "#CBD5E1" : r.saldo95Min < 0 ? "#DC2626" : "#D97706";
      ctx.fillText(r.perdidoMin > 0 ? fmtCleanHM(r.perdidoMin) : "—", cols[4].x, midY);

      // Col 5: Saldo 95%
      ctx.fillStyle = r.saldo95Min < 0 ? "#DC2626" : "#15803D";
      ctx.fillText(fmtCleanHM(r.saldo95Min, true), cols[5].x, midY);

      // Col 6: Pill Aderência
      const pctTxt = fmtCleanPct(r.aderenciaRatio);
      const pillW = 68;
      const pillH = 20;
      drawRoundRect(ctx, cols[6].x - pillW, midY - pillH / 2, pillW, pillH, 5);
      ctx.fillStyle = below ? "#FEE2E2" : "#DCFCE7";
      ctx.fill();
      ctx.fillStyle = below ? "#991B1B" : "#166534";
      ctx.font = `700 11px ${fontMono}`;
      ctx.textAlign = "center";
      ctx.fillText(pctTxt, cols[6].x - pillW / 2, midY + 0.5);

      curY += rowH;
    });
  }

  // Linha Consolidada
  ctx.fillStyle = "#F1F5F9";
  ctx.fillRect(tableX, curY, tableW, footRowH);
  ctx.strokeStyle = "#94A3B8";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(tableX, curY);
  ctx.lineTo(tableX + tableW, curY);
  ctx.stroke();

  const footMidY = curY + footRowH / 2;
  const totalSaldo = payload.totalPossoPerderMin - payload.totalPerdidoMin;

  ctx.textAlign = "left";
  ctx.fillStyle = "#0F172A";
  ctx.font = `700 11.5px ${fontSans}`;
  ctx.fillText(`CONSOLIDADO (${payload.rows.length} LINHAS)`, cols[0].x, footMidY);

  ctx.textAlign = "right";
  ctx.font = `700 11.5px ${fontMono}`;
  ctx.fillStyle = "#0F172A";
  ctx.fillText(fmtCleanHM(payload.totalPrevistaMin), cols[2].x, footMidY);
  ctx.fillStyle = "#475569";
  ctx.fillText(fmtCleanHM(payload.totalPossoPerderMin), cols[3].x, footMidY);
  ctx.fillStyle = payload.totalPerdidoMin > 0 ? "#B45309" : "#64748B";
  ctx.fillText(fmtCleanHM(payload.totalPerdidoMin), cols[4].x, footMidY);
  ctx.fillStyle = totalSaldo < 0 ? "#DC2626" : "#15803D";
  ctx.fillText(fmtCleanHM(totalSaldo, true), cols[5].x, footMidY);
  ctx.fillStyle = metaOk ? "#15803D" : "#DC2626";
  ctx.fillText(fmtCleanPct(payload.mediaAderenciaRatio), cols[6].x, footMidY);

  curY += footRowH;

  // Rodapé
  ctx.textAlign = "left";
  ctx.fillStyle = "#94A3B8";
  ctx.font = `500 10.5px ${fontSans}`;
  ctx.fillText(
    `Busato Transportes  •  Operação Porto (Meta Contratual ≥ 95,00%)  •  Emitido em ${nowStampBr()}`,
    padX,
    curY + 22
  );

  triggerCanvasPngDownload(canvas, `${payload.fileBaseName}.png`);
}

// ============================================================================
// 2. EXPORTAÇÃO CLEAN DO BOLETIM DIÁRIO DE ADERÊNCIA & PARADAS (PDF & PNG)
// ============================================================================

export function exportBoletimAderenciaDiaPdf(payload: CleanBoletimDiaPayload): void {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const metaOk = payload.aderenciaPct >= 95;

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 22, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text("BOLETIM DIÁRIO DE ADERÊNCIA — CCO PORTO", 12, 10);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(203, 213, 225);
  doc.text(
    `Data Operacional: ${payload.dataBr}   •   Frota Escalada: ${payload.totalEquipamentos} equipamentos`,
    12,
    16.5
  );

  const cards = [
    {
      label: "ADERÊNCIA DO DIA",
      val: `${payload.aderenciaPct.toFixed(2).replace(".", ",")}%`,
      color: metaOk ? ([22, 163, 74] as const) : ([220, 38, 38] as const),
    },
    {
      label: "HORAS CONTRATADAS",
      val: payload.horasContratadas.slice(0, 5) + "h",
      color: [15, 23, 42] as const,
    },
    {
      label: "HORAS EFETIVAS",
      val: payload.horasAtendimento.slice(0, 5) + "h",
      color: [2, 132, 199] as const,
    },
    {
      label: "HORAS PERDIDAS",
      val: `${payload.horasPerdidas.slice(0, 5)}h (${payload.totalOcorrencias}x)`,
      color: payload.totalOcorrencias > 0 ? ([220, 38, 38] as const) : ([22, 163, 74] as const),
    },
  ];

  const cardW = (pageW - 24 - 9) / 4;
  cards.forEach((k, i) => {
    const x = 12 + i * (cardW + 3);
    const y = 26;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardW, 15, 1.5, 1.5, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(k.label, x + 3, y + 5);

    doc.setFontSize(10);
    doc.setTextColor(k.color[0], k.color[1], k.color[2]);
    doc.text(k.val, x + 3, y + 11.5);
  });

  autoTable(doc, {
    startY: 46,
    margin: { left: 12, right: 12 },
    head: [["Placa", "Equipamento", "Local", "Horário", "Perda", "Motivo / Serviço"]],
    body:
      payload.ocorrencias.length > 0
        ? payload.ocorrencias.map((o) => [
            o.placa,
            o.equipamento,
            o.local,
            o.horario,
            o.perda,
            o.motivo,
          ])
        : [["—", "Nenhuma perda registrada nesta data (100% de aderência)", "—", "—", "00:00", "—"]],
    styles: {
      fontSize: 8,
      cellPadding: 2.2,
      textColor: [15, 23, 42],
      lineColor: [226, 232, 240],
      lineWidth: 0.1,
    },
    headStyles: { fillColor: [30, 41, 59], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [249, 250, 251] },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 20, halign: "center" },
      1: { cellWidth: 38 },
      2: { cellWidth: 22, halign: "center" },
      3: { cellWidth: 30, halign: "center" },
      4: { fontStyle: "bold", textColor: [185, 28, 28], cellWidth: 18, halign: "right" },
      5: { cellWidth: 58 },
    },
  });

  const pageH = doc.internal.pageSize.getHeight();
  doc.setFontSize(7);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Busato Transportes • CCO Porto • Emitido em ${nowStampBr()}`,
    12,
    pageH - 6
  );

  doc.save(`${payload.fileBaseName}.pdf`);
}

export function exportBoletimAderenciaDiaPng(payload: CleanBoletimDiaPayload): void {
  const scale = 2.5;
  const W = 900;
  const padX = 28;
  const headerH = 74;
  const kpiSectionH = 78;
  const tableHeadH = 34;
  const rowH = 32;
  const bottomH = 40;

  const list =
    payload.ocorrencias.length > 0
      ? payload.ocorrencias
      : [
          {
            placa: "—",
            equipamento: "Sem paradas registradas no dia",
            local: "—",
            horario: "—",
            perda: "00:00",
            motivo: "Operação com 100% de aderência",
          },
        ];

  const H = headerH + kpiSectionH + tableHeadH + list.length * rowH + bottomH + 16;

  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.scale(scale, scale);

  const fontSans = "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif";
  const fontMono = "'JetBrains Mono', 'Consolas', monospace";

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#0F172A";
  ctx.fillRect(0, 0, W, headerH);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `700 18px ${fontSans}`;
  ctx.textBaseline = "middle";
  ctx.fillText("BOLETIM DIÁRIO DE ADERÊNCIA — CCO PORTO", padX, 28);

  ctx.fillStyle = "#CBD5E1";
  ctx.font = `500 12px ${fontSans}`;
  ctx.fillText(
    `Data: ${payload.dataBr}   •   Frota Escalada: ${payload.totalEquipamentos} equipamentos`,
    padX,
    51
  );

  const metaOk = payload.aderenciaPct >= 95;
  const kpiY = headerH + 14;
  const gap = 12;
  const cardW = (W - padX * 2 - gap * 3) / 4;
  const cards = [
    {
      label: "ADERÊNCIA DO DIA",
      val: `${payload.aderenciaPct.toFixed(2).replace(".", ",")}%`,
      color: metaOk ? "#15803D" : "#DC2626",
    },
    {
      label: "HORAS CONTRATADAS",
      val: payload.horasContratadas.slice(0, 5) + "h",
      color: "#0F172A",
    },
    {
      label: "HORAS EFETIVAS",
      val: payload.horasAtendimento.slice(0, 5) + "h",
      color: "#0284C7",
    },
    {
      label: "HORAS PERDIDAS",
      val: `${payload.horasPerdidas.slice(0, 5)}h (${payload.totalOcorrencias}x)`,
      color: payload.totalOcorrencias > 0 ? "#DC2626" : "#15803D",
    },
  ];

  cards.forEach((k, i) => {
    const cx = padX + i * (cardW + gap);
    drawRoundRect(ctx, cx, kpiY, cardW, 52, 8);
    ctx.fillStyle = "#F8FAFC";
    ctx.fill();
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = "#64748B";
    ctx.font = `700 10px ${fontSans}`;
    ctx.fillText(k.label, cx + 12, kpiY + 16);

    ctx.fillStyle = k.color;
    ctx.font = `800 17px ${fontMono}`;
    ctx.fillText(k.val, cx + 12, kpiY + 37);
  });

  const tableX = padX;
  const tableW = W - padX * 2;
  let curY = headerH + kpiSectionH;

  drawRoundRect(ctx, tableX, curY, tableW, tableHeadH, 6);
  ctx.fillStyle = "#1E293B";
  ctx.fill();

  const cols = [
    { label: "PLACA", x: tableX + 14, align: "left" as const },
    { label: "EQUIPAMENTO", x: tableX + 105, align: "left" as const },
    { label: "LOCAL", x: tableX + 320, align: "center" as const },
    { label: "HORÁRIO", x: tableX + 435, align: "center" as const },
    { label: "PERDA", x: tableX + 545, align: "right" as const },
    { label: "MOTIVO / SERVIÇO", x: tableX + 570, align: "left" as const },
  ];

  ctx.fillStyle = "#F8FAFC";
  ctx.font = `700 10.5px ${fontSans}`;
  for (const c of cols) {
    ctx.textAlign = c.align;
    ctx.fillText(c.label, c.x, curY + tableHeadH / 2);
  }
  curY += tableHeadH;

  list.forEach((o, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = "#F8FAFC";
      ctx.fillRect(tableX, curY, tableW, rowH);
    }
    ctx.strokeStyle = "#E2E8F0";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(tableX, curY + rowH);
    ctx.lineTo(tableX + tableW, curY + rowH);
    ctx.stroke();

    const midY = curY + rowH / 2;

    ctx.textAlign = "left";
    ctx.fillStyle = "#0F172A";
    ctx.font = `700 11.5px ${fontMono}`;
    ctx.fillText(o.placa, cols[0].x, midY);

    ctx.font = `600 11.5px ${fontSans}`;
    ctx.fillText(
      o.equipamento.length > 26 ? `${o.equipamento.slice(0, 25)}…` : o.equipamento,
      cols[1].x,
      midY
    );

    ctx.textAlign = "center";
    ctx.fillStyle = "#475569";
    ctx.font = `600 11px ${fontSans}`;
    ctx.fillText(o.local, cols[2].x, midY);

    ctx.font = `500 11px ${fontMono}`;
    ctx.fillText(o.horario, cols[3].x, midY);

    ctx.textAlign = "right";
    ctx.fillStyle = "#DC2626";
    ctx.font = `700 11.5px ${fontMono}`;
    ctx.fillText(o.perda, cols[4].x, midY);

    ctx.textAlign = "left";
    ctx.fillStyle = "#334155";
    ctx.font = `500 11px ${fontSans}`;
    ctx.fillText(o.motivo.length > 42 ? `${o.motivo.slice(0, 41)}…` : o.motivo, cols[5].x, midY);

    curY += rowH;
  });

  ctx.textAlign = "left";
  ctx.fillStyle = "#94A3B8";
  ctx.font = `500 10.5px ${fontSans}`;
  ctx.fillText(
    `Busato Transportes  •  CCO Porto (Meta Contratual ≥ 95,00%)  •  Emitido em ${nowStampBr()}`,
    padX,
    curY + 24
  );

  triggerCanvasPngDownload(canvas, `${payload.fileBaseName}.png`);
}
