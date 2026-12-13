import React, { useEffect, useState } from 'react';
import { CheckCircle2, Circle, MinusCircle } from 'lucide-react';

export type TwoPhaseStageId = 1 | 2 | 3 | 4;
export type PhaseStepStatus = 'pending' | 'active' | 'completed' | 'skipped';

export interface AnalysisConsoleStep {
  stage: TwoPhaseStageId;
  title: string;
  detail: string;
  status: PhaseStepStatus;
}

export interface ReportProgressConsoleProps {
  steps: AnalysisConsoleStep[];
  activeStepIndex: number;
  statusOverrideLegend?: string | null;
}

const STAGE_RANGES: Record<TwoPhaseStageId, { start: number; end: number; label: string; ticks: number }> = {
  1: { start: 0, end: 25, label: '0–25%', ticks: 16 },
  2: { start: 25, end: 50, label: '25–50%', ticks: 34 },
  3: { start: 50, end: 78, label: '50–78%', ticks: 14 },
  4: { start: 78, end: 100, label: '78–100%', ticks: 12 },
};

const STAGE_LEGENDS: Record<TwoPhaseStageId, string[]> = {
  1: [
    'Normalizando luminancia y calibrando referencias vertebrales C7–L5...',
    'Evaluando proyección de vía aérea, clavículas mediales (T1) y carina (T4)...',
    'Verificando márgenes de seguridad del tubo endotraqueal y rotación...',
  ],
  2: [
    'Aplicando penetración ósea 3× y realce tubular sobre clavículas y VCS...',
    'Diferenciando trayecto esofágico/gástrico de accesos vasculares centrales...',
    'Consolidando ubicación vertebral exacta y lateralidad (DER / IZQ)...',
  ],
  3: [
    'Evaluando parénquima pulmonar lóbulo por lóbulo en ventana parenquimatosa...',
    'Analizando silueta cardiomediastínica, gradientes basales y espacio pleural...',
    'Inspeccionando distribución aérea abdominal, marco óseo y partes blandas...',
  ],
  4: [
    'Integrando hallazgos vectoriales de dispositivos y análisis parenquimatoso...',
    'Correlacionando conclusiones con edad gestacional, peso y soporte ventilatorio...',
    'Redactando dictamen radiológico neonatal formal y síntesis para ficha clínica...',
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
  const activeStage: TwoPhaseStageId = activeStep?.stage ?? 1;
  const allCompleted =
    steps.length > 0 && steps.every((s) => s.status === 'completed' || s.status === 'skipped');

  // Rotate clinical progress legends every 2.2 s for the active stage
  useEffect(() => {
    setLegendIdx(0);
    const lines = STAGE_LEGENDS[activeStage];
    if (!lines || lines.length <= 1) return;

    const timer = window.setInterval(() => {
      setLegendIdx((prev) => (prev + 1) % lines.length);
    }, 2200);

    return () => window.clearInterval(timer);
  }, [activeStage, safeIdx]);

  // Smooth continuous 0% -> 100% progress bar calibrated to ~25 seconds total
  useEffect(() => {
    if (allCompleted) {
      setDisplayPercent(100);
      return;
    }

    const cfg = STAGE_RANGES[activeStage] ?? STAGE_RANGES[1];
    const floor = Math.max(2, cfg.start);
    const ceiling = activeStage === 4 ? 98 : cfg.end;
    const span = Math.max(4, ceiling - floor);
    const cruiseStep = Math.max(0.45, (span * 0.94) / cfg.ticks);

    const ticker = window.setInterval(() => {
      setDisplayPercent((prev) => {
        if (prev < floor) {
          const catchUp = Math.max(2.2, (floor - prev) * 0.42);
          return Math.min(floor, Math.round((prev + catchUp) * 10) / 10);
        }
        if (prev >= ceiling) return ceiling;

        const softLimit = ceiling - 1.0;
        const step =
          prev < softLimit ? cruiseStep : Math.max(0.08, (ceiling - prev) * 0.1);
        return Math.min(ceiling, Math.round((prev + step) * 10) / 10);
      });
    }, 350);

    return () => window.clearInterval(ticker);
  }, [allCompleted, activeStage]);

  const activeLegend =
    statusOverrideLegend?.trim() ||
    STAGE_LEGENDS[activeStage]?.[legendIdx] ||
    STAGE_LEGENDS[1][0];
  const roundedPercent = Math.min(100, Math.max(0, Math.round(displayPercent)));
  const currentRangeLabel = STAGE_RANGES[activeStage]?.label ?? '0–100%';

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
            Lectura Radiológica de Alta Precisión · Etapa {safeIdx + 1} de {totalSteps}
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
        {/* Continuous 0% -> 100% Progress Bar + Clinical Legend */}
        <div className="space-y-3">
          <div
            role="progressbar"
            aria-valuenow={roundedPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Progreso del análisis radiológico"
            className="h-2.5 w-full rounded-full bg-[#E6EFEA] dark:bg-[#1D2D27] overflow-hidden"
          >
            <div
              className="h-full w-full rounded-full bg-[#146C53] dark:bg-[#4CC39A] origin-left transition-transform duration-500 ease-out"
              style={{ transform: `scaleX(${Math.max(0.02, displayPercent / 100)})` }}
            />
          </div>

          <div className="flex items-center justify-between gap-3 text-xs">
            <p
              key={statusOverrideLegend ? 'override' : `${activeStage}-${legendIdx}`}
              className="text-[#233830] dark:text-[#D1E4DC] font-medium leading-relaxed transition-opacity duration-300"
            >
              {activeLegend}
            </p>
            <span className="font-mono tabular-nums text-[11px] text-[#6A7D75] dark:text-[#88A197] whitespace-nowrap shrink-0">
              {currentRangeLabel}
            </span>
          </div>

          <p className="text-[11px] text-[#5A6B64] dark:text-[#8CA39A] leading-relaxed">
            Procesamiento escalonado de alta precisión en curso (~25 s) con recortes anatómicos
            dirigidos para este paciente.
          </p>
        </div>

        {/* 4 Visible Anatomical Stages Checklist */}
        <ol className="divide-y divide-[#E7EFEA] dark:divide-[#22312C] border-t border-b border-[#E7EFEA] dark:border-[#22312C]">
          {steps.map((item, idx) => {
            const isActive = item.status === 'active';
            const isCompleted = item.status === 'completed';
            const isSkipped = item.status === 'skipped';
            const statusLabel = isCompleted
              ? 'Completada'
              : isSkipped
                ? 'Omitida · sin dispositivos'
                : isActive
                  ? 'En proceso'
                  : 'Pendiente';
            const range = STAGE_RANGES[item.stage];

            return (
              <li
                key={`${item.stage}-${idx}`}
                className={`py-3.5 px-2 flex items-start justify-between gap-4 transition-colors ${
                  isActive ? 'bg-[#F3FAF6] dark:bg-[#12221D]/70 rounded-lg' : ''
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="mt-0.5 shrink-0" aria-hidden="true">
                    {isCompleted ? (
                      <CheckCircle2 className="w-4 h-4 text-[#146C53] dark:text-[#5DC9A3]" />
                    ) : isSkipped ? (
                      <MinusCircle className="w-4 h-4 text-[#8CA39A] dark:text-[#5F766D]" />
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
