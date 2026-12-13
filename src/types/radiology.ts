export type ProjectionType = 'AP' | 'Lateral' | 'Rayo Horizontal' | 'No especificada';

export type RespiratorySupport =
  | 'Sin apoyo'
  | 'Cánula nasal de bajo flujo'
  | 'Cánula nasal de alto flujo'
  | 'CPAP'
  | 'VNI'
  | 'VMI'
  | 'VAFO';

export const RESPIRATORY_SUPPORT_OPTIONS: RespiratorySupport[] = [
  'Sin apoyo',
  'Cánula nasal de bajo flujo',
  'Cánula nasal de alto flujo',
  'CPAP',
  'VNI',
  'VMI',
  'VAFO',
];

export type DeviceChecklistKey =
  | 'tet'
  | 'sonda_gastrica'
  | 'cau'
  | 'cvu'
  | 'picc'
  | 'cvc_arrow'
  | 'cvc_broviac'
  | 'drenaje_pleural'
  | 'ecmo'
  | 'prisma'
  | 'otros';

export interface DeviceChecklistOption {
  key: DeviceChecklistKey;
  label: string;
}

export const DEVICE_CHECKLIST_OPTIONS: DeviceChecklistOption[] = [
  { key: 'tet', label: 'Tubo endotraqueal (TET)' },
  { key: 'sonda_gastrica', label: 'Sonda gástrica (SOG/SNG)' },
  { key: 'cau', label: 'CAU' },
  { key: 'cvu', label: 'CVU' },
  { key: 'picc', label: 'Percutáneo (PICC/CPC)' },
  { key: 'cvc_arrow', label: 'CVC Arrow' },
  { key: 'cvc_broviac', label: 'CVC Broviac' },
  { key: 'drenaje_pleural', label: 'Drenaje pleural' },
  { key: 'ecmo', label: 'Catéter ECMO' },
  { key: 'prisma', label: 'Catéter PRISMA' },
  { key: 'otros', label: 'Otros' },
];

export interface RadiographImage {
  id: string;
  name: string;
  dataUrl: string;
  mimeType: string;
  projection: ProjectionType;
  region: 'Tórax' | 'Abdomen' | 'Tórax y Abdomen';
  isSample?: boolean;
}

export interface BasalDensityMetrics {
  baseDerechaPromedio: number;
  baseIzquierdaLateralPromedio: number;
  diferenciaDerechaMenosIzquierda: number;
  diferenciaAbsoluta: number;
  interpretacionCuantitativa: string;
}

export interface ClinicalContext {
  pesoGramos: string;
  edadGestacionalSemanas: string;
  diasDeVida: string;
  soporteRespiratorio: RespiratorySupport;
  dispositivosPresentes: DeviceChecklistKey[];
  otrosDispositivos?: string;
  metricasBasales?: BasalDensityMetrics;
}

export interface VertebralCalibrationInfo {
  categoria: string;
  rangoCmPorVertebra: string;
  promedioCm: number;
  minCm: number;
  maxCm: number;
}

export function getVertebralReference(pesoGramosStr: string): VertebralCalibrationInfo {
  const peso = Number.parseFloat(pesoGramosStr);
  if (!Number.isFinite(peso) || peso <= 0) {
    return {
      categoria: 'Peso no informado (referencia prematuro moderado orientativa)',
      rangoCmPorVertebra: '0,7–0,8 cm',
      promedioCm: 0.75,
      minCm: 0.7,
      maxCm: 0.8,
    };
  }
  if (peso < 1000) {
    return {
      categoria: 'Prematuro extremo (<1000 g)',
      rangoCmPorVertebra: '0,5–0,6 cm',
      promedioCm: 0.55,
      minCm: 0.5,
      maxCm: 0.6,
    };
  }
  if (peso < 2500) {
    return {
      categoria: 'Prematuro moderado (1000–2499 g)',
      rangoCmPorVertebra: '0,7–0,8 cm',
      promedioCm: 0.75,
      minCm: 0.7,
      maxCm: 0.8,
    };
  }
  return {
    categoria: 'Recién nacido de término (≥2500 g)',
    rangoCmPorVertebra: '0,9–1,0 cm',
    promedioCm: 0.95,
    minCm: 0.9,
    maxCm: 1.0,
  };
}

export interface ProyeccionesYLimitaciones {
  numero_imagenes: number;
  proyecciones_identificadas: string[];
  alerta_proyeccion_unica: boolean;
  mensaje_alerta_proyeccion_unica: string;
  limitaciones_diagnosticas: string[];
  calibracion_anatomica: {
    categoria_peso: string;
    altura_cuerpo_vertebral_estimada_cm: string;
    nota_calibracion_dicom: string;
  };
}

export interface ArtefactoEvaluado {
  tipo: string;
  presente: boolean;
  descripcion: string;
  diferenciacion_clinica: string;
}

export interface CalidadTecnicaYArtefactos {
  rotacion: {
    estado: string;
    detalle_claviculas_y_costillas: string;
  };
  penetracion_exposicion: {
    estado: string;
    detalle: string;
  };
  artefactos_identificados: ArtefactoEvaluado[];
  conteo_espacios_intercostales_posteriores: {
    derecho: string;
    izquierdo: string;
    interpretacion_volumen_pulmonar: string;
    detalle: string;
  };
}

export interface DispositivoEvaluado {
  dispositivo: string;
  presente: boolean;
  ubicacion_anatomica_vertebral: string;
  clasificacion: string;
  apreciacion_situacional?: string;
  hallazgos_especificos: string;
  sugerencia_ajuste_cm: string;
  nivel_alerta: 'Adecuado' | 'Precaución' | 'Crítico' | 'No aplica' | 'No evaluable';
}

export interface SignosExtravasacion {
  sospecha_presente: boolean;
  opacidades_hepaticas_focales: string;
  derrame_pleural_o_pericardico: string;
  edema_partes_blandas: string;
  conclusion: string;
}

export interface EvaluacionDispositivos {
  tubo_endotraqueal: DispositivoEvaluado;
  cateter_venoso_umbilical: DispositivoEvaluado;
  cateter_arterial_umbilical: DispositivoEvaluado;
  cateter_percutaneo_picc: DispositivoEvaluado;
  sonda_gastrica: DispositivoEvaluado;
  drenaje_pleural: DispositivoEvaluado;
  otros_dispositivos_especializados?: DispositivoEvaluado[];
  signos_extravasacion: SignosExtravasacion;
}

export interface DiagnosticoDiferencial {
  diagnostico: string;
  probabilidad_relativa: 'Alta' | 'Moderada' | 'Baja';
  correlacion_radiologica_fisiopatologica: string;
}

export interface EscapeAereoItem {
  estado: 'Ausente' | 'Sospechoso' | 'Presente' | 'No evaluable con certeza';
  signos_buscados: string;
  hallazgos: string;
}

export interface BusquedaConsolidacionAtelectasia {
  asimetria_densidad_basal_paracardiaca: string;
  elevacion_asimetrica_hemidiafragma: {
    presente: boolean;
    descripcion: string;
  };
  borramiento_angulos_y_desviacion_mediastinica: string;
  signo_de_la_columna_lateral: {
    evaluable: boolean;
    presente: boolean;
    interpretacion: string;
  };
}

export interface EvaluacionPulmonarYEscapes {
  evaluacion_aplicable: boolean;
  descripcion_parenquima: string;
  tejidos_blandos_y_pared_toracica?: string;
  busqueda_consolidacion_y_atelectasia?: BusquedaConsolidacionAtelectasia;
  silueta_cardiomediastinica_y_timo: string;
  diagnosticos_diferenciales_priorizados: DiagnosticoDiferencial[];
  escapes_aereos: {
    neumotorax: EscapeAereoItem;
    enfisema_intersticial?: EscapeAereoItem;
    neumomediastino: EscapeAereoItem;
    neumopericardio: EscapeAereoItem;
  };
}

export interface SignoAlarmaAbdominal {
  hallazgo: string;
  estado: 'Ausente' | 'Sospechoso' | 'Presente' | 'No evaluable con certeza';
  descripcion: string;
}

export interface EvaluacionAbdominal {
  evaluacion_aplicable: boolean;
  distribucion_gas_intestinal: string;
  engrosamiento_pared_y_silueta_hepatoesplenica?: string;
  signos_alarma_quirurgica: {
    enterocolitis_necrotizante: SignoAlarmaAbdominal;
    asa_fija_persistente: SignoAlarmaAbdominal;
    perforacion_neumoperitoneo: SignoAlarmaAbdominal;
    liquido_libre_intraperitoneal: SignoAlarmaAbdominal;
    patron_obstructivo_estenosis: SignoAlarmaAbdominal;
  };
  impresion_abdominal: string;
}

export interface EstructuraOseaYTraumatismos {
  evaluacion_aplicable: boolean;
  claviculas: {
    sospecha_lesion: boolean;
    descripcion: string;
  };
  arcos_costales_y_humeros: string;
  columna_vertebral: string;
  signos_traumatismo_obstetrico_o_fracturas: {
    presente: boolean;
    resumen: string;
  };
}

export interface AccionSugerida {
  prioridad: 'Inmediata' | 'Prioritaria' | 'Complementaria';
  categoria: 'Dispositivos' | 'Ventilación' | 'Imagenología' | 'Quirúrgico / Alarma' | 'Seguimiento';
  accion: string;
  fundamento_fisiopatologico: string;
}

export interface ConductaYSugerencias {
  nivel_urgencia_global: 'Crítico' | 'Prioritario' | 'Seguimiento Habitual';
  resumen_ejecutivo_integrado: string;
  ajustes_dispositivos_estimados: string[];
  revision_parametros_ventilatorios: string[];
  estudios_complementarios_sugeridos: string[];
  acciones_priorizadas: AccionSugerida[];
  hallazgos_no_evaluables_con_certeza: string[];
  descargo_clinico: string;
}

export interface NeonatalRadiologyReport {
  proyecciones_y_limitaciones: ProyeccionesYLimitaciones;
  calidad_tecnica_y_artefactos: CalidadTecnicaYArtefactos;
  evaluacion_dispositivos_invasivos: EvaluacionDispositivos;
  evaluacion_pulmonar_y_escapes_aereos: EvaluacionPulmonarYEscapes;
  evaluacion_abdominal: EvaluacionAbdominal;
  estructura_osea_y_traumatismos?: EstructuraOseaYTraumatismos;
  conducta_y_sugerencias_accionables: ConductaYSugerencias;
}

export interface MultiExposureChannel {
  channelNumber: 1 | 2 | 3 | 4;
  id: string;
  label: string;
  shortLabel: string;
  filterSpec: string;
  purpose: string;
  dataUrl: string;
  base64Data: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface DirectedLandmarkZoom {
  id: string;
  title: string;
  magnification: '2×' | '3×' | '4×';
  modality: 'CLAHE' | 'Negativo' | 'Parénquima';
  projection: 'AP' | 'Lateral';
  triggerReason: string;
  landmarksTargeted: string;
  /** Normalized region [ymin, xmin, ymax, xmax] (0–1000) cropped from the source radiograph */
  cropBox: [number, number, number, number];
  dataUrl: string;
  base64Data?: string;
  width: number;
  height: number;
}

export interface PhasedImageAsset {
  id: string;
  label: string;
  projection: 'AP' | 'Lateral';
  modality: 'CLAHE' | 'Negativo' | 'Parénquima' | 'Lateral';
  base64Data: string;
  mimeType: string;
  width: number;
  height: number;
  cropBox?: [number, number, number, number];
}

export type MicroPhaseNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type MicroPhaseKey =
  | 'calib'
  | 'airway'
  | 'clavicle_vcs'
  | 'lumbar_umbilical'
  | 'tubes_drains'
  | 'parenchyma'
  | 'lateral'
  | 'synthesis';

export interface MicroPhaseImageAsset {
  base64Data: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  /** Optional global [ymin, xmin, ymax, xmax] normalized 0..1000 on the original projection */
  cropBox?: [number, number, number, number];
}

export interface MicroPhaseAssets {
  overviewCalib: MicroPhaseImageAsset;
  airwayCrop?: MicroPhaseImageAsset;
  clavicleVcsCrop?: MicroPhaseImageAsset;
  lumbarUmbilicalCrop?: MicroPhaseImageAsset;
  tubesDrainCrop?: MicroPhaseImageAsset;
  parenchymaOverview: MicroPhaseImageAsset;
  lateralCrop?: MicroPhaseImageAsset;
  metricasBasales: BasalDensityMetrics;
  hasLateral: boolean;
}

export interface TwoPhaseImageAsset {
  id: 'airwayCrop' | 'clavicleVcsCrop' | 'thoracoAbdominalCrop' | 'parenchymaOverview' | 'lateralOverview';
  label: string;
  projection: 'AP' | 'Lateral';
  base64Data: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  cropBox: [number, number, number, number];
}

export interface TwoPhaseAnalysisAssets {
  phase1: {
    airwayCrop?: TwoPhaseImageAsset;
    clavicleVcsCrop?: TwoPhaseImageAsset;
    thoracoAbdominalCrop?: TwoPhaseImageAsset;
    hasPhase1Devices: boolean;
  };
  phase2: {
    parenchymaOverview: TwoPhaseImageAsset;
    lateralOverview?: TwoPhaseImageAsset;
    metricasBasales: BasalDensityMetrics;
  };
  hasLateral: boolean;
}

export interface PhasedAnalysisAssets {
  phase1: {
    apClaheOverview: PhasedImageAsset;
    airwayZoomNeg?: PhasedImageAsset;
  };
  phase2: {
    vascularZoomClahe?: PhasedImageAsset;
    gastricZoomClahe?: PhasedImageAsset;
    hasConsignedPhase2Devices: boolean;
  };
  phase3: {
    apParenchymaOverview: PhasedImageAsset;
    basalZoomParenchyma: PhasedImageAsset;
    lateralOverview?: PhasedImageAsset;
    metricasBasales: BasalDensityMetrics;
  };
  hasLateral: boolean;
}

export type AnnotationCategory = 'critico' | 'dispositivo' | 'parenquima' | 'abdomen' | 'oseo';

export type AnnotationChannelTarget = 1 | 2 | 3 | 4 | 'lateral';

export interface VisualRadiologyAnnotation {
  id: string;
  canal: AnnotationChannelTarget;
  categoria: AnnotationCategory;
  titulo: string;
  detalle: string;
  /** Normalized X coordinate (0–1000) of the exact anatomical finding tip/center */
  punto_x: number;
  /** Normalized Y coordinate (0–1000) of the exact anatomical finding tip/center */
  punto_y: number;
  /** Optional normalized bounding box [ymin, xmin, ymax, xmax] (0–1000) for dashed circular ROI */
  caja?: [number, number, number, number];
}

export interface CriticalProjectionAnnotation {
  id: string;
  proyeccion: 'AP' | 'Lateral';
  severidad: 'critico' | 'suboptimo';
  titulo: string;
  detalle: string;
  /** Normalized X coordinate (0–1000) of the exact finding tip/center */
  punto_x: number;
  /** Normalized Y coordinate (0–1000) of the exact finding tip/center */
  punto_y: number;
  /** Optional normalized bounding box [ymin, xmin, ymax, xmax] (0–1000) for area highlight */
  caja?: [number, number, number, number];
}

export interface NicuRadxRadiologyReport {
  formato: 'nicu_radx_v3';
  nivel_urgencia_global: 'Crítico' | 'Prioritario' | 'Seguimiento Habitual';
  alerta_proyeccion_unica: boolean;
  mensaje_alerta_proyeccion_unica: string;
  limitaciones_diagnosticas: string[];
  proyecciones_y_calibracion: string;
  /** Projections where a critical/actionable finding requiring clinician attention was detected */
  proyecciones_criticas: Array<'AP' | 'Lateral'>;
  /** Concise EHR synthesis in strict medical-radiologist technical Spanish (<= 250 words) */
  sintesis_ficha_clinica?: string;
  /** Section 1: ALERTAS CRÍTICAS DE SEGURIDAD */
  alertas_criticas_seguridad: string;
  /** Section 2: CONTEXTO CLÍNICO Y CALIDAD TÉCNICA */
  contexto_y_calidad_tecnica: string;
  /** Section 3: EVALUACIÓN DE DISPOSITIVOS INVASIVOS */
  evaluacion_dispositivos: string;
  /** Section 4: HALLAZGOS TORÁCICOS (CARDIOMEDIASTINO, PULMÓN Y PLEURA) */
  hallazgos_toracicos: string;
  /** Section 5: HALLAZGOS ABDOMINALES Y ÓSEOS */
  hallazgos_abdominales_y_oseos: string;
  /** Section 6: IMPRESIÓN DIAGNÓSTICA Y CORRELACIÓN CLÍNICA */
  impresion_diagnostica_y_correlacion: string;
  /** Only critical/actionable annotations anchored on original AP / Lateral projections */
  anotaciones_criticas: CriticalProjectionAnnotation[];
  descargo_clinico: string;
}

export interface MultiExposureRadiologyReport {
  formato: 'multiexposicion_v2';
  nivel_urgencia_global: 'Crítico' | 'Prioritario' | 'Seguimiento Habitual';
  alerta_proyeccion_unica: boolean;
  mensaje_alerta_proyeccion_unica: string;
  limitaciones_diagnosticas: string[];
  proyecciones_y_calibracion: string;
  resumen_ejecutivo: string;
  tecnica_y_canales: string;
  dispositivos_y_referencias: string;
  informe_por_sistemas: string;
  impresion_diagnostica: string;
  alertas_reconciliacion_pacs: string;
  anotaciones_visuales?: VisualRadiologyAnnotation[];
  descargo_clinico: string;
}

export type AnyRadiologyReport =
  | NicuRadxRadiologyReport
  | MultiExposureRadiologyReport
  | NeonatalRadiologyReport;

export function isNicuRadxReport(
  report: AnyRadiologyReport
): report is NicuRadxRadiologyReport {
  return (report as NicuRadxRadiologyReport)?.formato === 'nicu_radx_v3';
}

export function isMultiExposureReport(
  report: AnyRadiologyReport
): report is MultiExposureRadiologyReport {
  return (report as MultiExposureRadiologyReport)?.formato === 'multiexposicion_v2';
}

export interface AnalysisResponseMeta {
  modelUsed: string;
  modelId?: string;
  imagesSent: number;
  imageTransmissionOk: boolean;
  totalImageKB?: number;
  resizedCount?: number;
  multiExposureChannels?: number;
  lateralIncluded?: boolean;
  thinkingLevel?: string;
  mediaResolution?: string;
  annotationsCount?: number;
  pythonPixelAudit?: boolean;
  pythonMetricsSummary?: string;
  directedLandmarks?: string[];
}

export interface ApiErrorDetails {
  code?: number | string;
  statusText?: string | null;
  rawMessage: string;
  model?: string;
}

export interface SavedStudyRecord {
  id: string;
  timestamp: string;
  label: string;
  projections: ProjectionType[];
  context: ClinicalContext;
  report: AnyRadiologyReport;
  meta?: AnalysisResponseMeta;
  thumbnailDataUrl?: string;
}
