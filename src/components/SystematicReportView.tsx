import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Copy,
  FileDown,
  Info,
  Loader2,
  Printer,
} from 'lucide-react';
import { MarkdownClinicalBlock } from './MarkdownClinicalBlock';
import { CriticalProjectionsView } from './CriticalProjectionsView';
import {
  generateInstitutionalPdf,
  type CriticalProjectionImageSource,
} from '../utils/pdfReport';
import {
  isMultiExposureReport,
  isNicuRadxReport,
  type AnalysisResponseMeta,
  type AnyRadiologyReport,
  type ClinicalContext,
  type NicuRadxRadiologyReport,
  type RadiographImage,
} from '../types/radiology';

interface SystematicReportViewProps {
  report: AnyRadiologyReport;
  context: ClinicalContext;
  timestamp?: string;
  sourceImages: RadiographImage[];
  meta?: AnalysisResponseMeta | null;
}

function formatNicuRadxPlainText(
  report: NicuRadxRadiologyReport,
  context: ClinicalContext,
  timestamp?: string
): string {
  const facts = [
    context.pesoGramos ? `Peso: ${context.pesoGramos} g` : null,
    context.edadGestacionalSemanas ? `EG: ${context.edadGestacionalSemanas} sem` : null,
    context.diasDeVida ? `Edad: ${context.diasDeVida} días` : null,
    `Soporte: ${context.soporteRespiratorio || 'Sin apoyo'}`,
  ]
    .filter(Boolean)
    .join(' · ');

  return [
    'NICU-RADx — INFORME RADIOLÓGICO NEONATAL (SUITE NICU-APPS)',
    '==========================================================',
    timestamp ? `Fecha: ${timestamp}` : '',
    `Prioridad clínica: ${report.nivel_urgencia_global}`,
    `Paciente: ${facts}`,
    '',
    ...(report.sintesis_ficha_clinica
      ? ['SÍNTESIS PARA FICHA CLÍNICA ELECTRÓNICA', report.sintesis_ficha_clinica, '']
      : []),
    '1. ALERTAS CRÍTICAS DE SEGURIDAD',
    report.alertas_criticas_seguridad,
    '',
    '2. CONTEXTO CLÍNICO Y CALIDAD TÉCNICA',
    report.contexto_y_calidad_tecnica,
    '',
    '3. EVALUACIÓN DE DISPOSITIVOS INVASIVOS',
    report.evaluacion_dispositivos,
    '',
    '4. HALLAZGOS TORÁCICOS (CARDIOMEDIASTINO, PULMÓN Y PLEURA)',
    report.hallazgos_toracicos,
    '',
    '5. HALLAZGOS ABDOMINALES Y ÓSEOS',
    report.hallazgos_abdominales_y_oseos,
    '',
    '6. IMPRESIÓN DIAGNÓSTICA Y CORRELACIÓN CLÍNICA',
    report.impresion_diagnostica_y_correlacion,
    '',
    report.descargo_clinico,
  ]
    .filter((line) => line !== undefined)
    .join('\n');
}

function formatLegacyPlainText(
  report: Exclude<AnyRadiologyReport, NicuRadxRadiologyReport>
): string {
  if (isMultiExposureReport(report)) {
    return [
      'INFORME RADIOLÓGICO NEONATAL — NICU-RADx',
      `Prioridad: ${report.nivel_urgencia_global}`,
      '',
      report.resumen_ejecutivo,
      '',
      report.dispositivos_y_referencias,
      '',
      report.informe_por_sistemas,
      '',
      report.impresion_diagnostica,
    ].join('\n');
  }
  return report.conducta_y_sugerencias_accionables.resumen_ejecutivo_integrado;
}

function getUrgencyStyle(level: string): { label: string; className: string } {
  if (level === 'Crítico') {
    return {
      label: 'Prioridad Crítica',
      className: 'text-rose-700 dark:text-rose-400 font-semibold',
    };
  }
  if (level === 'Prioritario') {
    return {
      label: 'Atención Prioritaria',
      className: 'text-amber-700 dark:text-amber-400 font-semibold',
    };
  }
  return {
    label: 'Seguimiento Habitual',
    className: 'text-[#146C53] dark:text-[#5DC9A3] font-semibold',
  };
}

export const SystematicReportView: React.FC<SystematicReportViewProps> = ({
  report,
  context,
  timestamp,
  sourceImages,
  meta,
}) => {
  const [copied, setCopied] = useState(false);
  const [copiedSynthesis, setCopiedSynthesis] = useState(false);
  const [exportingPdf, setExportingPdf] = useState<'color' | 'bw' | null>(null);

  // Build list of ONLY original projections where a critical/actionable finding was identified
  const criticalImages = useMemo<CriticalProjectionImageSource[]>(() => {
    if (!isNicuRadxReport(report) || sourceImages.length === 0) return [];
    const criticalSet = new Set(report.proyecciones_criticas);
    if (criticalSet.size === 0) return [];

    const result: CriticalProjectionImageSource[] = [];
    const primaryAp =
      sourceImages.find(
        (img) => img.projection === 'AP' || img.projection === 'No especificada'
      ) ?? sourceImages[0];
    const lateralImg = sourceImages.find(
      (img) => img.projection === 'Lateral' || img.projection === 'Rayo Horizontal'
    );

    if (criticalSet.has('AP') && primaryAp) {
      result.push({
        projection: 'AP',
        label: `Proyección AP (${primaryAp.region})`,
        dataUrl: primaryAp.dataUrl,
        annotations: report.anotaciones_criticas.filter((a) => a.proyeccion === 'AP'),
      });
    }

    if (criticalSet.has('Lateral') && lateralImg) {
      result.push({
        projection: 'Lateral',
        label: `Proyección ${lateralImg.projection} (${lateralImg.region})`,
        dataUrl: lateralImg.dataUrl,
        annotations: report.anotaciones_criticas.filter((a) => a.proyeccion === 'Lateral'),
      });
    }

    return result;
  }, [report, sourceImages]);

  const handleCopy = async () => {
    try {
      const text = isNicuRadxReport(report)
        ? formatNicuRadxPlainText(report, context, timestamp)
        : formatLegacyPlainText(report);
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be restricted in iframe
    }
  };

  const handleCopySynthesis = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedSynthesis(true);
      setTimeout(() => setCopiedSynthesis(false), 1800);
    } catch {
      // Clipboard may be restricted in iframe
    }
  };

  const handleExportPdf = async (mode: 'color' | 'bw') => {
    if (exportingPdf) return;
    setExportingPdf(mode);
    try {
      await generateInstitutionalPdf({
        report,
        context,
        timestamp: timestamp || new Date().toLocaleString('es-CL'),
        criticalImages,
        mode,
      });
    } finally {
      setExportingPdf(null);
    }
  };

  const urgency = isNicuRadxReport(report)
    ? report.nivel_urgencia_global
    : isMultiExposureReport(report)
      ? report.nivel_urgencia_global
      : report.conducta_y_sugerencias_accionables.nivel_urgencia_global;

  const urgencyStyle = getUrgencyStyle(urgency);

  return (
    <article className="print-full rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] overflow-hidden">
      {/* Clean Institutional Action Toolbar (mirroring NICU-APPS suite) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E7EFEA] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816]">
        <div className="flex items-center gap-2 text-xs">
          <span className={urgencyStyle.className}>{urgencyStyle.label}</span>
          {timestamp && (
            <>
              <span aria-hidden="true" className="text-[#B8C9C1] dark:text-[#3A5048]">
                ·
              </span>
              <span className="font-mono tabular-nums text-[#5A6B64] dark:text-[#96ACA3]">
                {timestamp}
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportingPdf !== null}
            onClick={() => handleExportPdf('color')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full bg-[#146C53] text-white hover:bg-[#0F5642] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {exportingPdf === 'color' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>PDF Color</span>
          </button>
          <button
            type="button"
            disabled={exportingPdf !== null}
            onClick={() => handleExportPdf('bw')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#141E1B] dark:text-[#EDF3F1] hover:border-[#146C53] disabled:opacity-60 transition-colors whitespace-nowrap shrink-0"
          >
            {exportingPdf === 'bw' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>PDF B/N</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#141E1B] dark:text-[#EDF3F1] hover:border-[#146C53] transition-colors whitespace-nowrap shrink-0"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#146C53] dark:text-[#5DC9A3]" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>{copied ? 'Copiado' : 'Copiar'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#141E1B] dark:text-[#EDF3F1] hover:border-[#146C53] transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir</span>
          </button>
        </div>
      </div>

      {/* Institutional Report Document Body */}
      <div className="p-6 sm:p-7 space-y-6">
        {/* Institutional Header inside Report */}
        <header className="pb-5 border-b border-[#E5EEE9] dark:border-[#22312C] space-y-1">
          <h2 className="font-editorial text-xl font-bold text-[#141E1B] dark:text-[#EDF3F1]">
            Informe Radiológico Neonatal
          </h2>
          <p className="text-xs text-[#5A6B64] dark:text-[#96ACA3] leading-relaxed">
            Unidad de Paciente Crítico Neonatal · NICU-RADx
            {isNicuRadxReport(report) && ` · ${report.proyecciones_y_calibracion}`}
          </p>
        </header>

        {/* Discreet Amber Banner: Free Standard Engine Notice */}
        <div
          role="note"
          className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/75 dark:bg-amber-950/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200"
        >
          <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Lectura generada con motor estándar gratuito (
            {meta?.modelId || meta?.modelUsed || 'gemini-4-hydrogen'}) — confirmar hallazgos sutiles
            y posiciones de catéteres directamente en monitor PACS.
          </p>
        </div>

        {isNicuRadxReport(report) ? (
          <>
            {/* SÍNTESIS PARA FICHA CLÍNICA ELECTRÓNICA (<= 250 palabras) */}
            {report.sintesis_ficha_clinica && (
              <section
                aria-label="Síntesis para ficha clínica electrónica"
                className="rounded-2xl border border-[#CBE0D7] dark:border-[#264037] bg-[#F6FBF8] dark:bg-[#111D19] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#DFECE6] dark:border-[#21352E]">
                  <div className="flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-[#1E3A5F] dark:text-[#8FB4DE] shrink-0" />
                    <h3 className="font-editorial text-sm font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                      Síntesis para Ficha Clínica Electrónica
                    </h3>
                  </div>
                  <div className="no-print flex items-center gap-2.5">
                    <span className="text-[11px] font-mono tabular-nums text-[#5A6B64] dark:text-[#8FA89E]">
                      {report.sintesis_ficha_clinica.trim().split(/\s+/).filter(Boolean).length}{' '}
                      palabras
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopySynthesis(report.sintesis_ficha_clinica!)}
                      className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-semibold rounded-full border border-[#C6DCD2] dark:border-[#2B463D] bg-white dark:bg-[#162621] text-[#146C53] dark:text-[#5DC9A3] hover:border-[#146C53] transition-colors whitespace-nowrap"
                    >
                      {copiedSynthesis ? (
                        <Check className="w-3 h-3 text-[#146C53] dark:text-[#5DC9A3]" />
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                      <span>{copiedSynthesis ? 'Síntesis copiada' : 'Copiar síntesis'}</span>
                    </button>
                  </div>
                </div>
                <p className="text-[13px] leading-relaxed text-[#1A2924] dark:text-[#DDEAE5] whitespace-pre-line">
                  {report.sintesis_ficha_clinica}
                </p>
              </section>
            )}

            {/* 1. ALERTAS CRÍTICAS DE SEGURIDAD */}
            {(() => {
              const hasAlert = !/sin alertas cr[ií]ticas inmediatas/i.test(
                report.alertas_criticas_seguridad
              );
              return (
                <section
                  aria-label="Alertas críticas de seguridad"
                  className={`rounded-2xl border p-4 sm:p-5 space-y-2.5 ${
                    hasAlert
                      ? 'border-rose-300 dark:border-rose-900/70 bg-rose-50/75 dark:bg-rose-950/25'
                      : 'border-[#CBE5D9] dark:border-[#213B32] bg-[#EDF6F2] dark:bg-[#12221D]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {hasAlert && (
                      <AlertTriangle className="w-4 h-4 text-rose-700 dark:text-rose-400 shrink-0" />
                    )}
                    <h3
                      className={`font-editorial text-sm font-bold ${
                        hasAlert
                          ? 'text-rose-800 dark:text-rose-300'
                          : 'text-[#146C53] dark:text-[#5DC9A3]'
                      }`}
                    >
                      1. Alertas Críticas de Seguridad
                    </h3>
                  </div>
                  <MarkdownClinicalBlock content={report.alertas_criticas_seguridad} />
                </section>
              );
            })()}

            {/* Single-projection clinical limitation note (subtle, purely radiological) */}
            {report.alerta_proyeccion_unica && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/65 dark:bg-amber-950/20 px-4 py-3 text-xs text-amber-950 dark:text-amber-200 space-y-1">
                <p className="font-semibold">Consideración de proyección única (AP en decúbito supino)</p>
                <p className="text-amber-900/90 dark:text-amber-200/85 leading-relaxed">
                  Sin proyección lateral o rayo horizontal no es posible confirmar profundidad
                  anteroposterior de catéteres ni descartar pequeños volúmenes de aire libre
                  anterior.
                </p>
              </div>
            )}

            {/* Critical Projections ONLY (no multiple exposures!) */}
            {criticalImages.length > 0 && (
              <div className="pt-2 border-t border-[#E7EFEA] dark:border-[#22312C]">
                <CriticalProjectionsView projections={criticalImages} />
              </div>
            )}

            {/* 2. CONTEXTO CLÍNICO Y CALIDAD TÉCNICA */}
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2.5">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                2. Contexto Clínico y Calidad Técnica
              </h3>
              <MarkdownClinicalBlock content={report.contexto_y_calidad_tecnica} />
            </section>

            {/* 3. EVALUACIÓN DE DISPOSITIVOS INVASIVOS */}
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2.5">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                3. Evaluación de Dispositivos Invasivos
              </h3>
              {(() => {
                const rawDevices = report.evaluacion_dispositivos || '';
                const isNoDevicesNotice =
                  /^No se consignaron elementos invasivos en la solicitud\./i.test(
                    rawDevices.trim()
                  );
                if (isNoDevicesNotice) {
                  return (
                    <div
                      role="note"
                      className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/75 dark:bg-amber-950/25 px-4 py-3 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed"
                    >
                      <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                      <p>{rawDevices.trim()}</p>
                    </div>
                  );
                }

                const scopeMarkerIdx = rawDevices.search(/\n?\s*(?:\*\*)?Nota de alcance:/i);
                const mainDeviceTable =
                  scopeMarkerIdx !== -1 ? rawDevices.slice(0, scopeMarkerIdx).trim() : rawDevices;
                const scopeNoteText =
                  scopeMarkerIdx !== -1
                    ? rawDevices
                        .slice(scopeMarkerIdx)
                        .replace(/\*\*/g, '')
                        .trim()
                    : '';

                return (
                  <div className="space-y-3">
                    <MarkdownClinicalBlock content={mainDeviceTable} />
                    {scopeNoteText && (
                      <div
                        role="note"
                        className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/75 dark:bg-amber-950/25 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-950 dark:text-amber-200 leading-relaxed"
                      >
                        <Info className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                        <p>{scopeNoteText}</p>
                      </div>
                    )}
                  </div>
                );
              })()}
            </section>

            {/* 4. HALLAZGOS TORÁCICOS (CARDIOMEDIASTINO, PULMÓN Y PLEURA) */}
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2.5">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                4. Hallazgos Torácicos (Cardiomediastino, Pulmón y Pleura)
              </h3>
              <MarkdownClinicalBlock content={report.hallazgos_toracicos} />
            </section>

            {/* 5. HALLAZGOS ABDOMINALES Y ÓSEOS */}
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2.5">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                5. Hallazgos Abdominales y Óseos
              </h3>
              <MarkdownClinicalBlock content={report.hallazgos_abdominales_y_oseos} />
            </section>

            {/* 6. IMPRESIÓN DIAGNÓSTICA Y CORRELACIÓN CLÍNICA */}
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-3">
              <h3 className="font-editorial text-[15px] font-bold text-[#146C53] dark:text-[#5DC9A3]">
                6. Impresión Diagnóstica y Correlación Clínica
              </h3>
              <div className="p-4 sm:p-5 rounded-2xl border border-[#D4E9DF] dark:border-[#223A32] bg-[#F4FAF7] dark:bg-[#101C18]">
                <MarkdownClinicalBlock content={report.impresion_diagnostica_y_correlacion} />
              </div>
            </section>
          </>
        ) : isMultiExposureReport(report) ? (
          <div className="space-y-5">
            <section className="space-y-2">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                Resumen Clínico
              </h3>
              <MarkdownClinicalBlock content={report.resumen_ejecutivo} />
            </section>
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                Evaluación de Dispositivos
              </h3>
              <MarkdownClinicalBlock content={report.dispositivos_y_referencias} />
            </section>
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2">
              <h3 className="font-editorial text-[15px] font-bold text-[#1E3A5F] dark:text-[#8FB4DE]">
                Informe por Sistemas
              </h3>
              <MarkdownClinicalBlock content={report.informe_por_sistemas} />
            </section>
            <section className="pt-4 border-t border-[#E7EFEA] dark:border-[#22312C] space-y-2">
              <h3 className="font-editorial text-[15px] font-bold text-[#146C53] dark:text-[#5DC9A3]">
                Impresión Diagnóstica
              </h3>
              <MarkdownClinicalBlock content={report.impresion_diagnostica} />
            </section>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm text-[#2C3A35] dark:text-[#CBE0D8] leading-relaxed">
              {report.conducta_y_sugerencias_accionables.resumen_ejecutivo_integrado}
            </p>
          </div>
        )}

        {/* Institutional Disclaimer & Suite Attribution */}
        <footer className="pt-4 border-t border-[#E5EEE9] dark:border-[#22312C] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-[11px] text-[#5A6B64] dark:text-[#8CA39A] leading-relaxed max-w-xl">
            {isNicuRadxReport(report)
              ? report.descargo_clinico
              : 'Informe de apoyo a la lectura radiológica neonatal generado en NICU-RADx (Suite NICU-APPS · Mat. C. Solar, UPC Neonatal CASR).'}
          </p>
          <img
            src="/assets/aistudio/1796995286753_349cca53.jpg"
            alt="NICU-APPS por Mat. C. Solar"
            referrerPolicy="no-referrer"
            className="h-9 w-auto object-contain rounded-lg bg-white px-2 py-0.5 border border-[#E5EEE9] shrink-0 self-start sm:self-auto"
          />
        </footer>
      </div>
    </article>
  );
};
