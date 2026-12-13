import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, MinusCircle } from 'lucide-react';

export type AnalysisPhaseNumber = 1 | 2 | 3 | 4;
export type PhaseStepStatus = 'pending' | 'active' | 'completed' | 'skipped';

export interface ReportProgressConsoleProps {
  currentPhase: AnalysisPhaseNumber;
  phaseStatuses: Record<AnalysisPhaseNumber, PhaseStepStatus>;
  hasPhase2Devices: boolean;
  statusOverrideLegend?: string | null;
}

interface PhaseDescriptor {
  phase: AnalysisPhaseNumber;
  title: string;
  rangeLabel: string;
  rangeStart: number;
  rangeEnd: number;
  detail: string;
  skippedDetail?: string;
}

const PHASE_DESCRIPTORS: PhaseDescriptor[] = [
  {
    phase: 1,
    title: 'Calibración Vertebral y Vía Aérea',
    rangeLabel: '0–26%',
    rangeStart: 0,
    rangeEnd: 26,
    detail: 'Calidad técnica, ejes vertebrales T1–L5, carina y relación de TET',
  },
  {
    phase: 2,
    title: 'Dispositivos Vasculares y Sondas',
    rangeLabel: '26–54%',
    rangeStart: 26,
    rangeEnd: 54,
    detail: 'Rastreo 3× de catéteres centrales/lumbares y verificación de sondas',
    skippedDetail: 'Omitida automáticamente · sin dispositivos vasculares ni sondas consignados',
  },
  {
    phase: 3,
    title: 'Análisis Tisular Torácico, Abdominal y Óseo',
    rangeLabel: '54–82%',
    rangeStart: 54,
    rangeEnd: 82,
    detail: 'Cardiomediastino, parénquima lóbulo por lóbulo, pleura, abdomen y marco óseo',
  },
  {
    phase: 4,
    title: 'Integración Clínica y Dictamen Formal',
    rangeLabel: '82–100%',
    rangeStart: 82,
    rangeEnd: 100,
    detail: 'Correlación con peso, EG, soporte ventilatorio y síntesis para ficha clínica',
  },
];

const PHASE_LEGENDS: Record<AnalysisPhaseNumber, string[]> = {
  1: [
    'Normalizando histograma y filtrando patrón moiré...',
    'Calibrando ejes vertebrales T1–L5 y arcos costales...',
    'Aplicando inversión tonal 3× en columna aérea y carina...',
    'Consolidando coordenadas anatómicas de vía aérea...',
  ],
  2: [
    'Aplicando aumento 3× CLAHE sobre eje vascular central...',
    'Rastreando filamentos radiopacos de bajo calibre (1–2 Fr)...',
    'Verificando unión cavoatrial y referencias lumbares...',
    'Validando márgenes de seguridad de dispositivos...',
  ],
  3: [
    'Realizando análisis de tejidos en ventana parenquimatosa...',
    'Evaluando gradientes de radiodensidad basal y retrocardíaca...',
    'Inspeccionando silueta cardiomediastínica y espacio pleural...',
    'Auditando compartimento abdominal y marco óseo...',
  ],
  4: [
    'Preparando integración vectorial de hallazgos...',
    'Correlacionando imagenología con edad gestacional y soporte...',
    'Generando dictamen radiológico neonatal estructurado...',
  ],
};

interface PhasePacingSpec {
  floor: number;
  ceiling: number;
  cruiseStepPerTick: number;
}

function getPhasePacingSpec(
  currentPhase: AnalysisPhaseNumber,
  phaseStatuses: Record<AnalysisPhaseNumber, PhaseStepStatus>
): PhasePacingSpec {
  if (phaseStatuses[4] === 'completed') {
    return { floor: 100, ceiling: 100, cruiseStepPerTick: 10 };
  }
  // Calibrated for 400 ms ticks across ~20–22 s per phase (request + anti-saturation cooldown)
  if (currentPhase === 4) {
    return { floor: 82, ceiling: 98, cruiseStepPerTick: 1.1 };
  }
  if (currentPhase === 3) {
    return { floor: 54, ceiling: 82, cruiseStepPerTick: 0.52 };
  }
  if (currentPhase === 2) {
    return { floor: 26, ceiling: 54, cruiseStepPerTick: 0.5 };
  }
  return { floor: 1, ceiling: 26, cruiseStepPerTick: 0.46 };
}

export const ReportProgressConsole: React.FC<ReportProgressConsoleProps> = ({
  currentPhase,
  phaseStatuses,
  hasPhase2Devices,
  statusOverrideLegend,
}) => {
  const [displayPercent, setDisplayPercent] = useState(1);
  const [legendIdx, setLegendIdx] = useState(0);

  // Rotate progressive technical/clinical legends every 2.5 seconds within the active phase
  useEffect(() => {
    setLegendIdx(0);
    const lines = PHASE_LEGENDS[currentPhase];
    if (!lines || lines.length <= 1) return;

    const timer = window.setInterval(() => {
      setLegendIdx((prev) => (prev + 1) % lines.length);
    }, 2500);

    return () => window.clearInterval(timer);
  }, [currentPhase]);

  // Continuous smooth 400 ms timer advancing inside each phase's assigned range (~65–75 s total)
  useEffect(() => {
    const { floor, ceiling, cruiseStepPerTick } = getPhasePacingSpec(
      currentPhase,
      phaseStatuses
    );

    if (floor === 100 && ceiling === 100) {
      setDisplayPercent(100);
      return;
    }

    const ticker = window.setInterval(() => {
      setDisplayPercent((prev) => {
        // Fluid catch-up when advancing phases (including when Phase 2 is skipped)
        if (prev < floor) {
          const catchUp = Math.max(1.8, (floor - prev) * 0.35);
          return Math.min(floor, Math.round((prev + catchUp) * 10) / 10);
        }

        if (prev >= ceiling) return ceiling;

        const softLimit = ceiling - 1.2;
        const step =
          prev < softLimit
            ? cruiseStepPerTick
            : Math.max(0.06, (ceiling - prev) * 0.08);

        return Math.min(ceiling, Math.round((prev + step) * 10) / 10);
      });
    }, 400);

    return () => window.clearInterval(ticker);
  }, [currentPhase, phaseStatuses]);

  const activeLegend =
    statusOverrideLegend?.trim() ||
    PHASE_LEGENDS[currentPhase]?.[legendIdx] ||
    PHASE_LEGENDS[currentPhase][0];
  const roundedPercent = Math.min(100, Math.max(0, Math.round(displayPercent)));

  return (
    <section
      aria-live="polite"
      aria-busy="true"
      className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] overflow-hidden"
    >
      {/* Top Progress Header */}
      <div className="px-6 py-5 border-b border-[#E7EFEA] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816] flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#146C53] dark:text-[#5DC9A3]">
            Lectura Radiológica Escalonada · Fase {currentPhase} de 4
          </div>
          <h2 className="font-editorial text-xl font-bold text-[#141E1B] dark:text-[#EDF3F1]">
            Procesando estudio radiológico neonatal
          </h2>
        </div>

        <div className="text-right">
          <div className="text-[11px] text-[#5A6B64] dark:text-[#8CA39A]">Progreso del análisis</div>
          <div className="font-mono tabular-nums text-3xl font-bold tracking-tight text-[#146C53] dark:text-[#5DC9A3]">
            {roundedPercent}%
          </div>
        </div>
      </div>

      <div className="p-6 sm:p-7 space-y-6">
        {/* Continuous Progress Bar + Rotating Technical Legend + Precision Note */}
        <div className="space-y-3">
          <div
            role="progressbar"
            aria-valuenow={roundedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progreso del análisis radiológico por fases"
            className="h-2.5 w-full rounded-full bg-[#E6EFEA] dark:bg-[#1D2D27] overflow-hidden"
          >
            <div
              className="h-full w-full rounded-full bg-[#146C53] dark:bg-[#4CC39A] origin-left transition-transform duration-500 ease-out"
              style={{ transform: `scaleX(${Math.max(0.015, displayPercent / 100)})` }}
            />
          </div>

          <div className="flex items-center justify-between gap-3 text-xs">
            <p
              key={statusOverrideLegend ? 'override' : `${currentPhase}-${legendIdx}`}
              className="text-[#233830] dark:text-[#D1E4DC] font-medium leading-relaxed transition-opacity duration-300"
            >
              {activeLegend}
            </p>
            <span className="font-mono tabular-nums text-[11px] text-[#6A7D75] dark:text-[#88A197] whitespace-nowrap shrink-0">
              {PHASE_DESCRIPTORS[currentPhase - 1]?.rangeLabel}
            </span>
          </div>

          <p className="text-[11px] text-[#5A6B64] dark:text-[#8CA39A] leading-relaxed">
            Procesamiento escalonado de alta precisión en curso (~1 min) para asegurar estabilidad
            y máxima sensibilidad diagnóstica.
          </p>
        </div>

        {/* Clean 4-Stage Checklist */}
        <ol className="divide-y divide-[#E7EFEA] dark:divide-[#22312C] border-t border-b border-[#E7EFEA] dark:border-[#22312C]">
          {PHASE_DESCRIPTORS.map((item) => {
            const status = phaseStatuses[item.phase];
            const isActive = status === 'active';
            const isCompleted = status === 'completed';
            const isSkipped = status === 'skipped';

            const description =
              item.phase === 2 && !hasPhase2Devices && (isSkipped || status === 'pending')
                ? item.skippedDetail ?? item.detail
                : item.detail;

            const statusLabel = isCompleted
              ? 'Completada'
              : isActive
                ? 'En proceso'
                : isSkipped
                  ? 'Omitida'
                  : 'Pendiente';

            return (
              <li
                key={item.phase}
                className={`py-3.5 px-2 flex items-start justify-between gap-4 transition-colors ${
                  isActive ? 'bg-[#F3FAF6] dark:bg-[#12221D]/70 rounded-lg' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 shrink-0" aria-hidden="true">
                    {isCompleted ? (
                      <CheckCircle2 className="w-4 h-4 text-[#146C53] dark:text-[#5DC9A3]" />
                    ) : isActive ? (
                      <span className="relative flex h-4 w-4 items-center justify-center">
                        <span className="animate-ping absolute inline-flex h-3.5 w-3.5 rounded-full bg-[#146C53]/40 dark:bg-[#5DC9A3]/40" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#146C53] dark:bg-[#5DC9A3]" />
                      </span>
                    ) : isSkipped ? (
                      <MinusCircle className="w-4 h-4 text-[#8CA39A] dark:text-[#5E776E]" />
                    ) : (
                      <Circle className="w-4 h-4 text-[#B7C8C0] dark:text-[#3A5048]" />
                    )}
                  </div>

                  <div className="min-w-0 space-y-0.5">
                    <div
                      className={`text-sm font-semibold leading-snug ${
                        isActive
                          ? 'text-[#146C53] dark:text-[#6AD1AC]'
                          : isCompleted
                            ? 'text-[#141E1B] dark:text-[#EDF3F1]'
                            : isSkipped
                              ? 'text-[#738880] dark:text-[#7E968D]'
                              : 'text-[#5A6B64] dark:text-[#96ACA3]'
                      }`}
                    >
                      Fase {item.phase}. {item.title}
                    </div>
                    <p className="text-xs text-[#5A6B64] dark:text-[#8CA39A] leading-relaxed">
                      {description}
                    </p>
                  </div>
                </div>

                <div className="text-right shrink-0 space-y-0.5">
                  <div
                    className={`text-xs font-medium whitespace-nowrap ${
                      isCompleted
                        ? 'text-[#146C53] dark:text-[#5DC9A3]'
                        : isActive
                          ? 'text-[#146C53] dark:text-[#6AD1AC] font-semibold'
                          : 'text-[#7B8F87] dark:text-[#7B928A]'
                    }`}
                  >
                    {statusLabel}
                  </div>
                  <div className="font-mono tabular-nums text-[11px] text-[#8CA39A] dark:text-[#6A8279]">
                    {item.rangeLabel}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};
