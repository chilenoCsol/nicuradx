import React from 'react';
import { AlertCircle, Loader2, Stethoscope } from 'lucide-react';
import {
  DEVICE_CHECKLIST_OPTIONS,
  RESPIRATORY_SUPPORT_OPTIONS,
  type ClinicalContext,
  type DeviceChecklistKey,
  type RespiratorySupport,
  type VertebralCalibrationInfo,
} from '../types/radiology';

interface ClinicalContextFormProps {
  context: ClinicalContext;
  onChange: (next: ClinicalContext) => void;
  vertebralRef: VertebralCalibrationInfo;
  imageCount: number;
  isAnalyzing: boolean;
  onAnalyze: () => void;
}

export const ClinicalContextForm: React.FC<ClinicalContextFormProps> = ({
  context,
  onChange,
  vertebralRef,
  imageCount,
  isAnalyzing,
  onAnalyze,
}) => {
  const selectedDevices = context.dispositivosPresentes ?? [];
  const hasOtros = selectedDevices.includes('otros');

  const update = <K extends keyof ClinicalContext>(field: K, value: ClinicalContext[K]) => {
    onChange({ ...context, [field]: value });
  };

  const toggleDevice = (key: DeviceChecklistKey) => {
    const exists = selectedDevices.includes(key);
    const nextDevices = exists
      ? selectedDevices.filter((item) => item !== key)
      : [...selectedDevices, key];
    onChange({
      ...context,
      dispositivosPresentes: nextDevices,
      otrosDispositivos:
        key === 'otros' && exists ? '' : context.otrosDispositivos ?? '',
    });
  };

  return (
    <section
      aria-label="Antecedentes clínicos del recién nacido"
      className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] overflow-hidden"
    >
      <div className="px-5 py-3.5 border-b border-[#E7EFEA] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816] flex items-center justify-between gap-4">
        <h2 className="font-editorial text-[15px] font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
          Antecedentes Clínicos
        </h2>
        <span className="text-xs font-mono tabular-nums text-[#146C53] dark:text-[#5DC9A3]">
          1 vértebra ≈ {vertebralRef.rangoCmPorVertebra}
        </span>
      </div>

      <div className="p-5 space-y-5">
        {/* Bloque 1: Datos básicos */}
        <div className="space-y-3">
          <div className="text-xs font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
            1. Datos del recién nacido
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#465952] dark:text-[#9EB5AC]">
                Peso (g)
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={300}
                max={6500}
                placeholder="Ej. 1460"
                value={context.pesoGramos}
                onChange={(e) => update('pesoGramos', e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] placeholder:text-[#96ACA3] focus:outline-none focus:border-[#146C53] focus:ring-2 focus:ring-[#146C53]/15 transition-colors"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#465952] dark:text-[#9EB5AC]">
                Edad gestacional (sem)
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={22}
                max={43}
                step="0.5"
                placeholder="Ej. 28"
                value={context.edadGestacionalSemanas}
                onChange={(e) => update('edadGestacionalSemanas', e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] placeholder:text-[#96ACA3] focus:outline-none focus:border-[#146C53] focus:ring-2 focus:ring-[#146C53]/15 transition-colors"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-[#465952] dark:text-[#9EB5AC]">
                Días de vida
              </span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={365}
                placeholder="Ej. 2"
                value={context.diasDeVida}
                onChange={(e) => update('diasDeVida', e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] placeholder:text-[#96ACA3] focus:outline-none focus:border-[#146C53] focus:ring-2 focus:ring-[#146C53]/15 transition-colors"
              />
            </label>
          </div>
          <div className="px-3.5 py-2 rounded-xl border border-[#D4E9DF] dark:border-[#223A32] bg-[#EDF6F2] dark:bg-[#12221D] text-[11.5px] text-[#28473C] dark:text-[#A9CFC0] flex flex-wrap items-center justify-between gap-2">
            <span>
              Referencia vertebral:{' '}
              <strong className="font-semibold text-[#146C53] dark:text-[#5DC9A3]">
                {vertebralRef.categoria}
              </strong>
            </span>
            <span className="font-mono tabular-nums font-medium">
              {vertebralRef.rangoCmPorVertebra} / cuerpo
            </span>
          </div>
        </div>

        {/* Bloque 2: Apoyo ventilatorio */}
        <div className="space-y-2 pt-3.5 border-t border-[#E7EFEA] dark:border-[#22312C]">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
              2. Soporte ventilatorio
            </span>
            <select
              value={context.soporteRespiratorio}
              onChange={(e) =>
                update('soporteRespiratorio', e.target.value as RespiratorySupport)
              }
              className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] focus:outline-none focus:border-[#146C53] focus:ring-2 focus:ring-[#146C53]/15 transition-colors"
            >
              {RESPIRATORY_SUPPORT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Bloque 3: Dispositivos invasivos presentes */}
        <div className="space-y-2.5 pt-3.5 border-t border-[#E7EFEA] dark:border-[#22312C]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
              3. Dispositivos invasivos presentes
            </span>
            {selectedDevices.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...context,
                    dispositivosPresentes: [],
                    otrosDispositivos: '',
                  })
                }
                className="text-xs font-medium text-[#5A6B64] hover:text-rose-600 dark:text-[#96ACA3] dark:hover:text-rose-400 transition-colors whitespace-nowrap shrink-0"
              >
                Limpiar ({selectedDevices.length})
              </button>
            )}
          </div>

          <div
            role="note"
            className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 flex items-start gap-2.5 text-[11.5px] leading-relaxed text-amber-950 dark:text-amber-200"
          >
            <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
            <p>
              <strong className="font-semibold">Aviso de alcance y estabilidad:</strong> Consigna
              todos los elementos invasivos presentes en el paciente. Para mantener la estabilidad
              del sistema y optimizar el consumo de IA, los elementos invasivos no consignados en
              esta solicitud no serán adecuadamente revisados ni contarán con recortes dirigidos.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DEVICE_CHECKLIST_OPTIONS.map((opt) => {
              const checked = selectedDevices.includes(opt.key);
              return (
                <label
                  key={opt.key}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors select-none ${
                    checked
                      ? 'border-[#146C53] bg-[#EDF6F2] dark:bg-[#132922] text-[#141E1B] dark:text-[#EDF3F1] font-medium'
                      : 'border-[#DCE5E1] dark:border-[#263732] bg-[#FAFDFB] dark:bg-[#101816] text-[#354740] dark:text-[#B5CBC2] hover:border-[#9ECBB8] dark:hover:border-[#345448]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDevice(opt.key)}
                    className="w-4 h-4 rounded border-[#B9CEC5] dark:border-[#355046] accent-[#146C53] shrink-0"
                  />
                  <span className="leading-snug">{opt.label}</span>
                </label>
              );
            })}
          </div>

          {hasOtros && (
            <label className="flex flex-col gap-1 pt-1">
              <span className="text-xs font-medium text-[#5A6B64] dark:text-[#96ACA3]">
                Especificar otros dispositivos (opcional)
              </span>
              <input
                type="text"
                maxLength={120}
                placeholder="Ej. catéter femoral derecho, drenaje abdominal..."
                value={context.otrosDispositivos ?? ''}
                onChange={(e) => update('otrosDispositivos', e.target.value)}
                className="w-full px-3.5 py-2 text-xs rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-[#FCFDFC] dark:bg-[#0E1614] text-[#141E1B] dark:text-[#EDF3F1] placeholder:text-[#96ACA3] focus:outline-none focus:border-[#146C53]"
              />
            </label>
          )}
        </div>

        {/* Primary Analyze CTA */}
        <div className="space-y-2 pt-2">
          <button
            type="button"
            disabled={imageCount === 0 || isAnalyzing}
            onClick={onAnalyze}
            className="w-full py-3 px-5 rounded-full text-sm font-semibold text-white bg-[#146C53] hover:bg-[#0F5642] disabled:bg-[#C9D6D1] dark:disabled:bg-[#22312C] disabled:text-[#6E827A] dark:disabled:text-[#667D74] disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Generando informe radiológico...</span>
              </>
            ) : (
              <>
                <Stethoscope className="w-4 h-4" />
                <span>Generar Informe Radiológico</span>
              </>
            )}
          </button>
          <p className="text-[11.5px] text-center text-[#5A6B64] dark:text-[#8CA39A]">
            Basta con adjuntar una o más proyecciones radiográficas para iniciar la evaluación.
          </p>
        </div>
      </div>
    </section>
  );
};
