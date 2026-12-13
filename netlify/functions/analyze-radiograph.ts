import { GoogleGenAI, Type, type Part } from '@google/genai';

// Public free-tier Gemini models on v1beta (no thinkingConfig, no per-part mediaResolution)
const VISUAL_MICRO_MODELS = [
  'gemini-2.5-flash-lite',
  'gemini-2.5-flash',
  'gemini-3-flash-preview',
] as const;

const SYNTHESIS_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3-flash-preview',
] as const;

const MODEL_DISPLAY_NAMES: Record<string, string> = {
  'gemini-2.5-flash-lite': 'Gemini 2.5 Flash Lite (Gratuito)',
  'gemini-2.5-flash': 'Gemini 2.5 Flash (Gratuito)',
  'gemini-3-flash-preview': 'Gemini 3 Flash Preview (Respaldo gratuito)',
};

const CASCADE_SATURATION_DELAY_MS = 1500;

const JSON_HEADERS = {
  'Content-Type': 'application/json',
};

// ============================================================================
// FLAT STRING-ONLY SCHEMAS FOR ALL 8 MICRO-PHASES (ZERO 400 SCHEMA ERRORS)
// ============================================================================

const PHASE1_CALIB_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    calidad_tecnica: { type: Type.STRING },
    mapa_vertebral_y: { type: Type.STRING },
  },
  required: ['calidad_tecnica', 'mapa_vertebral_y'],
};

const PHASE2_AIRWAY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    ubicacion_tet_vs_claviculas: { type: Type.STRING },
    clasificacion_tet: { type: Type.STRING },
    conducta_tet: { type: Type.STRING },
    anotaciones_json: { type: Type.STRING },
  },
  required: [
    'ubicacion_tet_vs_claviculas',
    'clasificacion_tet',
    'conducta_tet',
    'anotaciones_json',
  ],
};

const PHASE3_CLAVICLE_VCS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    picc_upper_detected: { type: Type.STRING },
    inspeccion_lado_derecho_y_izquierdo: { type: Type.STRING },
    hallazgos_vasculares_superiores: { type: Type.STRING },
    alertas_vasculares_superiores: { type: Type.STRING },
    anotaciones_json: { type: Type.STRING },
  },
  required: [
    'picc_upper_detected',
    'inspeccion_lado_derecho_y_izquierdo',
    'hallazgos_vasculares_superiores',
    'alertas_vasculares_superiores',
    'anotaciones_json',
  ],
};

const PHASE4_LUMBAR_UMBILICAL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    lower_catheter_detected: { type: Type.STRING },
    continuidad_trayectos_y_lateralidad: { type: Type.STRING },
    hallazgos_lumbares_umbilicales: { type: Type.STRING },
    alertas_lumbares_umbilicales: { type: Type.STRING },
    anotaciones_json: { type: Type.STRING },
  },
  required: [
    'lower_catheter_detected',
    'continuidad_trayectos_y_lateralidad',
    'hallazgos_lumbares_umbilicales',
    'alertas_lumbares_umbilicales',
    'anotaciones_json',
  ],
};

const PHASE5_TUBES_DRAIN_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    sogPathSummary: { type: Type.STRING },
    hallazgos_sondas_y_drenajes: { type: Type.STRING },
    alertas_sondas_y_drenajes: { type: Type.STRING },
    anotaciones_json: { type: Type.STRING },
  },
  required: [
    'sogPathSummary',
    'hallazgos_sondas_y_drenajes',
    'alertas_sondas_y_drenajes',
    'anotaciones_json',
  ],
};

const PHASE6_PARENCHYMA_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    cardiomediastino_y_timo: { type: Type.STRING },
    parenquima_y_pleura: { type: Type.STRING },
    abdomen_y_oseo: { type: Type.STRING },
    alertas_tisulares: { type: Type.STRING },
    anotaciones_json: { type: Type.STRING },
  },
  required: [
    'cardiomediastino_y_timo',
    'parenquima_y_pleura',
    'abdomen_y_oseo',
    'alertas_tisulares',
    'anotaciones_json',
  ],
};

const PHASE7_LATERAL_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    signo_columna_y_parenquima_lateral: { type: Type.STRING },
    espacio_retroesternal_y_fugas: { type: Type.STRING },
    profundidad_ap_dispositivos: { type: Type.STRING },
    alertas_laterales: { type: Type.STRING },
    anotaciones_json: { type: Type.STRING },
  },
  required: [
    'signo_columna_y_parenquima_lateral',
    'espacio_retroesternal_y_fugas',
    'profundidad_ap_dispositivos',
    'alertas_laterales',
    'anotaciones_json',
  ],
};

// Final Phase 8 flat STRING-only schema (9 core fields + EHR synthesis <= 250 words)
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
// HYPER-FOCUSED SYSTEM INSTRUCTIONS PER MICRO-PHASE (~250–400 TOKENS EACH)
// ============================================================================

const SYS_PHASE1_CALIB = `Eres Radiólogo Neonatal experto en UPC. Evalúa SOLO calidad técnica y calibración vertebral usando la regla impresa en la imagen: DER (Paciente) = X<500, IZQ (Paciente) = X>500, y marcas Y10..Y90 (escala 0..1000). Identifica 1ª costilla posterior (T1), extremos mediales claviculares (T1), carina (T4), cúpula diafragmática derecha (T8–T9), 12ª costilla (T12) y cuerpos L1–L5.`;

const SYS_PHASE2_AIRWAY = `Eres Radiólogo Neonatal experto en vía aérea crítica. Evalúa ÚNICAMENTE la tráquea, carina y Tubo Endotraqueal (TET) en el recorte ampliado con regla Y10..Y50.
REGLAS ESTRICTAS:
1. PROHIBIDO asumir por defecto "T2 a 1,5 cm de la carina". Mide la punta radiopaca real del TET respecto a los extremos mediales de las clavículas (T1) y la bifurcación bronquial (carina, T4).
2. Si la punta del TET está a nivel o por encima de las clavículas (C7–T1), clasifícala OBLIGATORIAMENTE como [ALTO - RIESGO DE EXTUBACIÓN] y estima el avance en cm según peso.
3. Si está en T3–T4, a ≤0,5 cm de la carina o en bronquio fuente, clasifícala como [MALPOSICIONADA - ALERTA] y estima el retiro en cm.
4. Solo si la punta está nítidamente bajo clavículas (T1–T2) y >0,5 cm sobre carina clasifícala [ÓPTIMA]. Si no se distingue con certeza declara [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS].`;

const SYS_PHASE3_CLAVICLE_VCS = `Eres Radiólogo Neonatal experto en accesos venosos centrales superiores (PICC/CPC superior, CVC Arrow, Broviac, ECMO).
REGLAS ESTRICTAS:
1. Inspecciona EXPLÍCITAMENTE ambos lados usando la regla impresa: lado DERECHO del paciente = DER (X<500); lado IZQUIERDO del paciente = IZQ (X>500).
2. Sigue el filamento radiopaco fino (1–2 Fr) a través de clavículas, venas subclavias/braquiocefálicas y vena cava superior (VCS). No confundas una sonda esofágica (SOG) en línea media con un catéter vascular.
3. Indica OBLIGATORIAMENTE el lado de ingreso (DER o IZQ) y exactamente en qué tercio clavicular (tercio lateral/anterior, tercio medio o tercio interno) o nivel de VCS/unión cavoatrial (T3–T5 óptimo; ≥T6 intracardíaco alerta) termina la punta distal.
4. En "picc_upper_detected", devuelve EXACTAMENTE "true" si identificas un catéter PICC/CPC ingresando por extremidad superior, cuello, región clavicular, subclavia o VCS; devuelve EXACTAMENTE "false" si NO existe ningún PICC en acceso superior.
5. Clasifica como [ÓPTIMA], [SUBÓPTIMA / POSICIÓN PERIFÉRICA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO EN ACCESO SUPERIOR] (si es PICC y pudiera ser de extremidad inferior).`;

const SYS_PHASE4_LUMBAR_UMBILICAL = `Eres Radiólogo Neonatal experto en catéteres umbilicales (CVU, CAU), PICC de extremidad inferior y PRISMA.
REGLAS ANATÓMICAS OBLIGATORIAS ANTI-CONFUSIÓN:
1. PRINCIPIO DE EXCLUSIÓN ("1 LÍNEA RADIOPACA = 1 DISPOSITIVO"): La línea radiopaca descrita en sogPathSummary ya fue confirmada como Sonda Orogástrica (SOG). Está PROHIBIDO volver a reportar ningún segmento de esa línea (especialmente a nivel de T9–L1) como PICC inferior, CVU o CAU.
2. REGLA DE LA VENA CAVA INFERIOR (VCI): Todo PICC de extremidad inferior (tanto derecha como izquierda) drena hacia la VCI a la DERECHA de la columna vertebral (X < 500) y DEBE verse ascendiendo de forma continua desde la pelvis (Y > 750). Jamás existe un PICC inferior en T10 sobre el lado izquierdo (X > 500).
3. DIFERENCIACIÓN SOG VS. VASCULAR: Una línea que baja desde el tórax superior (Y < 450) cerca de la línea media y cruza el diafragma en T10–T11 curvándose hacia la cámara gástrica (X > 500) es EXCLUSIVAMENTE una SOG/SNG, nunca un catéter vascular. Si no existe un segundo punto de entrada distinto desde pelvis (Y > 750) u ombligo, reporta "lower_catheter_detected": "false" y [NO VISUALIZADO EN EJE LUMBAR].
4. LATERALIDAD INFALIBLE: X<500 = DER (Paciente: hígado, VCI, EID); X>500 = IZQ (Paciente: cámara gástrica, aorta, EII). JAMÁS informes una línea en X>500 como EID ni como PICC en VCI.
   - PICC inferior (1–2 Fr): asciende desde pelvis (Y>750) por VCI derecha (X<500). Óptimo T8–T10; si termina en L1–L5/ilíaca es [SUBÓPTIMA / POSICIÓN PERIFÉRICA BAJA].
   - CVU: asciende desde ombligo por proyección hepática derecha/ductus venoso hasta unión cavoatrial (T8–T9 óptimo; alerta intrahepático/portal o aurícula derecha).
   - CAU: desciende a pelvis (bucle ilíaco) y sube por aorta izquierda (X>500). Óptimo T6–T9 o L3–L4; [MALPOSICIONADA - ALERTA] entre T10 y L2.`;

const SYS_PHASE5_TUBES_DRAIN = `Eres Radiólogo Neonatal experto en sondas enterales y drenajes torácicos. Usa la regla impresa: DER (Paciente) = X<500, IZQ (Paciente) = X>500, y marcas Y10..Y90.
PRINCIPIO DE EXCLUSIÓN ("1 LÍNEA RADIOPACA = 1 DISPOSITIVO"):
- Evalúa la continuidad ininterrumpida de la SOG/SNG desde el estrecho torácico/esófago superior (Y<300), su cruce diafragmático (T10–T11) hasta su curvatura y punta/muesca proximal en cámara gástrica (X>500).
- Entrega OBLIGATORIAMENTE en "sogPathSummary" las coordenadas aproximadas (X, Y en escala 0..1000) del trayecto completo de la SOG (entrada esofágica superior, cruce T10–T11 y punta gástrica) para bloquear su doble conteo como catéter abdominal en lecturas posteriores.
- Drenaje pleural (si fue consignado): hemitórax (DER/IZQ), trayecto, posición de punta/orificios y acodamientos.`;

const SYS_PHASE6_PARENCHYMA = `Eres Radiólogo Neonatal senior. Evalúa ÚNICAMENTE anatomía tisular (NO evalúes catéteres ni TET): cardiomediastino/ICT (≤0,60 en AP), timo, parénquima pulmonar lóbulo por lóbulo, pleura/fugas aéreas, abdomen y marco óseo.
LATERALIDAD: DER (Paciente) = X<500; IZQ (Paciente) = X>500. Contrasta base pulmonar derecha frente a base izquierda lateral al borde cardíaco (NO confundas el corazón izquierdo con consolidación izquierda). Destaca activamente opacidades/condensaciones/atelectasias basales derechas o retrocardíacas, derrames y fugas aéreas. Nunca uses "se descarta..." ni "normal sin alteraciones".`;

const SYS_PHASE7_LATERAL = `Eres Radiólogo Neonatal senior. Evalúa esta proyección Lateral / Rayo Horizontal buscando: Signo de la Columna sobre T9–T12 (consolidación retrocardíaca/basal), neumotórax anterior, neumomediastino/neumopericardio, profundidad anteroposterior de puntas de catéteres (CVU/PICC/TET) y aire libre subdiafragmático anterior.`;

const SYS_PHASE8_SYNTHESIS = `Eres Médico Radiólogo Pediátrico y Neonatal Senior de UPC Neonatal. Integras los hallazgos estructurados de las micro-evaluaciones previas y los antecedentes clínicos en el dictamen médico formal definitivo en español.
REGLAS ABSOLUTAS:
1. LATERALIDAD ESTRICTA: DER (Paciente) = X<500; IZQ (Paciente) = X>500. Coherencia anatómica total entre todas las secciones.
2. CERO JERGA TÉCNICA/SOFTWARE: JAMÁS menciones micro-fases, fases, recortes, filtros, CLAHE, Top-Hat, negativo, reglas superpuestas, marcas Y10..Y90, sogPathSummary, piccUpperDetected, lowerCatheterDetected, luminancia, canvas, píxeles, IA ni modelos. Redacta 100% como informe radiológico médico tradicional.
3. CAUTELA DIAGNÓSTICA: Jamás uses "se descarta patología" ni "normal sin alteraciones"; ante ausencia de signos evidentes escribe "Sin hallazgos francos en esta captura; correlacionar con clínica y monitor PACS".
4. PRINCIPIO DE EXCLUSIÓN ("1 LÍNEA = 1 DISPOSITIVO") Y RECONCILIACIÓN DE CANTIDAD:
   - Documenta ÚNICAMENTE los dispositivos consignados en la solicitud (más TET si VMI/VAFO).
   - JAMÁS dupliques el trayecto de la SOG/SNG (especialmente su cruce diafragmático en T9–T11) como un catéter vascular inferior (PICC/CVU/CAU).
   - Si el clínico marcó una sola casilla de PICC / Epicutáneo y ya existe un PICC superior detectado, NO reportes un segundo PICC inferior salvo que exista evidencia inequívoca de dos catéteres con puntos de entrada independientes (uno superior y otro ascendiendo desde pelvis en VCI derecha).
   - Si el TET está alto (C7–T1), conserva la alerta [ALTO - RIESGO DE EXTUBACIÓN]. Si un dispositivo consignado no se vio con certeza en ninguna zona, declara [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS].
5. COHERENCIA CRÍTICA: Todo dispositivo malposicionado/alto/subóptimo y TODA opacidad/consolidación/atelectasia/neumonía focal, derrame o fuga aérea de la sección 4 DEBE aparecer en alertas_criticas_seguridad y en anotaciones_criticas_json.`;

// ============================================================================
// INTERFACES & CONSTANTS
// ============================================================================

export interface MicroPhaseImageInput {
  id: string;
  phase?: number;
  label: string;
  projection: 'AP' | 'Lateral';
  modality?: string;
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

export interface MicroPhaseRequestBody {
  phase?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
  phaseKey?: string;
  imageBase64?: string | null;
  mimeType?: string;
  cropBox?: [number, number, number, number];
  imageAsset?: MicroPhaseImageInput;
  overviewCalib?: string | MicroPhaseImageInput;
  airwayCrop?: string | MicroPhaseImageInput;
  clavicleVcsCrop?: string | MicroPhaseImageInput;
  lumbarUmbilicalCrop?: string | MicroPhaseImageInput;
  tubesDrainCrop?: string | MicroPhaseImageInput;
  parenchymaOverview?: string | MicroPhaseImageInput;
  lateralCrop?: string | MicroPhaseImageInput;
  apClaheOverview?: string | MicroPhaseImageInput;
  assets?: Record<string, string | MicroPhaseImageInput | undefined>;
  images?: Array<string | MicroPhaseImageInput>;
  metricasBasales?: BasalDensityMetricsInput;
  /** Partial JSON results accumulated from prior active micro-phases */
  priorFindings?: Record<string, Record<string, unknown> | null | undefined>;
  phaseResults?: Record<string, Record<string, unknown> | null | undefined>;
  originalProjectionCount?: number;
  hasLateral?: boolean;
  region?: string;
  context?: ClinicalContextInput;
  [key: string]: unknown;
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
  return new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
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
  phaseNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;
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

  for (let idx = 0; idx < models.length; idx++) {
    const modelId = models[idx];
    const hasNext = idx < models.length - 1;

    try {
      const response = await ai.models.generateContent({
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
  body: MicroPhaseRequestBody,
  specificKey: string
): {
  base64Data: string;
  mimeType: string;
  cropBox?: [number, number, number, number];
} | null {
  const candidates: unknown[] = [
    body.imageBase64,
    body[specificKey],
    body.imageAsset,
    body.assets?.[specificKey],
    Array.isArray(body.images) ? body.images[0] : undefined,
    specificKey === 'overviewCalib' ? body.apClaheOverview : undefined,
  ];

  for (const candidate of candidates) {
    const extracted = extractBase64FromCandidate(candidate);
    if (extracted) {
      const mimeType =
        extracted.mimeType ||
        (typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim()
          : 'image/jpeg');
      const cropBox =
        extracted.cropBox ||
        (Array.isArray(body.cropBox) && body.cropBox.length === 4
          ? (body.cropBox as [number, number, number, number])
          : undefined);
      return {
        base64Data: extracted.base64Data,
        mimeType,
        cropBox,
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

function getPriorFindings(
  body: MicroPhaseRequestBody
): Record<string, Record<string, unknown> | null | undefined> {
  return body.priorFindings ?? body.phaseResults ?? {};
}

function getPriorPhaseBlock(
  body: MicroPhaseRequestBody,
  phaseKey: string,
  aliasKey?: string
): Record<string, unknown> | undefined {
  const pr = getPriorFindings(body);
  const direct = pr[phaseKey];
  if (direct && typeof direct === 'object') return direct;
  if (aliasKey) {
    const alias = pr[aliasKey];
    if (alias && typeof alias === 'object') return alias;
  }
  return undefined;
}

function getVertebralMapSummary(body: MicroPhaseRequestBody): string {
  const p1 = getPriorPhaseBlock(body, 'phase1', 'calib');
  const map = typeof p1?.mapa_vertebral_y === 'string' ? p1.mapa_vertebral_y.trim() : '';
  return map || 'Usar marcas Y10..Y90 en la imagen (1ª costilla/clavículas mediales=T1, carina=T4, diafragma=T8–T9, T12, L1–L5).';
}

function getSogPathSummary(body: MicroPhaseRequestBody): string {
  const p5 = getPriorPhaseBlock(body, 'phase5', 'tubes_drains');
  const summary = typeof p5?.sogPathSummary === 'string' ? p5.sogPathSummary.trim() : '';
  if (summary) return summary;
  const fallback =
    typeof p5?.hallazgos_sondas_y_drenajes === 'string' ? p5.hallazgos_sondas_y_drenajes.trim() : '';
  return fallback;
}

function parseExplicitBooleanFlag(raw: unknown): boolean | null {
  if (typeof raw === 'boolean') return raw;
  const normalized = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (normalized === 'true' || normalized === 'si' || normalized === 'sí' || normalized === '1') {
    return true;
  }
  if (normalized === 'false' || normalized === 'no' || normalized === '0') {
    return false;
  }
  return null;
}

// ============================================================================
// 8 CONDITIONAL MICRO-PHASE HANDLERS
// ============================================================================

// PHASE 1 (Always): Overview Calibration (AP CLAHE + Ruler)
async function handlePhase1(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'overviewCalib');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 1 · HTTP 400] Falta la panorámica AP calibrada (overviewCalib).' },
    };
  }

  const ctx = body.context ?? {};
  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const prompt = `MICRO-FASE 1 · CALIBRACIÓN VERTEBRAL Y CALIDAD TÉCNICA
Región: ${body.region || 'Tórax y Abdomen'} · Estudio: ${body.hasLateral ? 'AP + Lateral' : 'AP única'} · Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'N/I'} (1 vértebra ~ ${refVertebral}).
Devuelve JSON plano (2 claves STRING):
1. "calidad_tecnica": Rotación clavicular/costal, penetración, conteo de arcos costales posteriores sobre cúpula diafragmática derecha (normal 8–9), inspiración y artefactos externos.
2. "mapa_vertebral_y": Coordenadas verticales Y (0..1000 usando las marcas Y10..Y90 de la imagen) de C7, extremos mediales claviculares (T1), T2, carina (T4), cúpula diafragmática derecha (T8–T9), 12ª costilla (T12) y cuerpos L1–L5.`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 1,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE1_CALIB,
    responseSchema: PHASE1_CALIB_SCHEMA,
  });

  return {
    statusCode: 200,
    payload: {
      phase: 1,
      phaseResult: {
        calidad_tecnica: String(parsed.calidad_tecnica ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
        mapa_vertebral_y: String(parsed.mapa_vertebral_y ?? '').trim() || 'Calibración no especificada.',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 2 (Conditional: VMI, VAFO, TET): Airway & Clavicles
async function handlePhase2(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'airwayCrop');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 2 · HTTP 400] Falta el recorte de vía aérea (airwayCrop).' },
    };
  }

  const ctx = body.context ?? {};
  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const box = resolved.cropBox ?? [0, 120, 520, 880];
  const prompt = `MICRO-FASE 2 · VÍA AÉREA Y TET (RECUADRO GLOBAL AP [${box.join(',')}])
Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'N/I'} (1 vértebra ~ ${refVertebral}) · Soporte: ${ctx.soporteRespiratorio || 'VMI/TET'}.
Mapa vertebral previo: ${getVertebralMapSummary(body)}
IMPORTANTE: Prohibido asumir "T2 a 1,5 cm". Compara la punta radiopaca real del TET con los extremos mediales de las clavículas (T1) y la carina (T4) usando las marcas Y. Si está a nivel o sobre clavículas (C7–T1), clasifícalo OBLIGATORIAMENTE como [ALTO - RIESGO DE EXTUBACIÓN].
Devuelve JSON plano (4 claves STRING):
1. "ubicacion_tet_vs_claviculas": Nivel vertebral exacto (C7, T1, T2, T3, T4...), posición respecto a clavículas mediales y distancia estimada sobre carina.
2. "clasificacion_tet": "[ALTO - RIESGO DE EXTUBACIÓN]" | "[ÓPTIMA]" | "[MALPOSICIONADA - ALERTA]" | "[NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]".
3. "conducta_tet": Avance o retiro estimado en cm según peso o verificación directa en PACS.
4. "anotaciones_json": JSON Array global 0..1000 si no es óptimo: [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 2,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE2_AIRWAY,
    responseSchema: PHASE2_AIRWAY_SCHEMA,
  });

  return {
    statusCode: 200,
    payload: {
      phase: 2,
      phaseResult: {
        ubicacion_tet_vs_claviculas: String(parsed.ubicacion_tet_vs_claviculas ?? '').trim(),
        clasificacion_tet:
          String(parsed.clasificacion_tet ?? '').trim() ||
          '[NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]',
        conducta_tet: String(parsed.conducta_tet ?? '').trim(),
        anotaciones_json: String(parsed.anotaciones_json ?? '[]').trim() || '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 3 (Conditional: PICC, Arrow, Broviac, ECMO): Clavicles & SVC
async function handlePhase3(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'clavicleVcsCrop');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 3 · HTTP 400] Falta el recorte clavicular/VCS (clavicleVcsCrop).' },
    };
  }

  const ctx = body.context ?? {};
  const checked = new Set(ctx.dispositivosPresentes ?? []);
  const targets = [
    checked.has('picc') ? 'PICC/CPC (evaluar acceso superior)' : null,
    checked.has('cvc_arrow') ? 'CVC Arrow' : null,
    checked.has('cvc_broviac') ? 'CVC Broviac' : null,
    checked.has('ecmo') ? 'Cánulas ECMO' : null,
  ]
    .filter(Boolean)
    .join(', ');

  const sogSummary = getSogPathSummary(body);
  const sogBlock = sogSummary
    ? `SOG/SNG YA CONFIRMADA (PRINCIPIO DE EXCLUSIÓN — NO REPORTAR COMO CATÉTER VASCULAR): ${sogSummary}`
    : '';

  const box = resolved.cropBox ?? [40, 60, 580, 940];
  const prompt = `MICRO-FASE 3 · CLAVÍCULAS Y VCS (RECUADRO GLOBAL AP [${box.join(',')}])
Dispositivos consignados a rastrear: ${targets || 'Acceso vascular superior'}.
Mapa vertebral previo: ${getVertebralMapSummary(body)}
${sogBlock}
Inspecciona EXPLÍCITAMENTE lado DER (X<500) y lado IZQ (X>500). Reporta en qué tercio clavicular (lateral/anterior, medio o interno) o nivel vertebral de VCS/aurícula derecha se ubica la punta.
Devuelve JSON plano (5 claves STRING):
1. "picc_upper_detected": EXACTAMENTE "true" si identificas un PICC/CPC real ingresando por extremidad superior/clavícula/subclavia/VCS; EXACTAMENTE "false" si NO existe ningún PICC en extremidad superior ni clavículas.
2. "inspeccion_lado_derecho_y_izquierdo": Lectura separada de región supraclavicular/clavicular/subclavia DERECHA (X<500) e IZQUIERDA (X>500).
3. "hallazgos_vasculares_superiores": Trayecto, lado de entrada, tercio clavicular o nivel vertebral exacto de la punta y clasificación ([ÓPTIMA], [SUBÓPTIMA / POSICIÓN PERIFÉRICA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO EN ACCESO SUPERIOR]).
4. "alertas_vasculares_superiores": Viñetas de malposición/subóptimo o "Sin alertas en accesos vasculares superiores."
5. "anotaciones_json": JSON Array global 0..1000 para puntas subóptimas/críticas: [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 3,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE3_CLAVICLE_VCS,
    responseSchema: PHASE3_CLAVICLE_VCS_SCHEMA,
  });

  const hallazgosSuperiores = String(parsed.hallazgos_vasculares_superiores ?? '').trim();
  const inspeccionBilateral = String(parsed.inspeccion_lado_derecho_y_izquierdo ?? '').trim();
  const explicitFlag = parseExplicitBooleanFlag(parsed.picc_upper_detected);
  const notSeenInUpper =
    /NO\s+VISUALIZADO\s+EN\s+ACCESO\s+SUPERIOR|no\s+se\s+(visualiza|identifica|observa)\s+(ning[uú]n\s+)?(picc|cpc|cat[eé]ter\s+percut)/i.test(
      hallazgosSuperiores
    );
  const piccUpperDetected =
    explicitFlag !== null
      ? explicitFlag && !notSeenInUpper
      : checked.has('picc') &&
        !notSeenInUpper &&
        /\b(picc|cpc|clav[ií]cula|subclavia|vcs|braquiocef[aá]lic)/i.test(
          `${inspeccionBilateral} ${hallazgosSuperiores}`
        );

  return {
    statusCode: 200,
    payload: {
      phase: 3,
      phaseResult: {
        piccUpperDetected,
        inspeccion_lado_derecho_y_izquierdo: inspeccionBilateral,
        hallazgos_vasculares_superiores: hallazgosSuperiores,
        alertas_vasculares_superiores:
          String(parsed.alertas_vasculares_superiores ?? '').trim() ||
          'Sin alertas en accesos vasculares superiores.',
        anotaciones_json: String(parsed.anotaciones_json ?? '[]').trim() || '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 4 (Conditional: CVU, CAU, PRISMA, OR PICC when clavicle_vcs reported piccUpperDetected: false): Lumbar & Umbilical Axis
async function handlePhase4(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'lumbarUmbilicalCrop');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 4 · HTTP 400] Falta el recorte lumbar/umbilical (lumbarUmbilicalCrop).' },
    };
  }

  const ctx = body.context ?? {};
  const checked = new Set(ctx.dispositivosPresentes ?? []);
  const p3 = getPriorPhaseBlock(body, 'phase3', 'clavicle_vcs');
  const upperPiccAlreadyDetected = p3?.piccUpperDetected === true;

  const targets = [
    checked.has('cvu') ? 'CVU' : null,
    checked.has('cau') ? 'CAU' : null,
    checked.has('picc') && !upperPiccAlreadyDetected
      ? 'PICC/CPC (evaluar acceso inferior exclusivamente en VCI derecha X<500 ascendiendo desde pelvis Y>750)'
      : null,
    checked.has('prisma') ? 'PRISMA' : null,
  ]
    .filter(Boolean)
    .join(', ');

  const sogSummary = getSogPathSummary(body);
  const sogExclusionBlock = sogSummary
    ? `sogPathSummary PREVIO (BLOQUEO OBLIGATORIO — PRINCIPIO DE EXCLUSIÓN "1 LÍNEA RADIOPACA = 1 DISPOSITIVO"):
"${sogSummary}"
La línea radiopaca descrita en sogPathSummary ya fue confirmada como Sonda Orogástrica (SOG). Está PROHIBIDO volver a reportar ningún segmento de esa línea (especialmente a nivel de T9–L1) como PICC inferior, CVU o CAU.`
    : `PRINCIPIO DE EXCLUSIÓN ("1 LÍNEA RADIOPACA = 1 DISPOSITIVO"): Toda línea que descienda desde el tórax superior (Y<450) cerca de la línea media y cruce el diafragma en T10–T11 curvándose hacia la cámara gástrica (X>500) es EXCLUSIVAMENTE una SOG/SNG, nunca un catéter vascular.`;

  const upperPiccGuard = upperPiccAlreadyDetected
    ? 'RECONCILIACIÓN DE PICC ÚNICO: El PICC consignado ya fue detectado en acceso superior (clavícula/VCS). NO busques ni reportes un segundo PICC inferior salvo evidencia inequívoca de un catéter independiente ascendiendo desde la pelvis (Y>750) por VCI derecha (X<500).'
    : '';

  const box = resolved.cropBox ?? [350, 180, 940, 820];
  const prompt = `MICRO-FASE 4 · EJE LUMBAR Y UMBILICAL T8–L5 (RECUADRO GLOBAL AP [${box.join(',')}])
Dispositivos consignados a rastrear: ${targets || 'Accesos umbilicales/lumbares'}.
Mapa vertebral previo: ${getVertebralMapSummary(body)}
${sogExclusionBlock}
${upperPiccGuard}
REGLAS ANATÓMICAS OBLIGATORIAS:
- REGLA DE LA VCI: Todo PICC de extremidad inferior (derecha o izquierda) drena hacia la VCI a la DERECHA de la columna vertebral (X < 500) y debe verse ascendiendo desde la pelvis (Y > 750). JAMÁS existe un PICC inferior en T10 sobre el lado izquierdo (X > 500).
- DIFERENCIACIÓN SOG VS. VASCULAR: Una línea que baja desde el tórax superior (Y < 450) y cruza T10–T11 hacia cámara gástrica (X > 500) es exclusivamente SOG/SNG. Si no existe un segundo punto de entrada independiente desde pelvis (Y > 750) u ombligo, devuelve "lower_catheter_detected": "false" y [NO VISUALIZADO EN EJE LUMBAR].
Devuelve JSON plano (5 claves STRING):
1. "lower_catheter_detected": EXACTAMENTE "true" solo si existe un catéter vascular inferior real e independiente de la SOG con entrada desde pelvis (Y>750) u ombligo; de lo contrario EXACTAMENTE "false".
2. "continuidad_trayectos_y_lateralidad": Trazado continuo verificado desde entrada pélvica/umbilical (DER X<500 vs IZQ X>500) y exclusión explícita de la SOG.
3. "hallazgos_lumbares_umbilicales": Nivel vertebral exacto (T6–L5) de cada dispositivo vascular inferior confirmado y clasificación ([ÓPTIMA], [SUBÓPTIMA / POSICIÓN PERIFÉRICA BAJA], [MALPOSICIONADA - ALERTA], o [NO VISUALIZADO EN EJE LUMBAR]).
4. "alertas_lumbares_umbilicales": Viñetas de malposición/subóptimo (solo si lower_catheter_detected="true") o "Sin alertas en eje lumbar/umbilical."
5. "anotaciones_json": JSON Array global 0..1000 para puntas subóptimas/críticas (solo si lower_catheter_detected="true"): [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 4,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE4_LUMBAR_UMBILICAL,
    responseSchema: PHASE4_LUMBAR_UMBILICAL_SCHEMA,
  });

  const hallazgosLumbares = String(parsed.hallazgos_lumbares_umbilicales ?? '').trim();
  const explicitLowerFlag = parseExplicitBooleanFlag(parsed.lower_catheter_detected);
  const notSeenInLower = /NO\s+VISUALIZADO\s+EN\s+EJE\s+LUMBAR/i.test(hallazgosLumbares);
  const lowerCatheterDetected =
    explicitLowerFlag !== null ? explicitLowerFlag && !notSeenInLower : !notSeenInLower;

  return {
    statusCode: 200,
    payload: {
      phase: 4,
      phaseResult: {
        lowerCatheterDetected,
        continuidad_trayectos_y_lateralidad: String(
          parsed.continuidad_trayectos_y_lateralidad ?? ''
        ).trim(),
        hallazgos_lumbares_umbilicales: lowerCatheterDetected
          ? hallazgosLumbares
          : hallazgosLumbares || 'Sin catéter vascular inferior independiente visualizado ([NO VISUALIZADO EN EJE LUMBAR]).',
        alertas_lumbares_umbilicales: lowerCatheterDetected
          ? String(parsed.alertas_lumbares_umbilicales ?? '').trim() ||
            'Sin alertas en eje lumbar/umbilical.'
          : 'Sin alertas en eje lumbar/umbilical.',
        anotaciones_json: lowerCatheterDetected
          ? String(parsed.anotaciones_json ?? '[]').trim() || '[]'
          : '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 5 (Conditional: Sonda gástrica, Drenaje pleural, Otros — executed BEFORE vascular phases): Tubes & Drains
async function handlePhase5(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'tubesDrainCrop');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 5 · HTTP 400] Falta el recorte de sondas/drenajes (tubesDrainCrop).' },
    };
  }

  const ctx = body.context ?? {};
  const checked = new Set(ctx.dispositivosPresentes ?? []);
  const targets = [
    checked.has('sonda_gastrica') ? 'Sonda gástrica (SOG/SNG)' : null,
    checked.has('drenaje_pleural') ? 'Drenaje pleural' : null,
    checked.has('otros')
      ? `Otro dispositivo (${(ctx.otrosDispositivos ?? '').trim() || 'especificado'})`
      : null,
  ]
    .filter(Boolean)
    .join(', ');

  const box = resolved.cropBox ?? (checked.has('sonda_gastrica') ? [60, 150, 900, 880] : [250, 100, 850, 900]);
  const prompt = `MICRO-FASE 5 · SONDAS Y DRENAJES — BLOQUEO DE TRAYECTO SOG (RECUADRO GLOBAL AP [${box.join(',')}])
Dispositivos consignados: ${targets || 'Sonda gástrica / Drenaje pleural'}.
Mapa vertebral previo: ${getVertebralMapSummary(body)}
Sigue la continuidad completa de la SOG/SNG desde el estrecho torácico/esófago superior (Y<300), pasando por su cruce diafragmático (T10–T11) hasta la cámara gástrica (X>500). Evalúa punta distal y muesca/orificio lateral proximal.
Devuelve JSON plano (4 claves STRING):
1. "sogPathSummary": Resumen conciso con coordenadas aproximadas (X, Y en escala 0..1000) del trayecto continuo de la SOG desde esófago superior hasta cámara gástrica (ej: "SOG continua: esófago superior (X~500, Y~180) -> cruce diafragmático T10–T11 (X~520, Y~560) -> cámara gástrica (X~650, Y~720)"), o "Sin sonda gástrica identificada." si no aplica/no se observa.
2. "hallazgos_sondas_y_drenajes": Ubicación exacta y clasificación ([ÓPTIMA], [SUBÓPTIMA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]).
3. "alertas_sondas_y_drenajes": Viñetas de alerta o "Sin alertas en sondas ni drenajes."
4. "anotaciones_json": JSON Array global 0..1000 si hay malposición: [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 5,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE5_TUBES_DRAIN,
    responseSchema: PHASE5_TUBES_DRAIN_SCHEMA,
  });

  return {
    statusCode: 200,
    payload: {
      phase: 5,
      phaseResult: {
        sogPathSummary:
          String(parsed.sogPathSummary ?? '').trim() || 'Sin sonda gástrica identificada.',
        hallazgos_sondas_y_drenajes: String(parsed.hallazgos_sondas_y_drenajes ?? '').trim(),
        alertas_sondas_y_drenajes:
          String(parsed.alertas_sondas_y_drenajes ?? '').trim() ||
          'Sin alertas en sondas ni drenajes.',
        anotaciones_json: String(parsed.anotaciones_json ?? '[]').trim() || '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 6 (Always): AP Parenchymal Tissue Analysis + JS Basal Metrics
async function handlePhase6(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'parenchymaOverview');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 6 · HTTP 400] Falta la panorámica AP parenquimatosa (parenchymaOverview).' },
    };
  }

  const ctx = body.context ?? {};
  const basal = body.metricasBasales ?? ctx.metricasBasales;
  const basalCue =
    basal &&
    typeof basal.baseDerechaPromedio === 'number' &&
    typeof basal.baseIzquierdaLateralPromedio === 'number'
      ? `Contraste basal interno (solo orientación): Base DER=${basal.baseDerechaPromedio}, Base IZQ lateral=${basal.baseIzquierdaLateralPromedio}, Dif(D-I)=${basal.diferenciaDerechaMenosIzquierda ?? 0}. ${basal.interpretacionCuantitativa ?? ''}`
      : '';

  const pr = getPriorFindings(body);
  const p1 = pr.phase1 as Record<string, unknown> | undefined;
  const prompt = `MICRO-FASE 6 · ANÁLISIS TISULAR AP (CORAZÓN, PULMÓN, PLEURA, ABDOMEN Y ÓSEO)
Región: ${body.region || 'Tórax y Abdomen'} · EG: ${ctx.edadGestacionalSemanas || 'N/I'} sem · Días vida: ${ctx.diasDeVida || 'N/I'} · Peso: ${ctx.pesoGramos || 'N/I'} g · Soporte: ${ctx.soporteRespiratorio || 'Sin apoyo'}.
Calidad técnica (Fase 1): ${typeof p1?.calidad_tecnica === 'string' ? p1.calidad_tecnica : 'N/I'}
${basalCue}
Devuelve JSON plano (5 claves STRING):
1. "cardiomediastino_y_timo": ICT estimado, bordes cardíacos (signo de la silueta), ápex, timo y centralidad mediastínica.
2. "parenquima_y_pleura": Volumen/simetría, parénquima lóbulo por lóbulo (opacidades/condensaciones/atelectasias basales derechas DER X<500 o retrocardíacas IZQ X>500), ángulos costo/cardiofrénicos, derrames y fugas aéreas.
3. "abdomen_y_oseo": Gas intestinal, hígado/bazo, signos de alarma GI (asas fijas, neumatosis, gas portal, neumoperitoneo) o "No aplicable: estudio limitado a tórax"; clavículas, costillas, vértebras, densidad ósea y partes blandas.
4. "alertas_tisulares": Viñetas con toda opacidad/consolidación/atelectasia/neumonía focal, derrame, fuga aérea, alarma abdominal o fractura; o "Sin hallazgos tisulares críticos inmediatos."
5. "anotaciones_json": JSON Array global 0..1000 con cajas [ymin,xmin,ymax,xmax] para hallazgos tisulares focales: [{"proyeccion":"AP","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 6,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE6_PARENCHYMA,
    responseSchema: PHASE6_PARENCHYMA_SCHEMA,
  });

  return {
    statusCode: 200,
    payload: {
      phase: 6,
      phaseResult: {
        cardiomediastino_y_timo:
          String(parsed.cardiomediastino_y_timo ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
        parenquima_y_pleura:
          String(parsed.parenquima_y_pleura ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
        abdomen_y_oseo:
          String(parsed.abdomen_y_oseo ?? '').trim() || 'No aplicable: estudio limitado a tórax.',
        alertas_tisulares:
          String(parsed.alertas_tisulares ?? '').trim() ||
          'Sin hallazgos tisulares críticos inmediatos.',
        anotaciones_json: String(parsed.anotaciones_json ?? '[]').trim() || '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 7 (Conditional: Lateral / Rayo Horizontal attached)
async function handlePhase7(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const resolved = resolvePhaseImageBase64(body, 'lateralCrop');
  if (!resolved) {
    return {
      statusCode: 400,
      payload: { error: '[Fase 7 · HTTP 400] Falta la proyección lateral (lateralCrop).' },
    };
  }

  const ctx = body.context ?? {};
  const prompt = `MICRO-FASE 7 · PROYECCIÓN LATERAL / RAYO HORIZONTAL
Soporte: ${ctx.soporteRespiratorio || 'Sin apoyo'} · Dispositivos consignados: ${detectReportedDevices(ctx).map((d) => d.label).join(', ') || 'Ninguno'}.
Devuelve JSON plano (5 claves STRING):
1. "signo_columna_y_parenquima_lateral": Signo de la Columna sobre T9–T12, opacidades retrocardíacas/basales y cisuras.
2. "espacio_retroesternal_y_fugas": Neumotórax anterior, neumomediastino, neumopericardio y aire libre subdiafragmático anterior.
3. "profundidad_ap_dispositivos": Profundidad anteroposterior de puntas visibles (CVU/PICC/TET/drenaje) si existen dispositivos consignados.
4. "alertas_laterales": Viñetas de hallazgos críticos en proyección lateral o "Sin alertas adicionales en proyección lateral."
5. "anotaciones_json": JSON Array global 0..1000 en proyección "Lateral": [{"proyeccion":"Lateral","severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}], o "[]".`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 7,
    models: VISUAL_MICRO_MODELS,
    parts: [buildSingleImagePart(resolved.base64Data, resolved.mimeType), { text: prompt }],
    systemInstruction: SYS_PHASE7_LATERAL,
    responseSchema: PHASE7_LATERAL_SCHEMA,
  });

  return {
    statusCode: 200,
    payload: {
      phase: 7,
      phaseResult: {
        signo_columna_y_parenquima_lateral:
          String(parsed.signo_columna_y_parenquima_lateral ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
        espacio_retroesternal_y_fugas:
          String(parsed.espacio_retroesternal_y_fugas ?? '').trim() || CLINICAL_HUMILITY_PHRASE,
        profundidad_ap_dispositivos:
          String(parsed.profundidad_ap_dispositivos ?? '').trim() || 'Sin comentarios adicionales.',
        alertas_laterales:
          String(parsed.alertas_laterales ?? '').trim() ||
          'Sin alertas adicionales en proyección lateral.',
        anotaciones_json: String(parsed.anotaciones_json ?? '[]').trim() || '[]',
      },
      meta: {
        modelId,
        modelUsed,
        imagesSent: 1,
        totalImageKB: Math.max(1, Math.round(estimateBase64Bytes(resolved.base64Data) / 1024)),
      },
    },
  };
}

// PHASE 8 (Always, ZERO images): Final Clinical Synthesis on gemini-2.5-flash
async function handlePhase8(
  ai: GoogleGenAI,
  body: MicroPhaseRequestBody
): Promise<{ statusCode: number; payload: Record<string, unknown> }> {
  const pr = getPriorFindings(body);
  const p1 = pr.phase1 as Record<string, unknown> | undefined;
  const p2 = pr.phase2 as Record<string, unknown> | undefined;
  const p3 = pr.phase3 as Record<string, unknown> | undefined;
  const p4 = pr.phase4 as Record<string, unknown> | undefined;
  const p5 = pr.phase5 as Record<string, unknown> | undefined;
  const p6 = pr.phase6 as Record<string, unknown> | undefined;
  const p7 = pr.phase7 as Record<string, unknown> | undefined;

  if (!p1 || !p6) {
    return {
      statusCode: 400,
      payload: {
        error: '[Fase 8 · HTTP 400] Faltan los resultados previos de Fase 1 y Fase 6 para emitir el dictamen.',
      },
    };
  }

  const ctx = body.context ?? {};
  const refVertebral = getVertebralRefLabel(ctx.pesoGramos);
  const lateralDetected = Boolean(body.hasLateral || p7);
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
    ? `Tabla Markdown de 4 columnas (| Dispositivo | Trayecto y Nivel Distal | Estado | Conducta |) evaluando ÚNICAMENTE los dispositivos consignados (${reportedDevicesSummary}) con clasificaciones [ÓPTIMA], [ALTO - RIESGO DE EXTUBACIÓN], [SUBÓPTIMA], [MALPOSICIONADA - ALERTA] o [NO VISUALIZADO CON CERTEZA - VERIFICAR EN PACS]. NO agregues dispositivos no consignados.`
    : `Escribe EXACTAMENTE: "${NO_DEVICES_SCOPE_TEXT}"`;

  const blocks: string[] = [];
  blocks.push(`[Calidad técnica y referencia vertebral]\n- Calidad: ${String(p1.calidad_tecnica ?? '')}\n- Mapa vertebral: ${String(p1.mapa_vertebral_y ?? '')}`);
  if (p2) {
    blocks.push(
      `[Vía aérea y TET]\n- Relación clavículas/carina: ${String(p2.ubicacion_tet_vs_claviculas ?? '')}\n- Clasificación: ${String(p2.clasificacion_tet ?? '')}\n- Conducta: ${String(p2.conducta_tet ?? '')}\n- Anotaciones: ${String(p2.anotaciones_json ?? '[]')}`
    );
  }
  if (p5) {
    blocks.push(
      `[Sondas y drenajes (trayecto SOG bloqueado)]\n- Trayecto SOG confirmado: ${String(p5.sogPathSummary ?? '')}\n- Hallazgos: ${String(p5.hallazgos_sondas_y_drenajes ?? '')}\n- Alertas: ${String(p5.alertas_sondas_y_drenajes ?? '')}\n- Anotaciones: ${String(p5.anotaciones_json ?? '[]')}`
    );
  }
  if (p3) {
    blocks.push(
      `[Accesos vasculares claviculares y VCS]\n- PICC superior detectado: ${p3.piccUpperDetected === true ? 'SÍ' : p3.piccUpperDetected === false ? 'NO' : 'Indeterminado'}\n- Lado DER/IZQ: ${String(p3.inspeccion_lado_derecho_y_izquierdo ?? '')}\n- Hallazgos: ${String(p3.hallazgos_vasculares_superiores ?? '')}\n- Alertas: ${String(p3.alertas_vasculares_superiores ?? '')}\n- Anotaciones: ${String(p3.anotaciones_json ?? '[]')}`
    );
  }
  if (p4) {
    blocks.push(
      `[Eje lumbar y umbilical]\n- Catéter vascular inferior independiente detectado: ${p4.lowerCatheterDetected === true ? 'SÍ' : p4.lowerCatheterDetected === false ? 'NO' : 'Indeterminado'}\n- Continuidad/lateralidad: ${String(p4.continuidad_trayectos_y_lateralidad ?? '')}\n- Hallazgos: ${String(p4.hallazgos_lumbares_umbilicales ?? '')}\n- Alertas: ${String(p4.alertas_lumbares_umbilicales ?? '')}\n- Anotaciones: ${String(p4.anotaciones_json ?? '[]')}`
    );
  } else if (p3?.piccUpperDetected === true) {
    blocks.push(
      `[Reconciliación de PICC único]\n- El PICC consignado ya fue localizado en acceso superior (clavícula/VCS) y no existen CVU/CAU/PRISMA marcados; NO inventes ni reportes un segundo PICC inferior.`
    );
  }
  blocks.push(
    `[Tejidos AP]\n- Cardiomediastino/timo: ${String(p6.cardiomediastino_y_timo ?? '')}\n- Parénquima/pleura: ${String(p6.parenquima_y_pleura ?? '')}\n- Abdomen/óseo: ${String(p6.abdomen_y_oseo ?? '')}\n- Alertas tisulares: ${String(p6.alertas_tisulares ?? '')}\n- Anotaciones: ${String(p6.anotaciones_json ?? '[]')}`
  );
  if (p7) {
    blocks.push(
      `[Proyección Lateral]\n- Signo de la Columna/parénquima: ${String(p7.signo_columna_y_parenquima_lateral ?? '')}\n- Retroesternal/fugas: ${String(p7.espacio_retroesternal_y_fugas ?? '')}\n- Profundidad AP dispositivos: ${String(p7.profundidad_ap_dispositivos ?? '')}\n- Alertas: ${String(p7.alertas_laterales ?? '')}\n- Anotaciones: ${String(p7.anotaciones_json ?? '[]')}`
    );
  }

  const singlePiccSynthesisRule =
    p3?.piccUpperDetected === true
      ? '\n- RECONCILIACIÓN DE CANTIDAD (OBLIGATORIA): El clínico marcó una sola casilla de PICC / Epicutáneo y ya existe un PICC superior detectado. NO reportes un segundo PICC inferior salvo evidencia inequívoca de dos catéteres con puntos de entrada independientes, y JAMÁS cuentes la SOG en T9–T11 como catéter vascular.'
      : '\n- PRINCIPIO DE EXCLUSIÓN (OBLIGATORIO): 1 línea radiopaca = 1 dispositivo. Jamás reportes el trayecto de la SOG (especialmente a nivel T9–L1) como PICC inferior, CVU o CAU.';

  const synthesisPrompt = `ANTECEDENTES CLÍNICOS DEL RECIÉN NACIDO:
- Peso: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'No informado'} (referencia vertebral: ${refVertebral})
- Edad Gestacional: ${ctx.edadGestacionalSemanas ? `${ctx.edadGestacionalSemanas} semanas` : 'No informada'}
- Días de vida: ${ctx.diasDeVida || 'No informados'}
- Soporte respiratorio: ${ctx.soporteRespiratorio || 'Sin apoyo'}
- Región y proyecciones: ${body.region || 'Tórax y Abdomen'} · ${lateralDetected ? 'AP + Lateral' : 'AP única'}
- Dispositivos invasivos consignados (ALCANCE ESTRICTO): ${reportedDevicesSummary}${singlePiccSynthesisRule}

DATOS CONSOLIDADOS DE LECTURA (USO INTERNO — NO MENCIONAR FASES, FILTROS, RECORTES, REGLAS NI ALGORITMOS EN EL INFORME):
${blocks.join('\n\n')}

SALIDA JSON PLANA (10 claves STRING en español radiológico médico formal):
1. "nivel_urgencia_global": "Crítico", "Prioritario" o "Seguimiento Habitual" ("Crítico" si TET [ALTO - RIESGO DE EXTUBACIÓN] o bajo, fuga aérea, CAU T10–L2, CVU intracardíaco/portal o alarma GI; al menos "Prioritario" si opacidad focal o dispositivo subóptimo).
2. "proyecciones_criticas": "AP", "Lateral", "AP, Lateral" o "Ninguna".
3. "sintesis_ficha_clinica": Prosa técnica estricta de médico radiólogo para ficha clínica electrónica, MÁXIMO 250 PALABRAS (sin Markdown ni jerga de software): técnica, dispositivos consignados, hallazgos clave e impresión diagnóstica.
4. "alertas_criticas_seguridad": Viñetas directas con TODOS los hallazgos accionables (TET alto/bajo, dispositivos malposicionados/subóptimos/no visualizados, fugas aéreas, TODA opacidad/consolidación/atelectasia/neumonía focal o derrame descrito en sección 4, alarma abdominal/fracturas). Si no hay: "Sin alertas críticas inmediatas en la posición de dispositivos ni fugas aéreas evidentes."
5. "contexto_y_calidad_tecnica": Viñetas claras (proyección, rotación, arcos costales posteriores derechos, penetración, artefactos).
6. "evaluacion_dispositivos": ${deviceSectionRule}
7. "hallazgos_toracicos": Viñetas ordenadas (cardiomediastino/ICT/timo, volumen/simetría, parénquima lóbulo por lóbulo${lateralDetected ? ' + Signo de la Columna en lateral' : ''}, pleura/ángulos y fugas aéreas).
8. "hallazgos_abdominales_y_oseos": Viñetas claras de abdomen (o "No aplicable: estudio limitado a tórax") y marco óseo/partes blandas.
9. "impresion_diagnostica_y_correlacion": 2 a 4 puntos numerados priorizados correlacionando EG, días de vida, peso, soporte y conducta sugerida.
10. "anotaciones_criticas_json": STRING JSON Array unificando todas las coordenadas válidas (0..1000) de dispositivos malposicionados/subóptimos y hallazgos críticos/opacidades focales en proyección original ("AP"${lateralDetected ? '|"Lateral"' : ''}), o "[]". Formato: [{"proyeccion":"AP"${lateralDetected ? '|"Lateral"' : ''},"severidad":"critico"|"suboptimo","titulo":"máx 45 car","detalle":"máx 90 car","punto_x":0..1000,"punto_y":0..1000,"caja":[ymin,xmin,ymax,xmax]}].`;

  const { parsed, modelId, modelUsed } = await generateWithModelCascade({
    ai,
    phaseNumber: 8,
    models: SYNTHESIS_MODELS,
    parts: [{ text: synthesisPrompt }],
    systemInstruction: SYS_PHASE8_SYNTHESIS,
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

  // Merge annotations from Phase 8 with all valid upstream micro-phase annotations (Phases 2..7)
  // Skip phase4 annotations when lowerCatheterDetected === false to prevent phantom lower-PICC pins
  const phase8Annotations = parseCriticalAnnotations(
    parsed.anotaciones_criticas_json,
    lateralDetected
  );
  const upstreamAnnotations: ParsedCriticalAnnotation[] = [];
  for (const key of ['phase2', 'phase5', 'phase3', 'phase4', 'phase6', 'phase7'] as const) {
    const block = pr[key] as Record<string, unknown> | undefined;
    if (key === 'phase4' && block?.lowerCatheterDetected === false) {
      continue;
    }
    if (block && typeof block.anotaciones_json === 'string') {
      upstreamAnnotations.push(...parseCriticalAnnotations(block.anotaciones_json, lateralDetected));
    }
  }
  const mergedAnnotations = mergeAnnotationsDeduplicated(phase8Annotations, upstreamAnnotations);

  // Deterministic pulmonary coherence guard + high TET urgency escalation
  const baseUrgency =
    p2 && /ALTO\s*-\s*RIESGO\s*DE\s*EXTUBACI/i.test(String(p2.clasificacion_tet ?? ''))
      ? 'Crítico'
      : normalizeUrgency(parsed.nivel_urgencia_global);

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
      phase: 8,
      report,
      meta: {
        modelUsed,
        modelId,
        imagesSent: 0,
        imageTransmissionOk: true,
        lateralIncluded: lateralDetected,
        thinkingLevel: 'STANDARD',
        mediaResolution: 'MICRO_PHASE_8_STAGE',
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
  body: MicroPhaseRequestBody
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
        return await handlePhase1(ai, body);
      case 2:
        return await handlePhase2(ai, body);
      case 3:
        return await handlePhase3(ai, body);
      case 4:
        return await handlePhase4(ai, body);
      case 5:
        return await handlePhase5(ai, body);
      case 6:
        return await handlePhase6(ai, body);
      case 7:
        return await handlePhase7(ai, body);
      case 8:
        return await handlePhase8(ai, body);
      default:
        return {
          statusCode: 400,
          payload: {
            error:
              '[HTTP 400] Micro-fase de análisis inválida (se esperaba fase 1..8). Actualiza la aplicación e inténtalo nuevamente.',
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

  let body: MicroPhaseRequestBody;
  try {
    body = rawEventBody
      ? (JSON.parse(rawEventBody) as MicroPhaseRequestBody)
      : ({} as MicroPhaseRequestBody);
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
