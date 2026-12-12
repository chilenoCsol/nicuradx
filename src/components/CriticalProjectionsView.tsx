import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, Maximize2, X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import type { CriticalProjectionAnnotation } from '../types/radiology';
import type { CriticalProjectionImageSource } from '../utils/pdfReport';

interface CriticalProjectionsViewProps {
  projections: CriticalProjectionImageSource[];
}

const AnnotationOverlay: React.FC<{
  annotations: CriticalProjectionAnnotation[];
}> = ({ annotations }) => {
  if (annotations.length === 0) return null;

  return (
    <svg
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      className="absolute inset-0 w-full h-full pointer-events-none"
    >
      {annotations.map((ann, idx) => {
        const stroke = ann.severidad === 'critico' ? '#F43F5E' : '#F59E0B';
        const badgeFill = ann.severidad === 'critico' ? '#BE123C' : '#B45309';
        const goRight = ann.punto_x < 520;
        const bx = Math.max(45, Math.min(955, ann.punto_x + (goRight ? 75 : -75)));
        const by = Math.max(45, Math.min(955, ann.punto_y + (ann.punto_y < 160 ? 55 : -50)));

        return (
          <g key={ann.id}>
            {ann.caja && (
              <ellipse
                cx={(ann.caja[1] + ann.caja[3]) / 2}
                cy={(ann.caja[0] + ann.caja[2]) / 2}
                rx={Math.max(30, (ann.caja[3] - ann.caja[1]) / 2)}
                ry={Math.max(30, (ann.caja[2] - ann.caja[0]) / 2)}
                fill="none"
                stroke={stroke}
                strokeWidth="5"
                strokeDasharray="16 10"
              />
            )}
            <circle
              cx={ann.punto_x}
              cy={ann.punto_y}
              r="18"
              fill="none"
              stroke={stroke}
              strokeWidth="4.5"
            />
            <circle cx={ann.punto_x} cy={ann.punto_y} r="6.5" fill={stroke} />
            <line
              x1={ann.punto_x}
              y1={ann.punto_y}
              x2={bx}
              y2={by}
              stroke={stroke}
              strokeWidth="4"
            />
            <circle cx={bx} cy={by} r="22" fill={badgeFill} stroke="#FFFFFF" strokeWidth="3.5" />
            <text
              x={bx}
              y={by + 7}
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="24"
              fontWeight="700"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              {idx + 1}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

export const CriticalProjectionsView: React.FC<CriticalProjectionsViewProps> = ({
  projections,
}) => {
  const [showMarkers, setShowMarkers] = useState(true);
  const [lightboxItem, setLightboxItem] = useState<CriticalProjectionImageSource | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const [dragOrigin, setDragOrigin] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxItem(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (projections.length === 0) return null;

  const openLightbox = (item: CriticalProjectionImageSource) => {
    setLightboxItem(item);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-editorial text-base font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
            Proyecciones con Hallazgos Críticos
          </h3>
          <p className="text-xs text-[#5A6B64] dark:text-[#96ACA3] mt-0.5">
            Se muestran únicamente las proyecciones originales con hallazgos que requieren revisión clínica directa.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowMarkers((s) => !s)}
          className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#16201D] text-[#141E1B] dark:text-[#EDF3F1] hover:border-[#146C53] transition-colors whitespace-nowrap shrink-0"
        >
          {showMarkers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{showMarkers ? 'Ocultar señalamientos' : 'Mostrar señalamientos'}</span>
        </button>
      </div>

      <div
        className={`grid gap-4 ${
          projections.length === 1 ? 'grid-cols-1 max-w-2xl' : 'grid-cols-1 md:grid-cols-2'
        }`}
      >
        {projections.map((item) => (
          <figure
            key={item.projection}
            className="rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] overflow-hidden flex flex-col"
          >
            <div className="px-4 py-2.5 border-b border-[#E7EFEA] dark:border-[#22312C] flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#141E1B] dark:text-[#EDF3F1]">
                {item.label}
              </span>
              <button
                type="button"
                onClick={() => openLightbox(item)}
                className="no-print inline-flex items-center gap-1 text-xs font-medium text-[#146C53] dark:text-[#4BC29A] hover:underline whitespace-nowrap shrink-0"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Ampliar 2× / 4×</span>
              </button>
            </div>

            <div
              onClick={() => openLightbox(item)}
              className="relative bg-[#080B0A] flex items-center justify-center cursor-zoom-in overflow-hidden"
            >
              <div className="relative inline-block max-w-full">
                <img
                  src={item.dataUrl}
                  alt={item.label}
                  referrerPolicy="no-referrer"
                  className="block max-h-[420px] max-w-full w-auto h-auto mx-auto"
                />
                {showMarkers && <AnnotationOverlay annotations={item.annotations} />}
              </div>
            </div>

            {item.annotations.length > 0 && (
              <figcaption className="px-4 py-3 border-t border-[#E7EFEA] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816] space-y-1.5">
                {item.annotations.map((ann, idx) => (
                  <div key={ann.id} className="flex items-start gap-2 text-xs leading-relaxed">
                    <span
                      className={`inline-flex items-center justify-center w-4 h-4 rounded-full text-[10px] font-bold text-white shrink-0 mt-0.5 ${
                        ann.severidad === 'critico' ? 'bg-rose-700' : 'bg-amber-600'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="text-[#23322D] dark:text-[#D9E6E1]">
                      <strong className="font-semibold text-[#141E1B] dark:text-white">
                        {ann.titulo}
                      </strong>
                      {ann.detalle ? ` — ${ann.detalle}` : ''}
                    </div>
                  </div>
                ))}
              </figcaption>
            )}
          </figure>
        ))}
      </div>

      {/* Clean Clinical Lightbox (1× / 2× / 4×) */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxItem.label}
          className="fixed inset-0 z-50 bg-black/90 flex flex-col"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-b border-white/15 text-white">
            <div className="text-sm font-semibold">{lightboxItem.label}</div>
            <div className="flex items-center gap-2">
              {([1, 2, 4] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => {
                    setZoom(level);
                    if (level === 1) setPan({ x: 0, y: 0 });
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-full border transition-colors ${
                    zoom === level
                      ? 'bg-[#146C53] border-[#146C53] text-white'
                      : 'border-white/25 text-white/80 hover:border-white'
                  }`}
                >
                  {level}×
                </button>
              ))}
              <button
                type="button"
                title="Acercar"
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                className="p-1.5 rounded-full border border-white/25 text-white/85 hover:border-white"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Alejar"
                onClick={() =>
                  setZoom((z) => {
                    const next = Math.max(1, Number((z - 0.5).toFixed(1)));
                    if (next === 1) setPan({ x: 0, y: 0 });
                    return next;
                  })
                }
                className="p-1.5 rounded-full border border-white/25 text-white/85 hover:border-white"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Restablecer"
                onClick={() => {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                }}
                className="p-1.5 rounded-full border border-white/25 text-white/85 hover:border-white"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Cerrar"
                onClick={() => setLightboxItem(null)}
                className="p-1.5 rounded-full border border-white/25 text-white hover:bg-white/15 ml-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            onMouseDown={(e) => {
              if (zoom <= 1) return;
              setDragging(true);
              setDragOrigin({ x: e.clientX - pan.x, y: e.clientY - pan.y });
            }}
            onMouseMove={(e) => {
              if (!dragging) return;
              setPan({ x: e.clientX - dragOrigin.x, y: e.clientY - dragOrigin.y });
            }}
            onMouseUp={() => setDragging(false)}
            onMouseLeave={() => setDragging(false)}
            className={`flex-1 flex items-center justify-center overflow-hidden p-4 select-none ${
              zoom > 1 ? (dragging ? 'cursor-grabbing' : 'cursor-grab') : 'cursor-default'
            }`}
          >
            <div
              className="relative inline-block max-w-full max-h-full"
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                transition: dragging ? 'none' : 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
            >
              <img
                src={lightboxItem.dataUrl}
                alt={lightboxItem.label}
                referrerPolicy="no-referrer"
                draggable={false}
                className="max-h-[82vh] max-w-[92vw] object-contain block"
              />
              {showMarkers && <AnnotationOverlay annotations={lightboxItem.annotations} />}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
