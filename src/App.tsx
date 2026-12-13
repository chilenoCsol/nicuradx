import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Clock,
  FileText,
  Moon,
  Sun,
  Trash2,
} from 'lucide-react';
import { RadiographViewer } from './components/RadiographViewer';
import { ClinicalContextForm } from './components/ClinicalContextForm';
import { SystematicReportView } from './components/SystematicReportView';
import {
  ReportProgressConsole,
  type AnalysisPhaseNumber,
  type PhaseStepStatus,
} from './components/ReportProgressConsole';
import {
  RADIOLOGY_REFERENCES,
  SYSTEMATIC_GUIDE_SECTIONS,
} from './data/sampleCases';
import {
  getVertebralReference,
  isMultiExposureReport,
  isNicuRadxReport,
  type AnalysisResponseMeta,
  type AnyRadiologyReport,
  type ClinicalContext,
  type RadiographImage,
  type SavedStudyRecord,
} from './types/radiology';
import { preparePhasedAnalysisAssets } from './utils/multiExposure';

type ActiveTab = 'estudio' | 'protocolo' | 'historial' | 'referencias';

const INITIAL_CONTEXT: ClinicalContext = {
  pesoGramos: '',
  edadGestacionalSemanas: '',
  diasDeVida: '',
  soporteRespiratorio: 'Sin apoyo',
  dispositivosPresentes: [],
  otrosDispositivos: '',
};

const HISTORY_STORAGE_KEY = 'nicu_radx_history_v1';

// Strategic anti-saturation cooldowns between independent phase calls (~65–75 s total)
const PHASE1_COOLDOWN_MS = 17_000;
const PHASE2_COOLDOWN_MS = 17_000;
const PHASE3_COOLDOWN_MS = 16_000;

// Isolated per-phase automatic retry waits on transient HTTP 429/502/503/504
const PHASE_RETRY_DELAYS_MS = [14_000, 22_000] as const;
const RETRYABLE_HTTP_STATUSES = new Set([429, 502, 503, 504]);
const RETRY_CONSOLE_LEGEND = 'Reequilibrando ventana de muestreo radiográfico...';

class PhaseHttpError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PhaseHttpError';
    this.status = status;
    this.retryable = RETRYABLE_HTTP_STATUSES.has(status);
  }
}

class CancelledAnalysisError extends Error {
  constructor() {
    super('ANALYSIS_CANCELLED');
    this.name = 'CancelledAnalysisError';
  }
}

async function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`No se pudo leer el archivo ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function createThumbnail(dataUrl: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDimension = 260;
      let { width, height } = img;
      if (width > maxDimension || height > maxDimension) {
        const scale = maxDimension / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve('');
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => resolve('');
    img.src = dataUrl;
  });
}

export function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('estudio');
  const [isDark, setIsDark] = useState(false);

  const [images, setImages] = useState<RadiographImage[]>([]);
  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [context, setContext] = useState<ClinicalContext>(INITIAL_CONTEXT);
  const [report, setReport] = useState<AnyRadiologyReport | null>(null);
  const [reportMeta, setReportMeta] = useState<AnalysisResponseMeta | null>(null);
  const [reportTimestamp, setReportTimestamp] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [currentPhase, setCurrentPhase] = useState<AnalysisPhaseNumber>(1);
  const [hasPhase2Devices, setHasPhase2Devices] = useState(false);
  const [phaseStatuses, setPhaseStatuses] = useState<Record<AnalysisPhaseNumber, PhaseStepStatus>>({
    1: 'pending',
    2: 'pending',
    3: 'pending',
    4: 'pending',
  });
  const [statusOverrideLegend, setStatusOverrideLegend] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const analysisRunIdRef = useRef(0);

  // Vertebral calibration estimator state inside Protocolo
  const [calcWeight, setCalcWeight] = useState('1250');
  const [calcVertebrae, setCalcVertebrae] = useState('1.5');

  const [history, setHistory] = useState<SavedStudyRecord[]>(() => {
    try {
      const saved =
        localStorage.getItem(HISTORY_STORAGE_KEY) || localStorage.getItem('neorad_upc_history_v1');
      return saved ? (JSON.parse(saved) as SavedStudyRecord[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  useEffect(() => {
    return () => {
      analysisRunIdRef.current += 1;
    };
  }, []);

  const persistHistory = useCallback((next: SavedStudyRecord[]) => {
    setHistory(next);
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next.slice(0, 15)));
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const vertebralRef = getVertebralReference(context.pesoGramos);

  const handleAddFiles = useCallback(async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      setErrorMsg('Selecciona archivos de imagen válidos (JPG, PNG o WEBP).');
      return;
    }

    const newEntries: RadiographImage[] = [];
    for (const file of files) {
      try {
        const dataUrl = await fileToDataUrl(file);
        newEntries.push({
          id: `rx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          dataUrl,
          mimeType: file.type || 'image/jpeg',
          projection: 'AP',
          region: 'Tórax y Abdomen',
        });
      } catch (err) {
        setErrorMsg((err as Error).message);
      }
    }

    if (newEntries.length > 0) {
      setImages((prev) => [...prev, ...newEntries].slice(0, 6));
      setActiveImageId(newEntries[0].id);
      setReport(null);
    }
  }, []);

  const handleRemoveImage = useCallback((id: string) => {
    setImages((prev) => {
      const next = prev.filter((item) => item.id !== id);
      setActiveImageId((curr) => (curr === id ? next[0]?.id ?? null : curr));
      return next;
    });
  }, []);

  const handleUpdateImageMeta = useCallback(
    (id: string, updates: Partial<Pick<RadiographImage, 'projection' | 'region'>>) => {
      setImages((prev) => prev.map((img) => (img.id === id ? { ...img, ...updates } : img)));
    },
    []
  );

  const handleResetStudy = useCallback(() => {
    analysisRunIdRef.current += 1;
    setIsAnalyzing(false);
    setStatusOverrideLegend(null);
    setImages([]);
    setActiveImageId(null);
    setContext(INITIAL_CONTEXT);
    setReport(null);
    setReportMeta(null);
    setReportTimestamp('');
    setErrorMsg(null);
    setActiveTab('estudio');
  }, []);

  const sleepCancellable = useCallback(async (ms: number, runId: number): Promise<void> => {
    await new Promise<void>((resolve) => window.setTimeout(resolve, ms));
    if (analysisRunIdRef.current !== runId) {
      throw new CancelledAnalysisError();
    }
  }, []);

  const postPhaseRequest = useCallback(
    async <T extends Record<string, unknown>>(requestBody: Record<string, unknown>): Promise<T> => {
      const response = await fetch('/api/analyze-radiograph', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const rawBody = await response.text();
      let payload: Record<string, unknown> = {};
      try {
        payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      } catch {
        if (!response.ok) {
          if (response.status === 503 || response.status === 502 || response.status === 504) {
            throw new PhaseHttpError(
              'El servidor de análisis está saturado en este momento. Por favor, presiona Reintentar en unos segundos.',
              response.status
            );
          }
          if (response.status === 429) {
            throw new PhaseHttpError(
              'El servicio gratuito alcanzó temporalmente su límite de solicitudes. Por favor, espera unos segundos y presiona Reintentar.',
              response.status
            );
          }
          if (response.status === 413) {
            throw new PhaseHttpError(
              'Las imágenes enviadas superan el tamaño máximo permitido. Intenta cargar una captura más liviana.',
              response.status
            );
          }
          throw new PhaseHttpError(
            'El servidor de análisis presentó un inconveniente temporal. Por favor, presiona Reintentar en unos segundos.',
            response.status
          );
        }
        throw new Error(
          'El servidor de análisis devolvió una respuesta incompleta. Por favor, presiona Reintentar en unos segundos.'
        );
      }

      if (!response.ok) {
        const apiErr = typeof payload.error === 'string' ? payload.error : '';
        if (
          apiErr &&
          !/\[Google API|UNAVAILABLE|RESOURCE_EXHAUSTED|INTERNAL|\b429\b|\b502\b|\b503\b|\b504\b/i.test(
            apiErr
          )
        ) {
          throw new PhaseHttpError(apiErr, response.status);
        }
        if (response.status === 503 || response.status === 502 || response.status === 504) {
          throw new PhaseHttpError(
            'El servidor de análisis está saturado en este momento. Por favor, presiona Reintentar en unos segundos.',
            response.status
          );
        }
        if (response.status === 429) {
          throw new PhaseHttpError(
            'El servicio gratuito alcanzó temporalmente su límite de solicitudes. Por favor, espera unos segundos y presiona Reintentar.',
            response.status
          );
        }
        throw new PhaseHttpError(
          'No se pudo completar el análisis radiológico en este momento. Por favor, presiona Reintentar en unos segundos.',
          response.status
        );
      }

      return payload as T;
    },
    []
  );

  const runPhaseWithRetry = useCallback(
    async <T extends Record<string, unknown>>(
      payload: Record<string, unknown>,
      maxRetries = 2,
      runId?: number
    ): Promise<T> => {
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (runId !== undefined && analysisRunIdRef.current !== runId) {
          throw new CancelledAnalysisError();
        }

        try {
          const result = await postPhaseRequest<T>(payload);
          if (runId !== undefined && analysisRunIdRef.current !== runId) {
            throw new CancelledAnalysisError();
          }
          setStatusOverrideLegend(null);
          return result;
        } catch (err: unknown) {
          if (err instanceof CancelledAnalysisError) {
            throw err;
          }

          const isRetryable = err instanceof PhaseHttpError && err.retryable;
          if (!isRetryable || attempt >= maxRetries) {
            setStatusOverrideLegend(null);
            throw err;
          }

          const waitMs =
            PHASE_RETRY_DELAYS_MS[attempt] ??
            PHASE_RETRY_DELAYS_MS[PHASE_RETRY_DELAYS_MS.length - 1];
          setStatusOverrideLegend(RETRY_CONSOLE_LEGEND);

          if (runId !== undefined) {
            await sleepCancellable(waitMs, runId);
          } else {
            await new Promise<void>((resolve) => window.setTimeout(resolve, waitMs));
          }
        }
      }

      throw new Error(
        'El servidor de análisis está saturado en este momento. Por favor, presiona Reintentar en unos segundos.'
      );
    },
    [postPhaseRequest, sleepCancellable]
  );

  const runAnalysis = useCallback(
    async (targetImages: RadiographImage[], targetContext: ClinicalContext) => {
      if (targetImages.length === 0) return;
      const runId = analysisRunIdRef.current + 1;
      analysisRunIdRef.current = runId;

      setIsAnalyzing(true);
      setErrorMsg(null);
      setStatusOverrideLegend(null);
      setReport(null);
      setReportMeta(null);
      setReportTimestamp('');
      setCurrentPhase(1);
      setPhaseStatuses({
        1: 'active',
        2: 'pending',
        3: 'pending',
        4: 'pending',
      });

      try {
        const primaryApIndex = Math.max(
          0,
          targetImages.findIndex(
            (img) => img.projection === 'AP' || img.projection === 'No especificada'
          )
        );
        const primaryAp = targetImages[primaryApIndex];
        const secondaryImages = targetImages.filter((_, idx) => idx !== primaryApIndex);
        const lateralImg = secondaryImages.find(
          (img) => img.projection === 'Lateral' || img.projection === 'Rayo Horizontal'
        );

        // Local Canvas packaging into lightweight phase-specific bundles
        const assets = await preparePhasedAnalysisAssets(
          primaryAp.dataUrl,
          targetContext,
          lateralImg?.dataUrl
        );
        const shouldRunPhase2 = assets.phase2.hasConsignedPhase2Devices;
        setHasPhase2Devices(shouldRunPhase2);

        const enrichedContext: ClinicalContext = {
          ...targetContext,
          metricasBasales: assets.phase3.metricasBasales,
        };

        // FASE 1: Calibración Vertebral T1–L5, Calidad Técnica y Vía Aérea / TET
        const phase1Payload = await runPhaseWithRetry<{
          phase1Result?: Record<string, unknown>;
          meta?: AnalysisResponseMeta;
        }>(
          {
            phase: 1,
            apClaheOverview: assets.phase1.apClaheOverview,
            ...(assets.phase1.airwayZoomNeg ? { airwayZoomNeg: assets.phase1.airwayZoomNeg } : {}),
            hasLateral: assets.hasLateral,
            region: primaryAp.region,
            context: enrichedContext,
          },
          2,
          runId
        );

        if (!phase1Payload.phase1Result) {
          throw new Error(
            'La Fase 1 devolvió un resultado incompleto. Por favor, presiona Reintentar en unos segundos.'
          );
        }

        // Pausa obligatoria anti-saturación tras Fase 1 (17 s) mientras la barra fluye hacia 26%
        await sleepCancellable(PHASE1_COOLDOWN_MS, runId);

        // FASE 2: Dispositivos Vasculares y Sondas (solo si hay dispositivos consignados; si no, omite llamada de red)
        let phase2Result: Record<string, unknown> | null = null;
        if (shouldRunPhase2) {
          setCurrentPhase(2);
          setPhaseStatuses({
            1: 'completed',
            2: 'active',
            3: 'pending',
            4: 'pending',
          });

          const phase2Payload = await runPhaseWithRetry<{
            phase2Result?: Record<string, unknown>;
            meta?: AnalysisResponseMeta;
          }>(
            {
              phase: 2,
              ...(assets.phase2.vascularZoomClahe
                ? { vascularZoomClahe: assets.phase2.vascularZoomClahe }
                : {}),
              ...(assets.phase2.gastricZoomClahe
                ? { gastricZoomClahe: assets.phase2.gastricZoomClahe }
                : {}),
              phase1Result: phase1Payload.phase1Result,
              context: enrichedContext,
            },
            2,
            runId
          );

          phase2Result = phase2Payload.phase2Result ?? null;

          // Pausa obligatoria anti-saturación tras Fase 2 (17 s) mientras la barra fluye hacia 54%
          await sleepCancellable(PHASE2_COOLDOWN_MS, runId);
        }

        // FASE 3: Análisis Tisular Torácico, Abdominal y Marco Óseo
        setCurrentPhase(3);
        setPhaseStatuses({
          1: 'completed',
          2: shouldRunPhase2 ? 'completed' : 'skipped',
          3: 'active',
          4: 'pending',
        });

        const phase3Payload = await runPhaseWithRetry<{
          phase3Result?: Record<string, unknown>;
          meta?: AnalysisResponseMeta;
        }>(
          {
            phase: 3,
            apParenchymaOverview: assets.phase3.apParenchymaOverview,
            basalZoomParenchyma: assets.phase3.basalZoomParenchyma,
            ...(assets.phase3.lateralOverview
              ? { lateralOverview: assets.phase3.lateralOverview }
              : {}),
            metricasBasales: assets.phase3.metricasBasales,
            phase1Result: phase1Payload.phase1Result,
            hasLateral: assets.hasLateral,
            region: primaryAp.region,
            context: enrichedContext,
          },
          2,
          runId
        );

        if (!phase3Payload.phase3Result) {
          throw new Error(
            'La Fase 3 devolvió un resultado incompleto. Por favor, presiona Reintentar en unos segundos.'
          );
        }

        // Pausa obligatoria anti-saturación tras Fase 3 (16 s) antes de enviar Fase 4 (solo texto)
        await sleepCancellable(PHASE3_COOLDOWN_MS, runId);

        // FASE 4: Integración Clínica y Dictamen Radiológico Formal (sin imágenes)
        setCurrentPhase(4);
        setPhaseStatuses({
          1: 'completed',
          2: shouldRunPhase2 ? 'completed' : 'skipped',
          3: 'completed',
          4: 'active',
        });

        const phase4Payload = await runPhaseWithRetry<{
          report?: AnyRadiologyReport;
          meta?: AnalysisResponseMeta;
        }>(
          {
            phase: 4,
            phase1Result: phase1Payload.phase1Result,
            phase2Result,
            phase3Result: phase3Payload.phase3Result,
            hasLateral: assets.hasLateral,
            originalProjectionCount: targetImages.length,
            region: primaryAp.region,
            context: enrichedContext,
          },
          2,
          runId
        );

        if (!phase4Payload.report) {
          throw new Error(
            'El servidor de análisis devolvió una respuesta incompleta. Por favor, presiona Reintentar en unos segundos.'
          );
        }

        setPhaseStatuses({
          1: 'completed',
          2: shouldRunPhase2 ? 'completed' : 'skipped',
          3: 'completed',
          4: 'completed',
        });

        // Brief visual confirmation at 100% before displaying the rendered report
        await sleepCancellable(320, runId);

        const nowLabel = new Date().toLocaleString('es-CL', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });

        setReport(phase4Payload.report);
        setReportMeta(phase4Payload.meta ?? null);
        setReportTimestamp(nowLabel);

        const thumb = await createThumbnail(targetImages[0].dataUrl);
        if (analysisRunIdRef.current !== runId) return;

        const studyLabel = `${targetImages[0].region} (${targetImages
          .map((i) => i.projection)
          .join(' + ')}) · ${targetContext.soporteRespiratorio}`;

        const record: SavedStudyRecord = {
          id: `study-${Date.now()}`,
          timestamp: nowLabel,
          label: studyLabel,
          projections: targetImages.map((i) => i.projection),
          context: targetContext,
          report: phase4Payload.report,
          meta: phase4Payload.meta,
          thumbnailDataUrl: thumb,
        };

        persistHistory([record, ...history]);
      } catch (err: unknown) {
        if (err instanceof CancelledAnalysisError || analysisRunIdRef.current !== runId) {
          return;
        }
        setReport(null);
        setReportMeta(null);
        const rawErr = (err as Error)?.message || '';
        const looksTechnicalOrEnglish =
          /failed to fetch|networkerror|load failed|abort|timeout|\b429\b|\b502\b|\b503\b|\b504\b|unavailable|resource_exhausted|google api|unexpected token|json/i.test(
            rawErr
          );
        if (!rawErr) {
          setErrorMsg(
            'No se pudo completar la lectura radiológica. Por favor, presiona Reintentar en unos segundos.'
          );
        } else if (/failed to fetch|networkerror|load failed/i.test(rawErr)) {
          setErrorMsg(
            'No se pudo conectar con el servidor de análisis. Verifica tu conexión a internet y presiona Reintentar.'
          );
        } else if (looksTechnicalOrEnglish) {
          setErrorMsg(
            'El servidor de análisis está saturado en este momento. Por favor, presiona Reintentar en unos segundos.'
          );
        } else {
          setErrorMsg(rawErr);
        }
      } finally {
        if (analysisRunIdRef.current === runId) {
          setStatusOverrideLegend(null);
          setIsAnalyzing(false);
        }
      }
    },
    [history, persistHistory, runPhaseWithRetry, sleepCancellable]
  );

  const handleOpenHistoryStudy = (item: SavedStudyRecord) => {
    setErrorMsg(null);
    setContext({
      pesoGramos: item.context?.pesoGramos ?? '',
      edadGestacionalSemanas: item.context?.edadGestacionalSemanas ?? '',
      diasDeVida: item.context?.diasDeVida ?? '',
      soporteRespiratorio: item.context?.soporteRespiratorio ?? 'Sin apoyo',
      dispositivosPresentes: Array.isArray(item.context?.dispositivosPresentes)
        ? item.context.dispositivosPresentes
        : [],
      otrosDispositivos: item.context?.otrosDispositivos ?? '',
    });
    setReport(item.report);
    setReportMeta(item.meta ?? null);
    setReportTimestamp(item.timestamp);
    if (item.thumbnailDataUrl) {
      const restoredImg: RadiographImage = {
        id: `restored-${item.id}`,
        name: 'Imagen guardada',
        dataUrl: item.thumbnailDataUrl,
        mimeType: 'image/jpeg',
        projection: item.projections[0] ?? 'AP',
        region: 'Tórax y Abdomen',
      };
      setImages([restoredImg]);
      setActiveImageId(restoredImg.id);
    } else {
      setImages([]);
      setActiveImageId(null);
    }
    setActiveTab('estudio');
  };

  const calcRef = getVertebralReference(calcWeight);
  const calcVertNum = Number.parseFloat(calcVertebrae) || 0;
  const calcMinCm = (calcVertNum * calcRef.minCm).toFixed(1);
  const calcMaxCm = (calcVertNum * calcRef.maxCm).toFixed(1);

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F9F8] text-[#141E1B] dark:bg-[#0D1412] dark:text-[#EDF3F1] transition-colors">
      {/* Strict 3-Zone Institutional Header matching Suite NICU-APPS */}
      <header className="sticky top-0 z-30 border-b border-[#E2E8E5] dark:border-[#22312C] bg-white/95 dark:bg-[#101816]/95 backdrop-blur-sm">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: NICU-APPS Circular Emblem + Editorial Serif Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('estudio')}
            className="flex items-center gap-3 whitespace-nowrap shrink-0 text-left"
          >
            <img
              src="/assets/aistudio/1796885413315_88663498.jpg"
              alt="Logotipo NICU-RADx · Suite NICU-APPS"
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-contain p-0.5 border border-[#DCE5E1] dark:border-[#263732] bg-white shrink-0"
            />
            <span className="font-editorial text-xl font-bold tracking-tight text-[#141E1B] dark:text-[#EDF3F1]">
              NICU-RADx
            </span>
          </button>

          {/* Zone 2: 4 Clean Single-Line Navigation Links */}
          <nav
            aria-label="Navegación principal"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {(
              [
                { id: 'estudio', label: 'Estudio' },
                { id: 'protocolo', label: 'Protocolo' },
                { id: 'historial', label: 'Historial' },
                { id: 'referencias', label: 'Referencias' },
              ] as const
            ).map((navItem) => {
              const active = activeTab === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => setActiveTab(navItem.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-[#146C53] text-[#146C53] dark:border-[#5DC9A3] dark:text-[#5DC9A3] font-semibold'
                      : 'border-transparent text-[#5A6B64] dark:text-[#96ACA3] hover:text-[#141E1B] dark:hover:text-[#EDF3F1]'
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action Pill */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleResetStudy}
              className="px-4 py-2 text-xs font-semibold rounded-full bg-[#146C53] text-white hover:bg-[#0F5642] transition-colors whitespace-nowrap shrink-0"
            >
              Nuevo Estudio
            </button>
          </div>
        </div>

        {/* Mobile navigation row */}
        <nav
          aria-label="Navegación móvil"
          className="md:hidden flex items-center gap-5 px-4 py-2 border-t border-[#E7EFEA] dark:border-[#22312C] overflow-x-auto text-xs font-medium"
        >
          {(
            [
              { id: 'estudio', label: 'Estudio' },
              { id: 'protocolo', label: 'Protocolo' },
              { id: 'historial', label: 'Historial' },
              { id: 'referencias', label: 'Referencias' },
            ] as const
          ).map((navItem) => {
            const active = activeTab === navItem.id;
            return (
              <button
                key={navItem.id}
                type="button"
                onClick={() => setActiveTab(navItem.id)}
                className={`py-1 whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-[#146C53] dark:text-[#5DC9A3] font-semibold'
                    : 'text-[#5A6B64] dark:text-[#96ACA3]'
                }`}
              >
                {navItem.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Suite Attribution Ribbon (mirrors Calculadora Neonatal mint sub-bar) */}
      <div className="no-print border-b border-[#D4E9DF] dark:border-[#1E332B] bg-[#EDF6F2] dark:bg-[#111E1A]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#146C53] dark:text-[#6AD1AC]">
            <span className="font-semibold">Imagenología Neonatal de Alta Complejidad</span>
            <span aria-hidden="true">·</span>
            <span>Mat. C. Solar · UPC Neonatal CASR · Suite NICU-APPS</span>
          </div>

          <button
            type="button"
            onClick={() => setIsDark((d) => !d)}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#CBE5D9] dark:border-[#264137] bg-white dark:bg-[#162520] text-xs font-medium text-[#146C53] dark:text-[#6AD1AC] hover:border-[#146C53] transition-colors whitespace-nowrap shrink-0"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{isDark ? 'Modo Claro' : 'Modo Oscuro'}</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'estudio' && (
          <div className="flex flex-col lg:flex-row items-start gap-6">
            {/* Left Column: Radiograph Viewer + Clinical Context */}
            <div className="no-print w-full lg:w-[44%] xl:w-[42%] shrink-0 space-y-5">
              <RadiographViewer
                images={images}
                activeImageId={activeImageId}
                onSelectImage={setActiveImageId}
                onAddFiles={handleAddFiles}
                onRemoveImage={handleRemoveImage}
                onUpdateImageMeta={handleUpdateImageMeta}
                vertebralRef={vertebralRef}
              />

              <ClinicalContextForm
                context={context}
                onChange={setContext}
                vertebralRef={vertebralRef}
                imageCount={images.length}
                isAnalyzing={isAnalyzing}
                onAnalyze={() => runAnalysis(images, context)}
              />
            </div>

            {/* Right Column: Formal Clinical Report or Minimalist Ready State */}
            <div className="w-full lg:flex-1 min-w-0">
              {errorMsg && (
                <div
                  role="alert"
                  className="mb-5 p-4 rounded-2xl border border-rose-300 dark:border-rose-900/70 bg-rose-50 dark:bg-rose-950/25 flex flex-col sm:flex-row sm:items-start justify-between gap-3 text-xs text-rose-800 dark:text-rose-200"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <p className="font-semibold">No se pudo generar el informe radiológico</p>
                      <p className="leading-relaxed break-words">{errorMsg}</p>
                    </div>
                  </div>
                  {images.length > 0 && !isAnalyzing && (
                    <button
                      type="button"
                      onClick={() => runAnalysis(images, context)}
                      className="px-3.5 py-1.5 text-xs font-semibold rounded-full border border-rose-400 bg-white dark:bg-rose-950/50 text-rose-700 dark:text-rose-200 hover:bg-rose-100 transition-colors whitespace-nowrap shrink-0 self-start"
                    >
                      Reintentar
                    </button>
                  )}
                </div>
              )}

              {isAnalyzing ? (
                <ReportProgressConsole
                  currentPhase={currentPhase}
                  phaseStatuses={phaseStatuses}
                  hasPhase2Devices={hasPhase2Devices}
                  statusOverrideLegend={statusOverrideLegend}
                />
              ) : report ? (
                <SystematicReportView
                  report={report}
                  context={context}
                  timestamp={reportTimestamp}
                  sourceImages={images}
                  meta={reportMeta}
                />
              ) : (
                <section className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] overflow-hidden">
                  <div className="p-6 sm:p-7 border-b border-[#E7EFEA] dark:border-[#22312C] flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-2">
                      <h1 className="font-editorial text-2xl font-bold text-[#141E1B] dark:text-[#EDF3F1]">
                        Lectura Radiológica Neonatal Sistemática
                      </h1>
                      <p className="text-sm text-[#4D6159] dark:text-[#9DB4AB] leading-relaxed max-w-2xl">
                        Adjunta una o más proyecciones radiográficas del recién nacido, completa los
                        antecedentes relevantes y genera un informe radiológico estructurado con
                        exportación institucional en PDF.
                      </p>
                    </div>
                    <img
                      src="/assets/aistudio/1796995286753_349cca53.jpg"
                      alt="NICU-APPS por Mat. C. Solar"
                      referrerPolicy="no-referrer"
                      className="h-12 w-auto object-contain rounded-xl bg-white px-2.5 py-1 border border-[#DCE5E1] dark:border-[#263732] shrink-0 self-start"
                    />
                  </div>

                  {/* Clean 6-Step Protocol Summary */}
                  <div className="p-6 sm:p-7">
                    <h2 className="font-editorial text-sm font-semibold text-[#146C53] dark:text-[#5DC9A3] mb-4">
                      Protocolo Secuencial de Lectura (6 Pasos)
                    </h2>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 text-xs">
                      <div className="space-y-1">
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          1. Identificación y calidad técnica
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          Proyección, simetría clavicular y costal, conteo de arcos costales
                          posteriores, penetración y artefactos externos.
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          2. Prioridad de seguridad en dispositivos
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          Trayecto y nivel vertebral distal de TET, SOG/SNG, CVU, CAU, PICC y
                          drenajes con clasificación óptima, subóptima o malposicionada.
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          3. Silueta cardiomediastínica y timo
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          Índice cardiotorácico, bordes cardíacos, sombra tímica y centralidad de la
                          vía aérea y mediastino.
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          4. Parénquima pulmonar y espacio pleural
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          Simetría ventilatoria, caracterización de patrones pulmonares,
                          atelectasias, signo de la columna y búsqueda activa de fugas aéreas.
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          5. Compartimento abdominal y marco óseo
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          Distribución de gas intestinal, signos de alarma gastrointestinal,
                          integridad clavicular, costal, vertebral y partes blandas.
                        </p>
                      </div>
                      <div className="space-y-1">
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          6. Impresión diagnóstica e informe PDF
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          Conclusiones correlacionadas con EG, días de vida y soporte ventilatorio,
                          adjuntando solo las proyecciones con hallazgos críticos.
                        </p>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        )}

        {activeTab === 'protocolo' && (
          <div className="space-y-7">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#DCE5E1] dark:border-[#263732] pb-6">
              <div className="space-y-1.5 max-w-2xl">
                <h1 className="font-editorial text-2xl font-bold text-[#141E1B] dark:text-[#EDF3F1]">
                  Protocolo de Lectura Radiológica Neonatal
                </h1>
                <p className="text-sm text-[#4D6159] dark:text-[#9DB4AB] leading-relaxed">
                  Referencias anatómicas vertebrales y criterios semiológicos aplicados en la
                  evaluación sistemática de radiografías neonatales.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('estudio')}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-[#146C53] text-white hover:bg-[#0F5642] transition-colors whitespace-nowrap self-start lg:self-auto"
              >
                <span>Volver al Estudio</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Vertebral Body Calibration Estimator */}
            <section className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="font-editorial text-base font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                  Estimación por Altura de Cuerpo Vertebral
                </h2>
                <p className="text-xs text-[#5A6B64] dark:text-[#96ACA3] mt-1">
                  Referencia orientativa para estimar desplazamientos de TET, CVU, CAU o PICC en
                  imágenes sin calibración DICOM.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-[#465952] dark:text-[#9EB5AC]">
                    Peso del recién nacido (g)
                  </span>
                  <input
                    type="number"
                    min={350}
                    max={6000}
                    value={calcWeight}
                    onChange={(e) => setCalcWeight(e.target.value)}
                    className="px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] focus:outline-none focus:border-[#146C53]"
                  />
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-[#465952] dark:text-[#9EB5AC]">
                    Desplazamiento (cuerpos vertebrales)
                  </span>
                  <input
                    type="number"
                    min={0.5}
                    max={8}
                    step={0.5}
                    value={calcVertebrae}
                    onChange={(e) => setCalcVertebrae(e.target.value)}
                    className="px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] focus:outline-none focus:border-[#146C53]"
                  />
                </label>

                <div className="p-3.5 rounded-xl border border-[#CBE5D9] dark:border-[#223A32] bg-[#EDF6F2] dark:bg-[#12221D]">
                  <div className="text-[11px] text-[#465952] dark:text-[#9EB5AC]">
                    Rango estimado ({calcRef.categoria})
                  </div>
                  <div className="text-lg font-mono tabular-nums font-semibold text-[#146C53] dark:text-[#5DC9A3] mt-0.5">
                    {calcMinCm} – {calcMaxCm} cm
                  </div>
                </div>
              </div>
            </section>

            {/* Structured Protocol Sections */}
            <div className="space-y-5">
              {SYSTEMATIC_GUIDE_SECTIONS.map((sec) => (
                <section
                  key={sec.number}
                  className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E7EFEA] dark:border-[#22312C] pb-3">
                    <h2 className="font-editorial text-base font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                      {sec.number}. {sec.title}
                    </h2>
                    <span className="text-xs text-[#146C53] dark:text-[#5DC9A3] font-medium">
                      {sec.standard}
                    </span>
                  </div>
                  <p className="text-sm text-[#4D6159] dark:text-[#9DB4AB] leading-relaxed">
                    {sec.summary}
                  </p>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                    {sec.items.map((item) => (
                      <div
                        key={item.label}
                        className="p-4 rounded-xl border border-[#E5EEE9] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816] space-y-1 text-xs"
                      >
                        <div className="font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                          {item.label}
                        </div>
                        <p className="text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                          {item.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'historial' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DCE5E1] dark:border-[#263732] pb-5">
              <div className="space-y-1">
                <h1 className="font-editorial text-2xl font-bold text-[#141E1B] dark:text-[#EDF3F1]">
                  Historial Local de Informes
                </h1>
                <p className="text-sm text-[#4D6159] dark:text-[#9DB4AB]">
                  Estudios recientes guardados localmente en este equipo para consulta durante el
                  turno.
                </p>
              </div>
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => persistHistory([])}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] text-[#5A6B64] dark:text-[#96ACA3] hover:border-rose-500 hover:text-rose-600 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Limpiar Historial</span>
                </button>
              )}
            </div>

            {history.length === 0 ? (
              <div className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] p-12 text-center space-y-3">
                <Clock className="w-7 h-7 text-[#8CA39A] mx-auto" />
                <p className="font-editorial text-base font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                  Sin estudios registrados en este turno
                </p>
                <p className="text-xs text-[#5A6B64] dark:text-[#96ACA3] max-w-md mx-auto">
                  Los informes generados aparecerán aquí para consulta rápida o reexportación en
                  PDF.
                </p>
                <button
                  type="button"
                  onClick={() => setActiveTab('estudio')}
                  className="mt-2 px-4 py-2 text-xs font-semibold rounded-full bg-[#146C53] text-white hover:bg-[#0F5642] transition-colors"
                >
                  Nuevo Estudio
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E7EFEA] dark:divide-[#22312C] border border-[#DCE5E1] dark:border-[#263732] rounded-2xl bg-white dark:bg-[#141E1B] overflow-hidden">
                {history.map((item) => {
                  const itemUrgency = isNicuRadxReport(item.report)
                    ? item.report.nivel_urgencia_global
                    : isMultiExposureReport(item.report)
                      ? item.report.nivel_urgencia_global
                      : item.report.conducta_y_sugerencias_accionables.nivel_urgencia_global;

                  return (
                    <div
                      key={item.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[#FAFDFB] dark:hover:bg-[#101816] transition-colors"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        {item.thumbnailDataUrl ? (
                          <img
                            src={item.thumbnailDataUrl}
                            alt={item.label}
                            referrerPolicy="no-referrer"
                            className="w-12 h-12 rounded-xl object-cover bg-black shrink-0 border border-[#DCE5E1] dark:border-[#263732]"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-[#EDF6F2] dark:bg-[#13221D] border border-[#D4E9DF] dark:border-[#223A32] flex items-center justify-center shrink-0">
                            <FileText className="w-5 h-5 text-[#146C53] dark:text-[#5DC9A3]" />
                          </div>
                        )}
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold text-[#141E1B] dark:text-[#EDF3F1] truncate">
                            {item.label}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#5A6B64] dark:text-[#96ACA3] font-mono tabular-nums">
                            <span>{item.timestamp}</span>
                            <span aria-hidden="true">·</span>
                            <span>{item.projections.join(' + ')}</span>
                            {item.context.pesoGramos && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{item.context.pesoGramos} g</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>{itemUrgency}</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleOpenHistoryStudy(item)}
                          className="px-3.5 py-1.5 text-xs font-semibold rounded-full bg-[#146C53] text-white hover:bg-[#0F5642] transition-colors whitespace-nowrap"
                        >
                          Abrir Informe
                        </button>
                        <button
                          type="button"
                          title="Eliminar del historial"
                          onClick={() =>
                            persistHistory(history.filter((entry) => entry.id !== item.id))
                          }
                          className="p-2 text-[#8CA39A] hover:text-rose-600 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'referencias' && (
          <div className="space-y-7 max-w-4xl">
            <div className="border-b border-[#DCE5E1] dark:border-[#263732] pb-5 space-y-1.5">
              <h1 className="font-editorial text-2xl font-bold text-[#141E1B] dark:text-[#EDF3F1]">
                Referencias Radiológicas y Autoría
              </h1>
              <p className="text-sm text-[#4D6159] dark:text-[#9DB4AB]">
                Bibliografía de imagenología pediátrica y neonatal empleada en el diseño del
                protocolo de lectura de NICU-RADx.
              </p>
            </div>

            {/* Suite Attribution Card */}
            <section className="rounded-2xl border border-[#CBE5D9] dark:border-[#223A32] bg-[#EDF6F2] dark:bg-[#111E1A] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-[#146C53] dark:text-[#5DC9A3]">
                  Suite NICU-APPS · Imagenología Neonatal
                </div>
                <h2 className="font-editorial text-lg font-bold text-[#141E1B] dark:text-[#EDF3F1]">
                  NICU-RADx
                </h2>
                <p className="text-xs text-[#28473C] dark:text-[#B5D3C7] leading-relaxed max-w-xl">
                  Aplicación clínica creada por{' '}
                  <strong className="font-semibold">Mat. C. Solar (UPC Neonatal CASR)</strong> como
                  parte de la suite <strong className="font-semibold">NICU-APPS</strong> de
                  herramientas de apoyo para unidades de paciente crítico neonatal.
                </p>
              </div>
              <img
                src="/assets/aistudio/1796995286753_349cca53.jpg"
                alt="NICU-APPS por Mat. C. Solar"
                referrerPolicy="no-referrer"
                className="h-14 w-auto object-contain rounded-xl bg-white px-3 py-1.5 border border-[#D4E9DF] shrink-0 self-start sm:self-center"
              />
            </section>

            {/* Strictly Radiological References List */}
            <section className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] divide-y divide-[#E7EFEA] dark:divide-[#22312C] overflow-hidden">
              <div className="px-6 py-4 bg-[#FAFDFB] dark:bg-[#101816] flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-[#146C53] dark:text-[#5DC9A3]" />
                <h2 className="font-editorial text-sm font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                  Bibliografía Radiológica Neonatal Aplicada
                </h2>
              </div>

              {RADIOLOGY_REFERENCES.map((ref, idx) => (
                <div key={ref.id} className="p-5 sm:px-6 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#146C53] dark:text-[#5DC9A3]">
                    {idx + 1}. {ref.category}
                  </div>
                  <p className="text-sm font-medium text-[#141E1B] dark:text-[#EDF3F1] leading-snug">
                    {ref.citation}
                  </p>
                  <p className="text-xs text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
                    {ref.applicationInApp}
                  </p>
                </div>
              ))}
            </section>
          </div>
        )}
      </main>

      {/* Quiet Institutional Footer */}
      <footer className="no-print border-t border-[#E2E8E5] dark:border-[#22312C] bg-white dark:bg-[#101816] mt-auto">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#5A6B64] dark:text-[#96ACA3]">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/1796995286753_349cca53.jpg"
              alt="Suite NICU-APPS"
              referrerPolicy="no-referrer"
              className="h-7 w-auto object-contain rounded bg-white px-1.5 py-0.5 border border-[#E5EEE9] shrink-0"
            />
            <span>
              NICU-RADx · Suite NICU-APPS · Creado por Mat. C. Solar (UPC Neonatal CASR)
            </span>
          </div>
          <span>Herramienta de apoyo radiológico · No sustituye el dictamen PACS definitivo</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
