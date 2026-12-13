import type {
  BasalDensityMetrics,
  ClinicalContext,
  DirectedLandmarkZoom,
  MultiExposureChannel,
} from '../types/radiology';

const MAX_WIDTH_PX = 1024;
const DIRECTED_ZOOM_MAX_PX = 640;
const JPEG_QUALITY = 0.80;

interface ChannelMeta {
  channelNumber: 1 | 2 | 3 | 4;
  id: string;
  label: string;
  shortLabel: string;
  filterSpec: string;
  purpose: string;
}

const CHANNEL_METAS: ChannelMeta[] = [
  {
    channelNumber: 1,
    id: 'canal-1-estandar',
    label: 'Canal 1 · Vista Estándar',
    shortLabel: 'Estándar',
    filterSpec: 'original (sin filtros)',
    purpose: 'Imagen original en alta resolución (anatomía global y balance tonal basal).',
  },
  {
    channelNumber: 2,
    id: 'canal-2-alto-contraste',
    label: 'Canal 2 · Realce Dispositivos (De-Moiré + CLAHE + Edge)',
    shortLabel: 'CLAHE Dispositivos',
    filterSpec: 'de-moiré + CLAHE(clip=2.6) + unsharp',
    purpose:
      'Elimina moiré RGB del monitor y aplica contraste adaptativo local (CLAHE) + realce de bordes sin quemar vértebras ni hígado para rastrear PICC 1–2 Fr, TET, CUV/CUA y SOG.',
  },
  {
    channelNumber: 3,
    id: 'canal-3-negativo',
    label: 'Canal 3 · Negativo Radiográfico (Inversión sobre CLAHE)',
    shortLabel: 'Negativo CLAHE',
    filterSpec: 'invert(100%) + CLAHE(clip=2.2)',
    purpose:
      'Inversión tonal sobre contraste local para delimitar bifurcación bronquial (carina), cuerpos vertebrales (T1–T12 / L1–L5) y puntas de catéteres.',
  },
  {
    channelNumber: 4,
    id: 'canal-4-bajo-contraste',
    label: 'Canal 4 · Ventana Parenquimatosa (Bajo Contraste / Alto Brillo)',
    shortLabel: 'Parénquima',
    filterSpec: 'de-moiré + contrast(78%) brightness(122%)',
    purpose:
      'Gradientes parenquimatosos sutiles, consolidaciones basales, elevación diafragmática y densidad retrocardíaca.',
  },
];

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function loadHtmlImage(sourceUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error('No se pudo cargar la radiografía en el motor Canvas multiexposición.'));
    img.src = sourceUrl;
  });
}

function computeTargetSize(naturalWidth: number, naturalHeight: number): {
  width: number;
  height: number;
  wasResized: boolean;
} {
  if (naturalWidth <= MAX_WIDTH_PX) {
    return { width: naturalWidth, height: naturalHeight, wasResized: false };
  }
  const scale = MAX_WIDTH_PX / naturalWidth;
  return {
    width: MAX_WIDTH_PX,
    height: Math.max(1, Math.round(naturalHeight * scale)),
    wasResized: true,
  };
}

function extractBase64FromDataUrl(dataUrl: string): string {
  const commaIdx = dataUrl.indexOf(',');
  return commaIdx !== -1 ? dataUrl.slice(commaIdx + 1) : dataUrl;
}

/**
 * Convert RGBA pixels to pure luminance grayscale and apply a gentle 3x3
 * Gaussian-like de-moiré pass to suppress cellphone LCD RGB striping while
 * preserving crisp 1-2 Fr catheter lines.
 */
function extractDeMoiredLuminance(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const rawGray = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
    rawGray[p] = clampByte(0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]);
  }

  // Light 3x3 [1,2,1; 2,8,2; 1,2,1] / 20 kernel suppresses high-frequency LCD moiré without blurring thin lines
  const smooth = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const ym1 = y > 0 ? y - 1 : 0;
    const yp1 = y < height - 1 ? y + 1 : height - 1;
    const row = y * width;
    const rowUp = ym1 * width;
    const rowDn = yp1 * width;
    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < width - 1 ? x + 1 : width - 1;
      const val =
        rawGray[rowUp + xm1] +
        2 * rawGray[rowUp + x] +
        rawGray[rowUp + xp1] +
        2 * rawGray[row + xm1] +
        8 * rawGray[row + x] +
        2 * rawGray[row + xp1] +
        rawGray[rowDn + xm1] +
        2 * rawGray[rowDn + x] +
        rawGray[rowDn + xp1];
      smooth[row + x] = (val + 10) / 20;
    }
  }
  return smooth;
}

/**
 * True Tile-based Contrast Limited Adaptive Histogram Equalization (CLAHE)
 * with bilinear tile interpolation (PACS MUSICA / UNIQUE principle).
 * Reveals faint 1-2 Fr PICC filaments over bright lumbar bone & liver without clipping highlights.
 */
function applyClahe(
  gray: Uint8Array,
  width: number,
  height: number,
  tilesX = 8,
  tilesY = 8,
  clipLimitFactor = 2.6
): Uint8Array {
  const tileW = width / tilesX;
  const tileH = height / tilesY;
  const luts: Uint8Array[] = new Array(tilesX * tilesY);

  for (let ty = 0; ty < tilesY; ty++) {
    const y0 = Math.floor(ty * tileH);
    const y1 = Math.min(height, Math.floor((ty + 1) * tileH));
    for (let tx = 0; tx < tilesX; tx++) {
      const x0 = Math.floor(tx * tileW);
      const x1 = Math.min(width, Math.floor((tx + 1) * tileW));

      const hist = new Float32Array(256);
      let count = 0;
      for (let y = y0; y < y1; y++) {
        const row = y * width;
        for (let x = x0; x < x1; x++) {
          hist[gray[row + x]] += 1;
          count += 1;
        }
      }

      if (count === 0) {
        const identity = new Uint8Array(256);
        for (let i = 0; i < 256; i++) identity[i] = i;
        luts[ty * tilesX + tx] = identity;
        continue;
      }

      const clipLimit = Math.max(1, (count / 256) * clipLimitFactor);
      let excess = 0;
      for (let i = 0; i < 256; i++) {
        if (hist[i] > clipLimit) {
          excess += hist[i] - clipLimit;
          hist[i] = clipLimit;
        }
      }
      const redist = excess / 256;
      const lut = new Uint8Array(256);
      let cdf = 0;
      for (let i = 0; i < 256; i++) {
        cdf += hist[i] + redist;
        lut[i] = clampByte((cdf / count) * 255);
      }
      luts[ty * tilesX + tx] = lut;
    }
  }

  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / tileH - 0.5;
    const ty0 = Math.max(0, Math.min(tilesY - 1, Math.floor(fy)));
    const ty1 = Math.max(0, Math.min(tilesY - 1, ty0 + 1));
    const wy = Math.max(0, Math.min(1, fy - ty0));
    const row = y * width;

    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / tileW - 0.5;
      const tx0 = Math.max(0, Math.min(tilesX - 1, Math.floor(fx)));
      const tx1 = Math.max(0, Math.min(tilesX - 1, tx0 + 1));
      const wx = Math.max(0, Math.min(1, fx - tx0));

      const v = gray[row + x];
      const top =
        luts[ty0 * tilesX + tx0][v] * (1 - wx) + luts[ty0 * tilesX + tx1][v] * wx;
      const bot =
        luts[ty1 * tilesX + tx0][v] * (1 - wx) + luts[ty1 * tilesX + tx1][v] * wx;
      out[row + x] = clampByte(top * (1 - wy) + bot * wy);
    }
  }
  return out;
}

/**
 * Unsharp Mask (high-pass radiopaque edge boost) to sharpen fine catheter walls,
 * TET parallel margins, and tracheal carina edges.
 */
function applyUnsharpMask(
  gray: Uint8Array,
  width: number,
  height: number,
  amount = 0.75
): Uint8Array {
  const out = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const ym1 = y > 0 ? y - 1 : 0;
    const yp1 = y < height - 1 ? y + 1 : height - 1;
    const row = y * width;
    const rowUp = ym1 * width;
    const rowDn = yp1 * width;
    for (let x = 0; x < width; x++) {
      const xm1 = x > 0 ? x - 1 : 0;
      const xp1 = x < width - 1 ? x + 1 : width - 1;
      const blur =
        (gray[rowUp + xm1] +
          2 * gray[rowUp + x] +
          gray[rowUp + xp1] +
          2 * gray[row + xm1] +
          4 * gray[row + x] +
          2 * gray[row + xp1] +
          gray[rowDn + xm1] +
          2 * gray[rowDn + x] +
          gray[rowDn + xp1]) /
        16;
      const orig = gray[row + x];
      out[row + x] = clampByte(orig + amount * (orig - blur));
    }
  }
  return out;
}

function grayscaleToDataUrl(gray: Uint8Array, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no permite crear un contexto Canvas 2D para multiexposición.');
  }
  const imgData = ctx.createImageData(width, height);
  const dst = imgData.data;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const v = gray[p];
    dst[i] = v;
    dst[i + 1] = v;
    dst[i + 2] = v;
    dst[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

function computeMeanLuminanceInBox(
  gray: Uint8Array,
  width: number,
  height: number,
  xMinFrac: number,
  xMaxFrac: number,
  yMinFrac: number,
  yMaxFrac: number
): number {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(width * xMinFrac)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(width * xMaxFrac)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(height * yMinFrac)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(height * yMaxFrac)));

  let sum = 0;
  let count = 0;
  for (let y = y0; y < y1; y++) {
    const row = y * width;
    for (let x = x0; x < x1; x++) {
      sum += gray[row + x];
      count += 1;
    }
  }
  return count > 0 ? Math.round((sum / count) * 10) / 10 : 0;
}

function computeBasalDensityAudit(
  cleanGray: Uint8Array,
  width: number,
  height: number
): BasalDensityMetrics {
  // Anatomical RIGHT pulmonary base in AP view: x 15%..42%, y 42%..58%
  const baseDerechaPromedio = computeMeanLuminanceInBox(
    cleanGray,
    width,
    height,
    0.15,
    0.42,
    0.42,
    0.58
  );
  // Anatomical LEFT pulmonary base lateral to cardiac silhouette: x 68%..88%, y 42%..58%
  const baseIzquierdaLateralPromedio = computeMeanLuminanceInBox(
    cleanGray,
    width,
    height,
    0.68,
    0.88,
    0.42,
    0.58
  );

  const diferenciaDerechaMenosIzquierda =
    Math.round((baseDerechaPromedio - baseIzquierdaLateralPromedio) * 10) / 10;
  const diferenciaAbsoluta = Math.round(Math.abs(diferenciaDerechaMenosIzquierda) * 10) / 10;

  let interpretacionCuantitativa =
    'Densidad radiográfica relativamente simétrica entre base derecha y base izquierda lateral.';
  if (diferenciaDerechaMenosIzquierda >= 18) {
    interpretacionCuantitativa =
      'Mayor radiopacidad cuantitativa en base pulmonar derecha respecto a base izquierda lateral (evaluar consolidación/atelectasia basal derecha o elevación hemidiafragmática).';
  } else if (diferenciaDerechaMenosIzquierda <= -18) {
    interpretacionCuantitativa =
      'Mayor radiopacidad cuantitativa en base pulmonar izquierda lateral respecto a base derecha (evaluar opacidad basal/retrocardíaca izquierda o silueta cardíaca prominente).';
  }

  return {
    baseDerechaPromedio,
    baseIzquierdaLateralPromedio,
    diferenciaDerechaMenosIzquierda,
    diferenciaAbsoluta,
    interpretacionCuantitativa,
  };
}

export interface MultiExposureResult {
  channels: MultiExposureChannel[];
  metricasBasales: BasalDensityMetrics;
}

export async function generateMultiExposureChannels(
  sourceUrl: string
): Promise<MultiExposureResult> {
  const img = await loadHtmlImage(sourceUrl);
  const { width, height } = computeTargetSize(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height
  );

  // Base Canvas for Channel 1 (Standard) and source pixel extraction
  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = width;
  baseCanvas.height = height;
  const baseCtx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!baseCtx) {
    throw new Error('Tu navegador no permite crear un contexto Canvas 2D para multiexposición.');
  }
  baseCtx.fillStyle = '#000000';
  baseCtx.fillRect(0, 0, width, height);
  baseCtx.drawImage(img, 0, 0, width, height);

  const ch1DataUrl = baseCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
  const basePixels = baseCtx.getImageData(0, 0, width, height).data;

  // Luminance extraction + LCD RGB De-Moiré
  const cleanGray = extractDeMoiredLuminance(basePixels, width, height);

  // Numerical basal pulmonary radiodensity audit (0-255) on cleanGray
  const metricasBasales = computeBasalDensityAudit(cleanGray, width, height);

  // Channel 2: True CLAHE + Unsharp Mask (reveals 1-2 Fr PICC, TET, CUV/CUA without highlight clipping)
  const claheDevices = applyClahe(cleanGray, width, height, 8, 8, 2.6);
  const ch2Gray = applyUnsharpMask(claheDevices, width, height, 0.85);
  const ch2DataUrl = grayscaleToDataUrl(ch2Gray, width, height);

  // Channel 3: Radiographic Negative over CLAHE (kept for local UI panel inspection)
  const claheNegBase = applyClahe(cleanGray, width, height, 8, 8, 2.2);
  const ch3Gray = new Uint8Array(claheNegBase.length);
  for (let i = 0; i < claheNegBase.length; i++) {
    const inv = 255 - claheNegBase[i];
    ch3Gray[i] = clampByte((inv - 128) * 1.18 + 128);
  }
  const ch3DataUrl = grayscaleToDataUrl(ch3Gray, width, height);

  // Channel 4: Parenchymal Window (kept for local UI panel inspection)
  const ch4Gray = new Uint8Array(cleanGray.length);
  for (let i = 0; i < cleanGray.length; i++) {
    const val = ((cleanGray[i] - 128) * 0.78 + 128) * 1.22;
    ch4Gray[i] = clampByte(val);
  }
  const ch4DataUrl = grayscaleToDataUrl(ch4Gray, width, height);

  const dataUrls = [ch1DataUrl, ch2DataUrl, ch3DataUrl, ch4DataUrl];

  const channels = CHANNEL_METAS.map((meta, idx) => ({
    ...meta,
    dataUrl: dataUrls[idx],
    base64Data: extractBase64FromDataUrl(dataUrls[idx]),
    mimeType: 'image/jpeg',
    width,
    height,
  }));

  return { channels, metricasBasales };
}

export async function prepareStandardHighQualityProjection(sourceUrl: string): Promise<{
  dataUrl: string;
  base64Data: string;
  mimeType: string;
  width: number;
  height: number;
  wasResized: boolean;
}> {
  const img = await loadHtmlImage(sourceUrl);
  const { width, height, wasResized } = computeTargetSize(
    img.naturalWidth || img.width,
    img.naturalHeight || img.height
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar Canvas 2D para procesar la proyección adicional.');
  }

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);

  const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return {
    dataUrl,
    base64Data: extractBase64FromDataUrl(dataUrl),
    mimeType: 'image/jpeg',
    width,
    height,
    wasResized,
  };
}

interface LandmarkTileBlueprint {
  id: string;
  title: string;
  magnification: '2×' | '4×';
  modality: 'CLAHE' | 'Negativo' | 'Parénquima';
  projection: 'AP' | 'Lateral';
  triggerReason: string;
  landmarksTargeted: string;
  /** [ymin, xmin, ymax, xmax] on 0..1000 scale */
  cropBox: [number, number, number, number];
}

function buildDirectedTilePlan(context: ClinicalContext): LandmarkTileBlueprint[] {
  const checked = new Set(context.dispositivosPresentes ?? []);
  const support = context.soporteRespiratorio || 'Sin apoyo';
  const hasInvasiveVent =
    checked.has('tet') || support === 'VMI' || support === 'VAFO';
  const hasVascularAccess =
    checked.has('picc') ||
    checked.has('cvu') ||
    checked.has('cau') ||
    checked.has('cvc_arrow') ||
    checked.has('cvc_broviac') ||
    checked.has('ecmo') ||
    checked.has('prisma');

  const plan: LandmarkTileBlueprint[] = [];

  // 1. Always: Pulmonary Bases & Hemidiaphragms in Parenchyma window (low contrast / high brightness)
  plan.push({
    id: 'roi-bases-parenquima',
    title: 'Bases Pulmonares y Hemidiafragmas',
    magnification: '2×',
    modality: 'Parénquima',
    projection: 'AP',
    triggerReason: 'Evaluación parenquimatosa basal y retrocardíaca',
    landmarksTargeted:
      'Base pulmonar derecha, área retrocardíaca izquierda, hemidiafragmas y ángulos costo/cardiofrénicos.',
    cropBox: [260, 120, 620, 880],
  });

  // 2. Only if VMI, VAFO or TET: Airway, TET & Carina (T1-T4) in Negative modality
  if (hasInvasiveVent) {
    plan.push({
      id: 'roi-tet-carina-negativo',
      title: 'Vía Aérea, TET y Carina (T1–T4)',
      magnification: '4×',
      modality: 'Negativo',
      projection: 'AP',
      triggerReason: checked.has('tet') ? `TET + ${support}` : `Soporte ${support}`,
      landmarksTargeted:
        'Arcos costales posteriores 1–4 (T1–T4), doble pared de TET y bifurcación carinal (>0,5 cm).',
      cropBox: [140, 320, 440, 680],
    });
  }

  // 3. Only if any vascular access consigned: Central & Lumbar Vascular Axis (T8-L5) in CLAHE
  if (hasVascularAccess) {
    const vascularLabels = [
      checked.has('picc') ? 'PICC' : null,
      checked.has('cvu') ? 'CVU' : null,
      checked.has('cau') ? 'CAU' : null,
      checked.has('cvc_arrow') ? 'Arrow' : null,
      checked.has('cvc_broviac') ? 'Broviac' : null,
      checked.has('ecmo') ? 'ECMO' : null,
      checked.has('prisma') ? 'PRISMA' : null,
    ]
      .filter(Boolean)
      .join(' · ');

    plan.push({
      id: 'roi-eje-vascular-clahe',
      title: 'Eje Vascular Central y Lumbar (T8–L5)',
      magnification: '2×',
      modality: 'CLAHE',
      projection: 'AP',
      triggerReason: vascularLabels,
      landmarksTargeted:
        'Unión cavoatrial (T8–T9), VCI/aorta abdominal, 12ª costilla (T12) y cuerpos lumbares L1–L5.',
      cropBox: [320, 260, 900, 740],
    });
  }

  return plan.slice(0, 3);
}

async function renderCroppedLandmarkTile(
  img: HTMLImageElement,
  blueprint: LandmarkTileBlueprint
): Promise<DirectedLandmarkZoom> {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const [yMinN, xMinN, yMaxN, xMaxN] = blueprint.cropBox;

  const sx = Math.max(0, Math.round((xMinN / 1000) * natW));
  const sy = Math.max(0, Math.round((yMinN / 1000) * natH));
  const sw = Math.max(32, Math.min(natW - sx, Math.round(((xMaxN - xMinN) / 1000) * natW)));
  const sh = Math.max(32, Math.min(natH - sy, Math.round(((yMaxN - yMinN) / 1000) * natH)));

  // Cap directed zoom tile to 640px max on longest side (JPEG 0.80) for ~70% token & payload reduction
  const longestSide = Math.max(sw, sh);
  const scale = Math.min(1.8, DIRECTED_ZOOM_MAX_PX / longestSide);
  const outW = Math.min(DIRECTED_ZOOM_MAX_PX, Math.max(240, Math.round(sw * scale)));
  const outH = Math.min(DIRECTED_ZOOM_MAX_PX, Math.max(240, Math.round(sh * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('No se pudo generar recorte de hito anatómico en Canvas 2D.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const rgba = ctx.getImageData(0, 0, outW, outH).data;
  const cleanGray = extractDeMoiredLuminance(rgba, outW, outH);

  let enhanced: Uint8Array;
  if (blueprint.modality === 'Negativo') {
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.4);
    const sharp = applyUnsharpMask(clahe, outW, outH, 0.8);
    enhanced = new Uint8Array(sharp.length);
    for (let i = 0; i < sharp.length; i++) {
      enhanced[i] = clampByte((255 - sharp[i] - 128) * 1.18 + 128);
    }
  } else if (blueprint.modality === 'Parénquima') {
    const claheSoft = applyClahe(cleanGray, outW, outH, 6, 6, 1.7);
    enhanced = new Uint8Array(claheSoft.length);
    for (let i = 0; i < claheSoft.length; i++) {
      enhanced[i] = clampByte(((claheSoft[i] - 128) * 0.92 + 128) * 1.08);
    }
  } else {
    // CLAHE + Unsharp Mask optimized for thin radiopaque lines & vertebral edges
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.8);
    enhanced = applyUnsharpMask(clahe, outW, outH, 0.95);
  }

  const dataUrl = grayscaleToDataUrl(enhanced, outW, outH);
  return {
    id: blueprint.id,
    title: blueprint.title,
    magnification: blueprint.magnification,
    modality: blueprint.modality,
    projection: blueprint.projection,
    triggerReason: blueprint.triggerReason,
    landmarksTargeted: blueprint.landmarksTargeted,
    cropBox: blueprint.cropBox,
    dataUrl,
    base64Data: extractBase64FromDataUrl(dataUrl),
    width: outW,
    height: outH,
  };
}

export async function generateDirectedLandmarkZooms(
  apSourceUrl: string,
  context: ClinicalContext
): Promise<DirectedLandmarkZoom[]> {
  const plan = buildDirectedTilePlan(context);
  if (plan.length === 0) return [];

  const apImg = await loadHtmlImage(apSourceUrl);
  const tiles: DirectedLandmarkZoom[] = [];
  for (const blueprint of plan) {
    tiles.push(await renderCroppedLandmarkTile(apImg, blueprint));
  }
  return tiles;
}
