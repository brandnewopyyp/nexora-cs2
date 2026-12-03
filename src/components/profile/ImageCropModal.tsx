import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Check, Sparkles, X, ZoomIn, ZoomOut } from 'lucide-react';
import { MagneticButton, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { Language } from '../../types/nexora';

export function ImageCropModal({
  file,
  aspect,
  title,
  lang = 'en',
  onCancel,
  onConfirm,
}: {
  file: File | null;
  aspect: '1:1' | '16:5';
  title: string;
  lang?: Language;
  onCancel: () => void;
  onConfirm: (croppedFile: File) => void;
}) {
  const reduceMotion = useReducedMotion();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imgDims, setImgDims] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const imgRef = useRef<HTMLImageElement | null>(null);

  const isGif = Boolean(file && file.type === 'image/gif');

  useEffect(() => {
    if (!file) {
      setImageUrl(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });

    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
    };
    img.src = url;

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!file || !imageUrl) return null;

  const viewportW = aspect === '1:1' ? 280 : 480;
  const viewportH = aspect === '1:1' ? 280 : 150;

  // Compute base cover scale so image fills crop viewport at zoom = 1
  const baseScale =
    imgDims.w > 0 && imgDims.h > 0
      ? Math.max(viewportW / imgDims.w, viewportH / imgDims.h)
      : 1;

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset({
      x: Math.max(-260, Math.min(260, dragRef.current.origX + dx)),
      y: Math.max(-220, Math.min(220, dragRef.current.origY + dy)),
    });
  };

  const onPointerUp = () => {
    dragRef.current.active = false;
  };

  const handleConfirmCrop = () => {
    if (isGif) {
      onConfirm(file);
      return;
    }
    const img = imgRef.current;
    if (!img) {
      onConfirm(file);
      return;
    }

    const outW = aspect === '1:1' ? 512 : 1280;
    const outH = aspect === '1:1' ? 512 : 400;
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      onConfirm(file);
      return;
    }

    const ratio = outW / viewportW;
    const totalScale = baseScale * zoom * ratio;
    const drawW = img.naturalWidth * totalScale;
    const drawH = img.naturalHeight * totalScale;
    const drawX = (outW - drawW) / 2 + offset.x * ratio;
    const drawY = (outH - drawH) / 2 + offset.y * ratio;

    ctx.fillStyle = '#090B12';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          onConfirm(file);
          return;
        }
        const ext = file.type === 'image/png' ? 'png' : 'webp';
        const cropped = new File([blob], `nexora_crop_${Date.now()}.${ext}`, {
          type: blob.type || 'image/webp',
        });
        onConfirm(cropped);
      },
      file.type === 'image/png' ? 'image/png' : 'image/webp',
      0.92
    );
  };

  return (
    <AnimatePresence>
      <motion.div
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={reduceMotion ? undefined : { opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
        onClick={onCancel}
      >
        <motion.div
          initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: 10, scale: 0.96 }}
          transition={SPRING_SNAPPY}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-xl rounded-2xl border border-white/15 nx-glass-overlay p-5 shadow-2xl space-y-4"
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h3 className="font-display text-base font-bold text-white">{title}</h3>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {isGif ? (
            <div className="space-y-3">
              <div className="overflow-hidden rounded-xl border border-white/15 bg-black/60 flex items-center justify-center p-3">
                <img
                  src={imageUrl}
                  alt="Animated GIF preview"
                  className={aspect === '1:1' ? 'h-48 w-48 rounded-full object-cover' : 'h-40 w-full rounded-lg object-cover'}
                />
              </div>
              <p className="flex items-center gap-2 text-xs text-[#F2CB7B]">
                <Sparkles className="h-4 w-4 shrink-0" />
                <span>
                  {lang === 'mn'
                    ? 'Хөдөлгөөнт GIF формат илэрлээ. Хөдөлгөөнийг хадгалахын тулд шууд байршуулна.'
                    : 'Animated GIF detected. Uploading directly to preserve frame animation.'}
                </span>
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex justify-center">
                <div
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  style={{ width: viewportW, height: viewportH }}
                  className={`relative overflow-hidden border-2 border-[var(--nx-accent)] bg-black cursor-grab active:cursor-grabbing touch-none ${
                    aspect === '1:1' ? 'rounded-full' : 'rounded-xl'
                  }`}
                >
                  <img
                    src={imageUrl}
                    alt="Crop preview"
                    draggable={false}
                    style={{
                      width: imgDims.w * baseScale * zoom || viewportW,
                      height: imgDims.h * baseScale * zoom || viewportH,
                      maxWidth: 'none',
                      transform: `translate(-50%, -50%) translate3d(${offset.x}px, ${offset.y}px, 0)`,
                    }}
                    className="absolute left-1/2 top-1/2 select-none pointer-events-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-3 px-2">
                <ZoomOut className="h-4 w-4 text-[var(--nx-muted)]" />
                <input
                  type="range"
                  min={1}
                  max={2.8}
                  step={0.05}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="flex-1 accent-[var(--nx-accent)] cursor-pointer"
                />
                <ZoomIn className="h-4 w-4 text-[var(--nx-muted)]" />
                <span className="font-mono text-xs text-[var(--nx-muted)] tabular-nums w-12 text-right">
                  {zoom.toFixed(1)}x
                </span>
              </div>
              <p className="text-center text-[11px] text-[var(--nx-muted)]">
                {lang === 'mn'
                  ? 'Зургийг чирж байрлалыг тааруулна уу'
                  : 'Drag image to reposition · Use slider to zoom'}
              </p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-3">
            <MagneticButton variant="ghost" onClick={onCancel} className="rounded-lg px-4 py-2 text-xs">
              {lang === 'mn' ? 'Болих' : 'Cancel'}
            </MagneticButton>
            <MagneticButton onClick={handleConfirmCrop} className="rounded-lg px-4 py-2 text-xs">
              <Check className="h-3.5 w-3.5" />
              <span>{isGif ? (lang === 'mn' ? 'GIF байршуулах' : 'Use Animated GIF') : lang === 'mn' ? 'Тайрах & Хадгалах' : 'Apply Crop'}</span>
            </MagneticButton>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
