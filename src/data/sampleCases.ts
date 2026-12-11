import type { ClinicalContext, ProjectionType } from '../types/radiology';

export interface SampleCase {
  id: string;
  title: string;
  subtitle: string;
  clinicalSummary: string;
  imageUrl: string;
  projection: ProjectionType;
  region: 'Tórax' | 'Abdomen' | 'Tórax y Abdomen';
  context: ClinicalContext;
}

export interface RadiologyReferenceItem {
  id: string;
  category: string;
  citation: string;
  applicationInApp: string;
}

export const SAMPLE_CASES: SampleCase[] = [
  {
    id: 'case-sdr-devices',
    title: 'Prematuro extremo · Control post-intubación y catéteres',
    subtitle: '28 sem · 920 g · AP · Tórax y Abdomen',
    clinicalSummary:
      'Recién nacido prematuro extremo en ventilación mecánica invasiva. Control radiográfico para verificar profundidad de tubo endotraqueal, catéteres umbilicales y expansión pulmonar.',
    imageUrl: '/src/assets/images/rx_neonatal_sdr_ap_1796956561528.jpg',
    projection: 'AP',
    region: 'Tórax y Abdomen',
    context: {
      pesoGramos: '920',
      edadGestacionalSemanas: '28',
      diasDeVida: '1',
      soporteRespiratorio: 'VMI',
      dispositivosPresentes: ['tet', 'sonda_gastrica', 'cau', 'cvu'],
      otrosDispositivos: '',
    },
  },
  {
    id: 'case-air-leak',
    title: 'Asimetría ventilatoria · Sospecha de fuga aérea',
    subtitle: '35 sem · 2150 g · AP · Tórax',
    clinicalSummary:
      'Prematuro tardío en CPAP con sospecha de asimetría ventilatoria. Evaluación dirigida de parénquima, espacio pleural, escapes aéreos y marco óseo.',
    imageUrl: '/src/assets/images/rx_neonatal_escape_ap_1796956561733.jpg',
    projection: 'AP',
    region: 'Tórax',
    context: {
      pesoGramos: '2150',
      edadGestacionalSemanas: '35',
      diasDeVida: '1',
      soporteRespiratorio: 'CPAP',
      dispositivosPresentes: ['sonda_gastrica'],
      otrosDispositivos: '',
    },
  },
  {
    id: 'case-nec-abdomen',
    title: 'Distensión abdominal · Evaluación intestinal y PICC',
    subtitle: '31 sem · 1480 g · AP · Abdomen',
    clinicalSummary:
      'Prematuro moderado de 12 días de vida con catéter percutáneo. Revisión del patrón gaseoso intestinal, signos de alarma gastrointestinal y posición distal del catéter.',
    imageUrl: '/src/assets/images/rx_neonatal_abdomen_ap_1796956560845.jpg',
    projection: 'AP',
    region: 'Abdomen',
    context: {
      pesoGramos: '1480',
      edadGestacionalSemanas: '31',
      diasDeVida: '12',
      soporteRespiratorio: 'Cánula nasal de alto flujo',
      dispositivosPresentes: ['picc', 'sonda_gastrica'],
      otrosDispositivos: '',
    },
  },
];

export const RADIOLOGY_REFERENCES: RadiologyReferenceItem[] = [
  {
    id: 'donnelly',
    category: 'Imagenología Neonatal y Pediátrica',
    citation:
      'Donnelly LF, Jones BV, O’Hara SM, et al. Diagnostic Imaging: Pediatrics. 4th ed. Elsevier; 2022.',
    applicationInApp:
      'Lectura sistemática del tórax y abdomen neonatal, calidad técnica, índice cardiotorácico, timo, patrones parenquimatosos (EMH, TTRN, SAM, atelectasia, EIP) y fugas aéreas.',
  },
  {
    id: 'caffey',
    category: 'Radiología Pediátrica de Referencia',
    citation:
      'Coley BD. Caffey’s Pediatric Diagnostic Imaging. 13th ed. Elsevier; 2019.',
    applicationInApp:
      'Semiología del signo de la columna en proyección lateral, evaluación de proyección única en decúbito supino, pliegues cutáneos vs. neumotórax y evaluación osteoarticular neonatal.',
  },
  {
    id: 'catheters-concepcion',
    category: 'Posición de Dispositivos Invasivos en UCIN',
    citation:
      'Concepcion NDP, Laya BF, Andronikou S, et al. Standardized radiographic interpretation of thoracic and abdominal lines and tubes in neonates. Pediatr Radiol. 2017;47(1):42–53.',
    applicationInApp:
      'Referencias anatómicas vertebrales y clasificación óptima/subóptima/malposicionada para TET (T1–T2), CVU (T8–T9 unión cavoatrial), CAU (alto T6–T9 / bajo L3–L4), PICC (VCS T3–T5 o VCI suprahepática T8–T9) y sonda gástrica.',
  },
  {
    id: 'nrp-aap',
    category: 'Vía Aérea Neonatal y Referencias de Profundidad',
    citation:
      'American Academy of Pediatrics & American Heart Association. Textbook of Neonatal Resuscitation (NRP). 8th ed. 2021.',
    applicationInApp:
      'Criterios de seguridad de profundidad del tubo endotraqueal respecto a la carina y calibración orientativa por altura del cuerpo vertebral según peso corporal.',
  },
  {
    id: 'nec-epelman',
    category: 'Radiología Abdominal Neonatal y Enterocolitis Necrotizante',
    citation:
      'Epelman M, Daneman A, Navarro OM, et al. Necrotizing enterocolitis: review of state-of-the-art imaging findings with pathologic correlation. RadioGraphics. 2007;27(2):285–305.',
    applicationInApp:
      'Criterios de búsqueda dirigida de neumatosis intestinal, gas venoso portal, asa fija dilatada y signos de neumoperitoneo (aire subdiafragmático, signo de Rigler y ligamento falciforme).',
  },
];

export const SYSTEMATIC_GUIDE_SECTIONS = [
  {
    number: '01',
    title: 'Identificación y Calidad Técnica',
    standard: 'Paso 1 del Protocolo',
    summary:
      'Antes de interpretar el parénquima se verifica proyección, simetría clavicular y costal, grado de expansión pulmonar (8–9 arcos posteriores sobre cúpula diafragmática derecha), penetración y artefactos externos.',
    items: [
      {
        label: 'Rotación',
        detail:
          'Simetría de los extremos mediales de las clavículas respecto a las apófisis espinosas y longitud equivalente de arcos costales anteriores.',
      },
      {
        label: 'Grado de inspiración',
        detail:
          'Ideal: 8 a 9 arcos costales posteriores visibles sobre la cúpula diafragmática derecha (<7 hipoventilación/espiración; >10 hiperinsuflación).',
      },
      {
        label: 'Penetración y artefactos',
        detail:
          'Visualización de cuerpos vertebrales torácicos a través de la silueta cardíaca y registro de electrodos, cables, sensor de temperatura, pinza umbilical o pliegues cutáneos.',
      },
      {
        label: 'Proyección única en supino',
        detail:
          'Limita la confirmación anteroposterior de puntas de catéteres y la detección de pequeños volúmenes de aire libre anterior.',
      },
    ],
  },
  {
    number: '02',
    title: 'Referencias Anatómicas de Dispositivos Invasivos',
    standard: 'Paso 2 · Prioridad de Seguridad',
    summary:
      'Todo dispositivo invasivo se evalúa describiendo trayecto, nivel anatómico o vertebral distal y clasificación en posición Óptima, Subóptima o Malposicionada.',
    items: [
      {
        label: 'Tubo Endotraqueal (TET)',
        detail:
          'Objetivo habitual en tercio medio de tráquea intratorácica (T1–T2 o ~0,5 a 1,5 cm sobre carina). Evaluar rotación o flexoextensión cefálica.',
      },
      {
        label: 'Catéter Venoso Umbilical (CVU)',
        detail:
          'Trayecto venoso ascendente derecho hasta unión cavoatrial o VCI distal a nivel del diafragma (T8–T9). Alerta si proyecta en aurícula derecha o ramas portales intrahepáticas.',
      },
      {
        label: 'Catéter Arterial Umbilical (CAU)',
        detail:
          'Posición alta ideal en T6–T9 o baja aceptable en L3–L4. Evitar el segmento T10–L2 por riesgo de compromiso mesentérico o renal.',
      },
      {
        label: 'PICC y Sonda Gástrica',
        detail:
          'PICC en VCS distal (T3–T5) o VCI suprahepática (T8–T9), fuera de aurícula derecha; terminación lumbar (L1–L5) es periférica/subóptima. SOG con punta y orificios laterales en cámara gástrica.',
      },
    ],
  },
  {
    number: '03',
    title: 'Silueta Cardiomediastínica, Parénquima y Pleura',
    standard: 'Pasos 3 y 4',
    summary:
      'Integración del índice cardiotorácico (aceptable hasta 0,60 en AP neonatal), sombra tímica, simetría parenquimatosa, patrones pulmonares y búsqueda dirigida de fugas aéreas.',
    items: [
      {
        label: 'Patrones parenquimatosos',
        detail:
          'Retículo-granular con broncograma (EMH), alveolo-intersticial parcheado (neumonía/SAM/edema/TTRN), focal con pérdida de volumen y signo de la columna lateral (atelectasia) o radiolucideces tortuosas (EIP).',
      },
      {
        label: 'Fugas aéreas y espacio pleural',
        detail:
          'Evaluación de ángulos costofrénicos y cardiofrénicos, neumotórax (signo del surco profundo), neumomediastino (vela tímica elevada) y neumopericardio.',
      },
    ],
  },
  {
    number: '04',
    title: 'Abdomen, Vísceras y Marco Óseo',
    standard: 'Pasos 5 y 6',
    summary:
      'Revisión del patrón gaseoso intestinal, signos de alarma quirúrgica gastrointestinal, integridad de clavículas y arcos costales, alineación vertebral, densidad ósea y partes blandas.',
    items: [
      {
        label: 'Signos de alarma gastrointestinal',
        detail:
          'Asas fijas dilatadas, engrosamiento parietal, neumatosis intestinal, gas venoso portal y neumoperitoneo (aire subdiafragmático, signo de Rigler o ligamento falciforme).',
      },
      {
        label: 'Marco óseo y partes blandas',
        detail:
          'Clavículas (descartar fractura obstétrica), arcos costales, húmeros proximales, cuerpos vertebrales, signos de osteopenia del prematuro y edema o enfisema subcutáneo.',
      },
    ],
  },
];
