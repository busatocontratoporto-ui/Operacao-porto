import jsPDF from 'jspdf';

export interface AgendaFeriasPostItem {
  id: string;
  nome: string;
  periodo: string; // ex: "03/11/2026 a 02/12/2026"
}

const HEADER_IMG_URL = '/images/agenda-ferias-top.png';
const FOOTER_IMG_URL = '/images/agenda-ferias-footer.png';

let cachedTopImg: HTMLImageElement | null = null;
let cachedFooterImg: HTMLImageElement | null = null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

async function getTemplateImages(): Promise<{
  topImg: HTMLImageElement;
  footerImg: HTMLImageElement;
}> {
  if (!cachedTopImg) cachedTopImg = await loadImage(HEADER_IMG_URL);
  if (!cachedFooterImg) cachedFooterImg = await loadImage(FOOTER_IMG_URL);
  return { topImg: cachedTopImg, footerImg: cachedFooterImg };
}

function wrapCenteredLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return ['—'];
  const lines: string[] = [];
  let cur = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${cur} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else {
      lines.push(cur);
      cur = words[i];
    }
  }
  lines.push(cur);
  return lines;
}

/**
 * Renderiza uma página A4 (1240 x 1754 px) fiel ao arquivo oficial "Modelo de Postagem.docx"
 * (Onda superior AGENDA DE FÉRIAS + FUNCIONÁRIO | PROGRAMAÇÃO DE FÉRIAS + Tabela #4472C4 + Boas Férias! + Rodapé Busato).
 */
export async function renderAgendaFeriasPageCanvas(
  items: AgendaFeriasPostItem[]
): Promise<HTMLCanvasElement> {
  const W = 1240;
  const H = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  // Fundo branco A4
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  const { topImg, footerImg } = await getTemplateImages();

  // 1. Cabeçalho oficial (recorte superior 18.2% de image1.png conforme Modelo de Postagem.docx)
  const srcCropH = Math.round(topImg.height * 0.182);
  const destHeaderH = Math.round(W * (srcCropH / topImg.width));
  ctx.drawImage(topImg, 0, 0, topImg.width, srcCropH, 0, 0, W, destHeaderH);

  // 2. Rodapé oficial curvo com logo Busato (image2.png)
  const destFooterH = Math.round(W * (footerImg.height / footerImg.width));
  const footerY = H - destFooterH;
  ctx.drawImage(footerImg, 0, 0, footerImg.width, footerImg.height, 0, footerY, W, destFooterH);

  // 3. Tabela centralizada idêntica ao Modelo de Postagem.docx
  // Proporção das colunas do XML original: 4795 / 11194 (42.84%) e 6399 / 11194 (57.16%)
  const rows =
    items.length > 0
      ? items
      : [{ id: 'empty', nome: 'NENHUM COLABORADOR PROGRAMADO', periodo: '—' }];

  const tableX = 68;
  const tableW = W - tableX * 2; // 1104 px
  const col1W = Math.round(tableW * 0.4284); // 473 px
  const col2W = tableW - col1W; // 631 px

  const tableStartY = destHeaderH + 34;
  const boasFeriasZoneTop = footerY - 145;
  const maxTableH = boasFeriasZoneTop - tableStartY - 24;

  const count = rows.length;
  const idealRowH = count <= 7 ? 104 : count <= 10 ? 84 : Math.max(54, Math.floor(maxTableH / count));
  const rowH = Math.min(idealRowH, Math.floor(maxTableH / Math.max(1, count)));
  const fontSize = rowH >= 94 ? 33 : rowH >= 78 ? 27 : 21;

  ctx.strokeStyle = '#4472C4';
  ctx.lineWidth = 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  rows.forEach((row, idx) => {
    const ry = tableStartY + idx * rowH;

    // Bordas azuis #4472C4 exatamente como no Word
    ctx.strokeRect(tableX, ry, col1W, rowH);
    ctx.strokeRect(tableX + col1W, ry, col2W, rowH);

    // Coluna 1: Nome do Colaborador em CAIXA ALTA NEGRITO
    ctx.fillStyle = '#000000';
    ctx.font = `bold ${fontSize}px Calibri, Arial, sans-serif`;
    const nameLines = wrapCenteredLines(ctx, row.nome.toUpperCase(), col1W - 28);
    const lineGap = fontSize + 5;
    const totalTextH = nameLines.length * lineGap;
    const startLineY = ry + rowH / 2 - totalTextH / 2 + lineGap / 2;
    nameLines.forEach((ln, lIdx) => {
      ctx.fillText(ln, tableX + col1W / 2, startLineY + lIdx * lineGap);
    });

    // Coluna 2: Programação de Férias (ex: "03/11/2026 a 02/12/2026")
    ctx.font = `bold ${fontSize}px Calibri, Arial, sans-serif`;
    ctx.fillText(row.periodo, tableX + col1W + col2W / 2, ry + rowH / 2);
  });

  // 4. Texto "Boas Férias!" em #1F3864 Negrito Grande centralizado acima da onda inferior
  const tableEndY = tableStartY + rows.length * rowH;
  const greetingY = Math.max(tableEndY + 78, boasFeriasZoneTop - 22);
  ctx.fillStyle = '#1F3864';
  ctx.font = 'bold 74px Calibri, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('Boas Férias!', W / 2, Math.min(greetingY, footerY - 58));

  return canvas;
}

const MAX_ROWS_PER_PAGE = 12;

export async function downloadAgendaFeriasPng(
  items: AgendaFeriasPostItem[],
  fileNameBase: string
): Promise<void> {
  const canvas = await renderAgendaFeriasPageCanvas(items.slice(0, MAX_ROWS_PER_PAGE));
  const dataUrl = canvas.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = `${fileNameBase}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

export async function downloadAgendaFeriasPdf(
  items: AgendaFeriasPostItem[],
  fileNameBase: string
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();

  const chunks: AgendaFeriasPostItem[][] = [];
  if (items.length === 0) {
    chunks.push([]);
  } else {
    for (let i = 0; i < items.length; i += MAX_ROWS_PER_PAGE) {
      chunks.push(items.slice(i, i + MAX_ROWS_PER_PAGE));
    }
  }

  for (let p = 0; p < chunks.length; p++) {
    if (p > 0) doc.addPage();
    const canvas = await renderAgendaFeriasPageCanvas(chunks[p]);
    const imgData = canvas.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, pw, ph);
  }

  doc.save(`${fileNameBase}.pdf`);
}
