import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle } from 'lucide-react';
import type { MicroPhaseNumber } from '../types/radiology';

export type PhaseStepStatus = 'pending' | 'active' | 'completed';

export interface MicroPhaseConsoleStep {
  phase: MicroPhaseNumber;
  title: string;
  detail: string;
  status: PhaseStepStatus;
}

export interface ReportProgressConsoleProps {
  steps: MicroPhaseConsoleStep[];
  activeStepIndex: number;
  statusOverrideLegend?: string | null;
}

const MICRO_PHASE_LEGENDS: Record<MicroPhaseNumber, string[]> = {
  1: [
    'Normalizando histograma y filtrando patrón moiré...',
    'Calibrando ejes vertebrales C7–L5 y arcos costales posteriores...',
    'Consolidando referencia anatómica de simetría y penetración...',
  ],
  2: [
    'Aplicando exposición alta e inversión tonal en vía aérea...',
    'Comparando punta del TET frente a extremos mediales de clavículas (T1)...',
    'Verificando margen de seguridad sobre bifurcación bronquial (carina)...',
  ],
  3: [
    'Aplicando subexposición ósea y realce tubular sobre clavículas y VCS...',
    'Inspeccionando trayectos vasculares en ambos lados (DER / IZQ)...',
    'Determinando tercio clavicular y relación con vena cava superior...',
  ],
  4: [
    'Aplicando realce lumbar 12×12 sobre eje vertebral T8–L5...',
    'Verificando continuidad real de catéteres umbilicales y PICC inferior...',
    'Contrastando niveles vertebrales lumbares y unión cavoatrial...',
  ],
  5: [
    'Rastreando trayecto esofágico y curvatura hacia cámara gástrica...',
    'Verificando posición de punta distal, muesca proximal y drenajes...',
    'Validando lateralidad y permeabilidad aparente de sondas...',
  ],
  6: [
    'Realizando análisis de tejidos en ventana parenquimatosa...',
    'Evaluando gradientes de radiodensidad basal y retrocardíaca...',
    'Inspeccionando silueta cardiomediastínica, pleura, abdomen y marco óseo...',
  ],
  7: [
    'Evaluando Signo de la Columna sobre cuerpos vertebrales T9–T12...',
    'Inspeccionando espacio retroesternal, fugas anteriores y profundidad AP...',
    'Correlacionando hallazgos laterales con proyección frontal...',
  ],
  8: [
    'Preparando integración vectorial de hallazgos parciales...',
    'Reconciliando dispositivos consignados con antecedentes clínicos...',
    'Generando dictamen radiológico neonatal estructurado y síntesis clínica...',
  ],
};

export const ReportProgressConsole: React.FC<ReportProgressConsoleProps> = ({
  steps,
  activeStepIndex,
  statusOverrideLegend,
}) => {
  const [displayPercent, setDisplayPercent] = useState(2);
  const [legendIdx, setLegendIdx] = useState(0);

  const totalSteps = Math.max(1, steps.length);
  const safeIdx = Math.min(Math.max(0, activeStepIndex), totalSteps - 1);
  const activeStep = steps[safeIdx];
  const activePhase: MicroPhaseNumber = activeStep?.phase ?? 1;
  const allCompleted = steps.length > 0 && steps.every((s) => s.status === 'completed');

  const stepRanges = useMemo(() => {
    const count = Math.max(1, steps.length);
    return steps.map((_, idx) => {
      const start = Math.round((idx / count) * 100);
      const end = idx === count - 1 ? 100 : Math.round(((idx + 1) / count) * 100);
      return { start, end, label: `${start}–${end}%` };
    });
  }, [steps]);

  // Rotate progressive technical legends every 2.2 seconds for the current active micro-phase
  useEffect(() => {
    setLegendIdx(0);
    const lines = MICRO_PHASE_LEGENDS[activePhase];
    if (!lines || lines.length <= 1) return;

    const timer = window.setInterval(() => {
      setLegendIdx((prev) => (prev + 1) % lines.length);
    }, 2200);

    return () => window.clearInterval(timer);
  }, [activePhase, safeIdx]);

  // Smooth continuous 350 ms progress ticker calibrated to ~9–10 s per active micro-phase
  useEffect(() => {
    if (allCompleted) {
      setDisplayPercent(100);
      return;
    }

    const range = stepRanges[safeIdx] ?? { start: 0, end: 100 };
    const floor = Math.max(2, range.start);
    const ceiling = safeIdx === totalSteps - 1 ? 98 : range.end;
    const span = Math.max(4, ceiling - floor);
    // ~9.5 s per visual micro-phase (~27 ticks @ 350 ms); final synthesis (~4 s = ~11 ticks)
    const targetTicks = activePhase === 8 ? 11 : 27;
    const cruiseStep = Math.max(0.35, (span * 0.92) / targetTicks);

    const ticker = window.setInterval(() => {
      setDisplayPercent((prev) => {
        if (prev < floor) {
          const catchUp = Math.max(1.4, (floor - prev) * 0.35);
          return Math.min(floor, Math.round((prev + catchUp) * 10) / 10);
        }
        if (prev >= ceiling) return ceiling;

        const softLimit = ceiling - 1.0;
        const step =
          prev < softLimit ? cruiseStep : Math.max(0.06, (ceiling - prev) * 0.08);
        return Math.min(ceiling, Math.round((prev + step) * 10) / 10);
      });
    }, 350);

    return () => window.clearInterval(ticker);
  }, [allCompleted, safeIdx, stepRanges, totalSteps, activePhase]);

  const activeLegend =
    statusOverrideLegend?.trim() ||
    MICRO_PHASE_LEGENDS[activePhase]?.[legendIdx] ||
    MICRO_PHASE_LEGENDS[1][0];
  const roundedPercent = Math.min(100, Math.max(0, Math.round(displayPercent)));
  const currentRangeLabel = stepRanges[safeIdx]?.label ?? '0–100%';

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
            Lectura Radiológica por Micro-Fases · Etapa {safeIdx + 1} de {totalSteps}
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
            aria-label="Progreso del análisis radiológico por micro-fases"
            className="h-2.5 w-full rounded-full bg-[#E6EFEA] dark:bg-[#1D2D27] overflow-hidden"
          >
            <div
              className="h-full w-full rounded-full bg-[#146C53] dark:bg-[#4CC39A] origin-left transition-transform duration-500 ease-out"
              style={{ transform: `scaleX(${Math.max(0.02, displayPercent / 100)})` }}
            />
          </div>

          <div className="flex items-center justify-between gap-3 text-xs">
            <p
              key={statusOverrideLegend ? 'override' : `${activePhase}-${legendIdx}`}
              className="text-[#233830] dark:text-[#D1E4DC] font-medium leading-relaxed transition-opacity duration-300"
            >
              {activeLegend}
            </p>
            <span className="font-mono tabular-nums text-[11px] text-[#6A7D75] dark:text-[#88A197] whitespace-nowrap shrink-0">
              {currentRangeLabel}
            </span>
          </div>

          <p className="text-[11px] text-[#5A6B64] dark:text-[#8CA39A] leading-relaxed">
            Procesamiento escalonado de alta precisión en curso (~35–48 s) con micro-recortes
            anatómicos específicos para este paciente.
          </p>
        </div>

        {/* Dynamic Active Stages Checklist (1/N .. N/N) */}
        <ol className="divide-y divide-[#E7EFEA] dark:divide-[#22312C] border-t border-b border-[#E7EFEA] dark:border-[#22312C]">
          {steps.map((item, idx) => {
            const isActive = item.status === 'active';
            const isCompleted = item.status === 'completed';
            const statusLabel = isCompleted
              ? 'Completada'
              : isActive
                ? 'En proceso'
                : 'Pendiente';
            const range = stepRanges[idx];

            return (
              <li
                key={`${item.phase}-${idx}`}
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
                            : 'text-[#5A6B64] dark:text-[#96ACA3]'
                      }`}
                    >
                      <span className="font-mono tabular-nums mr-1.5 text-xs opacity-80">
                        {idx + 1}/{totalSteps}
                      </span>
                      {item.title}
                    </div>
                    <p className="text-xs text-[#5A6B64] dark:text-[#8CA39A] leading-relaxed">
                      {item.detail}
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
                  {range && (
                    <div className="font-mono tabular-nums text-[11px] text-[#8CA39A] dark:text-[#6A8279]">
                      {range.label}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
};
