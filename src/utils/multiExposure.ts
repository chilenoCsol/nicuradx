import type {
  BasalDensityMetrics,
  ClinicalContext,
  DirectedLandmarkZoom,
  MicroPhaseAssets,
  MicroPhaseImageAsset,
  MultiExposureChannel,
  PhasedAnalysisAssets,
  PhasedImageAsset,
  TwoPhaseAnalysisAssets,
  TwoPhaseImageAsset,
} from '../types/radiology';

const AP_CLAHE_MAX_WIDTH_PX = 1280;
const AP_CLAHE_JPEG_QUALITY = 0.85;
const AP_PARENCHYMA_MAX_WIDTH_PX = 896;
const AP_PARENCHYMA_JPEG_QUALITY = 0.75;
const LATERAL_MAX_WIDTH_PX = 1024;
const LATERAL_JPEG_QUALITY = 0.80;
const DIRECTED_ZOOM_MAX_PX = 800;
const DIRECTED_ZOOM_JPEG_QUALITY = 0.88;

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
    label: 'Canal 2 · Panorámica AP CLAHE + Realce de Bordes',
    shortLabel: 'CLAHE Dispositivos',
    filterSpec: 'de-moiré + CLAHE(clip=2.8) + unsharp',
    purpose:
      'Elimina moiré RGB del monitor y aplica contraste adaptativo local (CLAHE clip=2.8) + realce de bordes sin quemar vértebras ni hígado para rastrear PICC 1–2 Fr, TET, CUV/CUA y SOG.',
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
    label: 'Canal 4 · Panorámica AP Ventana Parenquimatosa',
    shortLabel: 'Parénquima',
    filterSpec: 'de-moiré + contrast(78%) brightness(122%)',
    purpose:
      'Bajo contraste / alto brillo optimizado para evaluar pulmón, consolidaciones basales, elevación diafragmática y abdomen.',
  },
];

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function loadHtmlImage(sourceUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const finish = () => {
        if ((img.naturalWidth || img.width) <= 0 || (img.naturalHeight || img.height) <= 0) {
          reject(new Error('La radiografía cargada tiene dimensiones inválidas (0×0).'));
          return;
        }
        resolve(img);
      };
      if (typeof img.decode === 'function') {
        img.decode().then(finish).catch(finish);
      } else {
        finish();
      }
    };
    img.onerror = () =>
      reject(new Error('No se pudo cargar la radiografía en el motor Canvas multiexposición.'));
    img.src = sourceUrl;
  });
}

function computeTargetSize(
  naturalWidth: number,
  naturalHeight: number,
  maxWidthPx: number
): {
  width: number;
  height: number;
  wasResized: boolean;
} {
  if (naturalWidth <= maxWidthPx) {
    return { width: naturalWidth, height: naturalHeight, wasResized: false };
  }
  const scale = maxWidthPx / naturalWidth;
  return {
    width: maxWidthPx,
    height: Math.max(1, Math.round(naturalHeight * scale)),
    wasResized: true,
  };
}

function extractBase64FromDataUrl(dataUrl: string): string {
  const cleaned = dataUrl
    .trim()
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '')
    .trim();
  const commaIdx = cleaned.indexOf(',');
  return (commaIdx !== -1 ? cleaned.slice(commaIdx + 1) : cleaned).replace(/\s+/g, '');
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

function grayscaleToDataUrl(
  gray: Uint8Array,
  width: number,
  height: number,
  jpegQuality: number,
  targetMaxWidthPx?: number
): { dataUrl: string; width: number; height: number } {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const srcCtx = srcCanvas.getContext('2d');
  if (!srcCtx) {
    throw new Error('Tu navegador no permite crear un contexto Canvas 2D para multiexposición.');
  }
  const imgData = srcCtx.createImageData(width, height);
  const dst = imgData.data;
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    const v = gray[p];
    dst[i] = v;
    dst[i + 1] = v;
    dst[i + 2] = v;
    dst[i + 3] = 255;
  }
  srcCtx.putImageData(imgData, 0, 0);

  if (targetMaxWidthPx && width > targetMaxWidthPx) {
    const resized = computeTargetSize(width, height, targetMaxWidthPx);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = resized.width;
    outCanvas.height = resized.height;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) {
      throw new Error('Tu navegador no permite redimensionar el canal parenquimatoso en Canvas 2D.');
    }
    outCtx.imageSmoothingEnabled = true;
    outCtx.imageSmoothingQuality = 'high';
    outCtx.drawImage(srcCanvas, 0, 0, resized.width, resized.height);
    return {
      dataUrl: outCanvas.toDataURL('image/jpeg', jpegQuality),
      width: resized.width,
      height: resized.height,
    };
  }

  return {
    dataUrl: srcCanvas.toDataURL('image/jpeg', jpegQuality),
    width,
    height,
  };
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
    img.naturalHeight || img.height,
    AP_CLAHE_MAX_WIDTH_PX
  );

  // Base Canvas at up to 1280px for Channel 1 (Standard) and source pixel extraction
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

  const ch1DataUrl = baseCanvas.toDataURL('image/jpeg', AP_CLAHE_JPEG_QUALITY);
  const basePixels = baseCtx.getImageData(0, 0, width, height).data;

  // Luminance extraction + LCD RGB De-Moiré
  const cleanGray = extractDeMoiredLuminance(basePixels, width, height);

  // Numerical basal pulmonary radiodensity audit (0-255) on cleanGray
  const metricasBasales = computeBasalDensityAudit(cleanGray, width, height);

  // Channel 2 (SENT HIGH-RES): AP Panoramic CLAHE (clip=2.8) + Unsharp Mask (1280px, JPEG 0.85)
  const claheDevices = applyClahe(cleanGray, width, height, 8, 8, 2.8);
  const ch2Gray = applyUnsharpMask(claheDevices, width, height, 0.9);
  const ch2Out = grayscaleToDataUrl(ch2Gray, width, height, AP_CLAHE_JPEG_QUALITY);

  // Channel 3 (LOCAL UI): Radiographic Negative over CLAHE
  const claheNegBase = applyClahe(cleanGray, width, height, 8, 8, 2.2);
  const ch3Gray = new Uint8Array(claheNegBase.length);
  for (let i = 0; i < claheNegBase.length; i++) {
    const inv = 255 - claheNegBase[i];
    ch3Gray[i] = clampByte((inv - 128) * 1.18 + 128);
  }
  const ch3Out = grayscaleToDataUrl(ch3Gray, width, height, LATERAL_JPEG_QUALITY);

  // Channel 4 (SENT MEDIUM-RES): AP Panoramic Parenchymal Window (896px, JPEG 0.75)
  const ch4Gray = new Uint8Array(cleanGray.length);
  for (let i = 0; i < cleanGray.length; i++) {
    const val = ((cleanGray[i] - 128) * 0.78 + 128) * 1.22;
    ch4Gray[i] = clampByte(val);
  }
  const ch4Out = grayscaleToDataUrl(
    ch4Gray,
    width,
    height,
    AP_PARENCHYMA_JPEG_QUALITY,
    AP_PARENCHYMA_MAX_WIDTH_PX
  );

  const outputs = [
    { dataUrl: ch1DataUrl, width, height },
    ch2Out,
    ch3Out,
    ch4Out,
  ];

  const channels = CHANNEL_METAS.map((meta, idx) => ({
    ...meta,
    dataUrl: outputs[idx].dataUrl,
    base64Data: extractBase64FromDataUrl(outputs[idx].dataUrl),
    mimeType: 'image/jpeg',
    width: outputs[idx].width,
    height: outputs[idx].height,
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
    img.naturalHeight || img.height,
    LATERAL_MAX_WIDTH_PX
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

  const dataUrl = canvas.toDataURL('image/jpeg', LATERAL_JPEG_QUALITY);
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
  magnification: '2×' | '3×' | '4×';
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
  const hasGastricTube = checked.has('sonda_gastrica');

  const plan: LandmarkTileBlueprint[] = [];

  // 1. Only if VMI, VAFO or TET: 3x native zoom of Airway, TET & Carina (y: 12%..45%, x: 32%..68%) in Negative over CLAHE
  if (hasInvasiveVent) {
    plan.push({
      id: 'roi-tet-carina-negativo',
      title: 'Vía Aérea, TET y Carina (T1–T4)',
      magnification: '3×',
      modality: 'Negativo',
      projection: 'AP',
      triggerReason: checked.has('tet') ? `TET + ${support}` : `Soporte ${support}`,
      landmarksTargeted:
        'Doble línea paralela del TET, arcos costales posteriores 1–4 (T1–T4) y bifurcación bronquial (carina en T4).',
      cropBox: [120, 320, 450, 680],
    });
  }

  // 2. Only if PICC, CVU, CAU, Arrow, Broviac, ECMO or PRISMA: 3x native zoom of Central & Lumbar Vascular Axis (y: 18%..92%, x: 30%..70%) in CLAHE + high Unsharp Mask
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
      title: 'Eje Vascular Central y Lumbar (T3–L5)',
      magnification: '3×',
      modality: 'CLAHE',
      projection: 'AP',
      triggerReason: vascularLabels,
      landmarksTargeted:
        'Filamentos 1–2 Fr (PICC/CVU/CAU/CVC) sobre cuerpos vertebrales T3–L5, unión cavoatrial (T8–T10), 12ª costilla (T12) y diferenciación respecto a sonda gástrica.',
      cropBox: [180, 300, 920, 700],
    });
  }

  // 3. Only if Sonda gástrica AND no active vascular crop already covering T10–L3: 2x crop of Gastroesophageal Junction & Gastric Bubble (y: 42%..84%, x: 35%..88%) in CLAHE
  if (hasGastricTube && !hasVascularAccess) {
    plan.push({
      id: 'roi-sonda-gastrica-clahe',
      title: 'Unión Gastroesofágica y Cámara Gástrica',
      magnification: '2×',
      modality: 'CLAHE',
      projection: 'AP',
      triggerReason: 'Sonda gástrica (SOG/SNG)',
      landmarksTargeted:
        'Descenso esofágico medial, cruce subdiafragmático, curvatura hacia cámara gástrica (X > 500), punta y muesca/orificio lateral proximal.',
      cropBox: [420, 350, 840, 880],
    });
  }

  return plan.slice(0, 2);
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

  // High-definition 800px max side (JPEG 0.88) preserving 3x native magnification on device crops
  const longestSide = Math.max(sw, sh);
  const maxZoomFactor = blueprint.magnification === '3×' ? 3.0 : 2.2;
  const scale = Math.min(maxZoomFactor, DIRECTED_ZOOM_MAX_PX / longestSide);
  const outW = Math.min(DIRECTED_ZOOM_MAX_PX, Math.max(280, Math.round(sw * scale)));
  const outH = Math.min(DIRECTED_ZOOM_MAX_PX, Math.max(280, Math.round(sh * scale)));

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
    // Radiographic Negative over CLAHE + Unsharp to delineate TET parallel lines & carina (T4)
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.6);
    const sharp = applyUnsharpMask(clahe, outW, outH, 0.9);
    enhanced = new Uint8Array(sharp.length);
    for (let i = 0; i < sharp.length; i++) {
      enhanced[i] = clampByte((255 - sharp[i] - 128) * 1.2 + 128);
    }
  } else if (blueprint.modality === 'Parénquima') {
    const claheSoft = applyClahe(cleanGray, outW, outH, 6, 6, 1.7);
    enhanced = new Uint8Array(claheSoft.length);
    for (let i = 0; i < claheSoft.length; i++) {
      enhanced[i] = clampByte(((claheSoft[i] - 128) * 0.92 + 128) * 1.08);
    }
  } else {
    // High-boost CLAHE + Unsharp Mask optimized for thin 1–2 Fr filaments over T3–L5
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.9);
    enhanced = applyUnsharpMask(clahe, outW, outH, 1.05);
  }

  const encoded = grayscaleToDataUrl(enhanced, outW, outH, DIRECTED_ZOOM_JPEG_QUALITY);
  return {
    id: blueprint.id,
    title: blueprint.title,
    magnification: blueprint.magnification,
    modality: blueprint.modality,
    projection: blueprint.projection,
    triggerReason: blueprint.triggerReason,
    landmarksTargeted: blueprint.landmarksTargeted,
    cropBox: blueprint.cropBox,
    dataUrl: encoded.dataUrl,
    base64Data: extractBase64FromDataUrl(encoded.dataUrl),
    width: encoded.width,
    height: encoded.height,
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

function renderPhasedCropAsset(
  img: HTMLImageElement,
  params: {
    id: string;
    label: string;
    modality: 'CLAHE' | 'Negativo' | 'Parénquima';
    cropBox: [number, number, number, number];
    maxPx: number;
    jpegQuality: number;
    maxZoomFactor: number;
    highBoostClahe?: boolean;
  }
): PhasedImageAsset {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const [yMinN, xMinN, yMaxN, xMaxN] = params.cropBox;

  const sx = Math.max(0, Math.round((xMinN / 1000) * natW));
  const sy = Math.max(0, Math.round((yMinN / 1000) * natH));
  const sw = Math.max(32, Math.min(natW - sx, Math.round(((xMaxN - xMinN) / 1000) * natW)));
  const sh = Math.max(32, Math.min(natH - sy, Math.round(((yMaxN - yMinN) / 1000) * natH)));

  const longestSide = Math.max(sw, sh);
  const scale = Math.min(params.maxZoomFactor, params.maxPx / longestSide);
  const outW = Math.min(params.maxPx, Math.max(240, Math.round(sw * scale)));
  const outH = Math.min(params.maxPx, Math.max(240, Math.round(sh * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('No se pudo generar el recorte dirigido en Canvas 2D.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const rgba = ctx.getImageData(0, 0, outW, outH).data;
  const cleanGray = extractDeMoiredLuminance(rgba, outW, outH);

  let enhanced: Uint8Array;
  if (params.modality === 'Negativo') {
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.6);
    const sharp = applyUnsharpMask(clahe, outW, outH, 0.9);
    enhanced = new Uint8Array(sharp.length);
    for (let i = 0; i < sharp.length; i++) {
      enhanced[i] = clampByte((255 - sharp[i] - 128) * 1.2 + 128);
    }
  } else if (params.modality === 'Parénquima') {
    const claheSoft = applyClahe(cleanGray, outW, outH, 6, 6, 1.6);
    enhanced = new Uint8Array(claheSoft.length);
    for (let i = 0; i < claheSoft.length; i++) {
      enhanced[i] = clampByte(((claheSoft[i] - 128) * 0.84 + 128) * 1.15);
    }
  } else if (params.highBoostClahe) {
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.9);
    enhanced = applyUnsharpMask(clahe, outW, outH, 1.05);
  } else {
    const clahe = applyClahe(cleanGray, outW, outH, 6, 6, 2.6);
    enhanced = applyUnsharpMask(clahe, outW, outH, 0.78);
  }

  const encoded = grayscaleToDataUrl(enhanced, outW, outH, params.jpegQuality);
  return {
    id: params.id,
    label: params.label,
    projection: 'AP',
    modality: params.modality,
    base64Data: extractBase64FromDataUrl(encoded.dataUrl),
    mimeType: 'image/jpeg',
    width: encoded.width,
    height: encoded.height,
    cropBox: params.cropBox,
  };
}

/**
 * Generates lightweight phase-specific image bundles for the 4-phase radiological pipeline:
 * - Phase 1 (Calibration & Airway): AP CLAHE 1024px @ 0.82 + optional 3x Negative TET/Carina 768px @ 0.86
 * - Phase 2 (Vascular Devices & Tubes): optional 3x CLAHE+Unsharp Vascular Axis 800px @ 0.88 + optional 2x CLAHE Gastric 700px @ 0.84
 * - Phase 3 (Tissue Analysis): AP Parenchyma 1024px @ 0.78 + 2x Basal Parenchyma 768px @ 0.80 + optional Lateral 1024px @ 0.80 + basal luminance audit
 */
export async function preparePhasedAnalysisAssets(
  apDataUrl: string,
  context: ClinicalContext,
  lateralDataUrl?: string
): Promise<PhasedAnalysisAssets> {
  const [apImg, lateralPrepared] = await Promise.all([
    loadHtmlImage(apDataUrl),
    lateralDataUrl ? prepareStandardHighQualityProjection(lateralDataUrl) : Promise.resolve(null),
  ]);

  // Base AP 1024px canvas for Phase 1 CLAHE overview, Phase 3 Parenchyma overview & basal luminance audit
  const overviewSize = computeTargetSize(
    apImg.naturalWidth || apImg.width,
    apImg.naturalHeight || apImg.height,
    1024
  );
  const overviewCanvas = document.createElement('canvas');
  overviewCanvas.width = overviewSize.width;
  overviewCanvas.height = overviewSize.height;
  const overviewCtx = overviewCanvas.getContext('2d', { willReadFrequently: true });
  if (!overviewCtx) {
    throw new Error('Tu navegador no permite crear un contexto Canvas 2D para el procesamiento por fases.');
  }
  overviewCtx.imageSmoothingEnabled = true;
  overviewCtx.imageSmoothingQuality = 'high';
  overviewCtx.fillStyle = '#000000';
  overviewCtx.fillRect(0, 0, overviewSize.width, overviewSize.height);
  overviewCtx.drawImage(apImg, 0, 0, overviewSize.width, overviewSize.height);

  const overviewPixels = overviewCtx.getImageData(0, 0, overviewSize.width, overviewSize.height).data;
  const cleanGray = extractDeMoiredLuminance(overviewPixels, overviewSize.width, overviewSize.height);
  const metricasBasales = computeBasalDensityAudit(cleanGray, overviewSize.width, overviewSize.height);

  // Phase 1: AP CLAHE Overview (1024px, JPEG 0.82)
  const claheOverview = applyClahe(cleanGray, overviewSize.width, overviewSize.height, 8, 8, 2.8);
  const claheOverviewSharp = applyUnsharpMask(claheOverview, overviewSize.width, overviewSize.height, 0.85);
  const apClaheEncoded = grayscaleToDataUrl(
    claheOverviewSharp,
    overviewSize.width,
    overviewSize.height,
    0.82
  );
  const apClaheOverview: PhasedImageAsset = {
    id: 'p1-ap-clahe-overview',
    label: 'Panorámica AP · De-Moiré + CLAHE (Calibración T1–L5)',
    projection: 'AP',
    modality: 'CLAHE',
    base64Data: extractBase64FromDataUrl(apClaheEncoded.dataUrl),
    mimeType: 'image/jpeg',
    width: apClaheEncoded.width,
    height: apClaheEncoded.height,
  };

  // Phase 3: AP Parenchyma Overview (1024px, JPEG 0.78)
  const parenchymaGray = new Uint8Array(cleanGray.length);
  for (let i = 0; i < cleanGray.length; i++) {
    const val = ((cleanGray[i] - 128) * 0.78 + 128) * 1.22;
    parenchymaGray[i] = clampByte(val);
  }
  const apParenchymaEncoded = grayscaleToDataUrl(
    parenchymaGray,
    overviewSize.width,
    overviewSize.height,
    0.78
  );
  const apParenchymaOverview: PhasedImageAsset = {
    id: 'p3-ap-parenchyma-overview',
    label: 'Panorámica AP · Ventana Parenquimatosa',
    projection: 'AP',
    modality: 'Parénquima',
    base64Data: extractBase64FromDataUrl(apParenchymaEncoded.dataUrl),
    mimeType: 'image/jpeg',
    width: apParenchymaEncoded.width,
    height: apParenchymaEncoded.height,
  };

  // Determine consigned devices per phase
  const checked = new Set(context.dispositivosPresentes ?? []);
  const support = context.soporteRespiratorio || 'Sin apoyo';
  const hasAirwayTarget =
    checked.has('tet') || support === 'VMI' || support === 'VAFO';
  const hasVascularOrOtherTarget =
    checked.has('picc') ||
    checked.has('cvu') ||
    checked.has('cau') ||
    checked.has('cvc_arrow') ||
    checked.has('cvc_broviac') ||
    checked.has('ecmo') ||
    checked.has('prisma') ||
    checked.has('drenaje_pleural') ||
    checked.has('otros');
  const hasGastricTarget = checked.has('sonda_gastrica');

  // Phase 1 optional crop: 3x Airway / TET / Carina (y: 12%..45%, x: 32%..68%, 768px, JPEG 0.86, Negativo sobre CLAHE)
  const airwayZoomNeg = hasAirwayTarget
    ? renderPhasedCropAsset(apImg, {
        id: 'p1-airway-zoom-neg',
        label: 'Recorte 3× · Vía Aérea, TET y Carina (Negativo sobre CLAHE)',
        modality: 'Negativo',
        cropBox: [120, 320, 450, 680],
        maxPx: 768,
        jpegQuality: 0.86,
        maxZoomFactor: 3.0,
      })
    : undefined;

  // Phase 2 optional crop A: 3x Vascular Central & Lumbar Axis (y: 18%..92%, x: 30%..70%, 800px, JPEG 0.88, CLAHE + high Unsharp)
  const vascularZoomClahe = hasVascularOrOtherTarget
    ? renderPhasedCropAsset(apImg, {
        id: 'p2-vascular-zoom-clahe',
        label: 'Recorte 3× · Eje Vascular Central y Lumbar T3–L5 (CLAHE + Alto Realce)',
        modality: 'CLAHE',
        cropBox: [180, 300, 920, 700],
        maxPx: 800,
        jpegQuality: 0.88,
        maxZoomFactor: 3.0,
        highBoostClahe: true,
      })
    : undefined;

  // Phase 2 optional crop B: 2x Gastroesophageal Junction & Gastric Bubble (y: 42%..84%, x: 35%..88%, 700px, JPEG 0.84, CLAHE)
  const gastricZoomClahe = hasGastricTarget
    ? renderPhasedCropAsset(apImg, {
        id: 'p2-gastric-zoom-clahe',
        label: 'Recorte 2× · Unión Gastroesofágica y Cámara Gástrica (CLAHE)',
        modality: 'CLAHE',
        cropBox: [420, 350, 840, 880],
        maxPx: 700,
        jpegQuality: 0.84,
        maxZoomFactor: 2.2,
      })
    : undefined;

  // Phase 3 always crop: 2x Pulmonary Bases & Hemidiaphragms (y: 24%..62%, x: 12%..88%, 768px, JPEG 0.80, Parénquima)
  const basalZoomParenchyma = renderPhasedCropAsset(apImg, {
    id: 'p3-basal-zoom-parenchyma',
    label: 'Recorte 2× · Bases Pulmonares y Hemidiafragmas (Parénquima)',
    modality: 'Parénquima',
    cropBox: [240, 120, 620, 880],
    maxPx: 768,
    jpegQuality: 0.80,
    maxZoomFactor: 2.2,
  });

  // Phase 3 optional Lateral projection (1024px, JPEG 0.80)
  const lateralOverview: PhasedImageAsset | undefined = lateralPrepared
    ? {
        id: 'p3-lateral-overview',
        label: 'Proyección Lateral / Rayo Horizontal (1024px)',
        projection: 'Lateral',
        modality: 'Lateral',
        base64Data: lateralPrepared.base64Data,
        mimeType: lateralPrepared.mimeType,
        width: lateralPrepared.width,
        height: lateralPrepared.height,
      }
    : undefined;

  return {
    phase1: {
      apClaheOverview,
      ...(airwayZoomNeg ? { airwayZoomNeg } : {}),
    },
    phase2: {
      ...(vascularZoomClahe ? { vascularZoomClahe } : {}),
      ...(gastricZoomClahe ? { gastricZoomClahe } : {}),
      hasConsignedPhase2Devices: Boolean(vascularZoomClahe || gastricZoomClahe),
    },
    phase3: {
      apParenchymaOverview,
      basalZoomParenchyma,
      ...(lateralOverview ? { lateralOverview } : {}),
      metricasBasales,
    },
    hasLateral: Boolean(lateralOverview),
  };
}

// ============================================================================
// 8-MICRO-PHASE OPTICAL ENGINE (API-ONLY RULER, TOP-HAT, HIGH-EXPOSURE, CLAHE 12×12)
// ============================================================================

const MICRO_PHASE_JPEG_QUALITY = 0.85;

/**
 * Separable 2D morphological White Top-Hat (I - opening(I)) isolating fine
 * radiopaque tubular structures (1–2 Fr PICC/CPC filaments) over bright clavicles/bone.
 */
function applyTubularWhiteTopHat(
  gray: Uint8Array,
  width: number,
  height: number,
  radius = 3,
  boost = 1.1
): Uint8Array {
  const len = width * height;
  const erodeX = new Uint8Array(len);
  const erodeXY = new Uint8Array(len);
  const dilateX = new Uint8Array(len);
  const opened = new Uint8Array(len);

  // Horizontal erosion
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let minV = 255;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let k = x0; k <= x1; k++) {
        const v = gray[row + k];
        if (v < minV) minV = v;
      }
      erodeX[row + x] = minV;
    }
  }

  // Vertical erosion
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let minV = 255;
      for (let k = y0; k <= y1; k++) {
        const v = erodeX[k * width + x];
        if (v < minV) minV = v;
      }
      erodeXY[row + x] = minV;
    }
  }

  // Horizontal dilation
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let maxV = 0;
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      for (let k = x0; k <= x1; k++) {
        const v = erodeXY[row + k];
        if (v > maxV) maxV = v;
      }
      dilateX[row + x] = maxV;
    }
  }

  // Vertical dilation (completes morphological opening)
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const row = y * width;
    for (let x = 0; x < width; x++) {
      let maxV = 0;
      for (let k = y0; k <= y1; k++) {
        const v = dilateX[k * width + x];
        if (v > maxV) maxV = v;
      }
      opened[row + x] = maxV;
    }
  }

  const out = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    const topHat = Math.max(0, gray[i] - opened[i]);
    out[i] = clampByte(gray[i] + topHat * boost);
  }
  return out;
}

/**
 * Draws the internal radiological ruler ONLY on canvases transmitted to the API:
 * - AP views: "DER (Paciente)" in X < 50%, "IZQ (Paciente)" in X > 50%, subtle midline,
 *   and horizontal global Y10..Y90 coordinate ticks mapped accurately to the cropBox.
 * - Lateral view: "LATERAL" tag + global Y10..Y90 ticks.
 */
function drawApiAnatomicalRulerOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cropBox: [number, number, number, number],
  projection: 'AP' | 'Lateral'
): void {
  const [yMinN, xMinN, yMaxN, xMaxN] = cropBox;
  const spanY = Math.max(1, yMaxN - yMinN);
  const spanX = Math.max(1, xMaxN - xMinN);

  ctx.save();
  const fontSize = Math.max(11, Math.round(Math.min(width, height) * 0.017));
  ctx.font = `700 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textBaseline = 'middle';

  const drawBadge = (text: string, x: number, y: number, align: 'left' | 'right' | 'center') => {
    const padX = 6;
    const textW = ctx.measureText(text).width;
    const boxW = textW + padX * 2;
    const boxH = fontSize + 6;
    const bx = align === 'left' ? x : align === 'right' ? x - boxW : x - boxW / 2;
    const by = y - boxH / 2;

    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeStyle = 'rgba(72, 240, 178, 0.85)';
    ctx.lineWidth = 1;
    ctx.strokeRect(bx, by, boxW, boxH);

    ctx.fillStyle = '#E6FFF6';
    ctx.textAlign = 'left';
    ctx.fillText(text, bx + padX, y + 0.5);
  };

  if (projection === 'AP') {
    // Top laterality banners strictly anchored to patient's anatomical sides
    const topY = Math.max(14, Math.round(fontSize * 0.95));
    if (xMinN < 500) {
      drawBadge('DER (Paciente)', 8, topY, 'left');
    }
    if (xMaxN > 500) {
      drawBadge('IZQ (Paciente)', width - 8, topY, 'right');
    }

    // Subtle vertical X=500 midline reference when visible inside the crop
    if (xMinN < 500 && xMaxN > 500) {
      const midX = ((500 - xMinN) / spanX) * width;
      ctx.beginPath();
      ctx.setLineDash([4, 6]);
      ctx.strokeStyle = 'rgba(72, 240, 178, 0.36)';
      ctx.lineWidth = 1;
      ctx.moveTo(midX, topY + fontSize);
      ctx.lineTo(midX, height - 6);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else {
    const topY = Math.max(14, Math.round(fontSize * 0.95));
    drawBadge('LATERAL', 8, topY, 'left');
  }

  // Horizontal global Y10..Y90 ticks on left & right margins (never obstructing central anatomy)
  const tickFontSize = Math.max(10, Math.round(fontSize * 0.86));
  ctx.font = `700 ${tickFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  for (let yPct = 10; yPct <= 90; yPct += 10) {
    const yGlobal = yPct * 10;
    if (yGlobal < yMinN + 15 || yGlobal > yMaxN - 15) continue;

    const py = Math.round(((yGlobal - yMinN) / spanY) * height);
    const label = `Y${yPct}`;

    // Short edge tick marks + faint guide dashes near borders
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.82)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, py);
    ctx.lineTo(10, py);
    ctx.moveTo(width - 10, py);
    ctx.lineTo(width, py);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(250, 204, 21, 0.22)';
    ctx.setLineDash([2, 8]);
    ctx.beginPath();
    ctx.moveTo(42, py);
    ctx.lineTo(width - 42, py);
    ctx.stroke();
    ctx.setLineDash([]);

    // Compact dark pill behind left/right Y labels for readability on both bright & negative views
    const lw = ctx.measureText(label).width + 6;
    const lh = tickFontSize + 4;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(11, py - lh / 2, lw, lh);
    ctx.fillRect(width - 11 - lw, py - lh / 2, lw, lh);

    ctx.fillStyle = '#FDE047';
    ctx.textAlign = 'left';
    ctx.fillText(label, 14, py + 0.5);
    ctx.textAlign = 'right';
    ctx.fillText(label, width - 14, py + 0.5);
  }

  ctx.restore();
}

function encodeApiGrayscaleCanvas(
  gray: Uint8Array,
  width: number,
  height: number,
  cropBox: [number, number, number, number],
  projection: 'AP' | 'Lateral',
  jpegQuality = MICRO_PHASE_JPEG_QUALITY
): MicroPhaseImageAsset {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no permite crear un contexto Canvas 2D para micro-fases.');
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

  // Overlay anatomical orientation & Y10..Y90 coordinate ruler ONLY on API-bound canvases
  drawApiAnatomicalRulerOverlay(ctx, width, height, cropBox, projection);

  const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
  const base64Data = extractBase64FromDataUrl(dataUrl);
  if (!base64Data || base64Data.length <= 100) {
    throw new Error(
      'No se pudo codificar la imagen radiográfica en formato JPEG válido (>100 caracteres base64).'
    );
  }

  return {
    base64Data,
    mimeType: 'image/jpeg',
    width,
    height,
    cropBox,
  };
}

function extractCropLuminance(
  img: HTMLImageElement,
  cropBox: [number, number, number, number],
  targetMaxSidePx: number
): { cleanGray: Uint8Array; width: number; height: number } {
  const natW = img.naturalWidth || img.width;
  const natH = img.naturalHeight || img.height;
  const [yMinN, xMinN, yMaxN, xMaxN] = cropBox;

  const sx = Math.max(0, Math.round((xMinN / 1000) * natW));
  const sy = Math.max(0, Math.round((yMinN / 1000) * natH));
  const sw = Math.max(32, Math.min(natW - sx, Math.round(((xMaxN - xMinN) / 1000) * natW)));
  const sh = Math.max(32, Math.min(natH - sy, Math.round(((yMaxN - yMinN) / 1000) * natH)));

  const longest = Math.max(sw, sh);
  const scale = Math.min(3.0, targetMaxSidePx / longest);
  const outW = Math.min(targetMaxSidePx, Math.max(256, Math.round(sw * scale)));
  const outH = Math.min(targetMaxSidePx, Math.max(256, Math.round(sh * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('No se pudo generar el recorte de micro-fase en Canvas 2D.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

  const rgba = ctx.getImageData(0, 0, outW, outH).data;
  const cleanGray = extractDeMoiredLuminance(rgba, outW, outH);
  return { cleanGray, width: outW, height: outH };
}

/**
 * Builds 1 lightweight optically-specialized image (768px–896px, JPEG 0.85) with
 * anti-moiré luminance and internal API-only anatomical ruler for each active micro-phase.
 * Every returned MicroPhaseImageAsset has a validated pure base64Data string (>100 chars).
 */
export async function prepareMicroPhaseAssets(
  apDataUrl: string,
  context: ClinicalContext,
  lateralDataUrl?: string
): Promise<MicroPhaseAssets> {
  const apImg = await loadHtmlImage(apDataUrl);
  const lateralImg = lateralDataUrl ? await loadHtmlImage(lateralDataUrl) : null;

  const fullBox: [number, number, number, number] = [0, 0, 1000, 1000];

  // Shared 896px AP de-moired base for Phase 1, Phase 6 & numerical basal density audit
  const { cleanGray: apBaseGray, width: apW, height: apH } = extractCropLuminance(
    apImg,
    fullBox,
    896
  );

  // Compute numerical basal density audit on clean luminance BEFORE any ruler overlay
  const metricasBasales = computeBasalDensityAudit(apBaseGray, apW, apH);

  // PHASE 1 (Always): AP CLAHE Overview (896px, JPEG 0.85) for vertebral calibration
  const p1Clahe = applyClahe(apBaseGray, apW, apH, 8, 8, 2.6);
  const p1Sharp = applyUnsharpMask(p1Clahe, apW, apH, 0.72);
  const overviewCalib = encodeApiGrayscaleCanvas(p1Sharp, apW, apH, fullBox, 'AP');

  // PHASE 6 (Always): AP Parenchymal Window (brightness +18%, contrast -22%, gamma 0.92, 896px)
  const p6Gray = new Uint8Array(apBaseGray.length);
  for (let i = 0; i < apBaseGray.length; i++) {
    const gammaVal = Math.pow(apBaseGray[i] / 255, 0.92) * 255;
    const adjusted = ((gammaVal - 128) * 0.78 + 128) * 1.18;
    p6Gray[i] = clampByte(adjusted);
  }
  const parenchymaOverview = encodeApiGrayscaleCanvas(p6Gray, apW, apH, fullBox, 'AP');

  // Determine conditional device triggers
  const checked = new Set(context.dispositivosPresentes ?? []);
  const support = context.soporteRespiratorio || 'Sin apoyo';

  const needPhase2Airway = checked.has('tet') || support === 'VMI' || support === 'VAFO';
  const needPhase3ClavicleVcs =
    checked.has('picc') ||
    checked.has('cvc_arrow') ||
    checked.has('cvc_broviac') ||
    checked.has('ecmo');
  const needPhase4LumbarUmbilical =
    checked.has('cvu') || checked.has('cau') || checked.has('picc') || checked.has('prisma');
  const needPhase5TubesDrain =
    checked.has('sonda_gastrica') || checked.has('drenaje_pleural') || checked.has('otros');

  // PHASE 2 (Conditional: VMI, VAFO, TET): y 0%..52%, x 12%..88%
  // High exposure (brightness +14%, contrast +48%, gamma 0.82) + partial negative inversion
  let airwayCrop: MicroPhaseImageAsset | undefined;
  if (needPhase2Airway) {
    const box: [number, number, number, number] = [0, 120, 520, 880];
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, 768);
    const highExp = new Uint8Array(cleanGray.length);
    for (let i = 0; i < cleanGray.length; i++) {
      const gammaVal = Math.pow(cleanGray[i] / 255, 0.82) * 255;
      highExp[i] = clampByte(((gammaVal - 128) * 1.48 + 128) * 1.14);
    }
    const sharp = applyUnsharpMask(highExp, width, height, 0.85);
    const partialNeg = new Uint8Array(sharp.length);
    for (let i = 0; i < sharp.length; i++) {
      const inv = 255 - sharp[i];
      partialNeg[i] = clampByte(inv * 0.8 + (240 - sharp[i] * 0.72) * 0.2);
    }
    airwayCrop = encodeApiGrayscaleCanvas(partialNeg, width, height, box, 'AP');
  }

  // PHASE 3 (Conditional: PICC, Arrow, Broviac, ECMO): y 4%..58%, x 6%..94%
  // Bone underexposure (brightness -14%, gamma 1.45) + CLAHE 12×12 + tubular White Top-Hat
  let clavicleVcsCrop: MicroPhaseImageAsset | undefined;
  if (needPhase3ClavicleVcs) {
    const box: [number, number, number, number] = [40, 60, 580, 940];
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, 832);
    const underExp = new Uint8Array(cleanGray.length);
    for (let i = 0; i < cleanGray.length; i++) {
      const gammaVal = Math.pow(cleanGray[i] / 255, 1.45) * 255;
      underExp[i] = clampByte(gammaVal * 0.86);
    }
    const clahe12 = applyClahe(underExp, width, height, 12, 12, 2.8);
    const topHatTubular = applyTubularWhiteTopHat(clahe12, width, height, 3, 1.15);
    clavicleVcsCrop = encodeApiGrayscaleCanvas(topHatTubular, width, height, box, 'AP');
  }

  // PHASE 4 (Conditional: CVU, CAU, PICC, PRISMA): y 35%..94%, x 18%..82%
  // Bone underexposure (gamma 1.45) + CLAHE 12×12
  let lumbarUmbilicalCrop: MicroPhaseImageAsset | undefined;
  if (needPhase4LumbarUmbilical) {
    const box: [number, number, number, number] = [350, 180, 940, 820];
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, 832);
    const underExp = new Uint8Array(cleanGray.length);
    for (let i = 0; i < cleanGray.length; i++) {
      const gammaVal = Math.pow(cleanGray[i] / 255, 1.45) * 255;
      underExp[i] = clampByte(gammaVal * 0.92);
    }
    const clahe12 = applyClahe(underExp, width, height, 12, 12, 2.8);
    const sharpened = applyUnsharpMask(clahe12, width, height, 0.8);
    lumbarUmbilicalCrop = encodeApiGrayscaleCanvas(sharpened, width, height, box, 'AP');
  }

  // PHASE 5 (Conditional: Sonda gástrica, Drenaje pleural, Otros):
  // Continuous vertical crop from neck/thoracic inlet to abdomen (y 6%..90%, x 15%..88%, 896px) in CLAHE when SOG/SNG is marked
  let tubesDrainCrop: MicroPhaseImageAsset | undefined;
  if (needPhase5TubesDrain) {
    const hasGastricTube = checked.has('sonda_gastrica');
    const box: [number, number, number, number] = hasGastricTube
      ? [60, 150, 900, 880]
      : [250, 100, 850, 900];
    const targetMaxPx = hasGastricTube ? 896 : 800;
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, targetMaxPx);
    const clahe = applyClahe(cleanGray, width, height, 8, 8, 2.6);
    const sharpened = applyUnsharpMask(clahe, width, height, 0.7);
    tubesDrainCrop = encodeApiGrayscaleCanvas(sharpened, width, height, box, 'AP');
  }

  // PHASE 7 (Conditional: Lateral / Rayo Horizontal attached): 896px soft CLAHE
  let lateralCrop: MicroPhaseImageAsset | undefined;
  if (lateralImg) {
    const { cleanGray, width, height } = extractCropLuminance(lateralImg, fullBox, 896);
    const claheSoft = applyClahe(cleanGray, width, height, 8, 8, 1.8);
    lateralCrop = encodeApiGrayscaleCanvas(claheSoft, width, height, fullBox, 'Lateral');
  }

  return {
    overviewCalib,
    ...(airwayCrop ? { airwayCrop } : {}),
    ...(clavicleVcsCrop ? { clavicleVcsCrop } : {}),
    ...(lumbarUmbilicalCrop ? { lumbarUmbilicalCrop } : {}),
    ...(tubesDrainCrop ? { tubesDrainCrop } : {}),
    parenchymaOverview,
    ...(lateralCrop ? { lateralCrop } : {}),
    metricasBasales,
    hasLateral: Boolean(lateralCrop),
  };
}

const TWO_PHASE_DEVICE_JPEG_QUALITY = 0.85;
const TWO_PHASE_PARENCHYMA_JPEG_QUALITY = 0.78;

/**
 * Builds consolidated 2-phase high-definition assets for active Gemini 3.5 free-tier models:
 * - Phase 1 (Devices & Calibration): only the specialized crops (800–896px, JPEG 0.85) matching
 *   checked invasive devices, with anti-moiré luminance and API-only DER/IZQ + Y10..Y90 ruler.
 * - Phase 2 (Parenchyma & Final Dictamen): AP parenchymal window (896px, JPEG 0.78), optional
 *   Lateral projection (896px, JPEG 0.78), and Canvas JS basal radiodensity metrics.
 */
export async function prepareTwoPhaseAssets(
  apDataUrl: string,
  context: ClinicalContext,
  lateralDataUrl?: string
): Promise<TwoPhaseAnalysisAssets> {
  const apImg = await loadHtmlImage(apDataUrl);
  const lateralImg = lateralDataUrl ? await loadHtmlImage(lateralDataUrl) : null;

  const fullBox: [number, number, number, number] = [0, 0, 1000, 1000];
  const checked = new Set(context.dispositivosPresentes ?? []);
  const support = context.soporteRespiratorio || 'Sin apoyo';

  const needAirway = checked.has('tet') || support === 'VMI' || support === 'VAFO';
  const needClavicleVcs =
    checked.has('picc') ||
    checked.has('cvc_arrow') ||
    checked.has('cvc_broviac') ||
    checked.has('ecmo');
  const needThoracoAbdominal =
    checked.has('sonda_gastrica') ||
    checked.has('drenaje_pleural') ||
    checked.has('cvu') ||
    checked.has('cau') ||
    checked.has('prisma') ||
    checked.has('otros');

  // 1) Airway & TET crop: y 0%..52%, x 12%..88% (800px, JPEG 0.85)
  // High exposure (brightness +14%, contrast +48%, gamma 0.82) + partial negative inversion
  let airwayCrop: TwoPhaseImageAsset | undefined;
  if (needAirway) {
    const box: [number, number, number, number] = [0, 120, 520, 880];
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, 800);
    const highExp = new Uint8Array(cleanGray.length);
    for (let i = 0; i < cleanGray.length; i++) {
      const gammaVal = Math.pow(cleanGray[i] / 255, 0.82) * 255;
      highExp[i] = clampByte(((gammaVal - 128) * 1.48 + 128) * 1.14);
    }
    const sharp = applyUnsharpMask(highExp, width, height, 0.85);
    const partialNeg = new Uint8Array(sharp.length);
    for (let i = 0; i < sharp.length; i++) {
      const inv = 255 - sharp[i];
      partialNeg[i] = clampByte(inv * 0.8 + (240 - sharp[i] * 0.72) * 0.2);
    }
    const encoded = encodeApiGrayscaleCanvas(
      partialNeg,
      width,
      height,
      box,
      'AP',
      TWO_PHASE_DEVICE_JPEG_QUALITY
    );
    airwayCrop = {
      id: 'airwayCrop',
      label: 'Recorte Vía Aérea y TET (y 0–52%, x 12–88%)',
      projection: 'AP',
      base64Data: encoded.base64Data,
      mimeType: 'image/jpeg',
      width: encoded.width,
      height: encoded.height,
      cropBox: box,
    };
  }

  // 2) Clavicles & VCS crop: y 4%..58%, x 6%..94% (864px, JPEG 0.85)
  // Bone underexposure (brightness -14%, gamma 1.45) + CLAHE 12×12 + tubular White Top-Hat
  let clavicleVcsCrop: TwoPhaseImageAsset | undefined;
  if (needClavicleVcs) {
    const box: [number, number, number, number] = [40, 60, 580, 940];
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, 864);
    const underExp = new Uint8Array(cleanGray.length);
    for (let i = 0; i < cleanGray.length; i++) {
      const gammaVal = Math.pow(cleanGray[i] / 255, 1.45) * 255;
      underExp[i] = clampByte(gammaVal * 0.86);
    }
    const clahe12 = applyClahe(underExp, width, height, 12, 12, 2.8);
    const topHatTubular = applyTubularWhiteTopHat(clahe12, width, height, 3, 1.15);
    const encoded = encodeApiGrayscaleCanvas(
      topHatTubular,
      width,
      height,
      box,
      'AP',
      TWO_PHASE_DEVICE_JPEG_QUALITY
    );
    clavicleVcsCrop = {
      id: 'clavicleVcsCrop',
      label: 'Recorte Clavículas y VCS (y 4–58%, x 6–94%)',
      projection: 'AP',
      base64Data: encoded.base64Data,
      mimeType: 'image/jpeg',
      width: encoded.width,
      height: encoded.height,
      cropBox: box,
    };
  }

  // 3) Continuous Thoraco-Abdominal / SOG & Lower Axis crop: y 6%..92%, x 15%..88% (896px, JPEG 0.85)
  // Gamma 1.45 + CLAHE 12×12 to show uninterrupted SOG trajectory from esophagus to stomach + umbilical/lower axis
  let thoracoAbdominalCrop: TwoPhaseImageAsset | undefined;
  if (needThoracoAbdominal) {
    const box: [number, number, number, number] = [60, 150, 920, 880];
    const { cleanGray, width, height } = extractCropLuminance(apImg, box, 896);
    const gamma145 = new Uint8Array(cleanGray.length);
    for (let i = 0; i < cleanGray.length; i++) {
      const gammaVal = Math.pow(cleanGray[i] / 255, 1.45) * 255;
      gamma145[i] = clampByte(gammaVal);
    }
    const clahe12 = applyClahe(gamma145, width, height, 12, 12, 2.8);
    const sharpened = applyUnsharpMask(clahe12, width, height, 0.72);
    const encoded = encodeApiGrayscaleCanvas(
      sharpened,
      width,
      height,
      box,
      'AP',
      TWO_PHASE_DEVICE_JPEG_QUALITY
    );
    thoracoAbdominalCrop = {
      id: 'thoracoAbdominalCrop',
      label: 'Recorte Continuo SOG, Drenajes y Eje Umbilical/Lumbar (y 6–92%, x 15–88%)',
      projection: 'AP',
      base64Data: encoded.base64Data,
      mimeType: 'image/jpeg',
      width: encoded.width,
      height: encoded.height,
      cropBox: box,
    };
  }

  // PHASE 2: AP Parenchymal Window (brightness +18%, contrast -22%, gamma 0.92, 896px, JPEG 0.78)
  const { cleanGray: apBaseGray, width: apW, height: apH } = extractCropLuminance(
    apImg,
    fullBox,
    896
  );
  const metricasBasales = computeBasalDensityAudit(apBaseGray, apW, apH);

  const parenGray = new Uint8Array(apBaseGray.length);
  for (let i = 0; i < apBaseGray.length; i++) {
    const gammaVal = Math.pow(apBaseGray[i] / 255, 0.92) * 255;
    const adjusted = ((gammaVal - 128) * 0.78 + 128) * 1.18;
    parenGray[i] = clampByte(adjusted);
  }
  const encodedParen = encodeApiGrayscaleCanvas(
    parenGray,
    apW,
    apH,
    fullBox,
    'AP',
    TWO_PHASE_PARENCHYMA_JPEG_QUALITY
  );
  const parenchymaOverview: TwoPhaseImageAsset = {
    id: 'parenchymaOverview',
    label: 'Panorámica AP · Ventana Parenquimatosa',
    projection: 'AP',
    base64Data: encodedParen.base64Data,
    mimeType: 'image/jpeg',
    width: encodedParen.width,
    height: encodedParen.height,
    cropBox: fullBox,
  };

  // Optional Lateral Projection (896px, JPEG 0.78)
  let lateralOverview: TwoPhaseImageAsset | undefined;
  if (lateralImg) {
    const { cleanGray, width, height } = extractCropLuminance(lateralImg, fullBox, 896);
    const claheSoft = applyClahe(cleanGray, width, height, 8, 8, 1.8);
    const encodedLat = encodeApiGrayscaleCanvas(
      claheSoft,
      width,
      height,
      fullBox,
      'Lateral',
      TWO_PHASE_PARENCHYMA_JPEG_QUALITY
    );
    lateralOverview = {
      id: 'lateralOverview',
      label: 'Proyección Lateral / Rayo Horizontal',
      projection: 'Lateral',
      base64Data: encodedLat.base64Data,
      mimeType: 'image/jpeg',
      width: encodedLat.width,
      height: encodedLat.height,
      cropBox: fullBox,
    };
  }

  return {
    phase1: {
      ...(airwayCrop ? { airwayCrop } : {}),
      ...(clavicleVcsCrop ? { clavicleVcsCrop } : {}),
      ...(thoracoAbdominalCrop ? { thoracoAbdominalCrop } : {}),
      hasPhase1Devices: Boolean(airwayCrop || clavicleVcsCrop || thoracoAbdominalCrop),
    },
    phase2: {
      parenchymaOverview,
      ...(lateralOverview ? { lateralOverview } : {}),
      metricasBasales,
    },
    hasLateral: Boolean(lateralOverview),
  };
}

