import { jsPDF } from 'jspdf';
import {
  isMultiExposureReport,
  isNicuRadxReport,
  type AnyRadiologyReport,
  type ClinicalContext,
  type CriticalProjectionAnnotation,
} from '../types/radiology';

export interface CriticalProjectionImageSource {
  projection: 'AP' | 'Lateral';
  label: string;
  dataUrl: string;
  annotations: CriticalProjectionAnnotation[];
}

export interface PdfExportOptions {
  report: AnyRadiologyReport;
  context: ClinicalContext;
  timestamp: string;
  criticalImages: CriticalProjectionImageSource[];
  mode: 'color' | 'bw';
}

const EMBLEM_LOGO_URL = '/assets/aistudio/1796885413315_88663498.jpg';
const WORDMARK_LOGO_URL = '/assets/aistudio/1796995286753_349cca53.jpg';
const PT_TO_MM = 0.352778;

/**
 * Normalizes any Unicode symbols outside WinAnsi / Latin-1 into clean ASCII/Latin-1
 * equivalents so jsPDF built-in fonts NEVER switch into broken wide-char spacing
 * or corrupt characters like "≈" -> '"d' and overflow margins.
 */
function sanitizePdfText(raw: string): string {
  return (raw || '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[≈≃≅]/g, '~')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/[→➜➔]/g, '->')
    .replace(/←/g, '<-')
    .replace(/↔/g, '<->')
    .replace(/[—–−]/g, '-')
    .replace(/[“”«»]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/[•▪▸●]/g, '-')
    .replace(/[^\t\n\r\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function imageUrlToJpegDataUrl(
  src: string,
  grayscale: boolean
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const img = await loadImageElement(src);
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: grayscale });
  if (!ctx) return null;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);

  if (grayscale) {
    try {
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = lum;
        d[i + 1] = lum;
        d[i + 2] = lum;
      }
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Fallback if canvas pixel read is unavailable
    }
  }

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.94),
    width: canvas.width,
    height: canvas.height,
  };
}

/**
 * Renders an original radiograph projection with crisp, subtle clinical markers
 * ONLY for the critical findings detected on that projection.
 */
async function renderAnnotatedProjectionCanvas(
  source: CriticalProjectionImageSource,
  mode: 'color' | 'bw'
): Promise<{ dataUrl: string; width: number; height: number } | null> {
  const img = await loadImageElement(source.dataUrl);
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;

  const maxSide = 1400;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(320, Math.round(img.naturalWidth * scale));
  const h = Math.max(320, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: mode === 'bw' });
  if (!ctx) return null;

  ctx.fillStyle = '#0A0D0C';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  if (mode === 'bw') {
    try {
      const imageData = ctx.getImageData(0, 0, w, h);
      const d = imageData.data;
      for (let i = 0; i < d.length; i += 4) {
        const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
        d[i] = lum;
        d[i + 1] = lum;
        d[i + 2] = lum;
      }
      ctx.putImageData(imageData, 0, 0);
    } catch {
      // Ignore fallback
    }
  }

  // Draw numbered critical markers & optional dashed area highlights
  source.annotations.forEach((ann, idx) => {
    const px = (ann.punto_x / 1000) * w;
    const py = (ann.punto_y / 1000) * h;
    const strokeColor =
      mode === 'bw'
        ? '#FFFFFF'
        : ann.severidad === 'critico'
          ? '#F43F5E'
          : '#F59E0B';
    const fillBadge =
      mode === 'bw'
        ? '#111827'
        : ann.severidad === 'critico'
          ? '#BE123C'
          : '#B45309';

    if (ann.caja) {
      const [yMin, xMin, yMax, xMax] = ann.caja;
      const cx = (((xMin + xMax) / 2) / 1000) * w;
      const cy = (((yMin + yMax) / 2) / 1000) * h;
      const rx = Math.max(24, (((xMax - xMin) / 2) / 1000) * w);
      const ry = Math.max(24, (((yMax - yMin) / 2) / 1000) * h);
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([8, 6]);
      ctx.lineWidth = Math.max(2.5, w * 0.0032);
      ctx.strokeStyle = strokeColor;
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Target dot + halo ring
    const r = Math.max(7, w * 0.0085);
    ctx.beginPath();
    ctx.arc(px, py, r * 1.7, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(2, w * 0.0025);
    ctx.strokeStyle = strokeColor;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(px, py, r * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = strokeColor;
    ctx.fill();

    // Short leader line to clean numbered callout
    const goRight = ann.punto_x < 520;
    const offsetX = goRight ? Math.max(46, w * 0.075) : -Math.max(46, w * 0.075);
    const offsetY = ann.punto_y < 160 ? Math.max(30, h * 0.05) : -Math.max(26, h * 0.045);
    const bx = Math.max(28, Math.min(w - 28, px + offsetX));
    const by = Math.max(28, Math.min(h - 28, py + offsetY));

    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(bx, by);
    ctx.lineWidth = Math.max(2, w * 0.0025);
    ctx.strokeStyle = strokeColor;
    ctx.stroke();

    // Numbered circle badge
    const badgeR = Math.max(15, w * 0.017);
    ctx.beginPath();
    ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
    ctx.fillStyle = fillBadge;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(badgeR * 1.15)}px Helvetica, Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(idx + 1), bx, by + 1);
  });

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.92),
    width: w,
    height: h,
  };
}

function stripMarkdownSyntax(text: string): string {
  return sanitizePdfText(
    (text || '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^#{1,4}\s+/gm, '')
  );
}

interface ParsedSectionChunk {
  kind: 'paragraph' | 'bullet' | 'numbered' | 'table';
  text?: string;
  leadLabel?: string;
  bodyText?: string;
  headers?: string[];
  rows?: string[][];
}

function extractLeadLabel(cleanText: string): { leadLabel?: string; bodyText: string } {
  const colonIdx = cleanText.indexOf(':');
  if (colonIdx > 2 && colonIdx <= 64) {
    const candidate = cleanText.slice(0, colonIdx).trim();
    const rest = cleanText.slice(colonIdx + 1).trim();
    if (rest.length > 0 && !/[.!?]/.test(candidate)) {
      return { leadLabel: `${candidate}:`, bodyText: rest };
    }
  }
  return { bodyText: cleanText };
}

function parseMarkdownForPdf(md: string): ParsedSectionChunk[] {
  const lines = (md || '').replace(/\r\n/g, '\n').split('\n');
  const chunks: ParsedSectionChunk[] = [];
  let i = 0;

  const isSep = (l: string) => {
    const t = l.trim();
    if (!t.includes('|')) return false;
    const cells = t
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => c.trim());
    return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  };

  const splitCells = (l: string) =>
    l
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((c) => stripMarkdownSyntax(c.trim()));

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
      const headers = splitCells(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|') && !isSep(lines[i])) {
        const row = splitCells(lines[i]);
        if (row.some((c) => c.length > 0)) rows.push(row);
        i += 1;
      }
      chunks.push({ kind: 'table', headers, rows });
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      const clean = stripMarkdownSyntax(line.replace(/^[-*•]\s+/, ''));
      const { leadLabel, bodyText } = extractLeadLabel(clean);
      chunks.push({
        kind: 'bullet',
        text: clean,
        leadLabel,
        bodyText,
      });
      i += 1;
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      const clean = stripMarkdownSyntax(line);
      const { leadLabel, bodyText } = extractLeadLabel(clean);
      chunks.push({
        kind: 'numbered',
        text: clean,
        leadLabel,
        bodyText,
      });
      i += 1;
      continue;
    }

    const clean = stripMarkdownSyntax(line);
    const { leadLabel, bodyText } = extractLeadLabel(clean);
    chunks.push({
      kind: 'paragraph',
      text: clean,
      leadLabel,
      bodyText,
    });
    i += 1;
  }

  return chunks;
}

export async function generateInstitutionalPdf({
  report,
  context,
  timestamp,
  criticalImages,
  mode,
}: PdfExportOptions): Promise<void> {
  const isColor = mode === 'color';
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth(); // 210 mm
  const pageH = doc.internal.pageSize.getHeight(); // 297 mm
  const marginX = 16;
  const topMargin = 16;
  const contentW = pageW - marginX * 2; // 178 mm
  const bottomLimit = pageH - 22; // 275 mm

  type Rgb = [number, number, number];
  const palette: Record<
    | 'primary'
    | 'navy'
    | 'mintBg'
    | 'mintBorder'
    | 'softBg'
    | 'ink'
    | 'muted'
    | 'hairline'
    | 'alertBg'
    | 'alertBorder'
    | 'alertAccent'
    | 'alertText'
    | 'amberBg'
    | 'amberBorder'
    | 'amberText',
    Rgb
  > = {
    primary: isColor ? [20, 108, 83] : [24, 24, 27],
    navy: isColor ? [30, 58, 95] : [39, 39, 42],
    mintBg: isColor ? [237, 246, 242] : [244, 244, 245],
    mintBorder: isColor ? [185, 226, 209] : [212, 212, 216],
    softBg: [248, 250, 249],
    ink: [20, 30, 27],
    muted: [88, 104, 98],
    hairline: [220, 229, 225],
    alertBg: isColor ? [254, 243, 244] : [245, 245, 246],
    alertBorder: isColor ? [240, 178, 188] : [165, 165, 172],
    alertAccent: isColor ? [190, 18, 60] : [39, 39, 42],
    alertText: isColor ? [136, 19, 55] : [24, 24, 27],
    amberBg: isColor ? [255, 251, 235] : [247, 247, 248],
    amberBorder: isColor ? [245, 208, 130] : [200, 200, 206],
    amberText: isColor ? [146, 64, 14] : [63, 63, 70],
  };

  const [emblemImg, wordmarkImg] = await Promise.all([
    imageUrlToJpegDataUrl(EMBLEM_LOGO_URL, !isColor),
    imageUrlToJpegDataUrl(WORDMARK_LOGO_URL, !isColor),
  ]);

  let y = topMargin;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = topMargin + 2;
      return true;
    }
    return false;
  };

  /** Always sets the exact font & size BEFORE measuring line wraps! */
  const measureWrappedLines = (
    text: string,
    maxWidthMm: number,
    font: 'helvetica' | 'times',
    style: 'normal' | 'bold' | 'italic',
    fontSizePt: number
  ): string[] => {
    doc.setFont(font, style);
    doc.setFontSize(fontSizePt);
    const clean = sanitizePdfText(text);
    if (!clean) return [];
    return doc.splitTextToSize(clean, Math.max(12, maxWidthMm)) as string[];
  };

  /** Renders lines one by one with automatic page breaks and guaranteed right-margin containment. */
  const drawLinesPaginated = (
    lines: string[],
    x: number,
    font: 'helvetica' | 'times',
    style: 'normal' | 'bold',
    fontSizePt: number,
    color: Rgb,
    lineFactor = 1.38,
    bulletDot?: { x: number; color: Rgb }
  ) => {
    const lineStepMm = fontSizePt * PT_TO_MM * lineFactor;
    doc.setFont(font, style);
    doc.setFontSize(fontSizePt);
    doc.setTextColor(...color);

    lines.forEach((line, idx) => {
      ensureSpace(lineStepMm + 1);
      doc.setFont(font, style);
      doc.setFontSize(fontSizePt);
      doc.setTextColor(...color);
      if (idx === 0 && bulletDot) {
        doc.setFillColor(...bulletDot.color);
        doc.circle(bulletDot.x, y - 1.15, 0.72, 'F');
      }
      doc.text(line, x, y);
      y += lineStepMm;
    });
  };

  // === INSTITUTIONAL HEADER ===
  let titleX = marginX;
  if (emblemImg) {
    const embH = 14.5;
    const embW = embH * (emblemImg.width / emblemImg.height);
    doc.addImage(emblemImg.dataUrl, 'JPEG', marginX, y - 1.2, embW, embH);
    titleX = marginX + embW + 3.5;
  }

  doc.setFont('times', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(...palette.ink);
  doc.text('NICU-RADx', titleX, y + 5.0);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.6);
  doc.setTextColor(...palette.muted);
  doc.text(
    sanitizePdfText('Informe Radiológico Neonatal · Unidad de Paciente Crítico Neonatal'),
    titleX,
    y + 10.2
  );

  // Right-aligned priority & timestamp
  const urgency = isNicuRadxReport(report)
    ? report.nivel_urgencia_global
    : isMultiExposureReport(report)
      ? report.nivel_urgencia_global
      : report.conducta_y_sugerencias_accionables.nivel_urgencia_global;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  if (urgency === 'Crítico') {
    doc.setTextColor(...palette.alertAccent);
  } else if (urgency === 'Prioritario') {
    doc.setTextColor(...palette.amberText);
  } else {
    doc.setTextColor(...palette.primary);
  }
  doc.text(sanitizePdfText(`Prioridad: ${urgency}`), pageW - marginX, y + 4.8, {
    align: 'right',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...palette.muted);
  doc.text(
    sanitizePdfText(timestamp || new Date().toLocaleString('es-CL')),
    pageW - marginX,
    y + 9.8,
    { align: 'right' }
  );

  y += 16.5;
  doc.setDrawColor(...palette.primary);
  doc.setLineWidth(0.6);
  doc.line(marginX, y, pageW - marginX, y);
  y += 4;

  // === ATTRIBUTION & PATIENT CLINICAL BAR ===
  const patientFacts = sanitizePdfText(
    [
      context.pesoGramos ? `Peso: ${context.pesoGramos} g` : null,
      context.edadGestacionalSemanas ? `EG: ${context.edadGestacionalSemanas} sem` : null,
      context.diasDeVida ? `Edad: ${context.diasDeVida} días` : null,
      `Soporte: ${context.soporteRespiratorio || 'Sin apoyo'}`,
    ]
      .filter(Boolean)
      .join('  ·  ')
  );

  const patientLines = measureWrappedLines(patientFacts, contentW - 8, 'helvetica', 'normal', 8.4);
  const barH = 7.5 + Math.max(1, patientLines.length) * 4.2 + 2;

  doc.setFillColor(...palette.mintBg);
  doc.setDrawColor(...palette.mintBorder);
  doc.setLineWidth(0.28);
  doc.roundedRect(marginX, y, contentW, barH, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...palette.primary);
  doc.text('SUITE NICU-APPS · UPC NEONATAL CASR · MAT. C. SOLAR', marginX + 4, y + 4.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(...palette.ink);
  patientLines.forEach((ln, idx) => {
    doc.text(ln, marginX + 4, y + 10.0 + idx * 4.2);
  });

  y += barH + 3.2;

  // === DISCREET STANDARD ENGINE NOTICE BAR ===
  const engineNotice =
    'Lectura generada con motor estándar gratuito (gemini-4-hydrogen) - confirmar hallazgos sutiles y posiciones de catéteres directamente en monitor PACS.';
  const noticeLines = measureWrappedLines(engineNotice, contentW - 8, 'helvetica', 'normal', 7.6);
  const noticeLineStep = 7.6 * PT_TO_MM * 1.38;
  const noticeBoxH = noticeLines.length * noticeLineStep + 4.2;

  doc.setFillColor(...palette.amberBg);
  doc.setDrawColor(...palette.amberBorder);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, noticeBoxH, 1.6, 1.6, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.6);
  doc.setTextColor(...palette.amberText);
  noticeLines.forEach((ln, idx) => {
    doc.text(ln, marginX + 4, y + 4.3 + idx * noticeLineStep);
  });

  y += noticeBoxH + 6;

  // === SECTION RENDERER ===
  const renderSectionHeading = (title: string, isCritical = false) => {
    ensureSpace(16);
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...(isCritical ? palette.alertAccent : palette.navy));
    doc.text(sanitizePdfText(title), marginX, y);
    y += 2;
    doc.setDrawColor(...(isCritical ? palette.alertBorder : palette.hairline));
    doc.setLineWidth(0.32);
    doc.line(marginX, y, pageW - marginX, y);
    y += 5;
  };

  const renderCriticalAlertBox = (chunks: ParsedSectionChunk[]) => {
    const fontSize = 8.6;
    const lineFactor = 1.4;
    const lineStep = fontSize * PT_TO_MM * lineFactor;
    const boxPadX = 5;
    const bulletIndent = 4;
    const textMaxW = contentW - boxPadX * 2 - bulletIndent - 1;

    // Pre-measure every item cleanly with exact font set
    const measuredItems = chunks
      .map((c) => {
        const text = c.text ?? '';
        const isBullet = c.kind === 'bullet';
        const wrapped = measureWrappedLines(
          text,
          isBullet ? textMaxW : contentW - boxPadX * 2 - 1,
          'helvetica',
          'normal',
          fontSize
        );
        return { isBullet, wrapped };
      })
      .filter((item) => item.wrapped.length > 0);

    if (measuredItems.length === 0) return;

    const itemGap = 2.4;
    const totalLines = measuredItems.reduce((acc, it) => acc + it.wrapped.length, 0);
    const totalBoxH =
      totalLines * lineStep + Math.max(0, measuredItems.length - 1) * itemGap + 7.5;

    // If the box fits on a single page, keep it intact inside one crisp bordered alert container
    if (totalBoxH <= bottomLimit - topMargin - 10) {
      ensureSpace(totalBoxH + 4);
      const boxTop = y - 1.5;

      doc.setFillColor(...palette.alertBg);
      doc.setDrawColor(...palette.alertBorder);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, boxTop, contentW, totalBoxH, 2, 2, 'FD');

      // Clean left clinical accent bar
      doc.setFillColor(...palette.alertAccent);
      doc.rect(marginX, boxTop + 0.6, 1.4, totalBoxH - 1.2, 'F');

      let cursorY = boxTop + 5.2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize);

      measuredItems.forEach((item, idx) => {
        item.wrapped.forEach((line, lIdx) => {
          if (item.isBullet && lIdx === 0) {
            doc.setFillColor(...palette.alertAccent);
            doc.circle(marginX + boxPadX + 1.2, cursorY - 1.15, 0.72, 'F');
          }
          doc.setTextColor(...palette.alertText);
          doc.text(line, marginX + boxPadX + (item.isBullet ? bulletIndent : 0), cursorY);
          cursorY += lineStep;
        });
        if (idx < measuredItems.length - 1) {
          cursorY += itemGap;
        }
      });

      y = boxTop + totalBoxH + 5;
      return;
    }

    // Fallback for unusually long alert sections: render item-by-item in bordered cards so it paginates cleanly
    measuredItems.forEach((item) => {
      const cardH = item.wrapped.length * lineStep + 6;
      ensureSpace(cardH + 2.5);
      const cardTop = y - 1;
      doc.setFillColor(...palette.alertBg);
      doc.setDrawColor(...palette.alertBorder);
      doc.setLineWidth(0.28);
      doc.roundedRect(marginX, cardTop, contentW, cardH, 1.6, 1.6, 'FD');
      doc.setFillColor(...palette.alertAccent);
      doc.rect(marginX, cardTop + 0.5, 1.3, cardH - 1, 'F');

      let cursorY = cardTop + 4.6;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize);
      item.wrapped.forEach((line, lIdx) => {
        if (item.isBullet && lIdx === 0) {
          doc.setFillColor(...palette.alertAccent);
          doc.circle(marginX + boxPadX + 1.2, cursorY - 1.15, 0.72, 'F');
        }
        doc.setTextColor(...palette.alertText);
        doc.text(line, marginX + boxPadX + (item.isBullet ? bulletIndent : 0), cursorY);
        cursorY += lineStep;
      });
      y = cardTop + cardH + 2.5;
    });
    y += 3;
  };

  const renderTable = (headers: string[], rows: string[][]) => {
    const colCount = headers.length;
    const colWidths =
      colCount === 4
        ? [contentW * 0.2, contentW * 0.28, contentW * 0.21, contentW * 0.31]
        : Array.from({ length: colCount }, () => contentW / colCount);
    const cellPadX = 2.2;
    const headerFontSize = 7.8;
    const cellFontSize = 8.0;
    const cellLineStep = cellFontSize * PT_TO_MM * 1.34;

    const drawTableHeader = () => {
      const headerWrapped = headers.map((h, idx) =>
        measureWrappedLines(h, colWidths[idx] - cellPadX * 2, 'helvetica', 'bold', headerFontSize)
      );
      const maxHeadLines = Math.max(1, ...headerWrapped.map((l) => l.length));
      const headH = maxHeadLines * (headerFontSize * PT_TO_MM * 1.3) + 3.6;

      ensureSpace(headH + 8);
      const topY = y - 3.0;
      doc.setFillColor(...palette.mintBg);
      doc.setDrawColor(...palette.mintBorder);
      doc.setLineWidth(0.25);
      doc.rect(marginX, topY, contentW, headH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(headerFontSize);
      doc.setTextColor(...palette.ink);
      let cx = marginX;
      headerWrapped.forEach((linesArr, idx) => {
        linesArr.forEach((ln, lIdx) => {
          doc.text(ln, cx + cellPadX, topY + 3.8 + lIdx * (headerFontSize * PT_TO_MM * 1.3));
        });
        cx += colWidths[idx];
      });
      y = topY + headH;
    };

    drawTableHeader();

    rows.forEach((row, rIdx) => {
      // Measure EVERY cell with the exact font style it will be rendered with (col 0 = bold, others = normal)
      const cellLines = headers.map((_, idx) => {
        const val = row[idx] || '-';
        return measureWrappedLines(
          val,
          colWidths[idx] - cellPadX * 2,
          'helvetica',
          idx === 0 ? 'bold' : 'normal',
          cellFontSize
        );
      });
      const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
      const rowH = maxLines * cellLineStep + 3.6;

      if (y + rowH > bottomLimit) {
        doc.addPage();
        y = topMargin + 4;
        drawTableHeader();
      }

      if (rIdx % 2 === 1) {
        doc.setFillColor(...palette.softBg);
        doc.rect(marginX, y, contentW, rowH, 'F');
      }

      let rx = marginX;
      cellLines.forEach((linesArr, idx) => {
        const isStatusCol = idx === 2;
        const cellTextJoined = linesArr.join(' ');
        const isAlertStatus =
          isStatusCol && /malposic|alerta|cr[ií]tic/i.test(cellTextJoined);
        const isSuboptimalStatus =
          isStatusCol && /sub[oó]ptim|perif[eé]ric/i.test(cellTextJoined);

        doc.setFont('helvetica', idx === 0 || isAlertStatus ? 'bold' : 'normal');
        doc.setFontSize(cellFontSize);
        if (isAlertStatus) {
          doc.setTextColor(...palette.alertAccent);
        } else if (isSuboptimalStatus) {
          doc.setTextColor(...palette.amberText);
        } else {
          doc.setTextColor(...palette.ink);
        }

        linesArr.forEach((ln, lIdx) => {
          doc.text(ln, rx + cellPadX, y + 3.6 + lIdx * cellLineStep);
        });
        rx += colWidths[idx];
      });

      doc.setDrawColor(...palette.hairline);
      doc.setLineWidth(0.2);
      doc.line(marginX, y + rowH, pageW - marginX, y + rowH);
      y += rowH;
    });

    y += 4.5;
  };

  const renderSection = (title: string, markdown: string, isCriticalAlertBox = false) => {
    const chunks = parseMarkdownForPdf(markdown);
    if (chunks.length === 0) return;

    renderSectionHeading(title, isCriticalAlertBox);

    if (isCriticalAlertBox) {
      renderCriticalAlertBox(chunks);
      return;
    }

    const bodyFontSize = 8.7;
    const lineFactor = 1.4;

    for (const chunk of chunks) {
      if (chunk.kind === 'table' && chunk.headers && chunk.rows) {
        renderTable(chunk.headers, chunk.rows);
      } else if (chunk.kind === 'bullet' && chunk.text) {
        const indentX = marginX + 5.5;
        const maxW = contentW - 5.5;
        const wrapped = measureWrappedLines(chunk.text, maxW, 'helvetica', 'normal', bodyFontSize);
        drawLinesPaginated(wrapped, indentX, 'helvetica', 'normal', bodyFontSize, palette.ink, lineFactor, {
          x: marginX + 2.1,
          color: palette.primary,
        });
        y += 2.0;
      } else if (chunk.kind === 'numbered' && chunk.text) {
        const indentX = marginX + 1.5;
        const maxW = contentW - 1.5;
        const wrapped = measureWrappedLines(chunk.text, maxW, 'helvetica', 'normal', bodyFontSize);
        drawLinesPaginated(wrapped, indentX, 'helvetica', 'normal', bodyFontSize, palette.ink, lineFactor);
        y += 2.2;
      } else if (chunk.text) {
        const wrapped = measureWrappedLines(chunk.text, contentW, 'helvetica', 'normal', bodyFontSize);
        drawLinesPaginated(wrapped, marginX, 'helvetica', 'normal', bodyFontSize, palette.ink, lineFactor);
        y += 2.4;
      }
    }

    y += 3.5;
  };

  const renderEhrSynthesisBox = (summaryText: string) => {
    const clean = stripMarkdownSyntax(summaryText);
    if (!clean) return;

    const fontSize = 8.6;
    const lineFactor = 1.42;
    const lineStep = fontSize * PT_TO_MM * lineFactor;
    const padX = 5;
    const wrapped = measureWrappedLines(clean, contentW - padX * 2 - 1, 'helvetica', 'normal', fontSize);
    if (wrapped.length === 0) return;

    renderSectionHeading('Síntesis para Ficha Clínica Electrónica', false);

    const boxH = wrapped.length * lineStep + 7;
    if (boxH <= bottomLimit - topMargin - 10) {
      ensureSpace(boxH + 4);
      const boxTop = y - 1.5;

      doc.setFillColor(...palette.softBg);
      doc.setDrawColor(...palette.mintBorder);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, boxTop, contentW, boxH, 2, 2, 'FD');

      // Subtle navy/primary left accent bar
      doc.setFillColor(...palette.navy);
      doc.rect(marginX, boxTop + 0.6, 1.4, boxH - 1.2, 'F');

      let cursorY = boxTop + 5.0;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize);
      doc.setTextColor(...palette.ink);
      wrapped.forEach((line) => {
        doc.text(line, marginX + padX, cursorY);
        cursorY += lineStep;
      });

      y = boxTop + boxH + 5;
    } else {
      drawLinesPaginated(wrapped, marginX, 'helvetica', 'normal', fontSize, palette.ink, lineFactor);
      y += 4;
    }
  };

  // === RENDER FORMAL SECTIONS ===
  if (isNicuRadxReport(report)) {
    if (report.sintesis_ficha_clinica) {
      renderEhrSynthesisBox(report.sintesis_ficha_clinica);
    }
    const hasCriticalAlert = !/sin alertas cr[ií]ticas inmediatas/i.test(
      report.alertas_criticas_seguridad
    );
    renderSection(
      '1. Alertas Críticas de Seguridad',
      report.alertas_criticas_seguridad,
      hasCriticalAlert
    );
    renderSection('2. Contexto Clínico y Calidad Técnica', report.contexto_y_calidad_tecnica);
    renderSection('3. Evaluación de Dispositivos Invasivos', report.evaluacion_dispositivos);
    renderSection(
      '4. Hallazgos Torácicos (Cardiomediastino, Pulmón y Pleura)',
      report.hallazgos_toracicos
    );
    renderSection('5. Hallazgos Abdominales y Óseos', report.hallazgos_abdominales_y_oseos);
    renderSection(
      '6. Impresión Diagnóstica y Correlación Clínica',
      report.impresion_diagnostica_y_correlacion
    );
  } else if (isMultiExposureReport(report)) {
    renderSection('Resumen Ejecutivo', report.resumen_ejecutivo);
    renderSection('1. Evaluación Técnica', report.tecnica_y_canales);
    renderSection('2. Evaluación de Dispositivos Invasivos', report.dispositivos_y_referencias);
    renderSection('3. Informe por Sistemas', report.informe_por_sistemas);
    renderSection('4. Impresión Diagnóstica', report.impresion_diagnostica);
  } else {
    renderSection(
      'Resumen Clínico',
      report.conducta_y_sugerencias_accionables.resumen_ejecutivo_integrado
    );
    renderSection(
      'Hallazgos Torácicos',
      report.evaluacion_pulmonar_y_escapes_aereos.descripcion_parenquima
    );
    renderSection('Hallazgos Abdominales', report.evaluacion_abdominal.impresion_abdominal);
  }

  // === EMBED ONLY CRITICAL PROJECTIONS WITH STRICTLY BOUNDED LEGEND ===
  if (criticalImages.length > 0) {
    const rendered = (
      await Promise.all(
        criticalImages.map(async (src) => ({
          source: src,
          canvas: await renderAnnotatedProjectionCanvas(src, mode),
        }))
      )
    ).filter((item) => item.canvas !== null);

    if (rendered.length > 0) {
      ensureSpace(105);
      renderSectionHeading('Anexo Gráfico - Proyecciones con Hallazgos Críticos', false);

      const isSideBySide = rendered.length === 2;
      const colW = isSideBySide ? (contentW - 6) / 2 : contentW;
      const maxImgW = isSideBySide ? colW - 2 : 122;
      const maxImgH = isSideBySide ? 82 : 96;

      const startY = y;
      let maxImageBlockH = 0;

      rendered.forEach((item, idx) => {
        const c = item.canvas!;
        const ratio = c.width / c.height;
        let drawW = maxImgW;
        let drawH = drawW / ratio;
        if (drawH > maxImgH) {
          drawH = maxImgH;
          drawW = drawH * ratio;
        }
        const colLeft = isSideBySide ? marginX + idx * (colW + 6) : marginX;
        const xPos = colLeft + (colW - drawW) / 2;

        doc.setDrawColor(...palette.hairline);
        doc.setLineWidth(0.35);
        doc.rect(xPos - 0.6, startY - 0.6, drawW + 1.2, drawH + 1.2);
        doc.addImage(c.dataUrl, 'JPEG', xPos, startY, drawW, drawH);

        // Centered caption strictly within column
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.setTextColor(...palette.ink);
        doc.text(sanitizePdfText(item.source.label), colLeft + colW / 2, startY + drawH + 4.8, {
          align: 'center',
        });

        maxImageBlockH = Math.max(maxImageBlockH, drawH + 8.5);
      });

      y = startY + maxImageBlockH + 2;

      // Full-width bounded legend below the image(s) so NO finding description ever overflows the right margin!
      rendered.forEach((item) => {
        if (item.source.annotations.length === 0) return;

        if (isSideBySide) {
          ensureSpace(10);
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8);
          doc.setTextColor(...palette.navy);
          doc.text(sanitizePdfText(`Hallazgos señalados - ${item.source.label}:`), marginX, y);
          y += 4.2;
        }

        const legFontSize = 8.0;
        const legLineStep = legFontSize * PT_TO_MM * 1.38;
        const badgeColW = 7.5;
        const textMaxW = contentW - badgeColW - 4;

        item.source.annotations.forEach((ann, aIdx) => {
          const entryText = sanitizePdfText(
            `${ann.titulo}${ann.detalle ? ` - ${ann.detalle}` : ''}`
          );
          const wrapped = measureWrappedLines(
            entryText,
            textMaxW,
            'helvetica',
            'normal',
            legFontSize
          );
          const itemH = Math.max(5.2, wrapped.length * legLineStep + 2.6);
          ensureSpace(itemH + 1.5);

          const rowTop = y - 1;
          doc.setFillColor(...palette.softBg);
          doc.setDrawColor(...palette.hairline);
          doc.setLineWidth(0.2);
          doc.roundedRect(marginX, rowTop, contentW, itemH, 1.2, 1.2, 'FD');

          // Numbered badge circle
          const badgeColor: Rgb = !isColor
            ? [39, 39, 42]
            : ann.severidad === 'critico'
              ? [190, 18, 60]
              : [180, 83, 9];
          doc.setFillColor(...badgeColor);
          doc.circle(marginX + 4.2, rowTop + 3.4, 2.0, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(7);
          doc.setTextColor(255, 255, 255);
          doc.text(String(aIdx + 1), marginX + 4.2, rowTop + 4.2, { align: 'center' });

          doc.setFont('helvetica', 'normal');
          doc.setFontSize(legFontSize);
          doc.setTextColor(...palette.ink);
          wrapped.forEach((ln, lIdx) => {
            doc.text(ln, marginX + badgeColW + 1.5, rowTop + 4.1 + lIdx * legLineStep);
          });

          y = rowTop + itemH + 1.6;
        });

        y += 2;
      });
    }
  }

  // === INSTITUTIONAL FOOTER ON EVERY PAGE ===
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    const footY = pageH - 15.5;
    doc.setDrawColor(...palette.hairline);
    doc.setLineWidth(0.25);
    doc.line(marginX, footY, pageW - marginX, footY);

    let textStartX = marginX;
    if (wordmarkImg) {
      const wmH = 8;
      const wmW = wmH * (wordmarkImg.width / wordmarkImg.height);
      doc.addImage(wordmarkImg.dataUrl, 'JPEG', marginX, footY + 1.8, wmW, wmH);
      textStartX = marginX + wmW + 4;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...palette.muted);
    doc.text(
      sanitizePdfText(
        'NICU-RADx · Suite NICU-APPS · Mat. C. Solar (UPC Neonatal CASR) · Documento de apoyo clínico.'
      ),
      textStartX,
      footY + 6.4,
      { maxWidth: pageW - marginX - textStartX - 22 }
    );
    doc.text(`Página ${p} de ${totalPages}`, pageW - marginX, footY + 6.4, { align: 'right' });
  }

  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const suffix = isColor ? 'color' : 'bn';
  doc.save(`NICU-RADx-Informe-${suffix}-${stamp}.pdf`);
}
