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
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#0A0D0C';
  ctx.fillRect(0, 0, w, h);
  if (mode === 'bw') {
    ctx.filter = 'grayscale(100%)';
  }
  ctx.drawImage(img, 0, 0, w, h);
  ctx.filter = 'none';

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
      ctx.lineWidth = Math.max(2.5, w * 0.003);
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
  return text
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,4}\s+/gm, '')
    .trim();
}

interface ParsedSectionChunk {
  kind: 'paragraph' | 'bullet' | 'numbered' | 'table';
  text?: string;
  headers?: string[];
  rows?: string[][];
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
      chunks.push({
        kind: 'bullet',
        text: stripMarkdownSyntax(line.replace(/^[-*•]\s+/, '')),
      });
      i += 1;
      continue;
    }

    if (/^\d+[.)]\s+/.test(line)) {
      chunks.push({
        kind: 'numbered',
        text: stripMarkdownSyntax(line),
      });
      i += 1;
      continue;
    }

    chunks.push({
      kind: 'paragraph',
      text: stripMarkdownSyntax(line),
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
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentW = pageW - marginX * 2;
  const bottomLimit = pageH - 22;

  // Color palette matching NICU-APPS institutional identity
  type Rgb = [number, number, number];
  const palette: Record<
    | 'primary'
    | 'navy'
    | 'mintBg'
    | 'mintBorder'
    | 'ink'
    | 'muted'
    | 'hairline'
    | 'alertBg'
    | 'alertBorder'
    | 'alertText',
    Rgb
  > = {
    primary: isColor ? [20, 108, 83] : [24, 24, 27],
    navy: isColor ? [30, 58, 95] : [39, 39, 42],
    mintBg: isColor ? [237, 246, 242] : [244, 244, 245],
    mintBorder: isColor ? [185, 226, 209] : [212, 212, 216],
    ink: [20, 30, 27],
    muted: [90, 107, 100],
    hairline: [222, 230, 226],
    alertBg: isColor ? [254, 242, 242] : [244, 244, 245],
    alertBorder: isColor ? [244, 174, 184] : [161, 161, 170],
    alertText: isColor ? [159, 18, 57] : [24, 24, 27],
  };

  const [emblemImg, wordmarkImg] = await Promise.all([
    imageUrlToJpegDataUrl(EMBLEM_LOGO_URL, !isColor),
    imageUrlToJpegDataUrl(WORDMARK_LOGO_URL, !isColor),
  ]);

  let y = 15;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = 18;
    }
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
  doc.text('NICU-RADx', titleX, y + 5.2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(...palette.muted);
  doc.text('Informe Radiológico Neonatal · Unidad de Paciente Crítico Neonatal', titleX, y + 10.2);

  // Right-aligned metadata
  const urgency = isNicuRadxReport(report)
    ? report.nivel_urgencia_global
    : isMultiExposureReport(report)
      ? report.nivel_urgencia_global
      : report.conducta_y_sugerencias_accionables.nivel_urgencia_global;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  if (urgency === 'Crítico') {
    doc.setTextColor(...palette.alertText);
  } else {
    doc.setTextColor(...palette.primary);
  }
  doc.text(`Prioridad: ${urgency}`, pageW - marginX, y + 4.8, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...palette.muted);
  doc.text(timestamp || new Date().toLocaleString('es-CL'), pageW - marginX, y + 9.8, {
    align: 'right',
  });

  y += 16.5;
  doc.setDrawColor(...palette.primary);
  doc.setLineWidth(0.6);
  doc.line(marginX, y, pageW - marginX, y);
  y += 4;

  // Attribution & Patient Clinical Bar
  doc.setFillColor(...palette.mintBg);
  doc.setDrawColor(...palette.mintBorder);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentW, 13.5, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.6);
  doc.setTextColor(...palette.primary);
  doc.text('SUITE NICU-APPS · UPC NEONATAL CASR · MAT. C. SOLAR', marginX + 3.5, y + 4.8);

  const patientFacts = [
    context.pesoGramos ? `Peso: ${context.pesoGramos} g` : null,
    context.edadGestacionalSemanas ? `EG: ${context.edadGestacionalSemanas} sem` : null,
    context.diasDeVida ? `Edad: ${context.diasDeVida} días` : null,
    `Soporte: ${context.soporteRespiratorio || 'Sin apoyo'}`,
  ]
    .filter(Boolean)
    .join('   ·   ');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.4);
  doc.setTextColor(...palette.ink);
  doc.text(patientFacts, marginX + 3.5, y + 10.3);

  y += 19;

  // Helper to render structured sections
  const renderSection = (title: string, markdown: string, isCriticalAlertBox = false) => {
    const chunks = parseMarkdownForPdf(markdown);
    if (chunks.length === 0) return;

    ensureSpace(16);

    // Section heading
    doc.setFont('times', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(...(isCriticalAlertBox ? palette.alertText : palette.navy));
    doc.text(title, marginX, y);
    y += 2;
    doc.setDrawColor(...(isCriticalAlertBox ? palette.alertBorder : palette.hairline));
    doc.setLineWidth(0.3);
    doc.line(marginX, y, pageW - marginX, y);
    y += 4.5;

    if (isCriticalAlertBox) {
      const combinedText = chunks
        .map((c) => (c.kind === 'bullet' ? `• ${c.text}` : c.text ?? ''))
        .join('\n');
      const wrapped = doc.splitTextToSize(combinedText, contentW - 8) as string[];
      const boxH = wrapped.length * 4.3 + 6;
      ensureSpace(boxH + 4);
      doc.setFillColor(...palette.alertBg);
      doc.setDrawColor(...palette.alertBorder);
      doc.setLineWidth(0.3);
      doc.roundedRect(marginX, y - 1, contentW, boxH, 1.8, 1.8, 'FD');

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(...palette.alertText);
      doc.text(wrapped, marginX + 4, y + 3.8, { lineHeightFactor: 1.35 });
      y += boxH + 5;
      return;
    }

    for (const chunk of chunks) {
      if (chunk.kind === 'table' && chunk.headers && chunk.rows) {
        const colCount = chunk.headers.length;
        const colWidths =
          colCount === 4
            ? [contentW * 0.2, contentW * 0.29, contentW * 0.21, contentW * 0.3]
            : Array.from({ length: colCount }, () => contentW / colCount);

        ensureSpace(12);
        // Header row
        doc.setFillColor(...palette.mintBg);
        doc.rect(marginX, y - 3.2, contentW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.8);
        doc.setTextColor(...palette.ink);
        let cx = marginX;
        chunk.headers.forEach((h, idx) => {
          doc.text(h, cx + 1.8, y + 1.1, { maxWidth: colWidths[idx] - 3 });
          cx += colWidths[idx];
        });
        y += 5;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.1);
        for (const row of chunk.rows) {
          const cellLines = row.map(
            (cell, idx) => doc.splitTextToSize(cell || '—', colWidths[idx] - 3.2) as string[]
          );
          const maxLines = Math.max(1, ...cellLines.map((l) => l.length));
          const rowH = maxLines * 3.8 + 3;
          ensureSpace(rowH + 2);

          let rx = marginX;
          cellLines.forEach((linesArr, idx) => {
            doc.setFont('helvetica', idx === 0 ? 'bold' : 'normal');
            doc.setTextColor(...palette.ink);
            doc.text(linesArr, rx + 1.8, y + 2.2, { lineHeightFactor: 1.28 });
            rx += colWidths[idx];
          });

          doc.setDrawColor(...palette.hairline);
          doc.setLineWidth(0.2);
          doc.line(marginX, y + rowH - 0.8, pageW - marginX, y + rowH - 0.8);
          y += rowH;
        }
        y += 3.5;
      } else if (chunk.kind === 'bullet' && chunk.text) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(...palette.ink);
        const wrapped = doc.splitTextToSize(`•  ${chunk.text}`, contentW - 3) as string[];
        ensureSpace(wrapped.length * 4.2 + 2);
        doc.text(wrapped, marginX + 2, y, { lineHeightFactor: 1.35 });
        y += wrapped.length * 4.2 + 1.5;
      } else if (chunk.kind === 'numbered' && chunk.text) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(...palette.ink);
        const wrapped = doc.splitTextToSize(chunk.text, contentW - 2) as string[];
        ensureSpace(wrapped.length * 4.2 + 2);
        doc.text(wrapped, marginX + 1, y, { lineHeightFactor: 1.35 });
        y += wrapped.length * 4.2 + 1.8;
      } else if (chunk.text) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.8);
        doc.setTextColor(...palette.ink);
        const wrapped = doc.splitTextToSize(chunk.text, contentW) as string[];
        ensureSpace(wrapped.length * 4.2 + 2);
        doc.text(wrapped, marginX, y, { lineHeightFactor: 1.35 });
        y += wrapped.length * 4.2 + 2;
      }
    }

    y += 3;
  };

  // === RENDER FORMAL SECTIONS ===
  if (isNicuRadxReport(report)) {
    const hasCriticalAlert = !/sin alertas cr[ií]ticas inmediatas/i.test(
      report.alertas_criticas_seguridad
    );
    renderSection('1. Alertas Críticas de Seguridad', report.alertas_criticas_seguridad, hasCriticalAlert);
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
    renderSection('Hallazgos Torácicos', report.evaluacion_pulmonar_y_escapes_aereos.descripcion_parenquima);
    renderSection('Hallazgos Abdominales', report.evaluacion_abdominal.impresion_abdominal);
  }

  // === EMBED ONLY CRITICAL PROJECTIONS (NO MULTIPLE EXPOSURES) ===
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
      ensureSpace(78);
      doc.setFont('times', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...palette.navy);
      doc.text('Anexo Gráfico — Proyecciones con Hallazgos Críticos', marginX, y);
      y += 2;
      doc.setDrawColor(...palette.hairline);
      doc.setLineWidth(0.3);
      doc.line(marginX, y, pageW - marginX, y);
      y += 5;

      const isSideBySide = rendered.length === 2;
      const boxW = isSideBySide ? (contentW - 6) / 2 : Math.min(contentW, 118);
      const maxImgH = isSideBySide ? 76 : 86;

      let rowMaxH = 0;
      const startY = y;

      rendered.forEach((item, idx) => {
        const c = item.canvas!;
        const ratio = c.width / c.height;
        let drawW = boxW;
        let drawH = drawW / ratio;
        if (drawH > maxImgH) {
          drawH = maxImgH;
          drawW = drawH * ratio;
        }
        const xPos = isSideBySide
          ? marginX + idx * (boxW + 6) + (boxW - drawW) / 2
          : marginX + (contentW - drawW) / 2;

        doc.setDrawColor(...palette.hairline);
        doc.setLineWidth(0.3);
        doc.rect(xPos - 0.5, startY - 0.5, drawW + 1, drawH + 1);
        doc.addImage(c.dataUrl, 'JPEG', xPos, startY, drawW, drawH);

        // Caption below image
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(...palette.ink);
        doc.text(item.source.label, xPos + drawW / 2, startY + drawH + 4.5, { align: 'center' });

        // Numbered legend for this projection
        let legY = startY + drawH + 8.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.4);
        doc.setTextColor(...palette.muted);
        item.source.annotations.forEach((ann, aIdx) => {
          const line = `${aIdx + 1}. ${ann.titulo}${ann.detalle ? ` — ${ann.detalle}` : ''}`;
          const wrapped = doc.splitTextToSize(line, boxW) as string[];
          doc.text(wrapped, isSideBySide ? marginX + idx * (boxW + 6) : xPos, legY, {
            lineHeightFactor: 1.25,
          });
          legY += wrapped.length * 3.2 + 1;
        });

        rowMaxH = Math.max(rowMaxH, legY - startY);
      });

      y = startY + rowMaxH + 4;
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
      'NICU-RADx · Suite NICU-APPS · Mat. C. Solar (UPC Neonatal CASR) · Documento de apoyo clínico.',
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
