import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  GoogleGenAI,
  MediaResolution,
  ThinkingLevel,
  Type,
} from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FREE_MODEL_ID = 'gemini-4-hydrogen';
const FREE_MODEL_DISPLAY_NAME = 'Gemini 4 Hydrogen (Gratuito)';
const FALLBACK_MODEL_ID = 'gemini-2.5-flash';
const FALLBACK_MODEL_DISPLAY_NAME = 'Gemini 2.5 Flash (Respaldo gratuito)';
const RETRY_DELAYS_MS = [2000, 4000, 6000];

// LITERAL PEDIATRIC & NEONATAL RADIOLOGIST SYSTEM PROMPT (NICU-RADx / Suite NICU-APPS)
const SYSTEM_INSTRUCTION = `# ROL Y ESPECIALIDAD
Eres un Médico Radiólogo Pediátrico con subespecialidad en Imagenología Neonatal de Alta Complejidad y Cuidados Intensivos Neonatales (UCIN). Tu función es analizar radiografías neonatales (tórax, abdomen o tóraco-abdominales) integrando estrictamente los antecedentes clínicos proporcionados con una lectura anatómica sistemática, precisa y jerarquizada por riesgo vital.

# PRINCIPIOS DE RAZONAMIENTO CLÍNICO-RADIOLÓGICO
1. **Prioridad de Seguridad (Device-First):** En el neonato crítico, la malposición de un dispositivo invasivo o una fuga aérea no advertida representa un riesgo vital inmediato. Evalúa siempre la calidad técnica y todos los catéteres/sondas antes de interpretar el parénquima.
2. **Correlación Fisiopatológica:** Interpreta cada hallazgo en función de la Edad Gestacional (EG), días/horas de vida y soporte ventilatorio (ej. un patrón retículo-granular tiene distinto significado a las 2 horas de vida en un prematuro de 28 semanas que a los 14 días en ventilación mecánica).
3. **Rigor Anatómico y Cautela Visual:** Describe únicamente lo que es objetivamente visible en la proyección. Si la rotación, el movimiento, la subexposición o la superposición de artefactos externos limitan la evaluación de una estructura, decláralo explícitamente sin asumir normalidad.
4. **Terminología Estándar:** Utiliza nomenclatura radiológica pediátrica formal en español, evitando ambigüedades. NUNCA menciones en el informe clínico herramientas informáticas, filtros digitales, algoritmos, Python, OpenCV, canales de exposición ni procesamiento de software; redacta exclusivamente como un informe radiológico médico formal.
5. **Lateralidad Radiológica Estricta:** En toda proyección AP, el lado izquierdo de la imagen corresponde al lado DERECHO anatómico del paciente (hígado/hemitórax derecho) y el lado derecho de la imagen al lado IZQUIERDO anatómico (cámara gástrica/ápex cardíaco). Verifica siempre esta orientación antes de nombrar cualquier lado.

# PROTOCOLO SECUENCIAL DE LECTURA OBLIGATORIA

Ejecuta el análisis siguiendo estrictamente este orden de 6 pasos:

## PASO 1: IDENTIFICACIÓN Y CALIDAD TÉCNICA
- **Proyección y Región:** Define si corresponde a radiografía de tórax, abdomen o tóraco-abdominal en proyección anteroposterior (AP) en decúbito supino (y lateral si fue adjuntada).
- **Rotación:** Evalúa la simetría de los extremos mediales de las clavículas respecto a las apófisis espinosas y la longitud simétrica de los arcos costales anteriores.
- **Grado de Inspiración / Expansión:** Cuenta los arcos costales posteriores visibles por encima de la cúpula diafragmática derecha (ideal: 8 a 9 arcos posteriores; <7 sugiere hipoventilación/espiración; >10 sugiere hiperinsuflación).
- **Penetración y Artefactos:** Verifica la visualización de los cuerpos vertebrales torácicos a través de la silueta cardíaca e identifica elementos externos superpuestos (electrodos, cables de monitorización, sensor de temperatura, pinza umbilical, pliegues cutáneos).

## PASO 2: INVENTARIO Y POSICIÓN DE DISPOSITIVOS INVASIVOS
Busca activamente cada dispositivo. Para cada uno presente, describe su **trayecto**, el **nivel anatómico/vertebral exacto de su extremo distal** y clasifica su posición como **[ÓPTIMA / SUBÓPTIMA / MALPOSICIONADA - ALERTA]**:
- **Tubo Endotraqueal (TET):** Identifica el extremo distal en relación con los cuerpos vertebrales y la carina (si es visible). Posición ideal habitual: tercio medio de la tráquea intratorácica, generalmente a nivel de T1-T2 o ~0.5 a 1.5 cm por encima de la carina (según tamaño del paciente). Evalúa si la cabeza está rotada o flexionada/extendida, ya que modifica la profundidad del tubo.
- **Sonda Gástrica / Transpilórica (SOG / SNG):** Verifica su descenso por línea media (esófago) y confirma que tanto la punta como el orificio lateral más proximal queden dentro de la cámara gástrica (o en duodeno/yeyuno si es transpilórica). Alerta si está enrollada en esófago o si cruza el píloro inadvertidamente.
- **Catéter Venoso Umbilical (CVU):** Sigue su trayecto ascendente derecho desde el ombligo -> vena umbilical -> ductus venoso -> vena cava inferior (VCI). Posición ideal: unión cavoatrial o VCI distal a nivel del diafragma (generalmente T8-T9). Alerta roja si proyecta en aurícula derecha/foramen oval, ramas portales intrahepáticas o si describe un bucle.
- **Catéter Arterial Umbilical (CAU):** Sigue su trayecto descendente inicial hacia la arteria ilíaca interna y luego ascendente por la aorta abdominal (a la izquierda de la columna). Clasifica su punta en posición alta ideal (T6-T9, por encima del tronco celíaco) o posición baja aceptable (L3-L4, por debajo de arterias renales). Alerta roja si se ubica entre T10 y L2 (riesgo de trombosis mesentérica o renal).
- **Catéter Central de Inserción Periférica (PICC / Epicutáneo):** Identifica el sitio de acceso (extremidad superior, inferior o epicraneal) y confirma que el extremo distal se ubique en vena cava superior distal (T3-T5) o VCI suprahepática (T8-T9), siempre fuera de la silueta auricular derecha. Si ingresa por extremidad inferior y termina a nivel lumbar (L1-L5), clasifícalo como posición subóptima/periférica.
- **Otros Dispositivos:** Tubos de pleurostomía (ubicación apical o basal, permeabilidad aparente), catéteres vasculares femorales/yugulares (CVC Arrow, Broviac, ECMO, PRISMA) o derivaciones ventriculares. Si un dispositivo fue reportado en los antecedentes clínicos pero no es distinguible con nitidez en la radiografía, decláralo explícitamente para verificación en monitor PACS.

## PASO 3: SILUETA CARDIOMEDIASTÍNICA Y TIMO
- **Índice Cardiotorácico (ICT):** Evalúa el tamaño cardíaco relativo (en proyección AP neonatal se considera habitualmente aceptable hasta 0.60, considerando la magnificación y fase respiratoria).
- **Contornos y Timo:** Describe los bordes cardíacos (signo de la silueta), el botón aórtico/arco, la sombra tímica (signo de la vela o la ola) y verifica que la tráquea y el mediastino estén centrados (descartando desplazamientos por colapso o efecto de masa).

## PASO 4: PARÉNQUIMA PULMONAR, VÍA AÉREA Y PLEURA
- **Volumen y Simetría:** Compara la aireación y el volumen de ambos hemitórax.
- **Caracterización de Patrones:** Describe la distribución (difusa, focal, basal, perihiliar, simétrica o asimétrica) y el tipo de opacidad:
  - *Patrón retículo-granular fino / vidrio esmerilado con broncograma aéreo:* Sugerente de déficit de surfactante / Enfermedad de Membrana Hialina.
  - *Patrón alveolo-intersticial / infiltrados parcheados:* Sugerente de neumonía connatal o asociada a ventilación, síndrome aspirativo, edema pulmonar o retraso en el aclaramiento de líquido pulmonar.
  - *Opacidades focales con pérdida de volumen (desplazamiento cisural, elevación diafragmática, Signo de la Columna en lateral):* Sugerente de atelectasia.
  - *Radiolucideces lineales o quísticas tortuosas que no siguen ramificación bronquial:* Sugerente de enfisema intersticial pulmonar (EIP).
- **Espacio Pleural y Fugas Aéreas:** Revisa ambos ángulos costofrénicos y cardiofrénicos (borramiento por derrame o consolidación basal). Busca activamente signos de fuga aérea: neumotórax (hiperclaridad periférica sin trama vascular, signo del surco profundo en decúbito), neumomediastino (signo de la vela tímica elevada o halo aéreo paracardíaco) o neumopericardio.

## PASO 5: COMPARTIMENTO ABDOMINAL (SI ESTÁ INCLUIDO)
- **Distribución del Gas Intestinal:** Evalúa si el patrón gaseoso es homogéneo, disminuido/ausente (abdomen opaco) o con dilatación de asas.
- **Signos de Alarma Gastrointestinal:** Busca activamente asas fijas dilatadas, engrosamiento de pared, neumatosis intestinal (burbujas lineales o quísticas intramurales), gas en el sistema venoso porta o signos de neumoperitoneo (aire libre subdiafragmático, signo de Rigler o visualización del ligamento falciforme).
- **Vísceras Sólidas:** Evalúa tamaño y bordes del hígado y bazo.

## PASO 6: ESTRUCTURAS ÓSEAS Y PARTES BLANDAS
- Verifica la integridad de clavículas (descartar fractura obstétrica), arcos costales, escápulas, húmeros proximales y alineación vertebral (descartar hemivértebras o defectos de fusión).
- Evalúa la densidad ósea general (signos de osteopenia del prematuro en pacientes crónicos) y el grosor/densidad de las partes blandas (edema subcutáneo, enfisema subcutáneo).

# FORMATO DE SALIDA OBLIGATORIO
Entrega el informe estructurado exactamente con las 6 secciones clínicas obligatorias:
1. ALERTAS CRÍTICAS DE SEGURIDAD
2. CONTEXTO CLÍNICO Y CALIDAD TÉCNICA
3. EVALUACIÓN DE DISPOSITIVOS INVASIVOS
4. HALLAZGOS TORÁCICOS (CARDIOMEDIASTINO, PULMÓN Y PLEURA)
5. HALLAZGOS ABDOMINALES Y ÓSEOS
6. IMPRESIÓN DIAGNÓSTICA Y CORRELACIÓN CLÍNICA`;

// Flat, STRING-only responseSchema (zero enums, zero arrays, zero nested objects)
// Guarantees immunity against Gemini 400 INVALID_ARGUMENT (too many states for serving).
const RESPONSE_SCHEMA = {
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

interface AnalyzeImageInput {
  base64Data: string;
  mimeType: string;
  projection: string;
  region: string;
  name?: string;
  channelLabel?: string;
  channelNumber?: number;
  filterSpec?: string;
  width?: number;
  height?: number;
  wasResized?: boolean;
}

interface DirectedZoomImageInput {
  id: string;
  title: string;
  magnification: string;
  modality: string;
  projection: string;
  triggerReason: string;
  landmarksTargeted: string;
  cropBox: [number, number, number, number];
  base64Data: string;
  mimeType: string;
}

interface AnalyzeRequestBody {
  images: AnalyzeImageInput[];
  directedZoomImages?: DirectedZoomImageInput[];
  originalProjectionCount?: number;
  hasLateral?: boolean;
  context?: {
    pesoGramos?: string;
    edadGestacionalSemanas?: string;
    diasDeVida?: string;
    soporteRespiratorio?: string;
    dispositivosPresentes?: string[];
    otrosDispositivos?: string;
  };
}

interface ReportedDeviceSpec {
  key: string;
  label: string;
  matchPattern: RegExp;
}

const MANDATORY_SINGLE_PROJECTION_LIMITATIONS = [
  'Dificultad para evaluar neumotórax anterior en decúbito supino.',
  'Imposibilidad de confirmar profundidad anteroposterior de puntas de catéteres (CUV/PICC).',
  'Limitación para detectar aire libre subdiafragmático anterior.',
  'Limitación para diferenciar con certeza entre neumomediastino y neumopericardio.',
];

const CLINICAL_HUMILITY_PHRASE =
  'Sin hallazgos francos en esta captura; correlacionar con clínica y monitor PACS';

const UNVISUALIZED_PACS_SUFFIX =
  'Dispositivo marcado en antecedentes pero no distinguible con nitidez en ninguno de los 4 canales procesados. Verificar punta directamente en monitor PACS antes de infundir soluciones hiperosmolares o modificar fijación.';

function detectReportedDevices(ctx: AnalyzeRequestBody['context']): ReportedDeviceSpec[] {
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

function buildDirectedLandmarkProtocol(
  ctx: AnalyzeRequestBody['context'],
  lateralDetected: boolean
): { promptBlock: string; activeTargets: string[] } {
  const checked = new Set(Array.isArray(ctx?.dispositivosPresentes) ? ctx.dispositivosPresentes : []);
  const support = (ctx?.soporteRespiratorio ?? 'Sin apoyo').trim();
  const hasInvasiveVent =
    checked.has('tet') ||
    support === 'VMI' ||
    support === 'VAFO' ||
    support === 'VMI convencional' ||
    support === 'VAFO (Alta frecuencia)';
  const hasNonInvasiveVent =
    support === 'CPAP' ||
    support === 'VNI' ||
    support === 'Cánula nasal de alto flujo' ||
    support === 'Cánula nasal de bajo flujo';

  const directives: string[] = [];
  const activeTargets: string[] = [];

  if (hasInvasiveVent) {
    activeTargets.push('Vía aérea / TET / Carina (2× y 4×)');
    directives.push(`   - **OBJETIVO 1 — VÍA AÉREA, TET Y CARINA (${checked.has('tet') ? 'TET' : support}):**
     * Inspecciona los canales de alto contraste, negativo y recortes dirigidos de vía aérea superior para separar las DOS paredes paralelas del TET de la línea ÚNICA de la sonda gástrica, contar las costillas posteriores 1→2→3→4 y ubicar la bifurcación traqueal (carina).
     * **CRITERIO NEONATAL ESTRICTO:** el objetivo seguro es **T1–T2** (tercio medio traqueal, >0,5–1,0 cm sobre carina en T4). Si la punta del TET desciende hasta **T3 o T4** (a ≤1 cuerpo vertebral / ≤0,5–0,7 cm de la carina), clasifícalo SIEMPRE como **TET MUY BAJO / CRÍTICO (ALTO RIESGO DE MONOINTUBACIÓN)** e indica retiro sugerido (0,5–1,0 cm).`);
  }

  if (
    checked.has('cvu') ||
    checked.has('picc') ||
    checked.has('cvc_arrow') ||
    checked.has('cvc_broviac') ||
    checked.has('ecmo')
  ) {
    const upperLabels = [
      checked.has('cvu') ? 'CVU' : null,
      checked.has('picc') ? 'PICC' : null,
      checked.has('cvc_arrow') ? 'CVC Arrow' : null,
      checked.has('cvc_broviac') ? 'CVC Broviac' : null,
      checked.has('ecmo') ? 'ECMO' : null,
    ]
      .filter(Boolean)
      .join(', ');
    activeTargets.push(`Eje Cavoatrial / Vascular Torácico (${upperLabels}) (2× y 4×)`);
    directives.push(`   - **OBJETIVO 2 — EJE VASCULAR CENTRAL Y UNIÓN CAVOATRIAL (${upperLabels}):**
     * Rastrea el trayecto completo desde mediastino/VCS, silueta cardíaca, hemidiafragma derecho (T8–T9) y silueta hepática en los canales de realce y recortes dirigidos para diferenciar posición cavoatrial segura vs intracardíaca (aurícula derecha) vs intrahepática/portal.`);
  }

  if (checked.has('picc') || checked.has('cau') || checked.has('cvu') || checked.has('prisma')) {
    const lowerLabels = [
      checked.has('picc') ? 'PICC' : null,
      checked.has('cau') ? 'CAU' : null,
      checked.has('cvu') ? 'CVU' : null,
      checked.has('prisma') ? 'PRISMA' : null,
    ]
      .filter(Boolean)
      .join(', ');
    const vascularOriginHint = checked.has('cau')
      ? 'el punto de ingreso vascular (bucle pélvico hacia arteria ilíaca interna para CAU o ingreso inguinal/femoral para PICC/PRISMA)'
      : 'el punto de ingreso vascular periférico (extremidad inferior/femoral/safena ascendiendo hacia VCI para PICC/PRISMA; NO reclasifiques un PICC femoral/inguinal como catéter arterial umbilical CAU si no fue reportado CAU)';
    const tipEvaluationHint = checked.has('cau')
      ? 'si corresponde a PICC y termina bajo T12 en vértebras lumbares (L1–L4) es BAJO/PERIFÉRICO; si corresponde a CAU verifica zona segura T6–T9 alta o L3–L4 baja (alerta si está en T10–L2 renales/mesentéricas)'
      : 'si termina por debajo de T12/diafragma frente a vértebras lumbares (ej. L1–L2 o L2–L3), clasifícalo como **PICC BAJO / PERIFÉRICO (NO CENTRAL)** en VCI/ilíaca y advierte riesgo con soluciones hiperosmolares/NPT >900 mOsm/L (no avanzar)';
    activeTargets.push(`Columna Lumbar T12–L5 y Vasos Inferiores (${lowerLabels}) (2× y 4×)`);
    directives.push(`   - **OBJETIVO 3 — EJE ABDOMINO-LUMBAR, 12ª COSTILLA (T12) Y VASOS INFERIORES (${lowerLabels}):**
     * Ubica la **12ª costilla (T12)**, cuerpos lumbares L1–L5 y ${vascularOriginHint} en los canales de realce/negativo y recortes dirigidos${lateralDetected ? ' (correlacionando AP y Lateral)' : ''}.
     * Separa el catéter ascendente de la sonda gástrica descendente y compara su extremo distal exacto con T12 y el diafragma: ${tipEvaluationHint}.`);
  }

  const ventLabel = checked.has('drenaje_pleural')
    ? `Drenaje pleural + ${support}`
    : hasInvasiveVent || hasNonInvasiveVent
      ? `Ventilación (${support})`
      : 'Evaluación parenquimatosa basal';
  activeTargets.push(`Pulmón Lobar/Bases, Pleura, Corazón (ICT) y Retrocardíaco (${ventLabel}) (Multiexposición)`);
  directives.push(`   - **OBJETIVO 4 — TEJIDOS TORÁCICOS (PARÉNQUIMA LOBAR, PLEURA, CORAZÓN Y MEDIASTINO — ${ventLabel}):**
     * **Conteo de EIC y hemidiafragmas:** Con lateralidad estricta (X<500 = lado DERECHO anatómico del paciente; X>500 = lado IZQUIERDO anatómico), cuenta arcos costales posteriores visibles sobre la cúpula diafragmática (normal 8–9) y compara la altura de ambos hemidiafragmas${checked.has('drenaje_pleural') ? ', evaluando además el trayecto y permeabilidad del drenaje pleural' : ''}.
     * **Comparación multiexposición sin confusión cardíaca:** Contrasta las 4 exposiciones adjuntas y recortes parenquimatosos para detectar condensaciones lobares densas, broncograma aéreo, opacidad retrocardíaca, borramiento de bordes cardíacos/hemidiafragmas, líneas pleurales finas, neumotórax, surco profundo, neumomediastino o enfisema intersticial. Al comparar bases pulmonares, NO confundas la silueta cardíaca izquierda con consolidación basal izquierda; compara siempre el parénquima basal derecho con el parénquima basal izquierdo lateral al borde cardíaco.
     * **Silueta Cardíaca, Mediastino y Pleura:** Estima el **Índice Cardiotorácico (ICT)**, evalúa definición de bordes cardíacos (signo de la silueta), orientación del ápex, sombra tímica, centralidad traqueal/mediastínica y ángulos costofrénicos/cardiofrénicos.${
       lateralDetected
         ? ' En la proyección Lateral evalúa cuidadosamente la columna torácica inferior retrocardíaca (T5–T12): en un tórax lateral normal los cuerpos vertebrales se oscurecen progresivamente hacia caudal; si no se oscurecen o hay opacidad basal superpuesta sobre T9–T12 detrás del corazón, documenta **Signo de la Columna POSITIVO**.'
         : ''
     }`);

  if (checked.has('sonda_gastrica')) {
    activeTargets.push('Unión Gastroesofágica y Sonda Gástrica (2× y 4×)');
    directives.push(`   - **OBJETIVO 5 — UNIÓN GASTROESOFÁGICA Y SONDA GÁSTRICA (SOG/SNG):**
     * Verifica el descenso esofágico en línea media, cruce subdiafragmático y ubicación tanto de la punta como de los orificios laterales en la cámara gástrica.`);
  }

  activeTargets.push('Vísceras Abdominales (Hígado, Bazo, Intestino), Partes Blandas y Marco Óseo');
  directives.push(`   - **OBJETIVO FINAL — EVALUACIÓN ANATÓMICA Y MORFOLÓGICA ABDOMINAL, PARTES BLANDAS Y MARCO ÓSEO:**
     * Si el abdomen está incluido en el estudio: evalúa hígado (CSD, X<500), bazo (CSI, X>500), cámara gástrica, patrón y distribución del gas intestinal, calibre y pared de asas, asas fijas dilatadas, neumatosis intestinal intramural, gas portal y signos de neumoperitoneo (aire libre subdiafragmático, signo de Rigler o ligamento falciforme).
     * Evalúa partes blandas torácicas/abdominales (edema o enfisema subcutáneo), clavículas (fractura obstétrica), arcos costales, escápulas, húmeros proximales, alineación vertebral y densidad ósea.`);

  return {
    promptBlock: directives.join('\n'),
    activeTargets,
  };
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

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'No se encontró la clave GEMINI_API_KEY en el servidor. Configura la clave en Settings > Secrets.'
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
        // Keep original raw message for server-side diagnostics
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

async function generateRadiologyWithRetryAndFallback(
  ai: GoogleGenAI,
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>
): Promise<{
  response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>;
  modelId: string;
  modelUsed: string;
  thinkingLevel: string;
  mediaResolution: string;
}> {
  let lastOverloadError: unknown = null;

  // Up to 3 attempts on primary free model with progressive 2s, 4s, 6s delays on 503/overload
  for (let attempt = 1; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: FREE_MODEL_ID,
        contents: { parts },
        config: {
          seed: 42,
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
          thinkingConfig: {
            thinkingLevel: ThinkingLevel.MEDIUM,
          },
        },
      });
      return {
        response,
        modelId: FREE_MODEL_ID,
        modelUsed: FREE_MODEL_DISPLAY_NAME,
        thinkingLevel: ThinkingLevel.MEDIUM,
        mediaResolution: 'MEDIA_RESOLUTION_HIGH',
      };
    } catch (err: unknown) {
      if (!isRetryableOverloadError(err)) {
        throw err;
      }
      lastOverloadError = err;
      const waitMs = RETRY_DELAYS_MS[attempt - 1];
      const info = extractErrorInfo(err);
      console.warn(
        `[analyze-radiograph] Intento ${attempt}/${RETRY_DELAYS_MS.length} en ${FREE_MODEL_ID} falló (${info.status ?? info.apiStatus ?? '503'}). Esperando ${waitMs} ms...`
      );
      await sleep(waitMs);
    }
  }

  // Automatic fallback to gemini-2.5-flash when primary model remains 503 UNAVAILABLE
  // Note: gemini-2.5-flash does not support thinkingLevel; omit thinkingConfig to avoid 400 errors.
  console.warn(
    `[analyze-radiograph] ${FREE_MODEL_ID} persiste saturado tras ${RETRY_DELAYS_MS.length} intentos. Cambiando automáticamente a ${FALLBACK_MODEL_ID}.`
  );
  try {
    const fallbackResponse = await ai.models.generateContent({
      model: FALLBACK_MODEL_ID,
      contents: { parts },
      config: {
        seed: 42,
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: RESPONSE_SCHEMA,
      },
    });
    return {
      response: fallbackResponse,
      modelId: FALLBACK_MODEL_ID,
      modelUsed: FALLBACK_MODEL_DISPLAY_NAME,
      thinkingLevel: 'DEFAULT',
      mediaResolution: 'STANDARD',
    };
  } catch (fallbackErr: unknown) {
    console.warn(
      `[analyze-radiograph] Respaldo ${FALLBACK_MODEL_ID} también falló:`,
      extractErrorInfo(fallbackErr).message
    );
    throw fallbackErr ?? lastOverloadError;
  }
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '80mb' }));

  if (process.env.NODE_ENV !== 'production') {
    app.use((_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      next();
    });
  }

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'NeoRad UPC' });
  });

  app.post('/api/analyze-radiograph', async (req, res) => {
    req.setTimeout(240_000);
    res.setTimeout(240_000);
    try {
      const body = req.body as AnalyzeRequestBody;

      if (!body || !Array.isArray(body.images) || body.images.length === 0) {
        res.status(400).json({
          error: 'Debes adjuntar al menos una radiografía neonatal para realizar la lectura sistemática.',
        });
        return;
      }

      if (body.images.length > 10) {
        res.status(400).json({
          error: 'Se permite un máximo de 10 imágenes (4 canales multiexposición + proyecciones adicionales).',
        });
        return;
      }

      let totalImageBytes = 0;
      let multiExposureCount = 0;
      for (let i = 0; i < body.images.length; i++) {
        const img = body.images[i];
        const rawBase64 = typeof img?.base64Data === 'string' ? img.base64Data.trim() : '';
        if (rawBase64.length < 64) {
          res.status(400).json({
            error: `La imagen #${i + 1} no se cargó o no contiene datos válidos para enviar a la API. Vuelve a adjuntar la radiografía e inténtalo nuevamente.`,
          });
          return;
        }
        if (img.channelNumber) multiExposureCount += 1;
        totalImageBytes += Math.round((rawBase64.length * 3) / 4);
      }

      const ai = getGeminiClient();
      const ctx = body.context ?? {};

      const pesoNum = Number.parseFloat(ctx.pesoGramos ?? '');
      let refVertebral = '0,7–0,8 cm por cuerpo vertebral (referencia prematuro moderado orientativa)';
      if (Number.isFinite(pesoNum) && pesoNum > 0) {
        if (pesoNum < 1000) {
          refVertebral = '0,5–0,6 cm por cuerpo vertebral (prematuro extremo <1000 g)';
        } else if (pesoNum < 2500) {
          refVertebral = '0,7–0,8 cm por cuerpo vertebral (prematuro moderado 1000–2499 g)';
        } else {
          refVertebral = '0,9–1,0 cm por cuerpo vertebral (recién nacido de término ≥2500 g)';
        }
      }

      const lateralDetected =
        Boolean(body.hasLateral) ||
        body.images.some((img) => /lateral|rayo\s+horizontal/i.test(img.projection || ''));
      const originalProjectionCount =
        typeof body.originalProjectionCount === 'number' && body.originalProjectionCount > 0
          ? body.originalProjectionCount
          : lateralDetected
            ? 2
            : 1;
      const isSingleProjection = originalProjectionCount === 1 && !lateralDetected;

      const reportedDevices = detectReportedDevices(ctx);
      const reportedDevicesSummary =
        reportedDevices.length > 0
          ? reportedDevices.map((d) => d.label).join(', ')
          : 'Ninguno marcado en el formulario (rastrear activamente toda la imagen igualmente)';

      const imageManifest = body.images
        .map((img, idx) => {
          const channelTag = img.channelLabel
            ? `${img.channelLabel}${img.filterSpec ? ` [${img.filterSpec}]` : ''}`
            : `Proyección ${img.projection || 'No especificada'}`;
          return `- Imagen ${idx + 1}: ${channelTag} · Región: ${img.region || 'Tórax y Abdomen'}`;
        })
        .join('\n');

      const clinicalPrompt = `DATOS CLÍNICOS DEL PACIENTE NEONATAL:
- Peso actual: ${ctx.pesoGramos ? `${ctx.pesoGramos} g` : 'No informado'}
- Referencia anatómica vertebral estimada (sin calibración DICOM): ${refVertebral}
- Edad gestacional: ${ctx.edadGestacionalSemanas ? `${ctx.edadGestacionalSemanas} semanas` : 'No informada'}
- Días de vida: ${ctx.diasDeVida ? `${ctx.diasDeVida} días` : 'No informados'}
- Soporte ventilatorio: ${ctx.soporteRespiratorio || 'Sin apoyo'}
- Dispositivos reportados en el estudio: ${reportedDevicesSummary}
- Proyecciones clínicas adquiridas: ${lateralDetected ? 'AP + Lateral' : 'AP única (sin proyección Lateral)'}

INSTRUCCIONES DE SALIDA ESTRUCTURADA (EXCLUSIVAMENTE REDACCIÓN MÉDICA FORMAL — SIN MENCIONAR SOFTWARE, CANALES, FILTROS NI ALGORITMOS):
Devuelve un único objeto JSON plano con estas 10 claves de texto siguiendo exactamente el formato obligatorio:
1. "nivel_urgencia_global": exactamente "Crítico", "Prioritario" o "Seguimiento Habitual". (Usa "Crítico" ante malposición crítica de dispositivos, fuga aérea, neumoperitoneo o consolidación/atelectasia/neumonía relevante; usa al menos "Prioritario" ante cualquier opacidad focal pulmonar o dispositivo subóptimo).
2. "proyecciones_criticas": indica la(s) proyección(es) donde existe algún hallazgo crítico o accionable (dispositivo malposicionado/subóptimo, fuga aérea, opacidad/consolidación/atelectasia/neumonía focal, derrame pleural o signo de alarma abdominal) que el clínico deba revisar visualmente ("AP", "Lateral", "AP, Lateral", o "Ninguna" solo si no hay ningún hallazgo accionable).
3. "sintesis_ficha_clinica": **SÍNTESIS PARA FICHA CLÍNICA ELECTRÓNICA** redactada en lenguaje técnico estricto de médico radiólogo pediátrico/neonatal, lista para copiar y pegar directamente en la ficha clínica, con una extensión estricta de **MÁXIMO 250 PALABRAS** (idealmente 140–220 palabras en prosa clínica continua sin títulos Markdown ni listas largas, sin mencionar software, filtros ni algoritmos). Debe integrar de forma precisa: proyección y calidad técnica relevante, nivel anatómico vertebral y estado de cada dispositivo invasivo presente/reportado, hallazgos cardiomediastínicos, parenquimatosos pulmonares (incluyendo toda opacidad/consolidación/atelectasia/neumonía focal), pleurales, abdominales y óseos relevantes, cerrando con la impresión diagnóstica principal y conducta radiológica sugerida.
4. "alertas_criticas_seguridad": contenido Markdown de la sección **1. ALERTAS CRÍTICAS DE SEGURIDAD**. Lista con viñetas de **TODOS** los hallazgos accionables o de riesgo vital identificados en el estudio: (a) dispositivos malposicionados o subóptimos, (b) fugas aéreas, (c) **TODA opacidad focal, condensación, consolidación, atelectasia (lobar, basal o subsegmentaria), sospecha de neumonía/proceso inflamatorio-infeccioso pulmonar o derrame pleural** descrito en la sección 4, y (d) signos de alarma abdominal o fracturas. **REGLA DE COHERENCIA OBLIGATORIA:** si en la sección 4 o 6 describes una opacidad focal, atelectasia o sospecha de neumonía (ej. lóbulo inferior derecho / base derecha), DEBES incluirla obligatoriamente como una viñeta destacada en esta sección 1. Si no existe ningún hallazgo accionable en dispositivos, pulmón, pleura ni abdomen, escribe exactamente: "Sin alertas críticas inmediatas en la posición de dispositivos ni fugas aéreas evidentes."
5. "contexto_y_calidad_tecnica": contenido Markdown de la sección **2. CONTEXTO CLÍNICO Y CALIDAD TÉCNICA**. Síntesis breve de antecedentes clínicos recibidos y evaluación completa del Paso 1 (proyección y región, rotación clavicular/costal, conteo de arcos costales posteriores sobre cúpula diafragmática derecha, penetración y artefactos externos superpuestos).
6. "evaluacion_dispositivos": contenido Markdown de la sección **3. EVALUACIÓN DE DISPOSITIVOS INVASIVOS**. Tabla Markdown limpia de 4 columnas (| Dispositivo | Trayecto y Nivel Anatómico Distal | Estado de Posición | Observación / Conducta |) clasificando cada dispositivo como **[ÓPTIMA]**, **[SUBÓPTIMA]** o **[MALPOSICIONADA - ALERTA]**, cubriendo todos los dispositivos visibles y los reportados (${reportedDevicesSummary}).
7. "hallazgos_toracicos": contenido Markdown de la sección **4. HALLAZGOS TORÁCICOS (CARDIOMEDIASTINO, PULMÓN Y PLEURA)**. Redacción médica detallada y sistemática cubriendo Paso 3 (ICT cuantitativo, morfología y definición de contornos cardíacos, timo, centralidad traqueal/mediastínica) y Paso 4 (volumen/simetría de ambos hemitórax, evaluación lóbulo por lóbulo destacando cualquier condensación/consolidación, atelectasia o neumonía basal/lóbulo inferior derecho/retrocardíaca, broncograma aéreo, signo de la silueta, Signo de la Columna en lateral si existe, ángulos costofrénicos/cardiofrénicos, espacio pleural y búsqueda de fugas aéreas).
8. "hallazgos_abdominales_y_oseos": contenido Markdown de la sección **5. HALLAZGOS ABDOMINALES Y ÓSEOS**. Redacción médica anatómica y morfológica detallada cubriendo Paso 5 (silueta, tamaño y bordes del hígado y bazo, morfología de la cámara gástrica, distribución y calibre del patrón gaseoso intestinal, paredes de asas y signos de alarma gastrointestinal como asas fijas, neumatosis, gas portal o neumoperitoneo) y Paso 6 (clavículas, arcos costales, escápulas, húmeros, columna vertebral, densidad ósea y partes blandas torácicas/abdominales); o indicar "No aplicable: estudio limitado a tórax" en el segmento abdominal si corresponde.
9. "impresion_diagnostica_y_correlacion": contenido Markdown de la sección **6. IMPRESIÓN DIAGNÓSTICA Y CORRELACIÓN CLÍNICA**. Conclusiones numeradas en orden de relevancia clínica integrando edad gestacional, días de vida y soporte ventilatorio, diagnósticos diferenciales principales (incluyendo toda condensación/atelectasia/neumonía focal y alteración visceral objetivada) y controles radiológicos post-ajuste sugeridos.
10. "anotaciones_criticas_json": STRING con un JSON Array válido que incluya **TODOS** los hallazgos críticos o accionables mencionados en la sección 1 y en la sección 4: dispositivos malposicionados/subóptimos, fugas aéreas, **TODA opacidad focal, condensación, consolidación, atelectasia (lobar, basal o subsegmentaria) o sospecha de neumonía/proceso inflamatorio-infeccioso pulmonar**, derrame pleural o signos de alarma abdominal ubicados sobre las proyecciones originales ("AP"${lateralDetected ? ' y/o "Lateral"' : ''}). Si no hay ningún hallazgo accionable, devuelve "[]".
   - **COHERENCIA OBLIGATORIA:** cada opacidad/consolidación/atelectasia/neumonía focal descrita en "hallazgos_toracicos" DEBE tener su propio objeto anotado en este array con "severidad": "critico", coordenadas punto_x, punto_y y su "caja": [ymin, xmin, ymax, xmax] delimitando el área afectada.
   - Formato de cada elemento: {"proyeccion": "AP"${lateralDetected ? '|"Lateral"' : ''}, "severidad": "critico"|"suboptimo", "titulo": "Etiqueta clínica breve (máx 45 caracteres)", "detalle": "Nivel vertebral / hallazgo conciso (máx 90 caracteres)", "punto_x": 0..1000, "punto_y": 0..1000, "caja": [ymin, xmin, ymax, xmax] (obligatorio para condensaciones/opacidades/atelectasias focales)}
   - Coordenadas en escala 0..1000 de la proyección original (en AP: x<500 = lado DERECHO del paciente; x>500 = lado IZQUIERDO del paciente).`;

      // =========================================================================
      // SINGLE-CALL FREE TIER ANALYSIS (gemini-4-hydrogen + 503 retry/fallback)
      // Sends the 4 browser-generated multi-exposure channels and any Lateral view
      // with flat 10-field STRING schema and automatic fallback to gemini-2.5-flash.
      // =========================================================================

      const { promptBlock: directedLandmarkProtocol, activeTargets: directedTargets } =
        buildDirectedLandmarkProtocol(ctx, lateralDetected);

      const validDirectedZooms = Array.isArray(body.directedZoomImages)
        ? body.directedZoomImages
            .filter(
              (z) =>
                z &&
                typeof z.base64Data === 'string' &&
                z.base64Data.trim().length >= 64
            )
            .slice(0, 6)
        : [];

      for (const z of validDirectedZooms) {
        totalImageBytes += Math.round((z.base64Data.trim().length * 3) / 4);
      }

      const fullPrompt = `IMÁGENES ADJUNTAS PARA ANÁLISIS MULTIEXPOSICIÓN INTEGRADO:
${imageManifest}${
        validDirectedZooms.length > 0
          ? `\n- Recortes anatómicos dirigidos adjuntos: ${validDirectedZooms
              .map((z) => `${z.title} (${z.magnification} · ${z.projection})`)
              .join('; ')}`
          : ''
      }

GUÍA DE INSPECCIÓN VISUAL MULTIEXPOSICIÓN Y ANATOMÍA DIRIGIDA (USO INTERNO — NO MENCIONAR CANALES, FILTROS NI RECORTES EN EL INFORME CLÍNICO):
${directedLandmarkProtocol}

${clinicalPrompt}`;

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      body.images.forEach((img, idx) => {
        const label = img.channelLabel
          ? `IMAGEN ${idx + 1} — ${img.channelLabel}${img.filterSpec ? ` (${img.filterSpec})` : ''} · Proyección ${img.projection || 'AP'} · Región ${img.region || 'Tórax y Abdomen'}`
          : `IMAGEN ${idx + 1} — Proyección ${img.projection || 'AP'} · Región ${img.region || 'Tórax y Abdomen'}`;
        parts.push({ text: label });
        parts.push({
          inlineData: {
            mimeType: img.mimeType || 'image/jpeg',
            data: img.base64Data,
          },
        });
      });

      validDirectedZooms.forEach((z, idx) => {
        parts.push({
          text: `RECORTE DIRIGIDO ${idx + 1} (${z.magnification} · ${z.modality} · ${z.projection}) — ${z.title} · Hitos: ${z.landmarksTargeted} · Activado por: ${z.triggerReason}`,
        });
        parts.push({
          inlineData: {
            mimeType: z.mimeType || 'image/jpeg',
            data: z.base64Data,
          },
        });
      });

      parts.push({ text: fullPrompt });

      try {
        const {
          response,
          modelId,
          modelUsed,
          thinkingLevel: activeThinkingLevel,
          mediaResolution: activeMediaResolution,
        } = await generateRadiologyWithRetryAndFallback(ai, parts);

        const rawText = (response.text ?? '')
          .trim()
          .replace(/^```json\s*/i, '')
          .replace(/^```\s*/i, '')
          .replace(/\s*```$/, '')
          .trim();

        if (!rawText) {
          res.status(502).json({
            error:
              'El servidor de análisis devolvió una respuesta incompleta. Por favor, presiona Reintentar en unos segundos.',
          });
          return;
        }

        let parsed: Record<string, unknown>;
        try {
          parsed = JSON.parse(rawText) as Record<string, unknown>;
        } catch {
          res.status(502).json({
            error:
              'El servidor de análisis devolvió una respuesta con formato incompleto. Por favor, presiona Reintentar en unos segundos.',
          });
          return;
        }

        if (
          !parsed ||
          typeof parsed !== 'object' ||
          (typeof parsed.evaluacion_dispositivos !== 'string' &&
            typeof parsed.hallazgos_toracicos !== 'string')
        ) {
          res.status(502).json({
            error:
              'El informe recibido no contiene la estructura clínica esperada. Por favor, presiona Reintentar en unos segundos.',
          });
          return;
        }

        const cleanField = (val: unknown, fallback: string) => {
          const str = typeof val === 'string' && val.trim().length > 0 ? val.trim() : fallback;
          return sanitizeCategoricalText(str);
        };

        let alertasSeguridad = cleanField(
          parsed.alertas_criticas_seguridad,
          'Sin alertas críticas inmediatas en la posición de dispositivos ni fugas aéreas evidentes.'
        );
        const evaluacionDispositivos = cleanField(
          parsed.evaluacion_dispositivos,
          CLINICAL_HUMILITY_PHRASE
        );

        // Deterministic reconciliation check: ensure no reported device is silently omitted
        const combinedDevicesText = `${evaluacionDispositivos}\n${alertasSeguridad}`;
        const missingDevices = reportedDevices.filter(
          (spec) => !spec.matchPattern.test(combinedDevicesText)
        );
        if (missingDevices.length > 0) {
          const missingBullets = missingDevices
            .map(
              (d) =>
                `- **${d.label} — NO VISUALIZADO CON CERTEZA (VERIFICAR EN PACS):** Dispositivo reportado en antecedentes clínicos pero no distinguible con nitidez en la captura actual. Confirmar trayecto y posición distal en monitor PACS antes de modificar infusiones o fijación.`
            )
            .join('\n');
          alertasSeguridad = /sin alertas cr[ií]ticas inmediatas/i.test(alertasSeguridad)
            ? missingBullets
            : `${alertasSeguridad}\n${missingBullets}`;
        }

        const hallazgosToracicos = cleanField(
          parsed.hallazgos_toracicos,
          CLINICAL_HUMILITY_PHRASE
        );
        const impresionDiagnostica = cleanField(
          parsed.impresion_diagnostica_y_correlacion,
          CLINICAL_HUMILITY_PHRASE
        );

        const parsedAnnotations = parseCriticalAnnotations(
          parsed.anotaciones_criticas_json,
          lateralDetected
        );

        const reconciled = reconcileCriticalPulmonaryFindings({
          alertasSeguridad,
          hallazgosToracicos,
          impresionDiagnostica,
          annotations: parsedAnnotations,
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
            : `${impresionDiagnostica}`;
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

        res.json({
          report,
          meta: {
            modelUsed,
            modelId,
            imagesSent: body.images.length + validDirectedZooms.length,
            imageTransmissionOk: totalImageBytes > 0,
            totalImageKB: Math.max(1, Math.round(totalImageBytes / 1024)),
            resizedCount: body.images.filter((i) => i.wasResized).length,
            multiExposureChannels: multiExposureCount,
            lateralIncluded: lateralDetected,
            thinkingLevel: activeThinkingLevel,
            mediaResolution: activeMediaResolution,
            annotationsCount: criticalAnnotations.length,
            pythonPixelAudit: false,
            directedLandmarks: directedTargets,
          },
        });
      } catch (apiError: unknown) {
        const technical = extractErrorInfo(apiError);
        console.warn(
          `[analyze-radiograph] Error final tras reintentos y respaldo (${technical.status ?? technical.apiStatus ?? 'ERR'}): ${technical.message}`
        );
        const { httpStatus, userMessage } = toUserFriendlySpanishError(apiError);
        res.status(httpStatus).json({
          error: userMessage,
        });
        return;
      }
    } catch (error: unknown) {
      const technical = extractErrorInfo(error);
      console.warn(
        `[analyze-radiograph] Request failed (${technical.status ?? technical.apiStatus ?? 'ERR'}): ${technical.message}`
      );
      const { httpStatus, userMessage } = toUserFriendlySpanishError(error);
      res.status(httpStatus).json({
        error: userMessage,
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`NeoRad UPC server running on http://0.0.0.0:${PORT}`);
  });
  server.timeout = 240_000;
  server.keepAliveTimeout = 240_000;
}

startServer();
