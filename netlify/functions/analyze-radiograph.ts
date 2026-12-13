import { GoogleGenAI, Type, type Part } from '@google/genai';

// Active free-tier models in Google AI Studio on v1beta (no thinkingConfig, no per-part mediaResolution)
const PHASE1_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3-flash-preview',
  'gemma-4-31b-it',
] as const;

const PHASE2_MODELS = [
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3-flash-preview',
  'gemma-4-31b-it',
] as const;

const MODEL_DISPLAY_NAMES: Record<string, string> = {
  'gemini-3.5-flash-lite': 'Gemini 3.5 Flash Lite (Gratuito)',
  'gemini-3.5-flash': 'Gemini 3.5 Flash (Gratuito)',
  'gemini-3-flash-preview': 'Gemini 3 Flash Preview (Respaldo gratuito)',
  'gemma-4-31b-it': 'Gemma 4 31B (Respaldo gratuito)',
};

const CASCADE_SATURATION_DELAY_MS = 1500;

const JSON_HEADERS = {
  'Content-Type': 'application/json',
};

// ============================================================================
// FLAT STRING-ONLY SCHEMAS FOR 2-PHASE ENGINE (ZERO 400 SCHEMA ERRORS)
// ============================================================================

const PHASE1_DEVICES_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    calidad_tecnica: { type: Type.STRING },
    mapa_vertebral_y: { type: Type.STRING },
    sog_trayecto_bloqueado: { type: Type.STRING },
    evaluacion_dispositivos_fase1: { type: Type.STRING },
    alertas_dispositivos_fase1: { type: Type.STRING },
    anotaciones_dispositivos_json: { type: Type.STRING },
  },
  required: [
    'calidad_tecnica',
    'mapa_vertebral_y',
    'sog_trayecto_bloqueado',
    'evaluacion_dispositivos_fase1',
    'alertas_dispositivos_fase1',
    'anotaciones_dispositivos_json',
  ],
};

// Final Phase 2 flat STRING-only schema (9 core fields + EHR synthesis <= 250 words)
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
// SPECIALIZED SYSTEM INSTRUCTIONS FOR PHASE 1 (DEVICES) & PHASE 2 (DICTAMEN)
// ============================================================================

const SYS_PHASE1_DEVICES = `Eres Radiólogo Pediátrico y Neonatal Senior experto en UPC Neonatal. Evalúas ÚNICAMENTE calibración vertebral, calidad técnica y dispositivos invasivos consignados sobre recortes anatómicos con regla impresa:
- LATERALIDAD INFALIBLE: lado DERECHO del paciente = DER (X < 500: hígado, VCI, extremidad derecha); lado IZQUIERDO del paciente = IZQ (X > 500: cámara gástrica, aorta, extremidad izquierda). Marcas verticales Y10..Y90 en escala global 0..1000.

REGLAS CLÍNICAS OBLIGATORIAS:
1. VÍA AÉREA Y TET (si fue consignado o hay VMI/VAFO):
   - PROHIBIDO asumir por defecto "T2 a 1,5 cm de carina". Mide la punta radiopaca real frente a los extremos mediales de las clavículas (T1) y la bifurcación bronquial (carina, T4).
   - Si la punta está a nivel o por encima de las clavículas (C7–T1), clasifícala OBLIGATORIAMENTE como [ALTO - RIESGO DE EXTUBACIÓN] y estima el avance en cm según peso.
   - Si está en T3–T4, ≤0,5 cm de carina o en bronquio fuente, clasifícala [MALPOSICIONADA - ALERTA] y estima retiro en cm.
   - Solo si está nítidamente bajo clavículas (T1–T2) y >0,5 cm sobre carina clasifícala [ÓPTIMA].
2. CLAVÍCULAS Y VCS (si hay PICC, Arrow, Broviac o ECMO):
   - Inspecciona EXPLÍCITAMENTE lado DER (X < 500) y lado IZQ (X > 500). Sigue el filamento fino (1–2 Fr) e indica lado de entrada y tercio clavicular exacto (lateral/anterior, medio o interno) o nivel de VCS/unión cavoatrial (T3–T5 óptimo; ≥T6 intracardíaco alerta).
3. PRINCIPIO DE EXCLUSIÓN ("1 LÍNEA RADIOPACA = 1 DISPOSITIVO") — ANTI-CONFUSIÓN SOG VS. VASCULAR:
   - Identifica primero el trayecto completo de la SOG/SNG desde esófago superior (Y < 300), su cruce diafragmático en T10–T11 hasta su curvatura en cámara gástrica (X > 500) y bloquéalo en "sog_trayecto_bloqueado".
   - Está PROHIBIDO clasificar la SOG que cruza T10 hacia la cámara gástrica (X > 500) como PICC inferior, CVU o CAU.
   - REGLA DE LA VENA CAVA INFERIOR (VCI): Todo PICC de extremidad inferior (derecha o izquierda) drena por la VCI a la DERECHA de la columna vertebral (X < 500) ascendiendo de forma continua desde la pelvis (Y > 750). JAMÁS existe un PICC inferior en T10 sobre el lado izquierdo (X > 500).
   - RECONCILIACIÓN DE PICC ÚNICO: Si se marcó un solo PICC y ya lo identificaste en extremidad superior/clavícula/VCS, NO reportes un segundo PICC inferior salvo evidencia inequívoca de un segundo catéter independiente ascendiendo desde la pelvis (Y > 750) en VCI derecha (X < 500).
   - CVU: asciende desde ombligo por proyección hepática derecha/ductus venoso hasta unión cavoatrial (T8–T9 óptimo; alerta intrahepático/portal o aurícula derecha).
   - CAU: desciende a pelvis (bucle ilíaco) y asciende por aorta izquierda (X > 500); óptimo T6–T9 o L3–L4; [MALPOSICIONADA - ALERTA] entre T10 y L2.
4. Si un dispositivo consignado no se distingue con certeza, declara [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS].`;

const SYS_PHASE2_FINAL_REPORT = `Eres Médico Radiólogo Pediátrico y Neonatal Senior de UPC Neonatal. Evalúas el parénquima pulmonar lóbulo por lóbulo, silueta cardiomediastínica (ICT ≤0,60 en AP), timo, pleura/fugas aéreas, abdomen y marco óseo en las imágenes adjuntas (AP en ventana parenquimatosa y Lateral si existe), e integras los hallazgos de dispositivos de Fase 1 en el dictamen médico formal definitivo en español.

REGLAS ABSOLUTAS:
1. LATERALIDAD ESTRICTA: DER (Paciente) = X < 500; IZQ (Paciente) = X > 500. Contrasta base pulmonar derecha frente a base izquierda lateral al borde cardíaco (NO confundas la silueta cardíaca izquierda con consolidación izquierda). Busca activamente opacidades/condensaciones/atelectasias basales derechas o retrocardíacas, derrames y fugas aéreas.
2. CERO JERGA TÉCNICA/SOFTWARE: JAMÁS menciones fases, recortes, filtros, CLAHE, Top-Hat, Gamma, negativo, reglas superpuestas, marcas Y10..Y90, luminancia, canvas, píxeles, IA ni nombres de modelos dentro del informe clínico. Redacta 100% como informe radiológico médico tradicional.
3. CAUTELA DIAGNÓSTICA: Jamás uses "se descarta patología" ni "normal sin alteraciones"; ante ausencia de signos evidentes escribe "Sin hallazgos francos en esta captura; correlacionar con clínica y monitor PACS".
4. PRINCIPIO DE EXCLUSIÓN ("1 LÍNEA = 1 DISPOSITIVO") Y ALCANCE DE DISPOSITIVOS:
   - Documenta ÚNICAMENTE los dispositivos consignados en la solicitud (más TET si VMI/VAFO).
   - JAMÁS dupliques la SOG (ni su cruce en T10–T11) como un PICC inferior, CVU o CAU. Si ya hay un PICC superior detectado, no reportes un segundo PICC inferior sin evidencia inequívoca de un segundo acceso pélvico en VCI derecha (X < 500).
   - Conserva alertas críticas de Fase 1 (en especial TET [ALTO - RIESGO DE EXTUBACIÓN], TET bajo, catéter periférico/clavicular o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]).
5. COHERENCIA CRÍTICA: Todo dispositivo malposicionado/alto/subóptimo y TODA opacidad/consolidación/atelectasia/neumonía focal, derrame o fuga aérea descrita en la sección 4 DEBE aparecer en alertas_criticas_seguridad y en anotaciones_criticas_json.`;

// ============================================================================
// INTERFACES & CONSTANTS
// ============================================================================

export interface PhaseImageInput {
  id?: string;
  label?: string;
  projection?: 'AP' | 'Lateral';
  base64Data: string;
  mimeType?: string;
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

export interface TwoPhaseAnalyzeRequestBody {
  phase?: 1 | 2;
  /** Phase 1 specialized device crops */
  airwayCrop?: string | PhaseImageInput;
  clavicleVcsCrop?: string | PhaseImageInput;
  thoracoAbdominalCrop?: string | PhaseImageInput;
  phase1Images?: Array<string | PhaseImageInput>;
  /** Phase 2 parenchymal & lateral images */
  parenchymaOverview?: string | PhaseImageInput;
  lateralOverview?: string | PhaseImageInput;
  lateralCrop?: string | PhaseImageInput;
  imageBase64?: string | null;
  mimeType?: string;
  assets?: Record<string, string | PhaseImageInput | undefined>;
  images?: Array<string | PhaseImageInput>;
  metricasBasales?: BasalDensityMetricsInput;
  /** Verified Phase 1 JSON result passed into Phase 2 */
  phase1Result?: Record<string, unknown> | null;
  phase1ModelUsed?: string;
  phase1ModelId?: string;
  originalProjectionCount?: number;
  hasLateral?: boolean;
  region?: string;
  context?: ClinicalContextInput;
  [key: string]: unknown;
}

export type MicroPhaseRequestBody = TwoPhaseAnalyzeRequestBody;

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
    /\b(riesgo\s+de\s+(?:monointubaci[oó]n|barotrauma|atelectasia|extubaci[oó]n)|tubo\s+endotraqueal|cat[eé]ter|picc|cvu|cau)\b/i;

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
// GEMINI CLIENT, TRANSPARENT DIAGNOSTICS & MODEL CASCADE (v1beta)
// ============================================================================

class PhaseCascadeError extends Error {
  httpStatus: number;
  attempts: string[];

  constructor(message: string, httpStatus: number, attempts: string[]) {
    super(message);
    this.name = 'PhaseCascadeError';
    this.httpStatus = httpStatus;
    this.attempts = attempts;
  }
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new PhaseCascadeError(
      'Falta la variable de entorno GEMINI_API_KEY en el servidor (Netlify / Node).',
      500,
      []
    );
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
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

function isCascadeFailoverError(err: unknown): {
  shouldFailover: boolean;
  isSaturation: boolean;
  httpStatus: number;
} {
  const { status, apiStatus, message } = extractErrorInfo(err);
  const combined = `${status ?? ''} ${apiStatus ?? ''} ${message}`;

  if (status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate limit/i.test(combined)) {
    return { shouldFailover: true, isSaturation: true, httpStatus: 429 };
  }
  if (
    status === 503 ||
    status === 502 ||
    status === 504 ||
    /503|502|504|UNAVAILABLE|overload|high demand|temporarily unavailable|service unavailable/i.test(
      combined
    )
  ) {
    return { shouldFailover: true, isSaturation: true, httpStatus: status ?? 503 };
  }
  if (status === 404 || /404|NOT_FOUND|not found|is not found/i.test(combined)) {
    return { shouldFailover: true, isSaturation: false, httpStatus: 404 };
  }
  if (status === 400 || /400|INVALID_ARGUMENT/i.test(combined)) {
    return { shouldFailover: true, isSaturation: false, httpStatus: 400 };
  }
  if (status === 500 || /500|INTERNAL/i.test(combined)) {
    return { shouldFailover: true, isSaturation: true, httpStatus: 500 };
  }
  if (/Respuesta JSON vac[ií]a/i.test(message)) {
    return { shouldFailover: true, isSaturation: false, httpStatus: 502 };
  }

  return {
    shouldFailover: false,
    isSaturation: false,
    httpStatus: typeof status === 'number' && status >= 400 && status <= 599 ? status : 500,
  };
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

async function generateWithModelCascade(params: {
  ai: GoogleGenAI;
  phaseNumber: 1 | 2;
  models: readonly string[];
  parts: Part[];
  systemInstruction: string;
  responseSchema: Record<string, unknown>;
}): Promise<{
  parsed: Record<string, unknown>;
  modelId: string;
  modelUsed: string;
}> {
  const { ai, phaseNumber, models, parts, systemInstruction, responseSchema } = params;
  const attemptDetails: string[] = [];
  let lastHttpStatus = 500;
  let lastRawMessage = 'Error desconocido en Gemini API.';

  const requiredKeys = Array.isArray(responseSchema.required)
    ? (responseSchema.required as string[])
    : [];

  for (let idx = 0; idx < models.length; idx++) {
    const modelId = models[idx];
    const hasNext = idx < models.length - 1;
    const isGemma = modelId.startsWith('gemma-');

    try {
      const response = isGemma
        ? await ai.models.generateContent({
            model: modelId,
            contents: {
              parts: [
                {
                  text: `INSTRUCCIONES CLÍNICAS:\n${systemInstruction}\n\nDEVUELVE ÚNICAMENTE UN OBJETO JSON VÁLIDO (SIN MARKDOWN) CON EXACTAMENTE ESTAS CLAVES STRING: ${requiredKeys.join(', ')}.`,
                },
                ...parts,
              ],
            },
          })
        : await ai.models.generateContent({
            model: modelId,
            contents: { parts },
            config: {
              seed: 42,
              systemInstruction,
              responseMimeType: 'application/json',
              responseSchema,
            },
          });

      const parsed = parseJsonModelOutput(response.text);
      if (!parsed) {
        throw new Error(`Respuesta JSON vacía o incompleta del modelo ${modelId}.`);
      }

      return {
        parsed,
        modelId,
        modelUsed: MODEL_DISPLAY_NAMES[modelId] ?? modelId,
      };
    } catch (err: unknown) {
      const info = extractErrorInfo(err);
      const failover = isCascadeFailoverError(err);
      lastHttpStatus = failover.httpStatus;
      lastRawMessage = info.message;

      const attemptLabel = `${modelId} (HTTP ${failover.httpStatus}${info.apiStatus ? ` ${info.apiStatus}` : ''}): ${info.message}`;
      attemptDetails.push(attemptLabel);
      console.warn(`[analyze-radiograph:fase${phaseNumber}] Falló ${attemptLabel}`);

      if (!failover.shouldFailover || !hasNext) {
        break;
      }

      if (failover.isSaturation) {
        await sleep(CASCADE_SATURATION_DELAY_MS);
      }
    }
  }

  const diagnosticMessage =
    attemptDetails.length > 1
      ? `[Fase ${phaseNumber} · HTTP ${lastHttpStatus}] ${lastRawMessage} — Intentos: ${attemptDetails.join(' | ')}`
      : `[Fase ${phaseNumber} · HTTP ${lastHttpStatus}] ${lastRawMessage}`;

  throw new PhaseCascadeError(diagnosticMessage, lastHttpStatus, attemptDetails);
}

function cleanPureBase64(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const stripped = trimmed
    .replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/i, '')
    .replace(/\s+/g, '');
  return stripped.length > 100 ? stripped : null;
}

function extractBase64FromCandidate(candidate: unknown): {
  base64Data: string;
  mimeType?: string;
  cropBox?: [number, number, number, number];
} | null {
  if (!candidate) return null;
  if (typeof candidate === 'string') {
    const clean = cleanPureBase64(candidate);
    return clean ? { base64Data: clean } : null;
  }
  if (typeof candidate === 'object') {
    const obj = candidate as Record<string, unknown>;
    const clean =
      cleanPureBase64(obj.base64Data) ??
      cleanPureBase64(obj.data) ??
      cleanPureBase64(obj.dataUrl) ??
      cleanPureBase64(obj.imageBase64);
    if (!clean) return null;
    const mimeType = typeof obj.mimeType === 'string' && obj.mimeType.trim() ? obj.mimeType.trim() : undefined;
    const cropBox =
      Array.isArray(obj.cropBox) && obj.cropBox.length === 4
        ? (obj.cropBox as [number, number, number, number])
        : undefined;
    return { base64Data: clean, mimeType, cropBox };
  }
  return null;
}

/**
 * Tolerant image resolver for micro-phases 1..7.
 * Searches body.imageBase64, body[specificKey], body[specificKey].base64Data,
 * body.imageAsset, body.assets[specificKey], body.assets[specificKey].base64Data,
 * and body.images[0] (and legacy apClaheOverview on Phase 1), automatically
 * stripping any "data:image/...;base64," header.
 */
export function resolvePhaseImageBase64(
  body: TwoPhaseAnalyzeRequestBody,
  specificKey: string,
  fallbackKeys: string[] = []
): {
  base64Data: string;
  mimeType: string;
  label?: string;
  cropBox?: [number, number, number, number];
} | null {
  const candidates: unknown[] = [
    body[specificKey],
    body.assets?.[specificKey],
    ...fallbackKeys.flatMap((k) => [body[k], body.assets?.[k]]),
    specificKey === 'parenchymaOverview' ? body.imageBase64 : undefined,
    specificKey === 'parenchymaOverview' && Array.isArray(body.images) ? body.images[0] : undefined,
  ];

  for (const candidate of candidates) {
    const extracted = extractBase64FromCandidate(candidate);
    if (extracted) {
      const obj =
        candidate && typeof candidate === 'object' ? (candidate as Record<string, unknown>) : null;
      const label = typeof obj?.label === 'string' && obj.label.trim() ? obj.label.trim() : undefined;
      const mimeType =
        extracted.mimeType ||
        (typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim()
          : 'image/jpeg');
      return {
        base64Data: extracted.base64Data,
        mimeType,
        label,
        cropBox: extracted.cropBox,
      };
    }
  }

  return null;
}

function estimateBase64Bytes(base64: string): number {
  return Math.round((base64.trim().length * 3) / 4);
}

function buildSingleImagePart(base64Data: string, mimeType = 'image/jpeg'): Part {
  return {
    inlineData: {
      mimeType,
      data: base64Data,
    },
  };
}

// ============================================================================
// CONSOLIDATED 2-PHASE HANDLERS (GEMINI 3.5 FREE TIER)
// ============================================================================

// PHASE 1: Vertebral Calibration & Invasive Devices (High-Def Specialized Crops)
async function handlePhase1Devices(
  ai: GoogleGenAI,
  body: TwoPhaseAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const ctx = body.context ?? {};
  const reportedDevices = detectReportedDevices(ctx);
  const reportedSummary =
    reportedDevices.length > 0
      ? reportedDevices.map((d) => d.label).join(', ')
      : 'Dispositivos invasivos consignados';

  const resolvedCrops: Array<{
    key: string;
    label: string;
    base64Data: string;
    mimeType: string;
    cropBox?: [number, number, number, number];
  }> = [];

  const airway = resolvePhaseImageBase64(body, 'airwayCrop');
  if (airway) {
    resolvedCrops.push({
      key: 'airwayCrop',
      label: airway.label || 'Recorte Vía Aérea y TET (y 0–52%, x 12–88%)',
      base64Data: airway.base64Data,
      mimeType: airway.mimeType,
      cropBox: airway.cropBox ?? [0, 120, 520, 880],
    });
  }

  const clavicleVcs = resolvePhaseImageBase64(body, 'clavicleVcsCrop');
  if (clavicleVcs) {
    resolvedCrops.push({
      key: 'clavicleVcsCrop',
      label: clavicleVcs.label || 'Recorte Clavículas y VCS (y 4–58%, x 6–94%)',
      base64Data: clavicleVcs.base64Data,
      mimeType: clavicleVcs.mimeType,
      cropBox: clavicleVcs.cropBox ?? [40, 60, 580, 940],
    });
  }

  const thoracoAbdominal = resolvePhaseImageBase64(body, 'thoracoAbdominalCrop', [
    'tubesDrainCrop',
    'lumbarUmbilicalCrop',
  ]);
  if (thoracoAbdominal) {
    resolvedCrops.push({
      key: 'thoracoAbdominalCrop',
      label:
        thoracoAbdominal.label ||
        'Recorte Continuo SOG, Drenajes y Eje Umbilical/Lumbar (y 6–92%, x 15–88%)',
      base64Data: thoracoAbdominal.base64Data,
      mimeType: thoracoAbdominal.mimeType,
      cropBox: thoracoAbdominal.cropBox ?? [60, 150, 920, 880],
    });
  }

  if (resolvedCrops.length === 0) {
    const list = Array.isArray(body.phase1Images)
      ? body.phase1Images
      : Array.isArray(body.images)
        ? body.images
        : [];
    list.forEach((item, idx) => {
      const extracted = extractBase64FromCandidate(item);
      if (extracted) {
        const obj =
          item && typeof item === 'object' ? (item as unknown as Record<string, unknown>) : null;
        resolvedCrops.push({
          key: typeof obj?.id === 'string' ? obj.id : `crop_${idx + 1}`,
          label:
            typeof obj?.label === 'string' && obj.label.trim()
              ? obj.label.trim()
              : `Recorte de dispositivos ${idx + 1}`,
          base64Data: extracted.base64Data,
          mimeType: extracted.mimeType || 'image/jpeg',
          cropBox: extracted.cropBox,
        });
      }
    });
  }

  if (resolvedCrops.length === 0) {
    return {
      statusCode: 400,
      payload: {
        error:
          '[Fase 1 · HTTP 400] No se recibieron recortes de dispositivos válidos (airwayCrop, clavicleVcsCrop o thoracoAbdominalCrop).',
      },
    };
  }

  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const parts: Part[] = [];
  let totalImageBytes = 0;
  for (const crop of resolvedCrops) {
    totalImageBytes += estimateBase64Bytes(crop.base64Data);
    parts.push({
      text: `[IMAGEN AP · ${crop.label}${crop.cropBox ? ` · Recuadro global 0..1000 [${crop.cropBox.join(',')}]` : ''}]`,
    });
    parts.push(buildSingleImagePart(crop.base64Data, crop.mimeType));
  }

  const prompt = `FASE 1 · CALIBRACIÓN VERTEBRAL Y DISPOSITIVOS INVASIVOS
Antecedentes: Peso ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'N/I'} (1 vértebra ~ ${refVertebral}) · EG ${ctx.edadGestacionalSemanas || 'N/I'} sem · Días vida ${ctx.diasDeVida || 'N/I'} · Soporte ${ctx.soporteRespiratorio || 'Sin apoyo'}.
Dispositivos consignados a evaluar (ALCANCE ESTRICTO): ${reportedSummary}.

INSTRUCCIONES DE LECTURA:
1. Calibra niveles vertebrales usando las marcas Y10..Y90 (clavículas mediales = T1, carina = T4, diafragma derecho = T8–T9, T12, L1–L5) y evalúa calidad técnica (rotación, arcos costales posteriores, penetración).
2. Evalúa en orden estricto:
   - TET (si consignado o VMI/VAFO): mide punta real vs. clavículas (T1) y carina (T4). Si está en C7–T1 marca OBLIGATORIAMENTE [ALTO - RIESGO DE EXTUBACIÓN].
   - SOG/SNG (si consignada): traza continuidad ininterrumpida desde esófago superior (Y < 300), cruce diafragmático T10–T11 hasta cámara gástrica (X > 500) y bloquea sus coordenadas (X, Y) en "sog_trayecto_bloqueado".
   - Clavículas y VCS (si hay PICC/Arrow/Broviac/ECMO): inspecciona DER (X < 500) e IZQ (X > 500) e indica tercio clavicular exacto o nivel VCS/cavoatrial.
   - Eje umbilical/lumbar (si hay CVU/CAU/PRISMA o PICC no visto en clavículas): aplica "1 línea radiopaca = 1 dispositivo". PROHIBIDO clasificar la SOG en T10 hacia cámara gástrica (X > 500) como PICC inferior, CVU o CAU. Todo PICC inferior drena por VCI a la DERECHA de la columna (X < 500) ascendiendo desde pelvis (Y > 750).

Devuelve JSON plano (6 claves STRING):
1. "calidad_tecnica": Rotación, penetración, arcos costales y artefactos observados en los recortes.
2. "mapa_vertebral_y": Referencia vertical Y (0..1000) de C7, clavículas mediales (T1), T2, carina (T4), cúpula diafragmática derecha (T8–T9), T12 y L1–L5.
3. "sog_trayecto_bloqueado": Coordenadas aproximadas (X, Y en 0..1000) del trayecto completo de la SOG/SNG (o "No aplica / sin sonda gástrica identificada.").
4. "evaluacion_dispositivos_fase1": Evaluación detallada de CADA dispositivo consignado con trayecto, lateralidad (DER/IZQ), nivel vertebral/tercio clavicular exacto, clasificación ([ÓPTIMA], [ALTO - RIESGO DE EXTUBACIÓN], [SUBÓPTIMA / POSICIÓN PERIFÉRICA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]) y ajuste sugerido en cm si corresponde.
5. "alertas_dispositivos_fase1": Viñetas con todas las malposiciones, dispositivos altos/subóptimos o no visualizados, o "Sin alertas en dispositivos invasivos."
6. "anotaciones_dispositivos_json": JSON Array global 0..1000 (solo dispositivos malposicionados/altos/subóptimos): [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  parts.push({ text: prompt });

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 1,
    models: PHASE1_MODELS,
    parts,
    systemInstruction: SYS_PHASE1_DEVICES,
    responseSchema: PHASE1_DEVICES_SCHEMA,
  });

  return {
    statusCode: 200,
    payload: {
      phase: 1,
      phaseResult: {
        calidad_tecnica: String(parsed.calidad_tecnica ?? '').trim(),
        mapa_vertebral_y: String(parsed.mapa_vertebral_y ?? '').trim(),
        sog_trayecto_bloqueado:
          String(parsed.sog_trayecto_bloqueado ?? '').trim() ||
          'No aplica / sin sonda gástrica identificada.',
        evaluacion_dispositivos_fase1: String(parsed.evaluacion_dispositivos_fase1 ?? '').trim(),
        alertas_dispositivos_fase1:
          String(parsed.alertas_dispositivos_fase1 ?? '').trim() ||
          'Sin alertas en dispositivos invasivos.',
        anotaciones_dispositivos_json:
          String(parsed.anotaciones_dispositivos_json ?? '[]').trim() || '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: resolvedCrops.length,
        totalImageKB: Math.max(1, Math.round(totalImageBytes / 1024)),
      },
    },
  };
}

// PHASE 2: Parenchymal Tissue Analysis + Lateral + Final Integrated Medical Report
async function handlePhase2ParenchymaAndDictamen(
  ai: GoogleGenAI,
  body: TwoPhaseAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const parenchyma = resolvePhaseImageBase64(body, 'parenchymaOverview', ['overviewCalib']);
  if (!parenchyma) {
    return {
      statusCode: 400,
      payload: {
        error:
          '[Fase 2 · HTTP 400] Falta la panorámica AP en ventana parenquimatosa (parenchymaOverview).',
      },
    };
  }

  const lateral = resolvePhaseImageBase64(body, 'lateralOverview', ['lateralCrop']);
  const ctx = body.context ?? {};
  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const lateralDetected = Boolean(lateral || body.hasLateral);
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
    ? `Tabla Markdown de 4 columnas (| Dispositivo | Trayecto y Nivel Distal | Estado | Conducta |) evaluando ÚNICAMENTE los dispositivos consignados (${reportedDevicesSummary}) integrando los hallazgos exactos de Fase 1 con clasificaciones [ÓPTIMA], [ALTO - RIESGO DE EXTUBACIÓN], [SUBÓPTIMA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]. NO agregues dispositivos no consignados ni dupliques la SOG como catéter vascular.`
    : `Escribe EXACTAMENTE: "${NO_DEVICES_SCOPE_TEXT}"`;

  const basal = body.metricasBasales ?? ctx.metricasBasales;
  const basalCue =
    basal &&
    typeof basal.baseDerechaPromedio === 'number' &&
    typeof basal.baseIzquierdaLateralPromedio === 'number'
      ? `Auditoría basal interna (solo orientación, NO citar cifras en el texto): Base DER=${basal.baseDerechaPromedio}, Base IZQ lateral=${basal.baseIzquierdaLateralPromedio}, Dif(D-I)=${basal.diferenciaDerechaMenosIzquierda ?? 0}. ${basal.interpretacionCuantitativa ?? ''}`
      : '';

  const p1 = body.phase1Result && typeof body.phase1Result === 'object' ? body.phase1Result : null;
  const phase1Block = p1
    ? `RESULTADOS VERIFICADOS DE FASE 1 (DISPOSITIVOS Y CALIBRACIÓN — INTEGRAR SIN DUPLICAR NI CONTRADECIR):
- Calidad técnica inicial: ${String(p1.calidad_tecnica ?? '')}
- Mapa vertebral: ${String(p1.mapa_vertebral_y ?? '')}
- Trayecto SOG bloqueado (1 línea = 1 dispositivo): ${String(p1.sog_trayecto_bloqueado ?? '')}
- Evaluación de dispositivos: ${String(p1.evaluacion_dispositivos_fase1 ?? '')}
- Alertas de dispositivos: ${String(p1.alertas_dispositivos_fase1 ?? '')}
- Anotaciones de dispositivos: ${String(p1.anotaciones_dispositivos_json ?? '[]')}`
    : 'NO SE CONSIGNARON DISPOSITIVOS INVASIVOS EN LA SOLICITUD (omitir búsqueda dirigida de catéteres/sondas y emitir aviso de alcance en sección 3).';

  const parts: Part[] = [
    { text: '[IMAGEN 1 · PROYECCIÓN AP PANORÁMICA · VENTANA PARENQUIMATOSA]' },
    buildSingleImagePart(parenchyma.base64Data, parenchyma.mimeType),
  ];
  let totalImageBytes = estimateBase64Bytes(parenchyma.base64Data);
  let imagesSent = 1;

  if (lateral) {
    totalImageBytes += estimateBase64Bytes(lateral.base64Data);
    imagesSent += 1;
    parts.push({
      text: '[IMAGEN 2 · PROYECCIÓN LATERAL / RAYO HORIZONTAL · EVALUAR SIGNO DE LA COLUMNA T9–T12, ESPACIO RETROESTERNAL Y PROFUNDIDAD AP]',
    });
    parts.push(buildSingleImagePart(lateral.base64Data, lateral.mimeType));
  }

  const prompt = `FASE 2 · ANÁLISIS TISULAR E INTEGRACIÓN DEL DICTAMEN RADIOLÓGICO NEONATAL
ANTECEDENTES CLÍNICOS:
- Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'No informado'} (referencia vertebral: ${refVertebral})
- Edad Gestacional: ${ctx.edadGestacionalSemanas ? `${ctx.edadGestacionalSemanas} semanas` : 'No informada'}
- Días de vida: ${ctx.diasDeVida || 'No informados'}
- Soporte respiratorio: ${ctx.soporteRespiratorio || 'Sin apoyo'}
- Región y proyecciones: ${body.region || 'Tórax y Abdomen'} · ${lateralDetected ? 'AP + Lateral' : 'AP única'}
- Dispositivos invasivos consignados (ALCANCE ESTRICTO): ${reportedDevicesSummary}
${basalCue ? `- ${basalCue}` : ''}

${phase1Block}

INSTRUCCIONES DE SALIDA JSON PLANA (10 CLAVES STRING EN ESPAÑOL RADIOLÓGICO MÉDICO FORMAL — CERO JERGA DE SOFTWARE, FASES NI FILTROS):
1. "nivel_urgencia_global": "Crítico", "Prioritario" o "Seguimiento Habitual" ("Crítico" si TET [ALTO - RIESGO DE EXTUBACIÓN] o bajo, fuga aérea, CAU T10–L2, CVU intracardíaco/portal o alarma GI; al menos "Prioritario" si opacidad/consolidación/atelectasia focal o dispositivo subóptimo).
2. "proyecciones_criticas": "AP", "Lateral", "AP, Lateral" o "Ninguna".
3. "sintesis_ficha_clinica": Prosa técnica estricta de médico radiólogo para ficha clínica electrónica, MÁXIMO 250 PALABRAS (sin Markdown): técnica, dispositivos consignados, hallazgos toracoabdominales clave e impresión diagnóstica.
4. "alertas_criticas_seguridad": Viñetas directas con TODOS los hallazgos accionables (TET alto/bajo, dispositivos malposicionados/subóptimos/no visualizados de Fase 1, fugas aéreas, TODA opacidad/consolidación/atelectasia/neumonía focal basal derecha o retrocardíaca o derrame descrito en sección 4, alarma abdominal/fracturas). Si no hay: "Sin alertas críticas inmediatas en la posición de dispositivos ni fugas aéreas evidentes."
5. "contexto_y_calidad_tecnica": Viñetas claras (proyección, rotación, conteo de arcos costales posteriores derechos sobre diafragma, penetración, artefactos).
6. "evaluacion_dispositivos": ${deviceSectionRule}
7. "hallazgos_toracicos": Viñetas ordenadas: cardiomediastino/ICT (≤0,60) y timo; volumen/simetría; parénquima pulmonar lóbulo por lóbulo contrastando base derecha vs. base izquierda lateral al borde cardíaco${lateralDetected ? ' + Signo de la Columna sobre T9–T12 en proyección lateral' : ''}; pleura, ángulos costofrénicos y fugas aéreas.
8. "hallazgos_abdominales_y_oseos": Viñetas claras de patrón gaseoso intestinal/hígado/signos de alarma abdominal (o "No aplicable: estudio limitado a tórax") y marco óseo/clavículas/partes blandas.
9. "impresion_diagnostica_y_correlacion": 2 a 4 puntos numerados priorizados correlacionando EG, días de vida, peso, soporte respiratorio y conducta sugerida.
10. "anotaciones_criticas_json": STRING JSON Array unificando pines de dispositivos de Fase 1 y hallazgos tisulares críticos/opacidades focales en coordenadas globales 0..1000 sobre proyección original ("AP"${lateralDetected ? '|"Lateral"' : ''}), o "[]". Formato: [{"proyeccion":"AP"${lateralDetected ? '|"Lateral"' : ''},"severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}].`;

  parts.push({ text: prompt });

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 2,
    models: PHASE2_MODELS,
    parts,
    systemInstruction: SYS_PHASE2_FINAL_REPORT,
    responseSchema: FINAL_RESPONSE_SCHEMA,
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
    evaluacionDispositivos = cleanField(parsed.evaluacion_dispositivos, CLINICAL_HUMILITY_PHRASE);

    // Deterministic reconciliation: verify every consigned device appears in section 3 or section 1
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

  const hallazgosToracicos = cleanField(parsed.hallazgos_toracicos, CLINICAL_HUMILITY_PHRASE);
  const impresionDiagnostica = cleanField(
    parsed.impresion_diagnostica_y_correlacion,
    CLINICAL_HUMILITY_PHRASE
  );

  // Merge annotations from Phase 2 with Phase 1 device annotations
  const phase2Annotations = parseCriticalAnnotations(
    parsed.anotaciones_criticas_json,
    lateralDetected
  );
  const phase1Annotations =
    p1 && typeof p1.anotaciones_dispositivos_json === 'string'
      ? parseCriticalAnnotations(p1.anotaciones_dispositivos_json, lateralDetected)
      : [];
  const mergedAnnotations = mergeAnnotationsDeduplicated(phase2Annotations, phase1Annotations);

  // Deterministic urgency escalation if Phase 1 detected high TET risk
  const highTetDetected =
    p1 !== null &&
    /ALTO\s*-\s*RIESGO\s*DE\s*EXTUBACI/i.test(
      `${String(p1.evaluacion_dispositivos_fase1 ?? '')} ${String(p1.alertas_dispositivos_fase1 ?? '')}`
    );
  const baseUrgency = highTetDetected ? 'Crítico' : normalizeUrgency(parsed.nivel_urgencia_global);

  const reconciled = reconcileCriticalPulmonaryFindings({
    alertasSeguridad,
    hallazgosToracicos,
    impresionDiagnostica,
    annotations: mergedAnnotations,
    urgency: baseUrgency,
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

  const phase1ModelLabel =
    typeof body.phase1ModelId === 'string' && body.phase1ModelId.trim()
      ? body.phase1ModelId.trim()
      : typeof body.phase1ModelUsed === 'string' && body.phase1ModelUsed.trim()
        ? body.phase1ModelUsed.trim()
        : '';
  const combinedModelUsed =
    phase1ModelLabel && phase1ModelLabel !== modelId
      ? `${modelUsed} · Dispositivos: ${MODEL_DISPLAY_NAMES[phase1ModelLabel] ?? phase1ModelLabel}`
      : modelUsed;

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
      phase: 2,
      report,
      meta: {
        modelUsed: combinedModelUsed,
        modelId,
        imagesSent,
        totalImageKB: Math.max(1, Math.round(totalImageBytes / 1024)),
        imageTransmissionOk: true,
        lateralIncluded: lateralDetected,
        thinkingLevel: 'STANDARD',
        mediaResolution: 'TWO_PHASE_GEMINI_3_5',
        annotationsCount: criticalAnnotations.length,
        pythonPixelAudit: false,
      },
    },
  };
}

// ============================================================================
// UNIFIED ENTRYPOINT (NETLIFY FUNCTIONS + EXPRESS SERVER)
// ============================================================================

export async function processAnalyzeRadiographRequest(
  body: TwoPhaseAnalyzeRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  try {
    if (!body || typeof body !== 'object') {
      return {
        statusCode: 400,
        payload: { error: '[HTTP 400] Solicitud inválida para análisis radiológico.' },
      };
    }

    const ai = getGeminiClient();

    switch (body.phase) {
      case 1:
        return await handlePhase1Devices(ai, body);
      case 2:
        return await handlePhase2ParenchymaAndDictamen(ai, body);
      default:
        return {
          statusCode: 400,
          payload: {
            error:
              '[HTTP 400] Fase de análisis inválida (se esperaba fase 1 o fase 2). Actualiza la aplicación e inténtalo nuevamente.',
          },
        };
    }
  } catch (error: unknown) {
    const phaseTag = body?.phase ? `Fase ${body.phase}` : 'Solicitud';

    if (error instanceof PhaseCascadeError) {
      console.warn(`[analyze-radiograph] Error final ${phaseTag}:`, error.message);
      return {
        statusCode: error.httpStatus,
        payload: {
          error: error.message,
          httpStatus: error.httpStatus,
          attempts: error.attempts,
        },
      };
    }

    const technical = extractErrorInfo(error);
    const httpStatus =
      typeof technical.status === 'number' && technical.status >= 400 && technical.status <= 599
        ? technical.status
        : 500;
    const exactMessage = `[${phaseTag} · HTTP ${httpStatus}${technical.apiStatus ? ` ${technical.apiStatus}` : ''}] ${technical.message}`;
    console.warn(`[analyze-radiograph] Error final ${phaseTag}:`, exactMessage);
    return {
      statusCode: httpStatus,
      payload: {
        error: exactMessage,
        httpStatus,
      },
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
        error: '[HTTP 405] Método no permitido. Utiliza POST para analizar una radiografía.',
      }),
    };
  }

  const rawEventBody = event?.body
    ? event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : String(event.body)
    : '';

  let body: TwoPhaseAnalyzeRequestBody;
  try {
    body = rawEventBody
      ? (JSON.parse(rawEventBody) as TwoPhaseAnalyzeRequestBody)
      : ({} as TwoPhaseAnalyzeRequestBody);
  } catch {
    return {
      statusCode: 400,
      headers: JSON_HEADERS,
      body: JSON.stringify({
        error: '[HTTP 400] El cuerpo de la solicitud no contiene JSON válido.',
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
