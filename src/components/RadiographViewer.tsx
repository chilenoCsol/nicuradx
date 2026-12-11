import React, { useRef, useState, useCallback, useEffect } from 'react';
import {
  Upload,
  ZoomIn,
  ZoomOut,
  RotateCw,
  RotateCcw,
  Contrast,
  Ruler,
  Trash2,
  Plus,
  ImageOff,
} from 'lucide-react';
import type {
  ProjectionType,
  RadiographImage,
  VertebralCalibrationInfo,
} from '../types/radiology';

interface Point {
  x: number;
  y: number;
}

interface RadiographViewerProps {
  images: RadiographImage[];
  activeImageId: string | null;
  onSelectImage: (id: string) => void;
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveImage: (id: string) => void;
  onUpdateImageMeta: (
    id: string,
    updates: Partial<Pick<RadiographImage, 'projection' | 'region'>>
  ) => void;
  vertebralRef: VertebralCalibrationInfo;
}

const PROJECTION_OPTIONS: ProjectionType[] = [
  'AP',
  'Lateral',
  'Rayo Horizontal',
  'No especificada',
];

const REGION_OPTIONS: Array<'Tórax' | 'Abdomen' | 'Tórax y Abdomen'> = [
  'Tórax y Abdomen',
  'Tórax',
  'Abdomen',
];

export const RadiographViewer: React.FC<RadiographViewerProps> = ({
  images,
  activeImageId,
  onSelectImage,
  onAddFiles,
  onRemoveImage,
  onUpdateImageMeta,
  vertebralRef,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState<Point>({ x: 0, y: 0 });
  const [contrast, setContrast] = useState(105);
  const [brightness, setBrightness] = useState(100);
  const [inverted, setInverted] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [isDropActive, setIsDropActive] = useState(false);
  const [imgError, setImgError] = useState(false);

  const [rulerMode, setRulerMode] = useState<'off' | 'calibrate' | 'measure'>('off');
  const [calPoints, setCalPoints] = useState<Point[]>([]);
  const [measPoints, setMeasPoints] = useState<Point[]>([]);

  const activeImage = images.find((img) => img.id === activeImageId) ?? images[0] ?? null;

  useEffect(() => {
    setImgError(false);
    setCalPoints([]);
    setMeasPoints([]);
    setRulerMode('off');
  }, [activeImage?.id]);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setContrast(105);
    setBrightness(100);
    setInverted(false);
    setRotation(0);
  }, []);

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!activeImage) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom((prev) => {
      const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))));
      if (next === 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const getRelativePoint = (e: React.MouseEvent<HTMLDivElement>): Point | null => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return null;
    return {
      x: ((e.clientX - rect.left) / rect.width) * 100,
      y: ((e.clientY - rect.top) / rect.height) * 100,
    };
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!activeImage) return;

    if (rulerMode !== 'off') {
      const pt = getRelativePoint(e);
      if (!pt) return;
      if (rulerMode === 'calibrate') {
        if (calPoints.length >= 2) {
          setCalPoints([pt]);
          setMeasPoints([]);
        } else {
          const next = [...calPoints, pt];
          setCalPoints(next);
          if (next.length === 2) {
            setRulerMode('measure');
          }
        }
      } else if (rulerMode === 'measure') {
        if (measPoints.length >= 2) {
          setMeasPoints([pt]);
        } else {
          setMeasPoints([...measPoints, pt]);
        }
      }
      return;
    }

    if (zoom > 1) {
      setIsDragging(true);
      setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    setPan({
      x: e.clientX - dragStart.x,
      y: e.clientY - dragStart.y,
    });
  };

  const handleMouseUp = () => setIsDragging(false);

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onAddFiles(e.dataTransfer.files);
    }
  };

  const dist = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
  const calDist = calPoints.length === 2 ? dist(calPoints[0], calPoints[1]) : 0;
  const measDist = measPoints.length === 2 ? dist(measPoints[0], measPoints[1]) : 0;
  const vertebralBodiesCount = calDist > 0 && measDist > 0 ? measDist / calDist : null;
  const estMinCm =
    vertebralBodiesCount !== null
      ? (vertebralBodiesCount * vertebralRef.minCm).toFixed(1)
      : null;
  const estMaxCm =
    vertebralBodiesCount !== null
      ? (vertebralBodiesCount * vertebralRef.maxCm).toFixed(1)
      : null;

  return (
    <section
      aria-label="Estudio radiográfico"
      className="flex flex-col rounded-2xl border border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] overflow-hidden"
    >
      {/* Top Viewer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E7EFEA] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816]">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="font-editorial text-[15px] font-semibold text-[#141E1B] dark:text-[#EDF3F1] whitespace-nowrap">
            Estudio Radiográfico
          </h2>
          <span className="text-xs text-[#5A6B64] dark:text-[#96ACA3] truncate">
            {images.length === 0
              ? 'Sin proyecciones cargadas'
              : `${images.length} ${images.length === 1 ? 'proyección' : 'proyecciones'}`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[#146C53] text-[#146C53] dark:border-[#4BC29A] dark:text-[#5DC9A3] bg-white dark:bg-[#141E1B] hover:bg-[#EDF6F2] dark:hover:bg-[#172B24] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Adjuntar Rx</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
        </div>
      </div>

      {/* Main Radiograph Stage */}
      <div
        ref={stageRef}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => setIsDragging(false)}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDropActive(true);
        }}
        onDragLeave={() => setIsDropActive(false)}
        onDrop={handleDrop}
        className={`relative w-full aspect-[4/3] sm:aspect-[16/11] lg:aspect-[5/4] bg-[#0B100E] select-none overflow-hidden flex items-center justify-center ${
          activeImage
            ? rulerMode !== 'off'
              ? 'cursor-crosshair'
              : zoom > 1
                ? isDragging
                  ? 'cursor-grabbing'
                  : 'cursor-grab'
                : 'cursor-default'
            : 'cursor-pointer'
        } ${isDropActive ? 'ring-2 ring-inset ring-[#146C53]' : ''}`}
        onClick={() => {
          if (!activeImage) fileInputRef.current?.click();
        }}
      >
        {!activeImage ? (
          <div className="flex flex-col items-center justify-center text-center px-6 py-10 max-w-md">
            <div className="w-12 h-12 rounded-2xl border border-[#253B33] bg-[#13201C] flex items-center justify-center mb-4">
              <Upload className="w-5 h-5 text-[#5DC9A3]" />
            </div>
            <p className="font-editorial text-sm font-semibold text-white mb-1.5">
              Adjunta las proyecciones radiográficas
            </p>
            <p className="text-xs text-[#9BB0A8] leading-relaxed mb-5">
              Admite radiografías de tórax, abdomen o tóraco-abdominales en proyección AP, Lateral o
              Rayo Horizontal.
            </p>
            <span className="px-4 py-2 text-xs font-semibold rounded-full bg-[#146C53] text-white hover:bg-[#0F5642] transition-colors">
              Seleccionar imágenes
            </span>
          </div>
        ) : imgError ? (
          <div className="flex flex-col items-center justify-center text-center px-6 py-8 text-[#9BB0A8]">
            <ImageOff className="w-8 h-8 mb-3 text-[#6E827A]" />
            <p className="text-sm font-medium text-white">No se pudo visualizar la imagen</p>
            <p className="text-xs mt-1">{activeImage.name}</p>
          </div>
        ) : (
          <>
            <img
              src={activeImage.dataUrl}
              alt={`Radiografía neonatal ${activeImage.projection} - ${activeImage.region}`}
              referrerPolicy="no-referrer"
              draggable={false}
              onError={() => setImgError(true)}
              style={{
                transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                filter: `contrast(${contrast}%) brightness(${brightness}%) ${inverted ? 'invert(1)' : ''}`,
                transition: isDragging ? 'none' : 'transform 140ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className="max-w-full max-h-full object-contain pointer-events-none"
            />

            {/* SVG Vertebral Ruler Overlay */}
            {(calPoints.length > 0 || measPoints.length > 0) && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                className="absolute inset-0 w-full h-full pointer-events-none"
              >
                {calPoints.length === 2 && (
                  <line
                    x1={calPoints[0].x}
                    y1={calPoints[0].y}
                    x2={calPoints[1].x}
                    y2={calPoints[1].y}
                    stroke="#F59E0B"
                    strokeWidth="0.45"
                    strokeDasharray="1.2 0.8"
                  />
                )}
                {calPoints.map((pt, idx) => (
                  <circle
                    key={`cal-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r="0.85"
                    fill="#F59E0B"
                    stroke="#0B100E"
                    strokeWidth="0.25"
                  />
                ))}
                {measPoints.length === 2 && (
                  <line
                    x1={measPoints[0].x}
                    y1={measPoints[0].y}
                    x2={measPoints[1].x}
                    y2={measPoints[1].y}
                    stroke="#5DC9A3"
                    strokeWidth="0.5"
                  />
                )}
                {measPoints.map((pt, idx) => (
                  <circle
                    key={`meas-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r="0.85"
                    fill="#5DC9A3"
                    stroke="#0B100E"
                    strokeWidth="0.25"
                  />
                ))}
              </svg>
            )}

            {/* Minimal Projection Tag */}
            <div className="absolute top-3 left-3 pointer-events-none bg-black/75 border border-white/15 px-2.5 py-1 rounded-full text-[11px] font-medium text-white flex items-center gap-1.5">
              <span>{activeImage.projection}</span>
              <span className="text-white/40">·</span>
              <span>{activeImage.region}</span>
              {zoom > 1 && (
                <>
                  <span className="text-white/40">·</span>
                  <span className="font-mono tabular-nums">{zoom.toFixed(1)}×</span>
                </>
              )}
            </div>

            {/* Vertebral Caliper Readout */}
            {rulerMode !== 'off' && (
              <div className="absolute bottom-3 left-3 right-3 bg-black/85 border border-white/15 px-3.5 py-2.5 rounded-xl text-xs text-white">
                {rulerMode === 'calibrate' && calPoints.length < 2 && (
                  <p className="text-amber-300">
                    Paso 1/2: Marca el borde superior e inferior de 1 cuerpo vertebral torácico (
                    {vertebralRef.rangoCmPorVertebra}).
                  </p>
                )}
                {rulerMode === 'measure' && measPoints.length < 2 && (
                  <p className="text-[#7BE0BC]">
                    Paso 2/2: Marca dos puntos para estimar desplazamiento anatómico.
                  </p>
                )}
                {vertebralBodiesCount !== null && estMinCm && estMaxCm && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-mono tabular-nums font-semibold text-[#7BE0BC]">
                      {vertebralBodiesCount.toFixed(2)} cuerpos vertebrales ≈ {estMinCm}–{estMaxCm}{' '}
                      cm
                    </span>
                    <span className="text-[11px] text-white/65">Estimación anatómica orientativa</span>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Viewer Controls */}
      {activeImage && (
        <div className="px-5 py-4 border-t border-[#E7EFEA] dark:border-[#22312C] bg-[#FAFDFB] dark:bg-[#101816] space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                title="Acercar"
                onClick={() => setZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                className="p-2 rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#28473C] dark:text-[#CBE0D8] hover:border-[#146C53] transition-colors"
              >
                <ZoomIn className="w-3.5 h-3.5" />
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
                className="p-2 rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#28473C] dark:text-[#CBE0D8] hover:border-[#146C53] transition-colors"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Rotar 90°"
                onClick={() => setRotation((r) => (r + 90) % 360)}
                className="p-2 rounded-full border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#28473C] dark:text-[#CBE0D8] hover:border-[#146C53] transition-colors"
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setInverted((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 ${
                  inverted
                    ? 'border-[#146C53] bg-[#EDF6F2] dark:bg-[#132922] text-[#146C53] dark:text-[#5DC9A3]'
                    : 'border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#28473C] dark:text-[#CBE0D8] hover:border-[#146C53]'
                }`}
              >
                <Contrast className="w-3.5 h-3.5" />
                <span>Negativo</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (rulerMode === 'off') {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                    setCalPoints([]);
                    setMeasPoints([]);
                    setRulerMode('calibrate');
                  } else {
                    setRulerMode('off');
                    setCalPoints([]);
                    setMeasPoints([]);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full border transition-colors whitespace-nowrap shrink-0 ${
                  rulerMode !== 'off'
                    ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                    : 'border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#28473C] dark:text-[#CBE0D8] hover:border-[#146C53]'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Regla Vertebral</span>
              </button>
            </div>

            <button
              type="button"
              onClick={resetView}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-[#5A6B64] dark:text-[#96ACA3] hover:text-[#141E1B] dark:hover:text-white transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Restablecer</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-[#5A6B64] dark:text-[#96ACA3]">
                <span>Contraste</span>
                <span className="font-mono tabular-nums">{contrast}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={220}
                value={contrast}
                onChange={(e) => setContrast(Number(e.target.value))}
                className="pacs-slider w-full bg-[#D5E2DC] dark:bg-[#273933]"
              />
            </label>
            <label className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-[11px] text-[#5A6B64] dark:text-[#96ACA3]">
                <span>Brillo</span>
                <span className="font-mono tabular-nums">{brightness}%</span>
              </div>
              <input
                type="range"
                min={50}
                max={180}
                value={brightness}
                onChange={(e) => setBrightness(Number(e.target.value))}
                className="pacs-slider w-full bg-[#D5E2DC] dark:bg-[#273933]"
              />
            </label>
          </div>

          {/* Projection & Region Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-[#E7EFEA] dark:border-[#22312C]">
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[#5A6B64] dark:text-[#96ACA3]">
                Proyección
              </span>
              <select
                value={activeImage.projection}
                onChange={(e) =>
                  onUpdateImageMeta(activeImage.id, {
                    projection: e.target.value as ProjectionType,
                  })
                }
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#141E1B] dark:text-[#EDF3F1] focus:outline-none focus:border-[#146C53]"
              >
                {PROJECTION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[#5A6B64] dark:text-[#96ACA3]">
                Región anatómica
              </span>
              <select
                value={activeImage.region}
                onChange={(e) =>
                  onUpdateImageMeta(activeImage.id, {
                    region: e.target.value as 'Tórax' | 'Abdomen' | 'Tórax y Abdomen',
                  })
                }
                className="w-full px-3 py-1.5 text-xs rounded-xl border border-[#CFDCD6] dark:border-[#2B3E38] bg-white dark:bg-[#141E1B] text-[#141E1B] dark:text-[#EDF3F1] focus:outline-none focus:border-[#146C53]"
              >
                {REGION_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Projection Thumbnails */}
          {images.length > 0 && (
            <div className="flex items-center gap-2 pt-2.5 border-t border-[#E7EFEA] dark:border-[#22312C] overflow-x-auto">
              {images.map((img, idx) => {
                const isSelected = img.id === activeImage.id;
                return (
                  <div
                    key={img.id}
                    className={`flex items-center gap-2 pl-1.5 pr-2 py-1.5 rounded-xl border shrink-0 transition-colors ${
                      isSelected
                        ? 'border-[#146C53] bg-[#EDF6F2] dark:bg-[#132922]'
                        : 'border-[#DCE5E1] dark:border-[#263732] bg-white dark:bg-[#141E1B] hover:border-[#9ECBB8]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectImage(img.id)}
                      className="flex items-center gap-2 text-left"
                    >
                      <img
                        src={img.dataUrl}
                        alt={`Proyección ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="w-9 h-9 object-cover rounded-lg bg-black shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#141E1B] dark:text-[#EDF3F1] whitespace-nowrap">
                          Rx {idx + 1} · {img.projection}
                        </div>
                        <div className="text-[11px] text-[#5A6B64] dark:text-[#96ACA3] whitespace-nowrap">
                          {img.region}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      title="Eliminar proyección"
                      onClick={() => onRemoveImage(img.id)}
                      className="p-1 text-[#7B8E86] hover:text-rose-600 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
