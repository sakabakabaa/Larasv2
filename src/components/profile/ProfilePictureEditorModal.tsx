import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ImagePlus,
  Loader2,
  RotateCcw,
  RotateCw,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import {
  AVATAR_OUTPUT_SIZE,
  AVATAR_STAGE_SIZE,
  AVATAR_ZOOM_STEP,
  AvatarCropState,
  MAX_AVATAR_UPLOAD_BYTES,
  MAX_AVATAR_ZOOM,
  MIN_AVATAR_DIMENSION,
  MIN_AVATAR_ZOOM,
  applyPanToCrop,
  applyRotationToCrop,
  applyZoomToCrop,
  computeCanvasDrawTransform,
  createInitialCropState,
  validateAvatarFile,
} from '../../shared/avatarCrop';
import { AnimatedModal } from '../motion';
import { UserAvatar } from './UserAvatar';

interface LoadedAvatarImage {
  element: HTMLImageElement;
  objectUrl: string;
  naturalWidth: number;
  naturalHeight: number;
}

const PREVIEW_CANVAS_SIZE = 36;

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((b64.length * 3) / 4) - padding);
}

function renderCroppedCanvas(
  canvas: HTMLCanvasElement,
  img: LoadedAvatarImage,
  state: AvatarCropState,
  cssSize: number,
  dpr = 1
): void {
  const pixelSize = Math.max(1, Math.round(cssSize * dpr));
  if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
    canvas.width = pixelSize;
    canvas.height = pixelSize;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.clearRect(0, 0, pixelSize, pixelSize);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const transform = computeCanvasDrawTransform({
    state,
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    stageSize: AVATAR_STAGE_SIZE,
    targetSize: pixelSize,
  });

  ctx.translate(transform.translateX, transform.translateY);
  ctx.rotate(transform.rotationRad);
  ctx.drawImage(
    img.element,
    -transform.drawWidth / 2,
    -transform.drawHeight / 2,
    transform.drawWidth,
    transform.drawHeight
  );
  ctx.restore();
}

function exportCroppedAvatar(
  img: LoadedAvatarImage,
  state: AvatarCropState
): { contentBase64: string; mimeType: 'image/webp' | 'image/jpeg' } {
  const exportCanvas = document.createElement('canvas');
  renderCroppedCanvas(exportCanvas, img, state, AVATAR_OUTPUT_SIZE, 1);

  const webpUrl = exportCanvas.toDataURL('image/webp', 0.9);
  if (
    webpUrl.startsWith('data:image/webp;base64,') &&
    estimateBase64Bytes(webpUrl) <= MAX_AVATAR_UPLOAD_BYTES
  ) {
    return {
      contentBase64: webpUrl,
      mimeType: 'image/webp',
    };
  }

  let jpegUrl = exportCanvas.toDataURL('image/jpeg', 0.9);
  if (estimateBase64Bytes(jpegUrl) > MAX_AVATAR_UPLOAD_BYTES) {
    jpegUrl = exportCanvas.toDataURL('image/jpeg', 0.78);
  }
  return {
    contentBase64: jpegUrl,
    mimeType: 'image/jpeg',
  };
}

export const ProfilePictureEditorModal: React.FC = () => {
  const {
    authUser,
    avatarEditorOpen,
    avatarEditorInitialFile,
    closeAvatarEditor,
    uploadProfileAvatar,
    removeProfileAvatar,
  } = useLMS();
  const t = useT();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
  } | null>(null);

  const [loadedImage, setLoadedImage] = useState<LoadedAvatarImage | null>(null);
  const [crop, setCrop] = useState<AvatarCropState>(createInitialCropState);
  const [dragging, setDragging] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const clearLoadedImage = useCallback(() => {
    setLoadedImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.objectUrl);
      return null;
    });
  }, []);

  const loadSelectedFile = useCallback(
    (file: File) => {
      setErrorMsg(null);
      setConfirmRemove(false);
      const validation = validateAvatarFile(file);
      if (!validation.ok) {
        if (validation.reason === 'too_large') {
          setErrorMsg(t('profileAvatar.error.tooLarge'));
        } else if (validation.reason === 'empty') {
          setErrorMsg(t('profileAvatar.error.empty'));
        } else {
          setErrorMsg(t('profileAvatar.error.unsupportedType'));
        }
        return;
      }

      const objectUrl = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        if (
          img.naturalWidth < MIN_AVATAR_DIMENSION ||
          img.naturalHeight < MIN_AVATAR_DIMENSION
        ) {
          URL.revokeObjectURL(objectUrl);
          setErrorMsg(t('profileAvatar.error.tooSmall'));
          return;
        }
        setLoadedImage((prev) => {
          if (prev) URL.revokeObjectURL(prev.objectUrl);
          return {
            element: img,
            objectUrl,
            naturalWidth: img.naturalWidth,
            naturalHeight: img.naturalHeight,
          };
        });
        setCrop(createInitialCropState());
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        setErrorMsg(t('profileAvatar.error.decodeFailed'));
      };
      img.src = objectUrl;
    },
    [t]
  );

  // Sync with open state and optional initial dropped/picked file
  useEffect(() => {
    if (!avatarEditorOpen) {
      clearLoadedImage();
      setCrop(createInitialCropState());
      setErrorMsg(null);
      setConfirmRemove(false);
      setDropActive(false);
      setDragging(false);
      return;
    }
    if (avatarEditorInitialFile) {
      loadSelectedFile(avatarEditorInitialFile);
    }
  }, [avatarEditorOpen, avatarEditorInitialFile, clearLoadedImage, loadSelectedFile]);

  // Escape key closes when not saving/removing
  useEffect(() => {
    if (!avatarEditorOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !removing) {
        closeAvatarEditor();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [avatarEditorOpen, saving, removing, closeAvatarEditor]);

  // Redraw stage canvas & 36px live header preview whenever image or crop changes
  useEffect(() => {
    if (!loadedImage) return;
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    if (stageCanvasRef.current) {
      renderCroppedCanvas(stageCanvasRef.current, loadedImage, crop, AVATAR_STAGE_SIZE, dpr);
    }
    if (previewCanvasRef.current) {
      renderCroppedCanvas(previewCanvasRef.current, loadedImage, crop, PREVIEW_CANVAS_SIZE, dpr);
    }
  }, [loadedImage, crop]);

  if (!authUser) return null;

  const busy = saving || removing;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) loadSelectedFile(file);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) loadSelectedFile(file);
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loadedImage || busy) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
    };
    setDragging(true);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!loadedImage || !dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    setCrop((prev) =>
      applyPanToCrop(prev, dx, dy, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
    );
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
      setDragging(false);
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!loadedImage || busy) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.1 : -0.1;
    setCrop((prev) =>
      applyZoomToCrop(
        prev,
        prev.zoom + delta,
        loadedImage.naturalWidth,
        loadedImage.naturalHeight,
        AVATAR_STAGE_SIZE
      )
    );
  };

  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!loadedImage || busy) return;
    const step = 8;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setCrop((prev) =>
        applyPanToCrop(prev, -step, 0, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setCrop((prev) =>
        applyPanToCrop(prev, step, 0, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCrop((prev) =>
        applyPanToCrop(prev, 0, -step, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCrop((prev) =>
        applyPanToCrop(prev, 0, step, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      setCrop((prev) =>
        applyZoomToCrop(prev, prev.zoom + 0.15, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      setCrop((prev) =>
        applyZoomToCrop(prev, prev.zoom - 0.15, loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      setCrop((prev) =>
        applyRotationToCrop(prev, 'cw', loadedImage.naturalWidth, loadedImage.naturalHeight, AVATAR_STAGE_SIZE)
      );
    } else if (e.key === '0') {
      e.preventDefault();
      setCrop(createInitialCropState());
    }
  };

  const handleRotate = (direction: 'cw' | 'ccw') => {
    if (!loadedImage || busy) return;
    setCrop((prev) =>
      applyRotationToCrop(
        prev,
        direction,
        loadedImage.naturalWidth,
        loadedImage.naturalHeight,
        AVATAR_STAGE_SIZE
      )
    );
  };

  const handleZoomChange = (nextZoom: number) => {
    if (!loadedImage || busy) return;
    setCrop((prev) =>
      applyZoomToCrop(
        prev,
        nextZoom,
        loadedImage.naturalWidth,
        loadedImage.naturalHeight,
        AVATAR_STAGE_SIZE
      )
    );
  };

  const handleSave = async () => {
    if (!loadedImage || busy) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const exported = exportCroppedAvatar(loadedImage, crop);
      await uploadProfileAvatar(exported);
      closeAvatarEditor();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('profileAvatar.error.saveFailed'));
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveExisting = async () => {
    if (busy) return;
    setRemoving(true);
    setErrorMsg(null);
    try {
      await removeProfileAvatar();
      closeAvatarEditor();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : t('profileAvatar.error.removeFailed'));
    } finally {
      setRemoving(false);
    }
  };

  const isDirtyCrop =
    crop.zoom !== 1 || crop.offsetX !== 0 || crop.offsetY !== 0 || crop.rotationDeg !== 0;

  return (
    <AnimatedModal
      open={avatarEditorOpen}
      onBackdropClick={() => {
        if (!busy) closeAvatarEditor();
      }}
      ariaLabelledBy="profile-avatar-editor-title"
      panelClassName="w-full max-w-md rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-2xl overflow-hidden"
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFileChange}
        className="sr-only"
        aria-label={t('profileAvatar.choosePhoto')}
      />

      {/* Modal Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[var(--border-subtle)]">
        <h2
          id="profile-avatar-editor-title"
          className="text-sm font-semibold text-[var(--text-ink)]"
        >
          {t('profileAvatar.modalTitle')}
        </h2>
        <button
          type="button"
          disabled={busy}
          onClick={closeAvatarEditor}
          aria-label={t('common.close')}
          className="w-8 h-8 inline-flex items-center justify-center rounded-xl text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Modal Body */}
      <div className="p-5 space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs bg-[var(--semantic-danger-tint)] text-[var(--semantic-danger)] border border-[var(--semantic-danger)]/20"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {!loadedImage ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDropActive(true);
            }}
            onDragLeave={() => setDropActive(false)}
            onDrop={handleDrop}
            className={`flex flex-col items-center justify-center gap-4 rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors ${
              dropActive
                ? 'border-[var(--brand-action)] bg-[var(--brand-tint)]/35'
                : 'border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/50'
            }`}
          >
            <UserAvatar
              name={authUser.name}
              initials={authUser.initials}
              avatarUrl={authUser.avatarUrl}
              size="2xl"
              className="ring-2 ring-[var(--border-subtle)]"
            />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-[var(--text-ink)]">
                {t('profileAvatar.dropTitle')}
              </p>
              <p className="text-[11px] text-[var(--text-ink-3)]">
                {t('profileAvatar.formatHint')}
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-[var(--on-brand)] hover:opacity-95 disabled:opacity-50 transition-opacity"
            >
              <Upload className="w-3.5 h-3.5" />
              {t('profileAvatar.choosePhoto')}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Circular Crop Stage */}
            <div className="flex justify-center">
              <div
                role="application"
                tabIndex={0}
                aria-label={t('profileAvatar.stageAriaLabel')}
                onPointerDown={handleStagePointerDown}
                onPointerMove={handleStagePointerMove}
                onPointerUp={handleStagePointerUp}
                onPointerCancel={handleStagePointerUp}
                onWheel={handleStageWheel}
                onKeyDown={handleStageKeyDown}
                style={{ width: AVATAR_STAGE_SIZE, height: AVATAR_STAGE_SIZE }}
                className={`relative rounded-2xl overflow-hidden bg-neutral-950 select-none touch-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] ${
                  dragging ? 'cursor-grabbing' : 'cursor-grab'
                }`}
              >
                <canvas
                  ref={stageCanvasRef}
                  style={{ width: AVATAR_STAGE_SIZE, height: AVATAR_STAGE_SIZE }}
                  className="block"
                />

                {/* Circular Aperture Scrim & Ring */}
                <svg
                  viewBox={`0 0 ${AVATAR_STAGE_SIZE} ${AVATAR_STAGE_SIZE}`}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 w-full h-full"
                >
                  <defs>
                    <mask id="avatar-circle-cutout-mask">
                      <rect
                        x="0"
                        y="0"
                        width={AVATAR_STAGE_SIZE}
                        height={AVATAR_STAGE_SIZE}
                        fill="white"
                      />
                      <circle
                        cx={AVATAR_STAGE_SIZE / 2}
                        cy={AVATAR_STAGE_SIZE / 2}
                        r={AVATAR_STAGE_SIZE / 2 - 1}
                        fill="black"
                      />
                    </mask>
                  </defs>
                  <rect
                    x="0"
                    y="0"
                    width={AVATAR_STAGE_SIZE}
                    height={AVATAR_STAGE_SIZE}
                    fill="rgba(0,0,0,0.58)"
                    mask="url(#avatar-circle-cutout-mask)"
                  />
                  <circle
                    cx={AVATAR_STAGE_SIZE / 2}
                    cy={AVATAR_STAGE_SIZE / 2}
                    r={AVATAR_STAGE_SIZE / 2 - 1}
                    fill="none"
                    stroke="rgba(255,255,255,0.9)"
                    strokeWidth="2"
                  />
                  {dragging && (
                    <g stroke="rgba(255,255,255,0.28)" strokeWidth="1">
                      <line
                        x1={AVATAR_STAGE_SIZE / 3}
                        y1={0}
                        x2={AVATAR_STAGE_SIZE / 3}
                        y2={AVATAR_STAGE_SIZE}
                      />
                      <line
                        x1={(AVATAR_STAGE_SIZE * 2) / 3}
                        y1={0}
                        x2={(AVATAR_STAGE_SIZE * 2) / 3}
                        y2={AVATAR_STAGE_SIZE}
                      />
                      <line
                        x1={0}
                        y1={AVATAR_STAGE_SIZE / 3}
                        x2={AVATAR_STAGE_SIZE}
                        y2={AVATAR_STAGE_SIZE / 3}
                      />
                      <line
                        x1={0}
                        y1={(AVATAR_STAGE_SIZE * 2) / 3}
                        x2={AVATAR_STAGE_SIZE}
                        y2={(AVATAR_STAGE_SIZE * 2) / 3}
                      />
                    </g>
                  )}
                </svg>
              </div>
            </div>

            {/* Zoom Control */}
            <div className="flex items-center gap-2.5 px-1">
              <button
                type="button"
                disabled={busy || crop.zoom <= MIN_AVATAR_ZOOM}
                onClick={() => handleZoomChange(crop.zoom - 0.2)}
                aria-label={t('profileAvatar.zoomOut')}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-35 transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={MIN_AVATAR_ZOOM}
                max={MAX_AVATAR_ZOOM}
                step={AVATAR_ZOOM_STEP}
                value={crop.zoom}
                disabled={busy}
                aria-label={t('profileAvatar.zoomLabel')}
                onChange={(e) => handleZoomChange(Number(e.target.value))}
                className="flex-1 accent-[var(--brand-action)] h-1.5 rounded-full cursor-pointer"
              />
              <button
                type="button"
                disabled={busy || crop.zoom >= MAX_AVATAR_ZOOM}
                onClick={() => handleZoomChange(crop.zoom + 0.2)}
                aria-label={t('profileAvatar.zoomIn')}
                className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-35 transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <span className="w-10 text-right font-mono-tabular text-[11px] font-semibold text-[var(--text-ink-3)]">
                {crop.zoom.toFixed(1)}x
              </span>
            </div>

            {/* Rotate, Reset & Replace Toolbar */}
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRotate('ccw')}
                  title={t('profileAvatar.rotateLeft')}
                  aria-label={t('profileAvatar.rotateLeft')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] disabled:opacity-40 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>90°</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRotate('cw')}
                  title={t('profileAvatar.rotateRight')}
                  aria-label={t('profileAvatar.rotateRight')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-[var(--bg-surface-2)] text-[var(--text-ink-2)] hover:text-[var(--text-ink)] disabled:opacity-40 transition-colors"
                >
                  <RotateCw className="w-3.5 h-3.5" />
                  <span>90°</span>
                </button>
                {isDirtyCrop && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setCrop(createInitialCropState())}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--text-ink-3)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
                  >
                    {t('profileAvatar.reset')}
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{t('profileAvatar.replaceFile')}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Footer */}
      <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-2)]/40">
        {loadedImage ? (
          <div className="flex items-center gap-2">
            <canvas
              ref={previewCanvasRef}
              style={{ width: PREVIEW_CANVAS_SIZE, height: PREVIEW_CANVAS_SIZE }}
              aria-label={t('profileAvatar.previewAriaLabel')}
              className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] shrink-0"
            />
            <span className="text-[11px] text-[var(--text-ink-3)]">
              {t('profileAvatar.previewLabel')}
            </span>
          </div>
        ) : authUser.avatarUrl ? (
          confirmRemove ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemoveExisting()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--semantic-danger)] text-white hover:opacity-95 disabled:opacity-50 transition-opacity"
              >
                {removing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {t('profileAvatar.confirmRemove')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmRemove(false)}
                className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors"
              >
                {t('common.cancel')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmRemove(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-40 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{t('profileAvatar.removePhoto')}</span>
            </button>
          )
        ) : (
          <span />
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={closeAvatarEditor}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40 transition-colors"
          >
            {t('common.cancel')}
          </button>
          {loadedImage && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-[var(--brand-action)] text-[var(--on-brand)] hover:opacity-95 disabled:opacity-50 transition-opacity"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {saving ? t('profileAvatar.saving') : t('profileAvatar.savePhoto')}
            </button>
          )}
        </div>
      </div>
    </AnimatedModal>
  );
};
