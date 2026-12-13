import {
  GoogleGenAI,
  PartMediaResolutionLevel,
  ThinkingLevel,
  Type,
  type Part,
} from '@google/genai';

const FREE_MODEL_ID = 'gemini-4-hydrogen';
const FREE_MODEL_DISPLAY_NAME = 'Gemini 4 Hydrogen (Gratuito)';
const FALLBACK_MODEL_ID = 'gemini-2.5-flash';
const FALLBACK_MODEL_DISPLAY_NAME = 'Gemini 2.5 Flash (Respaldo gratuito)';
const LITE_FALLBACK_MODEL_ID = 'gemini-2.5-flash-lite';
const LITE_FALLBACK_MODEL_DISPLAY_NAME = 'Gemini 2.5 Flash Lite (Respaldo gratuito)';

// Brief retries tailored to Netlify Functions execution budget while keeping 429/503 resilience
const PRIMARY_RETRY_DELAYS_MS = [1500, 3000];
const FALLBACK_RETRY_DELAY_MS = 1500;

const JSON_HEADERS = {
  'Content-Type': 'application/json',
};

// ============================================================================
// FLAT STRING-ONLY RESPONSE SCHEMAS (100% immune to 400 schema state errors)
// ============================================================================

const PHASE1_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    calidad_tecnica: { type: Type.STRING },
    mapa_vertebral_y: { type: Type.STRING },
    evaluacion_tet: { type: Type.STRING },
    anotaciones_fase1_json: { type: Type.STRING },
  },
  required: [
    'calidad_tecnica',
    'mapa_vertebral_y',
    'evaluacion_tet',
    'anotaciones_fase1_json',
  ],
};

const PHASE2_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    dispositivos_vasculares_y_sondas: { type: Type.STRING },
    alertas_dispositivos: { type: Type.STRING },
    anotaciones_fase2_json: { type: Type.STRING },
  },
  required: [
    'dispositivos_vasculares_y_sondas',
    'alertas_dispositivos',
    'anotaciones_fase2_json',
  ],
};

const PHASE3_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    cardiomediastino_y_timo: { type: Type.STRING },
    parenquima_y_pleura: { type: Type.STRING },
    abdomen_y_oseo: { type: Type.STRING },
    alertas_tisulares: { type: Type.STRING },
    anotaciones_fase3_json: { type: Type.STRING },
  },
  required: [
    'cardiomediastino_y_timo',
    'parenquima_y_pleura',
    'abdomen_y_oseo',
    'alertas_tisulares',
    'anotaciones_fase3_json',
  ],
};

// Final Phase 4 flat STRING-only report schema (9 core fields + EHR synthesis <= 250 words)
const FINAL_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    nivel_urgencia_global: { type: Type.STRING },
    proyecciones_criticas: { type: Type.STRING },
    sintesis_ficha_clinica: { type: Type.STRING },
    alertas_criticas_seguridad: { type: Type.STRING },
    contexto_y_calidad_tecnica: { type: Type.STRING },
    evaluacion_dispositivos: { type: Type.STRING },
    hallazgos_toracicos: { type: Type.STRING },
    hallazgos_abdominales_y_oseos: { type: Type.STRING },
    impresion_diagnostica_y_correlacion: { type: Type.STRING },
    anotaciones_criticas_json: { type: Type.STRING },
  },
  required: [
    'nivel_urgencia_global',
    'proyecciones_criticas',
    'sintesis_ficha_clinica',
    'alertas_criticas_seguridad',
    'contexto_y_calidad_tecnica',
    'evaluacion_dispositivos',
    'hallazgos_toracicos',
    'hallazgos_abdominales_y_oseos',
    'impresion_diagnostica_y_correlacion',
    'anotaciones_criticas_json',
  ],
};

// ============================================================================
// SPECIALIZED SYSTEM INSTRUCTIONS PER PHASE
// ============================================================================

const PHASE1_SYSTEM_INSTRUCTION = `Eres un Médico Radiólogo Pediátrico y Neonatal Senior experto en Unidad de Paciente Crítico (UPC) Neonatal.
Tu tarea exclusiva en esta etapa es: (1) evaluar calidad técnica, (2) calibrar el eje vertebral T1–L5 con coordenadas verticales Y (0..1000), y (3) evaluar con máxima precisión la vía aérea y el Tubo Endotraqueal (TET) si fue consignado.

REGLAS ESTRICTAS:
1. LATERALIDAD ANATÓMICA AP: Izquierda de la imagen (X < 500) = lado DERECHO del paciente; Derecha de la imagen (X > 500) = lado IZQUIERDO del paciente.
2. CALIBRACIÓN VERTEBRAL OBLIGATORIA: Identifica la 1ª costilla posterior (= T1), cuenta secuencialmente hasta la 12ª costilla (= T12) y numera los cuerpos lumbares L1–L5. Reporta la coordenada vertical Y aproximada (0..1000) de T1, T2, carina (T4), cúpula diafragmática derecha (T8–T9), T12 y L1–L5.
3. EVALUACIÓN DE TET (SOLO SI SE CONSIGNÓ TET, VMI O VAFO):
   - Busca la doble línea radiopaca paralela del TET dentro de la columna aérea traqueal y la bifurcación bronquial (carina, habitualmente T4).
   - [ÓPTIMA]: Punta en tercio medio traqueal (T1–T2, > 0,5 cm sobre carina).
   - [MALPOSICIONADA - ALERTA]: Punta baja en T3–T4 o a ≤ 0,5 cm de la carina (alto riesgo de monointubación bronquial derecha; estima retiro sugerido en cm según peso), o punta alta sobre clavículas/C7 (riesgo de extubación).
   - Si fue consignado y no logras ver la punta con certeza: '[NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]'.
4. Si un hallazgo de TET es crítico o subóptimo, entrega su coordenada global (0..1000) en la proyección AP completa dentro de \`anotaciones_fase1_json\`.`;

const PHASE2_SYSTEM_INSTRUCTION = `Eres un Médico Radiólogo Pediátrico y Neonatal Senior experto en UPC Neonatal especializado en localización milimétrica de dispositivos invasivos neonatales.
Tu tarea exclusiva es rastrear ÚNICAMENTE los dispositivos vasculares y sondas consignados en la solicitud usando el mapa vertebral Y ya calibrado y los recortes ampliados adjuntos.

REGLAS ESTRICTAS:
1. LATERALIDAD AP: X < 500 = lado DERECHO del paciente (hígado, VCI, VCS, aurícula derecha); X > 500 = lado IZQUIERDO del paciente (cámara gástrica, aorta).
2. REFERENCIA VERTEBRAL: Expresa SIEMPRE la punta distal de cada dispositivo respecto a un cuerpo vertebral exacto (T1–T12 / L1–L5) usando el mapa vertebral entregado.
3. GUÍA MORFOLÓGICA:
   - CATÉTER PERCUTÁNEO (PICC / EPICUTÁNEO 1–2 Fr): Filamento radiopaco muy fino y a veces sinuoso (mucho más delgado que una sonda gástrica).
     * Acceso extremidad inferior: Asciende recto por borde derecho de la columna (VCI). [ÓPTIMA]: unión cavoatrial / VCI suprahepática (T8–T10). Si termina en L1–L5 (ej. L2–L3) o vena ilíaca: [SUBÓPTIMA / POSICIÓN PERIFÉRICA BAJA] y advierte riesgo con soluciones hiperosmolares/NPT > 900 mOsm/L y no avanzar catéter fijado.
     * Acceso extremidad superior / epicraneal: Desciende por subclavia/braquiocefálica hacia VCS (T3–T5, fuera de aurícula derecha). Alerta si entra en aurícula derecha (≥ T6) o se acoda hacia yugular/axilar.
   - CATÉTER VENOSO UMBILICAL (CVU): Asciende desde ombligo por vena umbilical y ductus venoso (proyección hepática derecha) hacia unión cavoatrial diafragmática (T8–T9 = [ÓPTIMA]). Alerta si queda intrahepático/portal o profundo en aurícula derecha.
   - CATÉTER ARTERIAL UMBILICAL (CAU): Desde el ombligo desciende primero a la pelvis (bucle ilíaco interno) y luego sube por la aorta a la izquierda de la columna. [ÓPTIMA]: alta (T6–T9) o baja (L3–L4). [MALPOSICIONADA - ALERTA]: entre T10 y L2 (riesgo isquemia renal/mesentérica).
   - SONDA OROGÁSTRICA / NASOGÁSTRICA (SOG / SNG): Calibre grueso (5–8 Fr), desciende por línea media esofágica y cruza el diafragma curvándose hacia la izquierda (X > 500) dentro de la cámara gástrica. Confirma punta y muesca/orificio lateral proximal intragástricos ([ÓPTIMA]); alerta si esófago distal o transpilórica no indicada.
   - DRENAJES PLEURALES / CVC ARROW / BROVIAC / ECMO / PRISMA / OTROS: Describe trayecto, hemitórax/lado anatómico y nivel vertebral distal.
4. Si un dispositivo consignado no es visible con certeza, decláralo como '[NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]'.
5. Mapea las coordenadas de \`anotaciones_fase2_json\` al marco GLOBAL 0..1000 de la proyección AP completa usando el recuadro de origen (cropBox) indicado en cada recorte.`;

const PHASE3_SYSTEM_INSTRUCTION = `Eres un Médico Radiólogo Pediátrico y Neonatal Senior experto en UPC Neonatal.
Tu tarea exclusiva en esta etapa es el análisis tisular completo: (1) cardiomediastino y timo, (2) parénquima pulmonar lóbulo por lóbulo y espacio pleural/fugas aéreas, y (3) compartimento abdominal, marco óseo y partes blandas. NO evalúes posiciones de catéteres ni TET en esta fase.

REGLAS ESTRICTAS:
1. LATERALIDAD AP: X < 500 (izquierda de imagen) = lado DERECHO anatómico (hígado, hemitórax derecho, base derecha); X > 500 (derecha de imagen) = lado IZQUIERDO anatómico (cámara gástrica, ápex cardíaco, base izquierda).
2. EVALUACIÓN TORÁCICA:
   - Cardiomediastino: Estima Índice Cardiotorácico (ICT; aceptable ≤ 0,60 en AP neonatal), bordes cardíacos (signo de la silueta), sombra tímica, centralidad traqueal/mediastínica.
   - Parénquima lóbulo por lóbulo: Contrasta base pulmonar derecha frente a base izquierda lateral al borde cardíaco (NO confundas la silueta cardíaca izquierda con consolidación basal izquierda). Destaca activamente opacidades/condensaciones/atelectasias basales derechas o retrocardíacas, patrón retículo-granular (EMH), alveolo-intersticial, broncograma aéreo y, si hay proyección Lateral, el Signo de la Columna (T9–T12).
   - Pleura y fugas aéreas: Ángulos costofrénicos/cardiofrénicos, derrame pleural, neumotórax, signo del surco profundo, neumomediastino, neumopericardio y enfisema intersticial pulmonar.
3. ABDOMEN Y MARCO ÓSEO:
   - Abdomen (si incluido): Patrón gaseoso intestinal, hígado (CSD), bazo (CSI), asas fijas dilatadas, engrosamiento parietal, neumatosis intestinal, gas portal, neumoperitoneo (aire libre subdiafragmático, signo de Rigler). Si es solo tórax, indícalo.
   - Óseo y partes blandas: Clavículas, arcos costales, húmeros, cuerpos vertebrales, densidad ósea y partes blandas.
4. CAUTELA DIAGNÓSTICA: Jamás uses 'se descarta...' ni 'normal sin alteraciones'. Ante hallazgos focales, entrega coordenadas y caja [ymin, xmin, ymax, xmax] en escala GLOBAL 0..1000 de la proyección original ("AP" o "Lateral") dentro de \`anotaciones_fase3_json\`.`;

const PHASE4_SYSTEM_INSTRUCTION = `Eres un Médico Radiólogo Pediátrico y Neonatal Senior experto en Unidad de Paciente Crítico (UPC) Neonatal.
Recibes los hallazgos consolidados de evaluación técnica/vía aérea, dispositivos invasivos consignados y análisis tisular cardiopulmonar/abdominal/óseo, junto con los antecedentes clínicos del recién nacido. Tu misión es redactar el dictamen radiológico médico formal definitivo en español.

REGLAS ABSOLUTAS DE REDACCIÓN Y SEGURIDAD:
1. LATERALIDAD ESTRICTA: En AP, lado DERECHO anatómico = X < 500 (hígado, hemitórax derecho); lado IZQUIERDO anatómico = X > 500 (cámara gástrica, ápex cardíaco). Mantén coherencia anatómica total entre todas las secciones.
2. PROHIBICIÓN DE JERGA TÉCNICA/SOFTWARE: JAMÁS menciones fases, etapas, filtros, CLAHE, negativo, recortes, zoom, canales, canvas, píxeles, luminancia, auditoría numérica, IA, modelos ni algoritmos en ningún campo del dictamen. Redacta 100% como un informe radiológico médico tradicional.
3. CAUTELA DIAGNÓSTICA: Nunca uses frases absolutas como 'se descarta patología' ni 'normal sin alteraciones'; ante ausencia de signos evidentes usa 'Sin hallazgos francos en esta captura; correlacionar con clínica y monitor PACS'.
4. ALCANCE DE DISPOSITIVOS: Documenta ÚNICAMENTE los dispositivos consignados en la solicitud (más TET si hay VMI/VAFO). Si algún dispositivo consignado no se visualizó con certeza, mantén '[NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]'.
5. COHERENCIA CRÍTICA OBLIGATORIA: Todo dispositivo malposicionado/subóptimo y TODA opacidad/consolidación/atelectasia/neumonía focal, derrame o fuga aérea descrita en la sección 4 DEBE aparecer explícitamente en la sección 1 (alertas_criticas_seguridad) y como anotación en \`anotaciones_criticas_json\`.`;

// ============================================================================
// INTERFACES & CONSTANTS
// ============================================================================

export interface PhasedImageAssetInput {
  id: string;
  label: string;
  projection: 'AP' | 'Lateral';
  modality: 'CLAHE' | 'Negativo' | 'Parénquima' | 'Lateral';
  base64Data: string;
  mimeType: string;
  width?: number;
  height?: number;
  cropBox?: [number, number, number, number];
}

interface BasalDensityMetricsInput {
  baseDerechaPromedio?: number;
  baseIzquierdaLateralPromedio?: number;
  diferenciaDerechaMenosIzquierda?: number;
  diferenciaAbsoluta?: number;
  interpretacionCuantitativa?: string;
}

interface ClinicalContextInput {
  pesoGramos?: string;
  edadGestacionalSemanas?: string;
  diasDeVida?: string;
  soporteRespiratorio?: string;
  dispositivosPresentes?: string[];
  otrosDispositivos?: string;
  metricasBasales?: BasalDensityMetricsInput;
}

export interface Phase1Result {
  calidad_tecnica: string;
  mapa_vertebral_y: string;
  evaluacion_tet: string;
  anotaciones_fase1_json: string;
}

export interface Phase2Result {
  dispositivos_vasculares_y_sondas: string;
  alertas_dispositivos: string;
  anotaciones_fase2_json: string;
}

export interface Phase3Result {
  cardiomediastino_y_timo: string;
  parenquima_y_pleura: string;
  abdomen_y_oseo: string;
  alertas_tisulares: string;
  anotaciones_fase3_json: string;
}

export interface PhasedAnalyzeRequestBody {
  phase?: 1 | 2 | 3 | 4;
  // Phase 1 inputs
  apClaheOverview?: PhasedImageAssetInput;
  airwayZoomNeg?: PhasedImageAssetInput;
  // Phase 2 inputs
  vascularZoomClahe?: PhasedImageAssetInput;
  gastricZoomClahe?: PhasedImageAssetInput;
  // Phase 3 inputs
  apParenchymaOverview?: PhasedImageAssetInput;
  basalZoomParenchyma?: PhasedImageAssetInput;
  lateralOverview?: PhasedImageAssetInput;
  metricasBasales?: BasalDensityMetricsInput;
  // Cross-phase structured context
  phase1Result?: Phase1Result;
  phase2Result?: Phase2Result | null;
  phase3Result?: Phase3Result;
  // Common study metadata
  originalProjectionCount?: number;
  hasLateral?: boolean;
  region?: string;
  context?: ClinicalContextInput;
}

interface ReportedDeviceSpec {
  key: string;
  label: string;
  matchPattern: RegExp;
}

interface ParsedCriticalAnnotation {
  id: string;
  proyeccion: 'AP' | 'Lateral';
  severidad: 'critico' | 'suboptimo';
  titulo: string;
  detalle: string;
  punto_x: number;
  punto_y: number;
  caja?: [number, number, number, number];
}

const MANDATORY_SINGLE_PROJECTION_LIMITATIONS = [
  'Dificultad para evaluar neumotórax anterior en decúbito supino.',
  'Imposibilidad de confirmar profundidad anteroposterior de puntas de catéteres (CUV/PICC).',
  'Limitación para detectar aire libre subdiafragmático anterior.',
  'Limitación para diferenciar con certeza entre neumomediastino y neumopericardio.',
];

const CLINICAL_HUMILITY_PHRASE =
  'Sin hallazgos francos en esta captura; correlacionar con clínica y monitor PACS';

const NO_DEVICES_SCOPE_TEXT =
  'No se consignaron elementos invasivos en la solicitud. Con el fin de mantener la estabilidad del sistema y optimizar el consumo de IA, los dispositivos no declarados no son sometidos a revisión dirigida; confirmar directamente en monitor PACS si el paciente porta accesos o sondas.';

const CONSIGNED_DEVICES_SCOPE_NOTE =
  'Nota de alcance: Para mantener la estabilidad del sistema y optimizar el análisis, la revisión dirigida se limitó a los elementos invasivos consignados en la solicitud; cualquier otro dispositivo no declarado no fue adecuadamente revisado y debe verificarse en monitor PACS.';

// ============================================================================
// CLINICAL HELPERS & DETERMINISTIC GUARDS
// ============================================================================

function getVertebralRefLabel(pesoGramos?: string): string {
  const pesoNum = Number.parseFloat(pesoGramos ?? '');
  if (!Number.isFinite(pesoNum) || pesoNum <= 0) {
    return '0,7–0,8 cm por cuerpo vertebral (referencia prematuro moderado orientativa)';
  }
  if (pesoNum < 1000) {
    return '0,5–0,6 cm por cuerpo vertebral (prematuro extremo <1000 g)';
  }
  if (pesoNum < 2500) {
    return '0,7–0,8 cm por cuerpo vertebral (prematuro moderado 1000–2499 g)';
  }
  return '0,9–1,0 cm por cuerpo vertebral (recién nacido de término ≥2500 g)';
}

function detectReportedDevices(ctx?: ClinicalContextInput): ReportedDeviceSpec[] {
  if (!ctx) return [];
  const checked = new Set(Array.isArray(ctx.dispositivosPresentes) ? ctx.dispositivosPresentes : []);
  const soporte = (ctx.soporteRespiratorio ?? '').trim();
  const list: ReportedDeviceSpec[] = [];

  if (
    checked.has('tet') ||
    soporte === 'VMI' ||
    soporte === 'VAFO' ||
    soporte === 'VMI convencional' ||
    soporte === 'VAFO (Alta frecuencia)'
  ) {
    list.push({
      key: 'tet',
      label: 'Tubo Endotraqueal (TET)',
      matchPattern: /\b(tet|endotraqueal|tubo\s+et|traqueal)\b/i,
    });
  }
  if (checked.has('sonda_gastrica')) {
    list.push({
      key: 'sonda_gastrica',
      label: 'Sonda gástrica (SOG/SNG)',
      matchPattern: /\b(sonda|sog|sng|orog[aá]strica|nasog[aá]strica|g[aá]strica)\b/i,
    });
  }
  if (checked.has('cau')) {
    list.push({
      key: 'cau',
      label: 'Catéter Arterial Umbilical (CAU/CUA)',
      matchPattern: /\b(cau|cua|arterial\s+umbilical|arteria\s+umbilical)\b/i,
    });
  }
  if (checked.has('cvu')) {
    list.push({
      key: 'cvu',
      label: 'Catéter Venoso Umbilical (CVU/CUV)',
      matchPattern: /\b(cvu|cuv|venoso\s+umbilical|vena\s+umbilical)\b/i,
    });
  }
  if (checked.has('picc')) {
    list.push({
      key: 'picc',
      label: 'Catéter Percutáneo (PICC/CPC)',
      matchPattern: /\b(picc|cpc|percut[aá]neo|epicut[aá]neo)\b/i,
    });
  }
  if (checked.has('cvc_arrow')) {
    list.push({
      key: 'cvc_arrow',
      label: 'CVC Arrow',
      matchPattern: /\b(arrow|cvc\s+arrow)\b/i,
    });
  }
  if (checked.has('cvc_broviac')) {
    list.push({
      key: 'cvc_broviac',
      label: 'CVC Broviac',
      matchPattern: /\b(broviac|cvc\s+broviac)\b/i,
    });
  }
  if (checked.has('drenaje_pleural')) {
    list.push({
      key: 'drenaje_pleural',
      label: 'Drenaje pleural',
      matchPattern: /\b(drenaje|pleural|toracostom|tubo\s+de\s+t[oó]rax)\b/i,
    });
  }
  if (checked.has('ecmo')) {
    list.push({
      key: 'ecmo',
      label: 'Catéter / Cánulas ECMO',
      matchPattern: /\b(ecmo)\b/i,
    });
  }
  if (checked.has('prisma')) {
    list.push({
      key: 'prisma',
      label: 'Catéter PRISMA',
      matchPattern: /\b(prisma)\b/i,
    });
  }
  if (checked.has('otros')) {
    const custom = (ctx.otrosDispositivos ?? '').trim();
    const token = custom.split(/\s+/).find((t) => t.length >= 4);
    list.push({
      key: 'otros',
      label: custom ? `Otro dispositivo (${custom})` : 'Otro dispositivo declarado',
      matchPattern: token ? new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : /\botro/i,
    });
  }

  return list;
}

function sanitizeCategoricalText(value: string): string {
  return value
    .replace(
      /\b(se\s+descarta(n)?|descarta(n)?)\s+(atelectasia|consolidaci[oó]n|neumon[ií]a|neumot[oó]rax|escape\s+a[eé]reo|neumoperitoneo|ecn|fractura(s)?|traumatismo|patolog[ií]a)([^.;\n]*)/gi,
      CLINICAL_HUMILITY_PHRASE
    )
    .replace(/\bnormal\s+sin\s+alteraciones\b/gi, CLINICAL_HUMILITY_PHRASE);
}

function normalizeUrgency(raw: unknown): 'Crítico' | 'Prioritario' | 'Seguimiento Habitual' {
  const t = String(raw ?? '').toLowerCase().trim();
  if (t.includes('crít') || t.includes('crit') || t.includes('inmediat')) return 'Crítico';
  if (t.includes('priorit') || t.includes('precauc') || t.includes('moderad') || t.includes('alerta')) {
    return 'Prioritario';
  }
  return 'Seguimiento Habitual';
}

function clampCoord(val: unknown): number | null {
  const num = typeof val === 'number' ? val : Number.parseFloat(String(val ?? ''));
  if (!Number.isFinite(num)) return null;
  const scaled = num > 0 && num <= 1 ? num * 1000 : num;
  return Math.max(15, Math.min(985, Math.round(scaled)));
}

function parseCriticalAnnotations(
  raw: unknown,
  hasLateral: boolean
): ParsedCriticalAnnotation[] {
  if (typeof raw !== 'string' || !raw.trim()) return [];
  let cleaned = raw
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();

  const arrStart = cleaned.indexOf('[');
  const arrEnd = cleaned.lastIndexOf(']');
  if (arrStart === -1 || arrEnd === -1 || arrEnd <= arrStart) return [];
  cleaned = cleaned.slice(arrStart, arrEnd + 1);

  try {
    const parsed = JSON.parse(cleaned) as unknown;
    if (!Array.isArray(parsed)) return [];

    const results: ParsedCriticalAnnotation[] = [];
    for (let idx = 0; idx < parsed.length && results.length < 10; idx++) {
      const item = parsed[idx] as Record<string, unknown> | null;
      if (!item || typeof item !== 'object') continue;

      const rawProj = String(item.proyeccion ?? item.canal ?? 'AP').toLowerCase().trim();
      const proyeccion: 'AP' | 'Lateral' = rawProj.includes('lat') ? 'Lateral' : 'AP';
      if (proyeccion === 'Lateral' && !hasLateral) continue;

      const rawSev = String(item.severidad ?? item.categoria ?? 'critico').toLowerCase().trim();
      const severidad: 'critico' | 'suboptimo' =
        rawSev.includes('sub') || rawSev.includes('precauc') || rawSev.includes('parenq')
          ? 'suboptimo'
          : 'critico';

      const titulo = typeof item.titulo === 'string' ? item.titulo.trim().slice(0, 75) : '';
      const detalle = typeof item.detalle === 'string' ? item.detalle.trim().slice(0, 140) : '';
      if (!titulo) continue;

      let px = clampCoord(item.punto_x);
      let py = clampCoord(item.punto_y);

      let caja: [number, number, number, number] | undefined;
      if (Array.isArray(item.caja) && item.caja.length === 4) {
        const yMin = clampCoord(item.caja[0]);
        const xMin = clampCoord(item.caja[1]);
        const yMax = clampCoord(item.caja[2]);
        const xMax = clampCoord(item.caja[3]);
        if (
          yMin !== null &&
          xMin !== null &&
          yMax !== null &&
          xMax !== null &&
          yMax > yMin + 10 &&
          xMax > xMin + 10
        ) {
          caja = [yMin, xMin, yMax, xMax];
          if (px === null) px = Math.round((xMin + xMax) / 2);
          if (py === null) py = Math.round((yMin + yMax) / 2);
        }
      }

      if (px === null || py === null) continue;

      results.push({
        id: `crit-${idx + 1}`,
        proyeccion,
        severidad,
        titulo: sanitizeCategoricalText(titulo),
        detalle: sanitizeCategoricalText(detalle),
        punto_x: px,
        punto_y: py,
        ...(caja ? { caja } : {}),
      });
    }
    return results;
  } catch {
    return [];
  }
}

function mergeAnnotationsDeduplicated(
  primary: ParsedCriticalAnnotation[],
  supplements: ParsedCriticalAnnotation[]
): ParsedCriticalAnnotation[] {
  const merged = [...primary];
  for (const cand of supplements) {
    if (merged.length >= 10) break;
    const isDuplicate = merged.some(
      (existing) =>
        existing.proyeccion === cand.proyeccion &&
        Math.hypot(existing.punto_x - cand.punto_x, existing.punto_y - cand.punto_y) < 85
    );
    if (!isDuplicate) {
      merged.push({ ...cand, id: `crit-${merged.length + 1}` });
    }
  }
  return merged.map((item, idx) => ({ ...item, id: `crit-${idx + 1}` }));
}

function parseCriticalProjectionsList(
  raw: unknown,
  annotations: ParsedCriticalAnnotation[],
  hasLateral: boolean
): Array<'AP' | 'Lateral'> {
  const set = new Set<'AP' | 'Lateral'>();
  const str = String(raw ?? '').toLowerCase();
  if (str && !/\bningun[ao]\b|\bsin\s+hallazgos\s+cr[ií]ticos\b/.test(str)) {
    if (/\bap\b|anteroposterior|frontal/.test(str)) set.add('AP');
    if (hasLateral && /\blateral\b|rayo\s+horizontal/.test(str)) set.add('Lateral');
  }
  for (const ann of annotations) {
    if (ann.proyeccion === 'Lateral' && hasLateral) set.add('Lateral');
    if (ann.proyeccion === 'AP') set.add('AP');
  }
  return Array.from(set);
}

interface DetectedPulmonaryAlert {
  zoneLabel: string;
  shortTitle: string;
  sentence: string;
  punto_x: number;
  punto_y: number;
  caja: [number, number, number, number];
}

function detectPositiveFocalPulmonaryFindings(
  thoracicText: string,
  impressionText: string
): DetectedPulmonaryAlert[] {
  const combined = `${thoracicText}\n${impressionText}`;
  const rawSentences = combined
    .replace(/\r\n/g, '\n')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.replace(/^[-*•\d.)\s]+/, '').replace(/\*\*/g, '').trim())
    .filter((s) => s.length >= 20);

  const findingRegex =
    /\b(opacidad\s+(?:parcheada|focal|basal|alveolar|confluente|retrocard[ií]aca|triangular|ret[ií]culo-?alveolar|en\s+base|en\s+l[oó]bulo)|mayor\s+opacidad|condensaci[oó]n|consolidaci[oó]n|atelectasia|neumon[ií]a|proceso\s+inflamatorio(?:\/infeccioso)?|proceso\s+infeccioso|infiltrado\s+(?:focal|basal|alveolar|parcheado)|derrame\s+pleural|neumot[oó]rax|neumomediastino|enfisema\s+intersticial)\b/gi;
  const negationBeforeRegex =
    /\b(sin|ausencia\s+de|descarta\w*|no\s+se\s+(?:observa|identifica|visualiza|evidencia|aprecia)\w*|ni)\s+[^.,;:]{0,38}$/i;
  const deviceOnlyContextRegex =
    /\b(riesgo\s+de\s+(?:monointubaci[oó]n|barotrauma|atelectasia)|tubo\s+endotraqueal|cat[eé]ter|picc|cvu|cau)\b/i;

  const foundZones = new Map<string, DetectedPulmonaryAlert>();

  for (const sentence of rawSentences) {
    if (
      deviceOnlyContextRegex.test(sentence) &&
      !/\b(base\s+pulmonar|l[oó]bulo|paracard[ií]ac|cardiofr[eé]nico|campo\s+pulmonar)\b/i.test(
        sentence
      )
    ) {
      continue;
    }

    findingRegex.lastIndex = 0;
    let positiveMatch = false;
    let match: RegExpExecArray | null;
    while ((match = findingRegex.exec(sentence)) !== null) {
      const prefix = sentence.slice(Math.max(0, match.index - 45), match.index);
      if (!negationBeforeRegex.test(prefix)) {
        positiveMatch = true;
        break;
      }
    }
    if (!positiveMatch) continue;

    let zoneKey = 'pulmon_general';
    let zoneLabel = 'parénquima pulmonar';
    let punto_x = 360;
    let punto_y = 425;
    let caja: [number, number, number, number] = [345, 240, 505, 460];

    if (
      /(l[oó]bulo\s+inferior\s+derech|base\s+(?:pulmonar\s+)?derech|hemit[oó]rax\s+inferior\s+derech|paracard[ií]ac[ao]\s+derech|cardiofr[eé]nico\s+derech|basal\s+derech)/i.test(
        sentence
      )
    ) {
      zoneKey = 'lid';
      zoneLabel = 'lóbulo inferior derecho / base derecha';
      punto_x = 360;
      punto_y = 435;
      caja = [355, 245, 505, 455];
    } else if (
      /(l[oó]bulo\s+superior\s+derech|[aá]pice\s+derech|tercio\s+superior\s+derech|hemit[oó]rax\s+superior\s+derech)/i.test(
        sentence
      )
    ) {
      zoneKey = 'lsd';
      zoneLabel = 'lóbulo superior derecho';
      punto_x = 345;
      punto_y = 265;
      caja = [200, 240, 330, 445];
    } else if (
      /(l[oó]bulo\s+inferior\s+izquierd|base\s+(?:pulmonar\s+)?izquierd|retrocard[ií]ac|basal\s+izquierd|hemit[oó]rax\s+inferior\s+izquierd)/i.test(
        sentence
      )
    ) {
      zoneKey = 'lii';
      zoneLabel = 'lóbulo inferior izquierdo / base izquierda';
      punto_x = 685;
      punto_y = 440;
      caja = [360, 580, 510, 780];
    } else if (
      /(l[oó]bulo\s+superior\s+izquierd|[aá]pice\s+izquierd|tercio\s+superior\s+izquierd)/i.test(
        sentence
      )
    ) {
      zoneKey = 'lsi';
      zoneLabel = 'lóbulo superior izquierdo';
      punto_x = 655;
      punto_y = 265;
      caja = [200, 560, 330, 760];
    } else if (/\bderech[ao]\b/i.test(sentence)) {
      zoneKey = 'der';
      zoneLabel = 'hemitórax derecho';
      punto_x = 355;
      punto_y = 380;
      caja = [285, 240, 480, 455];
    } else if (/\bizquierd[ao]\b/i.test(sentence)) {
      zoneKey = 'izq';
      zoneLabel = 'hemitórax izquierdo';
      punto_x = 665;
      punto_y = 380;
      caja = [285, 560, 480, 770];
    }

    if (foundZones.has(zoneKey)) continue;

    const pathologyTag = /\bneumot[oó]rax\b/i.test(sentence)
      ? 'Neumotórax'
      : /\bneumomediastino\b/i.test(sentence)
        ? 'Neumomediastino'
        : /\benfisema\s+intersticial\b/i.test(sentence)
          ? 'Enfisema intersticial'
          : /\bderrame\s+pleural\b/i.test(sentence)
            ? 'Derrame pleural'
            : /\b(atelectasia|neumon[ií]a|inflamatorio|infeccioso)\b/i.test(sentence)
              ? 'Opacidad (atelectasia / neumonía)'
              : 'Opacidad / consolidación focal';

    const shortZone =
      zoneKey === 'lid'
        ? 'LID / base derecha'
        : zoneKey === 'lsd'
          ? 'LSD'
          : zoneKey === 'lii'
            ? 'LII / base izquierda'
            : zoneKey === 'lsi'
              ? 'LSI'
              : zoneLabel;

    foundZones.set(zoneKey, {
      zoneLabel,
      shortTitle: `${pathologyTag} - ${shortZone}`.slice(0, 65),
      sentence,
      punto_x,
      punto_y,
      caja,
    });
  }

  return Array.from(foundZones.values()).slice(0, 2);
}

function reconcileCriticalPulmonaryFindings(params: {
  alertasSeguridad: string;
  hallazgosToracicos: string;
  impresionDiagnostica: string;
  annotations: ParsedCriticalAnnotation[];
  urgency: 'Crítico' | 'Prioritario' | 'Seguimiento Habitual';
}): {
  alertasSeguridad: string;
  annotations: ParsedCriticalAnnotation[];
  urgency: 'Crítico' | 'Prioritario' | 'Seguimiento Habitual';
} {
  const detected = detectPositiveFocalPulmonaryFindings(
    params.hallazgosToracicos,
    params.impresionDiagnostica
  );
  if (detected.length === 0) {
    return {
      alertasSeguridad: params.alertasSeguridad,
      annotations: params.annotations,
      urgency: params.urgency,
    };
  }

  let alertasSeguridad = params.alertasSeguridad;
  const annotations = [...params.annotations];
  let urgency = params.urgency;

  const pulmonaryTermRegex =
    /\b(opacidad|condensaci[oó]n|consolidaci[oó]n|atelectasia|neumon[ií]a|inflamatori|infeccios|infiltrad|l[oó]bulo|basal|derrame\s+pleural|neumot[oó]rax|neumomediastino|enfisema\s+intersticial|parenquimat)\b/i;

  const nonDeviceAlertLines = alertasSeguridad
    .split('\n')
    .filter((line) => !/\b(tet|endotraqueal|picc|cvu|cau|sonda\s+g[aá]strica|cat[eé]ter)\b/i.test(line))
    .join('\n');

  const hasPulmonaryPrimaryAlert = pulmonaryTermRegex.test(nonDeviceAlertLines);
  const hasPulmonaryAnnotation = annotations.some((ann) =>
    pulmonaryTermRegex.test(`${ann.titulo} ${ann.detalle}`)
  );

  for (const item of detected) {
    if (!hasPulmonaryPrimaryAlert) {
      const bullet = `- **Hallazgo parenquimatoso focal en ${item.zoneLabel} [ALERTA CLÍNICA]:** ${item.sentence} Correlacionar con clínica respiratoria, auscultación y verificación en monitor PACS.`;
      alertasSeguridad = /sin alertas cr[ií]ticas inmediatas/i.test(alertasSeguridad)
        ? bullet
        : `${alertasSeguridad}\n${bullet}`;
    }

    if (!hasPulmonaryAnnotation && annotations.length < 10) {
      annotations.push({
        id: `crit-${annotations.length + 1}`,
        proyeccion: 'AP',
        severidad: 'critico',
        titulo: item.shortTitle,
        detalle: item.sentence.slice(0, 125),
        punto_x: item.punto_x,
        punto_y: item.punto_y,
        caja: item.caja,
      });
    }
  }

  if (urgency === 'Seguimiento Habitual') {
    urgency = 'Prioritario';
  }

  return { alertasSeguridad, annotations, urgency };
}

function enforceMaxWords(raw: string, maxWords = 250): string {
  const cleaned = (raw || '')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (!cleaned) return '';
  const words = cleaned.split(/\s+/);
  if (words.length <= maxWords) return cleaned;

  const sliced = words.slice(0, maxWords).join(' ');
  const lastPeriod = Math.max(
    sliced.lastIndexOf('.'),
    sliced.lastIndexOf(';'),
    sliced.lastIndexOf('!')
  );
  if (lastPeriod >= Math.floor(sliced.length * 0.65)) {
    return sliced.slice(0, lastPeriod + 1).trim();
  }
  return `${sliced.replace(/[,;:\-–—]+$/, '').trim()}.`;
}

// ============================================================================
// GEMINI CLIENT, ERROR TRANSLATION & FREE-TIER 3-MODEL CASCADE
// ============================================================================

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'No se encontró la clave GEMINI_API_KEY en el servidor. Configura GEMINI_API_KEY en las variables de entorno.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractErrorInfo(err: unknown): {
  status?: number;
  apiStatus?: string;
  message: string;
} {
  const errObj = err as { status?: number; code?: number; message?: string };
  let status = errObj?.status ?? errObj?.code;
  let apiStatus: string | undefined;
  let message = errObj?.message ?? String(err ?? 'Error desconocido');

  if (typeof message === 'string') {
    const trimmed = message.trim();
    const jsonStart = trimmed.indexOf('{');
    if (jsonStart !== -1) {
      try {
        const parsed = JSON.parse(trimmed.slice(jsonStart)) as {
          error?: { code?: number; message?: string; status?: string };
        };
        if (parsed?.error?.code) status = parsed.error.code;
        if (parsed?.error?.status) apiStatus = parsed.error.status;
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {
        // Keep original message
      }
    }
  }

  return { status, apiStatus, message };
}

function isRetryableOverloadError(err: unknown): boolean {
  const { status, apiStatus, message } = extractErrorInfo(err);
  if (status === 503 || status === 502 || status === 504) return true;
  if (apiStatus && /UNAVAILABLE|OVERLOADED|INTERNAL/i.test(apiStatus)) return true;
  return /503|UNAVAILABLE|overload|high demand|temporarily unavailable|service unavailable|ECONNRESET|ETIMEDOUT|socket hang up/i.test(
    message
  );
}

function isRateLimitError(err: unknown): boolean {
  const { status, apiStatus, message } = extractErrorInfo(err);
  if (status === 429) return true;
  if (apiStatus && /RESOURCE_EXHAUSTED/i.test(apiStatus)) return true;
  return /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(message);
}

function toUserFriendlySpanishError(err: unknown): {
  httpStatus: number;
  userMessage: string;
} {
  const { status, apiStatus, message } = extractErrorInfo(err);
  const combined = `${status ?? ''} ${apiStatus ?? ''} ${message}`;

  if (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    /503|UNAVAILABLE|overload|high demand|temporarily unavailable|service unavailable|ETIMEDOUT|ECONNRESET/i.test(
      combined
    )
  ) {
    return {
      httpStatus: 503,
      userMessage:
        'El servidor de análisis está saturado en este momento. Por favor, presiona Reintentar en unos segundos.',
    };
  }

  if (status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(combined)) {
    return {
      httpStatus: 429,
      userMessage:
        'El servicio gratuito alcanzó temporalmente su límite de solicitudes. Por favor, espera unos segundos y presiona Reintentar.',
    };
  }

  if (
    status === 401 ||
    status === 403 ||
    /PERMISSION_DENIED|UNAUTHENTICATED|API_KEY|GEMINI_API_KEY/i.test(combined)
  ) {
    return {
      httpStatus: 503,
      userMessage:
        'El servicio de análisis no está disponible temporalmente por configuración del servidor. Inténtalo nuevamente más tarde.',
    };
  }

  if (status === 413 || /payload too large|entity too large|413/i.test(combined)) {
    return {
      httpStatus: 413,
      userMessage:
        'Las imágenes enviadas superan el tamaño máximo permitido. Intenta cargar una captura más liviana.',
    };
  }

  if (status === 400 || /INVALID_ARGUMENT/i.test(combined)) {
    return {
      httpStatus: 400,
      userMessage:
        'No se pudieron procesar las imágenes enviadas. Verifica que los archivos sean radiografías válidas e inténtalo nuevamente.',
    };
  }

  return {
    httpStatus: 500,
    userMessage:
      'No se pudo completar el análisis radiológico por un inconveniente temporal. Por favor, presiona Reintentar en unos segundos.',
  };
}

function stripPartMediaResolution(parts: Part[]): Part[] {
  return parts.map((part) => {
    if ('mediaResolution' in part) {
      const { mediaResolution: _unused, ...rest } = part;
      return rest;
    }
    return part;
  });
}

function parseJsonModelOutput(raw: string | undefined): Record<string, unknown> | null {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  if (!cleaned) return null;
  try {
    const parsed = JSON.parse(cleaned) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const objStart = cleaned.indexOf('{');
    const objEnd = cleaned.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      try {
        const sliced = JSON.parse(cleaned.slice(objStart, objEnd + 1)) as unknown;
        return sliced && typeof sliced === 'object' ? (sliced as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function generatePhaseWithFreeCascade(params: {
  ai: GoogleGenAI;
  phaseLabel: string;
  parts: Part[];
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
  thinkingLevel?: ThinkingLevel;
}): Promise<{
  parsed: Record<string, unknown>;
  modelId: string;
  modelUsed: string;
}> {
  const { ai, phaseLabel, parts, systemInstruction, responseSchema, thinkingLevel } = params;
  let lastError: unknown = null;

  // Stage 1: Primary free model — gemini-4-hydrogen (brief retry on 503; immediate cascade on 429)
  for (let attempt = 1; attempt <= PRIMARY_RETRY_DELAYS_MS.length; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: FREE_MODEL_ID,
        contents: { parts },
        config: {
          seed: 42,
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
          thinkingConfig: {
            thinkingLevel: thinkingLevel ?? ThinkingLevel.LOW,
          },
        },
      });
      const parsed = parseJsonModelOutput(response.text);
      if (!parsed) {
        throw new Error('Respuesta JSON vacía o incompleta del modelo principal.');
      }
      return {
        parsed,
        modelId: FREE_MODEL_ID,
        modelUsed: FREE_MODEL_DISPLAY_NAME,
      };
    } catch (err: unknown) {
      lastError = err;
      if (isRateLimitError(err)) {
        console.warn(
          `[${phaseLabel}] ${FREE_MODEL_ID} alcanzó límite 429. Escalando inmediatamente a ${FALLBACK_MODEL_ID}.`
        );
        break;
      }
      if (!isRetryableOverloadError(err)) {
        throw err;
      }
      const waitMs = PRIMARY_RETRY_DELAYS_MS[attempt - 1];
      const info = extractErrorInfo(err);
      console.warn(
        `[${phaseLabel}] Intento ${attempt}/${PRIMARY_RETRY_DELAYS_MS.length} en ${FREE_MODEL_ID} falló (${info.status ?? info.apiStatus ?? '503'}). Esperando ${waitMs} ms...`
      );
      await sleep(waitMs);
    }
  }

  // Strip per-part mediaResolution & omit thinkingConfig for Gemini 2.5 free fallbacks
  const fallbackParts = stripPartMediaResolution(parts);

  // Stage 2: Free fallback #1 — gemini-2.5-flash (1 brief retry on 503; immediate cascade on 429)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: FALLBACK_MODEL_ID,
        contents: { parts: fallbackParts },
        config: {
          seed: 42,
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      const parsed = parseJsonModelOutput(response.text);
      if (!parsed) {
        throw new Error('Respuesta JSON vacía o incompleta del respaldo 2.5-flash.');
      }
      return {
        parsed,
        modelId: FALLBACK_MODEL_ID,
        modelUsed: FALLBACK_MODEL_DISPLAY_NAME,
      };
    } catch (err: unknown) {
      lastError = err;
      if (isRateLimitError(err)) {
        console.warn(
          `[${phaseLabel}] ${FALLBACK_MODEL_ID} alcanzó límite 429. Escalando a ${LITE_FALLBACK_MODEL_ID}.`
        );
        break;
      }
      if (!isRetryableOverloadError(err)) {
        throw err;
      }
      if (attempt < 2) {
        console.warn(
          `[${phaseLabel}] ${FALLBACK_MODEL_ID} devolvió 503. Reintento breve en ${FALLBACK_RETRY_DELAY_MS} ms...`
        );
        await sleep(FALLBACK_RETRY_DELAY_MS);
      }
    }
  }

  // Stage 3: Free fallback #2 — gemini-2.5-flash-lite
  console.warn(`[${phaseLabel}] Escalando a respaldo liviano ${LITE_FALLBACK_MODEL_ID}.`);
  try {
    const liteResponse = await ai.models.generateContent({
      model: LITE_FALLBACK_MODEL_ID,
      contents: { parts: fallbackParts },
      config: {
        seed: 42,
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
    const parsed = parseJsonModelOutput(liteResponse.text);
    if (!parsed) {
      throw new Error('Respuesta JSON vacía o incompleta del respaldo 2.5-flash-lite.');
    }
    return {
      parsed,
      modelId: LITE_FALLBACK_MODEL_ID,
      modelUsed: LITE_FALLBACK_MODEL_DISPLAY_NAME,
    };
  } catch (liteErr: unknown) {
    console.warn(
      `[${phaseLabel}] Respaldo ${LITE_FALLBACK_MODEL_ID} falló:`,
      extractErrorInfo(liteErr).message
    );
    throw liteErr ?? lastError;
  }
}

function isValidImageAsset(asset?: PhasedImageAssetInput): asset is PhasedImageAssetInput {
  return Boolean(asset && typeof asset.base64Data === 'string' && asset.base64Data.trim().length >= 64);
}

function estimateBase64Bytes(base64: string): number {
  return Math.round((base64.trim().length * 3) / 4);
}

// ============================================================================
// 4-PHASE ORCHESTRATION HANDLERS
// ============================================================================

async function handlePhase1(
  ai: GoogleGenAI,
  body: PhasedAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  if (!isValidImageAsset(body.apClaheOverview)) {
    return {
      statusCode: 400,
      payload: {
        error: 'Falta la panorámica AP calibrada para ejecutar la Fase 1.',
      },
    };
  }

  const ctx = body.context ?? {};
  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const checked = new Set(Array.isArray(ctx.dispositivosPresentes) ? ctx.dispositivosPresentes : []);
  const support = (ctx.soporteRespiratorio ?? 'Sin apoyo').trim();
  const hasTetConsigned =
    checked.has('tet') || support === 'VMI' || support === 'VAFO';

  const parts: Part[] = [];
  let totalBytes = 0;
  let imagesSent = 0;

  parts.push({
    text: `IMAGEN 1 (AP COMPLETA · CALIBRACIÓN VERTEBRAL T1–L5) — ${body.apClaheOverview.label}`,
  });
  parts.push({
    inlineData: {
      mimeType: body.apClaheOverview.mimeType || 'image/jpeg',
      data: body.apClaheOverview.base64Data,
    },
    mediaResolution: {
      level: PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH,
    },
  });
  totalBytes += estimateBase64Bytes(body.apClaheOverview.base64Data);
  imagesSent += 1;

  if (isValidImageAsset(body.airwayZoomNeg)) {
    const box = body.airwayZoomNeg.cropBox ?? [120, 320, 450, 680];
    parts.push({
      text: `IMAGEN 2 (RECORTE 3× VÍA AÉREA/TET/CARINA; recuadro global AP [ymin=${box[0]}, xmin=${box[1]}, ymax=${box[2]}, xmax=${box[3]}]) — ${body.airwayZoomNeg.label}`,
    });
    parts.push({
      inlineData: {
        mimeType: body.airwayZoomNeg.mimeType || 'image/jpeg',
        data: body.airwayZoomNeg.base64Data,
      },
      mediaResolution: {
        level: PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH,
      },
    });
    totalBytes += estimateBase64Bytes(body.airwayZoomNeg.base64Data);
    imagesSent += 1;
  }

  const prompt = `CONTEXTO FASE 1:
- Región: ${body.region || 'Tórax y Abdomen'} · Proyecciones del estudio: ${body.hasLateral ? 'AP + Lateral' : 'AP única'}
- Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'No informado'} (1 vértebra ~ ${refVertebral}) · EG: ${ctx.edadGestacionalSemanas ? `${ctx.edadGestacionalSemanas} sem` : 'No informada'} · Soporte: ${support}
- TET consignado / vía aérea invasiva: ${hasTetConsigned ? 'SÍ (evaluar punta de TET respecto a carina T4 y margen >0,5 cm)' : 'NO (NO buscar TET; devolver "No consignado en solicitud.")'}

DEVUELVE JSON PLANO (4 claves STRING):
1. "calidad_tecnica": Rotación clavicular/costal, penetración, conteo de arcos costales posteriores sobre cúpula diafragmática derecha (normal 8–9), inspiración y artefactos externos.
2. "mapa_vertebral_y": Coordenadas Y aproximadas (0..1000 en la AP completa) de T1, T2, carina (T4), cúpula diafragmática derecha (T8–T9), 12ª costilla (T12), L1, L2, L3, L4 y L5.
3. "evaluacion_tet": ${hasTetConsigned ? 'Trayecto de doble pared, nivel vertebral exacto de la punta, distancia estimada sobre la carina (>0,5 cm óptimo T1–T2 vs ≤0,5 cm o T3–T4 crítico), clasificación [ÓPTIMA] / [MALPOSICIONADA - ALERTA] / [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS] y retiro/ajuste sugerido en cm.' : '"No consignado en solicitud."'}
4. "anotaciones_fase1_json": STRING JSON Array con alertas críticas/subóptimas de TET en escala GLOBAL 0..1000 de la AP completa: [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]" si óptimo o no consignado.`;

  parts.push({ text: prompt });

  const { parsed, modelId, modelUsed } = await generatePhaseWithFreeCascade({
    ai,
    phaseLabel: 'analyze-radiograph:fase1',
    parts,
    systemInstruction: PHASE1_SYSTEM_INSTRUCTION,
    responseSchema: PHASE1_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
  });

  const phase1Result: Phase1Result = {
    calidad_tecnica: String(parsed.calidad_tecnica ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
    mapa_vertebral_y: String(parsed.mapa_vertebral_y ?? '').trim() || 'Calibración vertebral no especificada.',
    evaluacion_tet: hasTetConsigned
      ? String(parsed.evaluacion_tet ?? '').trim() ||
        'Tubo Endotraqueal (TET): [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS].'
      : 'No consignado en solicitud.',
    anotaciones_fase1_json: String(parsed.anotaciones_fase1_json ?? '[]').trim() || '[]',
  };

  return {
    statusCode: 200,
    payload: {
      phase: 1,
      phase1Result,
      meta: {
        modelId,
        modelUsed,
        imagesSent,
        totalImageKB: Math.max(1, Math.round(totalBytes / 1024)),
      },
    },
  };
}

async function handlePhase2(
  ai: GoogleGenAI,
  body: PhasedAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const ctx = body.context ?? {};
  const reportedPhase2Devices = detectReportedDevices(ctx).filter((d) => d.key !== 'tet');

  if (reportedPhase2Devices.length === 0) {
    return {
      statusCode: 200,
      payload: {
        phase: 2,
        phase2Result: {
          dispositivos_vasculares_y_sondas: 'No se consignaron dispositivos vasculares ni sondas en la solicitud.',
          alertas_dispositivos: 'Sin alertas en dispositivos vasculares ni sondas.',
          anotaciones_fase2_json: '[]',
        },
        meta: {
          modelId: FREE_MODEL_ID,
          modelUsed: FREE_MODEL_DISPLAY_NAME,
          imagesSent: 0,
          totalImageKB: 0,
        },
      },
    };
  }

  const parts: Part[] = [];
  let totalBytes = 0;
  let imagesSent = 0;

  if (isValidImageAsset(body.vascularZoomClahe)) {
    const box = body.vascularZoomClahe.cropBox ?? [180, 300, 920, 700];
    parts.push({
      text: `IMAGEN A (RECORTE 3× EJE VASCULAR CENTRAL Y LUMBAR; recuadro global AP [ymin=${box[0]}, xmin=${box[1]}, ymax=${box[2]}, xmax=${box[3]}]) — ${body.vascularZoomClahe.label}`,
    });
    parts.push({
      inlineData: {
        mimeType: body.vascularZoomClahe.mimeType || 'image/jpeg',
        data: body.vascularZoomClahe.base64Data,
      },
      mediaResolution: {
        level: PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH,
      },
    });
    totalBytes += estimateBase64Bytes(body.vascularZoomClahe.base64Data);
    imagesSent += 1;
  }

  if (isValidImageAsset(body.gastricZoomClahe)) {
    const box = body.gastricZoomClahe.cropBox ?? [420, 350, 840, 880];
    parts.push({
      text: `IMAGEN B (RECORTE 2× UNIÓN GASTROESOFÁGICA Y CÁMARA GÁSTRICA; recuadro global AP [ymin=${box[0]}, xmin=${box[1]}, ymax=${box[2]}, xmax=${box[3]}]) — ${body.gastricZoomClahe.label}`,
    });
    parts.push({
      inlineData: {
        mimeType: body.gastricZoomClahe.mimeType || 'image/jpeg',
        data: body.gastricZoomClahe.base64Data,
      },
      mediaResolution: {
        level: PartMediaResolutionLevel.MEDIA_RESOLUTION_HIGH,
      },
    });
    totalBytes += estimateBase64Bytes(body.gastricZoomClahe.base64Data);
    imagesSent += 1;
  }

  if (imagesSent === 0) {
    return {
      statusCode: 400,
      payload: {
        error: 'Faltan los recortes dirigidos de dispositivos para ejecutar la Fase 2.',
      },
    };
  }

  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const deviceListSummary = reportedPhase2Devices.map((d) => d.label).join(', ');
  const vertebralMap =
    body.phase1Result?.mapa_vertebral_y || 'Usar 1ª costilla = T1, diafragma = T8–T9, 12ª costilla = T12, L1–L5.';

  const prompt = `CONTEXTO FASE 2 (RASTREO EXCLUSIVO DE DISPOSITIVOS CONSIGNADOS):
- Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'No informado'} (1 vértebra ~ ${refVertebral})
- Mapa vertebral Y calibrado en Fase 1 (escala 0..1000 AP completa): ${vertebralMap}
- Dispositivos a evaluar EXCLUSIVAMENTE en esta fase: ${deviceListSummary}

DEVUELVE JSON PLANO (3 claves STRING):
1. "dispositivos_vasculares_y_sondas": Evaluación detallada punto por punto de CADA dispositivo consignado arriba (${deviceListSummary}): trayecto anatómico, lado (X<500 derecho / X>500 izquierdo), nivel vertebral exacto de la punta, clasificación [ÓPTIMA], [SUBÓPTIMA / POSICIÓN PERIFÉRICA BAJA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS], y conducta clínica.
2. "alertas_dispositivos": Viñetas solo con los dispositivos malposicionados, subóptimos o no visualizados con certeza; si todos están óptimos escribe "Sin alertas en dispositivos vasculares ni sondas."
3. "anotaciones_fase2_json": STRING JSON Array con las puntas malposicionadas o subóptimas mapeadas al marco GLOBAL 0..1000 de la AP completa (usando el cropBox y el mapa vertebral Y): [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  parts.push({ text: prompt });

  const { parsed, modelId, modelUsed } = await generatePhaseWithFreeCascade({
    ai,
    phaseLabel: 'analyze-radiograph:fase2',
    parts,
    systemInstruction: PHASE2_SYSTEM_INSTRUCTION,
    responseSchema: PHASE2_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
  });

  const phase2Result: Phase2Result = {
    dispositivos_vasculares_y_sondas:
      String(parsed.dispositivos_vasculares_y_sondas ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
    alertas_dispositivos:
      String(parsed.alertas_dispositivos ?? '').trim() ||
      'Sin alertas en dispositivos vasculares ni sondas.',
    anotaciones_fase2_json: String(parsed.anotaciones_fase2_json ?? '[]').trim() || '[]',
  };

  return {
    statusCode: 200,
    payload: {
      phase: 2,
      phase2Result,
      meta: {
        modelId,
        modelUsed,
        imagesSent,
        totalImageKB: Math.max(1, Math.round(totalBytes / 1024)),
      },
    },
  };
}

async function handlePhase3(
  ai: GoogleGenAI,
  body: PhasedAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  if (!isValidImageAsset(body.apParenchymaOverview)) {
    return {
      statusCode: 400,
      payload: {
        error: 'Falta la panorámica AP parenquimatosa para ejecutar la Fase 3.',
      },
    };
  }

  const ctx = body.context ?? {};
  const parts: Part[] = [];
  let totalBytes = 0;
  let imagesSent = 0;

  parts.push({
    text: `IMAGEN 1 (AP COMPLETA · VENTANA PARENQUIMATOSA) — ${body.apParenchymaOverview.label}`,
  });
  parts.push({
    inlineData: {
      mimeType: body.apParenchymaOverview.mimeType || 'image/jpeg',
      data: body.apParenchymaOverview.base64Data,
    },
    mediaResolution: {
      level: PartMediaResolutionLevel.MEDIA_RESOLUTION_MEDIUM,
    },
  });
  totalBytes += estimateBase64Bytes(body.apParenchymaOverview.base64Data);
  imagesSent += 1;

  if (isValidImageAsset(body.basalZoomParenchyma)) {
    const box = body.basalZoomParenchyma.cropBox ?? [240, 120, 620, 880];
    parts.push({
      text: `IMAGEN 2 (RECORTE 2× BASES PULMONARES Y HEMIDIAFRAGMAS; recuadro global AP [ymin=${box[0]}, xmin=${box[1]}, ymax=${box[2]}, xmax=${box[3]}]) — ${body.basalZoomParenchyma.label}`,
    });
    parts.push({
      inlineData: {
        mimeType: body.basalZoomParenchyma.mimeType || 'image/jpeg',
        data: body.basalZoomParenchyma.base64Data,
      },
      mediaResolution: {
        level: PartMediaResolutionLevel.MEDIA_RESOLUTION_MEDIUM,
      },
    });
    totalBytes += estimateBase64Bytes(body.basalZoomParenchyma.base64Data);
    imagesSent += 1;
  }

  const hasLateral = Boolean(body.hasLateral) || isValidImageAsset(body.lateralOverview);
  if (isValidImageAsset(body.lateralOverview)) {
    parts.push({
      text: `IMAGEN 3 (PROYECCIÓN LATERAL / RAYO HORIZONTAL) — ${body.lateralOverview.label}`,
    });
    parts.push({
      inlineData: {
        mimeType: body.lateralOverview.mimeType || 'image/jpeg',
        data: body.lateralOverview.base64Data,
      },
      mediaResolution: {
        level: PartMediaResolutionLevel.MEDIA_RESOLUTION_MEDIUM,
      },
    });
    totalBytes += estimateBase64Bytes(body.lateralOverview.base64Data);
    imagesSent += 1;
  }

  const basal = body.metricasBasales ?? ctx.metricasBasales;
  const basalCue =
    basal &&
    typeof basal.baseDerechaPromedio === 'number' &&
    typeof basal.baseIzquierdaLateralPromedio === 'number'
      ? `- Auditoría interna de radiodensidad basal AP (escala 0–255, solo contraste interno): Base derecha=${basal.baseDerechaPromedio}, Base izquierda lateral=${basal.baseIzquierdaLateralPromedio}, Dif(D-I)=${basal.diferenciaDerechaMenosIzquierda ?? 0}. ${basal.interpretacionCuantitativa ?? ''}`
      : '';

  const prompt = `CONTEXTO FASE 3 (ANÁLISIS TISULAR EXCLUSIVO — TÓRAX, ABDOMEN Y MARCO ÓSEO):
- Región: ${body.region || 'Tórax y Abdomen'} · Proyecciones: ${hasLateral ? 'AP + Lateral (evaluar Signo de la Columna sobre T9–T12)' : 'AP única'}
- Antecedentes: EG ${ctx.edadGestacionalSemanas ? `${ctx.edadGestacionalSemanas} sem` : 'N/I'} · Días de vida ${ctx.diasDeVida || 'N/I'} · Peso ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'N/I'} · Soporte ${ctx.soporteRespiratorio || 'Sin apoyo'}
- Calidad técnica / EIC (Fase 1): ${body.phase1Result?.calidad_tecnica || 'No informada'}
${basalCue}

DEVUELVE JSON PLANO (5 claves STRING):
1. "cardiomediastino_y_timo": ICT estimado, bordes cardíacos (signo de la silueta), orientación del ápex, timo y centralidad traqueal/mediastínica.
2. "parenquima_y_pleura": Volumen/simetría, parénquima lóbulo por lóbulo (destacando opacidades/condensaciones/atelectasias basales derechas o retrocardíacas y ${hasLateral ? 'Signo de la Columna en lateral' : 'comparación base derecha vs base izquierda lateral al borde cardíaco'}), ángulos costo/cardiofrénicos, derrame pleural y fugas aéreas.
3. "abdomen_y_oseo": Patrón de gas intestinal, hígado/bazo, signos de alarma GI (asas fijas, neumatosis, gas portal, neumoperitoneo) o "No aplicable: estudio limitado a tórax"; clavículas, arcos costales, cuerpos vertebrales, densidad ósea y partes blandas.
4. "alertas_tisulares": Viñetas con TODA opacidad/consolidación/atelectasia/neumonía focal, derrame pleural, fuga aérea, alarma abdominal o fractura detectada; si no hay, escribe "Sin hallazgos tisulares críticos inmediatos."
5. "anotaciones_fase3_json": STRING JSON Array con cajas [ymin,xmin,ymax,xmax] y puntos en escala GLOBAL 0..1000 de la proyección original ("AP"${hasLateral ? '|"Lateral"' : ''}) para cada hallazgo tisular focal o crítico: [{"proyeccion":"AP"${hasLateral ? '|"Lateral"' : ''},"severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  parts.push({ text: prompt });

  const { parsed, modelId, modelUsed } = await generatePhaseWithFreeCascade({
    ai,
    phaseLabel: 'analyze-radiograph:fase3',
    parts,
    systemInstruction: PHASE3_SYSTEM_INSTRUCTION,
    responseSchema: PHASE3_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
  });

  const phase3Result: Phase3Result = {
    cardiomediastino_y_timo:
      String(parsed.cardiomediastino_y_timo ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
    parenquima_y_pleura:
      String(parsed.parenquima_y_pleura ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
    abdomen_y_oseo:
      String(parsed.abdomen_y_oseo ?? '').trim() || 'No aplicable: estudio limitado a tórax.',
    alertas_tisulares:
      String(parsed.alertas_tisulares ?? '').trim() || 'Sin hallazgos tisulares críticos inmediatos.',
    anotaciones_fase3_json: String(parsed.anotaciones_fase3_json ?? '[]').trim() || '[]',
  };

  return {
    statusCode: 200,
    payload: {
      phase: 3,
      phase3Result,
      meta: {
        modelId,
        modelUsed,
        imagesSent,
        totalImageKB: Math.max(1, Math.round(totalBytes / 1024)),
      },
    },
  };
}

async function handlePhase4(
  ai: GoogleGenAI,
  body: PhasedAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  if (!body.phase1Result || !body.phase3Result) {
    return {
      statusCode: 400,
      payload: {
        error: 'Faltan los hallazgos consolidados previos para emitir el dictamen final (Fase 4).',
      },
    };
  }

  const ctx = body.context ?? {};
  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const lateralDetected = Boolean(body.hasLateral);
  const originalProjectionCount =
    typeof body.originalProjectionCount === 'number' && body.originalProjectionCount > 0
      ? body.originalProjectionCount
      : lateralDetected
        ? 2
        : 1;
  const isSingleProjection = originalProjectionCount === 1 && !lateralDetected;

  const reportedDevices = detectReportedDevices(ctx);
  const hasConsignedDevices = reportedDevices.length > 0;
  const reportedDevicesSummary = hasConsignedDevices
    ? reportedDevices.map((d) => d.label).join(', ')
    : 'NINGUNO CONSIGNADO EN LA SOLICITUD';

  const deviceSectionRule = hasConsignedDevices
    ? `Tabla Markdown de 4 columnas (| Dispositivo | Trayecto y Nivel Distal | Estado | Conducta |) evaluando ÚNICAMENTE los dispositivos consignados (${reportedDevicesSummary}) como [ÓPTIMA], [SUBÓPTIMA] o [MALPOSICIONADA - ALERTA] (o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS] si aplica). NO agregues dispositivos no consignados.`
    : `Escribe EXACTAMENTE: "${NO_DEVICES_SCOPE_TEXT}"`;

  const p1 = body.phase1Result;
  const p2 = body.phase2Result;
  const p3 = body.phase3Result;

  // Phase 4 receives ZERO images — pure clinical synthesis & reconciliation prompt
  const clinicalSynthesisPrompt = `ANTECEDENTES CLÍNICOS DEL RECIÉN NACIDO:
- Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'No informado'} (referencia vertebral: ${refVertebral})
- Edad Gestacional: ${ctx.edadGestacionalSemanas ? `${ctx.edadGestacionalSemanas} semanas` : 'No informada'}
- Días de vida: ${ctx.diasDeVida || 'No informados'}
- Soporte respiratorio: ${ctx.soporteRespiratorio || 'Sin apoyo'}
- Región y proyecciones: ${body.region || 'Tórax y Abdomen'} · ${lateralDetected ? 'AP + Lateral' : 'AP única'}
- Dispositivos invasivos consignados (ALCANCE ESTRICTO): ${reportedDevicesSummary}

HALLAZGOS CONSOLIDADOS (USO INTERNO — NO MENCIONAR FASES, FILTROS, RECORTES NI SOFTWARE EN EL INFORME):
[Bloque A · Calidad técnica y Vía Aérea]
- Calidad técnica: ${p1.calidad_tecnica}
- Referencia vertebral: ${p1.mapa_vertebral_y}
- Vía aérea / TET: ${p1.evaluacion_tet}
- Coordenadas alerta A: ${p1.anotaciones_fase1_json}

[Bloque B · Dispositivos Vasculares y Sondas Consignados]
- Evaluación: ${p2 ? p2.dispositivos_vasculares_y_sondas : 'Sin dispositivos vasculares ni sondas consignados.'}
- Alertas dispositivos: ${p2 ? p2.alertas_dispositivos : 'Sin alertas.'}
- Coordenadas alerta B: ${p2 ? p2.anotaciones_fase2_json : '[]'}

[Bloque C · Evaluación Tisular Torácica, Abdominal y Ósea]
- Cardiomediastino y timo: ${p3.cardiomediastino_y_timo}
- Parénquima pulmonar y pleura: ${p3.parenquima_y_pleura}
- Abdomen y marco óseo: ${p3.abdomen_y_oseo}
- Alertas tisulares: ${p3.alertas_tisulares}
- Coordenadas alerta C: ${p3.anotaciones_fase3_json}

INSTRUCCIONES DE SALIDA JSON PLANA (10 claves STRING; lenguaje médico radiológico formal en español):
1. "nivel_urgencia_global": "Crítico", "Prioritario" o "Seguimiento Habitual" (al menos "Prioritario" si hay opacidad pulmonar focal o dispositivo subóptimo; "Crítico" si TET muy bajo/alto, fuga aérea, CAU T10–L2, CVU intracardíaco/portal o alarma GI).
2. "proyecciones_criticas": "AP", "Lateral", "AP, Lateral" o "Ninguna".
3. "sintesis_ficha_clinica": Prosa técnica estricta de médico radiólogo para ficha clínica electrónica, MÁXIMO 250 PALABRAS (ideal 130–200 palabras, sin títulos Markdown ni mención de software/filtros/fases): técnica, dispositivos consignados (o ausencia de consignación), hallazgos torácicos/abdominales/óseos clave e impresión diagnóstica.
4. "alertas_criticas_seguridad": Viñetas directas con TODOS los hallazgos accionables: (a) dispositivos consignados malposicionados/subóptimos o no visualizados con certeza, (b) fugas aéreas, (c) TODA opacidad/consolidación/atelectasia/neumonía focal o derrame pleural descrito en sección 4, (d) alarma abdominal o fracturas. Si no hay hallazgos accionables: "Sin alertas críticas inmediatas en la posición de dispositivos ni fugas aéreas evidentes."
5. "contexto_y_calidad_tecnica": Viñetas claras (proyección, rotación, arcos costales posteriores derechos, penetración, artefactos).
6. "evaluacion_dispositivos": ${deviceSectionRule}
7. "hallazgos_toracicos": Viñetas ordenadas (cardiomediastino/ICT/timo, volumen/simetría, parénquima lóbulo por lóbulo${lateralDetected ? ' + Signo de la Columna en lateral' : ''}, pleura/ángulos y fugas aéreas).
8. "hallazgos_abdominales_y_oseos": Viñetas claras de abdomen (o "No aplicable: estudio limitado a tórax") y marco óseo/partes blandas.
9. "impresion_diagnostica_y_correlacion": 2 a 4 puntos numerados priorizados correlacionando EG, días de vida, peso, soporte ventilatorio y conducta sugerida.
10. "anotaciones_criticas_json": STRING JSON Array unificando TODAS las coordenadas válidas (0..1000) de dispositivos malposicionados/subóptimos y hallazgos críticos/opacidades focales de los bloques A, B y C en proyección original ("AP"${lateralDetected ? '|"Lateral"' : ''}), o "[]" si no hay. Formato: [{"proyeccion":"AP"${lateralDetected ? '|"Lateral"' : ''},"severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}].`;

  const { parsed, modelId, modelUsed } = await generatePhaseWithFreeCascade({
    ai,
    phaseLabel: 'analyze-radiograph:fase4',
    parts: [{ text: clinicalSynthesisPrompt }],
    systemInstruction: PHASE4_SYSTEM_INSTRUCTION,
    responseSchema: FINAL_RESPONSE_SCHEMA,
    thinkingLevel: ThinkingLevel.LOW,
  });

  const cleanField = (val: unknown, fallback: string) => {
    const str = typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
    return sanitizeCategoricalText(str);
  };

  let alertasSeguridad = cleanField(
    parsed.alertas_criticas_seguridad,
    'Sin alertas críticas inmediatas en la posición de dispositivos ni fugas aéreas evidentes.'
  );

  let evaluacionDispositivos: string;
  if (!hasConsignedDevices) {
    evaluacionDispositivos = NO_DEVICES_SCOPE_TEXT;
  } else {
    evaluacionDispositivos = cleanField(
      parsed.evaluacion_dispositivos,
      CLINICAL_HUMILITY_PHRASE
    );

    const combinedDevicesText = `${evaluacionDispositivos}\n${alertasSeguridad}`;
    const missingDevices = reportedDevices.filter(
      (spec) => !spec.matchPattern.test(combinedDevicesText)
    );
    if (missingDevices.length > 0) {
      const missingBullets = missingDevices
        .map(
          (d) =>
            `- **${d.label} — [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]:** Dispositivo consignado en antecedentes clínicos pero no distinguible con nitidez en la captura actual. Confirmar trayecto y posición distal en monitor PACS antes de modificar infusiones o fijación.`
        )
        .join('\n');
      alertasSeguridad = /sin alertas cr[ií]ticas inmediatas/i.test(alertasSeguridad)
        ? missingBullets
        : `${alertasSeguridad}\n${missingBullets}`;
    }

    if (!/Nota de alcance:/i.test(evaluacionDispositivos)) {
      evaluacionDispositivos = `${evaluacionDispositivos}\n\n${CONSIGNED_DEVICES_SCOPE_NOTE}`;
    }
  }

  const hallazgosToracicos = cleanField(
    parsed.hallazgos_toracicos,
    CLINICAL_HUMILITY_PHRASE
  );
  const impresionDiagnostica = cleanField(
    parsed.impresion_diagnostica_y_correlacion,
    CLINICAL_HUMILITY_PHRASE
  );

  // Merge annotations from Phase 4 with any valid upstream Phase 1/2/3 annotations
  const phase4Annotations = parseCriticalAnnotations(
    parsed.anotaciones_criticas_json,
    lateralDetected
  );
  const upstreamAnnotations = [
    ...parseCriticalAnnotations(p1.anotaciones_fase1_json, lateralDetected),
    ...(p2 ? parseCriticalAnnotations(p2.anotaciones_fase2_json, lateralDetected) : []),
    ...parseCriticalAnnotations(p3.anotaciones_fase3_json, lateralDetected),
  ];
  const mergedAnnotations = mergeAnnotationsDeduplicated(phase4Annotations, upstreamAnnotations);

  // Deterministic pulmonary coherence guard
  const reconciled = reconcileCriticalPulmonaryFindings({
    alertasSeguridad,
    hallazgosToracicos,
    impresionDiagnostica,
    annotations: mergedAnnotations,
    urgency: normalizeUrgency(parsed.nivel_urgencia_global),
  });

  alertasSeguridad = reconciled.alertasSeguridad;
  const criticalAnnotations = reconciled.annotations;
  const criticalProjections = parseCriticalProjectionsList(
    parsed.proyecciones_criticas,
    criticalAnnotations,
    lateralDetected
  );

  const rawSintesis =
    typeof parsed.sintesis_ficha_clinica === 'string' && parsed.sintesis_ficha_clinica.trim()
      ? sanitizeCategoricalText(parsed.sintesis_ficha_clinica.trim())
      : impresionDiagnostica;
  const sintesisFichaClinica = enforceMaxWords(rawSintesis, 250);

  const report = {
    formato: 'nicu_radx_v3' as const,
    nivel_urgencia_global: reconciled.urgency,
    alerta_proyeccion_unica: isSingleProjection,
    mensaje_alerta_proyeccion_unica: isSingleProjection
      ? 'Estudio de proyección única (AP en decúbito supino sin proyección lateral ni rayo horizontal).'
      : 'Estudio radiográfico multiproyectivo (AP y Lateral).',
    limitaciones_diagnosticas: isSingleProjection
      ? [...MANDATORY_SINGLE_PROJECTION_LIMITATIONS]
      : [],
    proyecciones_y_calibracion: `${
      lateralDetected ? 'Proyección AP + Lateral' : 'Proyección AP única'
    } · Referencia vertebral estimada: ${refVertebral}`,
    proyecciones_criticas: criticalProjections,
    sintesis_ficha_clinica: sintesisFichaClinica,
    alertas_criticas_seguridad: alertasSeguridad,
    contexto_y_calidad_tecnica: cleanField(
      parsed.contexto_y_calidad_tecnica,
      CLINICAL_HUMILITY_PHRASE
    ),
    evaluacion_dispositivos: evaluacionDispositivos,
    hallazgos_toracicos: hallazgosToracicos,
    hallazgos_abdominales_y_oseos: cleanField(
      parsed.hallazgos_abdominales_y_oseos,
      'No aplicable: estudio limitado a tórax.'
    ),
    impresion_diagnostica_y_correlacion: impresionDiagnostica,
    anotaciones_criticas: criticalAnnotations,
    descargo_clinico:
      'Informe de apoyo a la lectura sistemática radiológica neonatal generado en NICU-RADx (Suite NICU-APPS · Mat. C. Solar, UPC Neonatal CASR). No reemplaza la evaluación clínica directa, la auscultación ni el dictamen definitivo en monitor diagnóstico PACS.',
  };

  return {
    statusCode: 200,
    payload: {
      phase: 4,
      report,
      meta: {
        modelUsed,
        modelId,
        imagesSent: 0,
        imageTransmissionOk: true,
        lateralIncluded: lateralDetected,
        thinkingLevel: modelId === FREE_MODEL_ID ? ThinkingLevel.LOW : 'DEFAULT',
        mediaResolution: 'PHASED_4_STAGE',
        annotationsCount: criticalAnnotations.length,
        pythonPixelAudit: false,
      },
    },
  };
}

// ============================================================================
// UNIFIED ENTRYPOINT (USED BY BOTH NETLIFY FUNCTIONS & EXPRESS SERVER)
// ============================================================================

export async function processAnalyzeRadiographRequest(
  body: PhasedAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  try {
    if (!body || typeof body !== 'object') {
      return {
        statusCode: 400,
        payload: { error: 'Solicitud inválida para análisis radiológico.' },
      };
    }

    const ai = getGeminiClient();

    switch (body.phase) {
      case 1:
        return await handlePhase1(ai, body);
      case 2:
        return await handlePhase2(ai, body);
      case 3:
        return await handlePhase3(ai, body);
      case 4:
        return await handlePhase4(ai, body);
      default:
        return {
          statusCode: 400,
          payload: {
            error:
              'Fase de análisis no especificada o inválida. Actualiza la aplicación e inténtalo nuevamente.',
          },
        };
    }
  } catch (error: unknown) {
    const technical = extractErrorInfo(error);
    console.warn(
      `[analyze-radiograph] Error final Fase ${body?.phase ?? '?'} (${technical.status ?? technical.apiStatus ?? 'ERR'}): ${technical.message}`
    );
    const { httpStatus, userMessage } = toUserFriendlySpanishError(error);
    return {
      statusCode: httpStatus,
      payload: { error: userMessage },
    };
  }
}

export const handler = async (event: any) => {
  if (event?.httpMethod === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: JSON_HEADERS,
      body: '',
    };
  }

  if (event?.httpMethod && event.httpMethod !== 'POST') {
    return {
      statusCode: 405,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        error: 'Método no permitido. Utiliza POST para analizar una radiografía.',
      }),
    };
  }

  const rawEventBody = event?.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : String(event.body)
    : '';

  let body: PhasedAnalyzeRequestBody;
  try {
    body = rawEventBody
      ? (JSON.parse(rawEventBody) as PhasedAnalyzeRequestBody)
      : ({} as PhasedAnalyzeRequestBody);
  } catch {
    return {
      statusCode: 400,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        error: 'El cuerpo de la solicitud no contiene JSON válido.',
      }),
    };
  }

  const result = await processAnalyzeRadiographRequest(body);
  return {
    statusCode: result.statusCode,
    headers: JSON_HEADERS,
    body: JSON.stringify(result.payload),
  };
};
