/**
 * Pure geometry, validation, and URL safety helpers for the profile picture editor.
 * Keeps all crop math deterministic and unit-testable outside the browser DOM.
 */

export const AVATAR_OUTPUT_SIZE = 512;
export const AVATAR_STAGE_SIZE = 280;
export const MAX_AVATAR_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MB server upload ceiling
export const MAX_AVATAR_SOURCE_BYTES = 10 * 1024 * 1024; // 10 MB client source file ceiling
export const MIN_AVATAR_DIMENSION = 48;
export const MIN_AVATAR_ZOOM = 1;
export const MAX_AVATAR_ZOOM = 3;
export const AVATAR_ZOOM_STEP = 0.05;

export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const;

export type AllowedAvatarMimeType = (typeof ALLOWED_AVATAR_MIME_TYPES)[number];
export type AvatarRotationDeg = 0 | 90 | 180 | 270;

export interface AvatarCropState {
  zoom: number;
  offsetX: number;
  offsetY: number;
  rotationDeg: AvatarRotationDeg;
}

export interface AvatarFileValidationResult {
  ok: boolean;
  reason?: 'empty' | 'too_large' | 'unsupported_type';
}

export function createInitialCropState(): AvatarCropState {
  return {
    zoom: 1,
    offsetX: 0,
    offsetY: 0,
    rotationDeg: 0,
  };
}

export function normalizeRotation(deg: number): AvatarRotationDeg {
  const mod = ((Math.round(deg / 90) * 90) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function rotateQuarterTurn(
  current: AvatarRotationDeg,
  direction: 'cw' | 'ccw'
): AvatarRotationDeg {
  return normalizeRotation(current + (direction === 'cw' ? 90 : -90));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_AVATAR_ZOOM;
  return Math.min(MAX_AVATAR_ZOOM, Math.max(MIN_AVATAR_ZOOM, Math.round(zoom * 1000) / 1000));
}

/**
 * Effective bounding dimensions of the source image after a quarter-turn rotation.
 */
export function getRotatedDimensions(
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: AvatarRotationDeg
): { width: number; height: number } {
  const safeW = Math.max(1, naturalWidth);
  const safeH = Math.max(1, naturalHeight);
  if (rotationDeg === 90 || rotationDeg === 270) {
    return { width: safeH, height: safeW };
  }
  return { width: safeW, height: safeH };
}

/**
 * Computes the base scale so the rotated image fully covers a square viewport of `viewportSize`
 * with zero empty space inside the circular crop aperture.
 */
export function computeBaseCoverScale(
  naturalWidth: number,
  naturalHeight: number,
  rotationDeg: AvatarRotationDeg,
  viewportSize: number
): number {
  const { width, height } = getRotatedDimensions(naturalWidth, naturalHeight, rotationDeg);
  const safeViewport = Math.max(1, viewportSize);
  return Math.max(safeViewport / width, safeViewport / height);
}

/**
 * Clamps pan offsets (in viewport pixels) so the image always covers the entire crop aperture.
 */
export function clampCropOffset(params: {
  offsetX: number;
  offsetY: number;
  naturalWidth: number;
  naturalHeight: number;
  rotationDeg: AvatarRotationDeg;
  zoom: number;
  viewportSize: number;
}): { offsetX: number; offsetY: number } {
  const safeZoom = clampZoom(params.zoom);
  const safeViewport = Math.max(1, params.viewportSize);
  const baseScale = computeBaseCoverScale(
    params.naturalWidth,
    params.naturalHeight,
    params.rotationDeg,
    safeViewport
  );
  const { width, height } = getRotatedDimensions(
    params.naturalWidth,
    params.naturalHeight,
    params.rotationDeg
  );
  const renderedW = width * baseScale * safeZoom;
  const renderedH = height * baseScale * safeZoom;
  const maxOffsetX = Math.max(0, (renderedW - safeViewport) / 2);
  const maxOffsetY = Math.max(0, (renderedH - safeViewport) / 2);

  const clampAxis = (val: number, maxAbs: number) => {
    if (!Number.isFinite(val) || maxAbs <= 0) return 0;
    return Math.min(maxAbs, Math.max(-maxAbs, val));
  };

  return {
    offsetX: clampAxis(params.offsetX, maxOffsetX),
    offsetY: clampAxis(params.offsetY, maxOffsetY),
  };
}

/**
 * Applies a zoom change while scaling the existing offset proportionally around the center
 * and clamping strictly inside the crop bounds.
 */
export function applyZoomToCrop(
  state: AvatarCropState,
  nextZoom: number,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number
): AvatarCropState {
  const prevZoom = clampZoom(state.zoom);
  const clampedZoom = clampZoom(nextZoom);
  const ratio = prevZoom > 0 ? clampedZoom / prevZoom : 1;
  const clamped = clampCropOffset({
    offsetX: state.offsetX * ratio,
    offsetY: state.offsetY * ratio,
    naturalWidth,
    naturalHeight,
    rotationDeg: state.rotationDeg,
    zoom: clampedZoom,
    viewportSize,
  });
  return {
    ...state,
    zoom: clampedZoom,
    offsetX: clamped.offsetX,
    offsetY: clamped.offsetY,
  };
}

/**
 * Applies a pan delta (in viewport pixels) and clamps to image bounds.
 */
export function applyPanToCrop(
  state: AvatarCropState,
  deltaX: number,
  deltaY: number,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number
): AvatarCropState {
  const clamped = clampCropOffset({
    offsetX: state.offsetX + deltaX,
    offsetY: state.offsetY + deltaY,
    naturalWidth,
    naturalHeight,
    rotationDeg: state.rotationDeg,
    zoom: state.zoom,
    viewportSize,
  });
  return {
    ...state,
    offsetX: clamped.offsetX,
    offsetY: clamped.offsetY,
  };
}

/**
 * Rotates the crop 90 degrees and rotates/clamps the pan offset to match the new orientation.
 */
export function applyRotationToCrop(
  state: AvatarCropState,
  direction: 'cw' | 'ccw',
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number
): AvatarCropState {
  const nextRotation = rotateQuarterTurn(state.rotationDeg, direction);
  const rotatedOffsetX = direction === 'cw' ? -state.offsetY : state.offsetY;
  const rotatedOffsetY = direction === 'cw' ? state.offsetX : -state.offsetX;
  const clamped = clampCropOffset({
    offsetX: rotatedOffsetX,
    offsetY: rotatedOffsetY,
    naturalWidth,
    naturalHeight,
    rotationDeg: nextRotation,
    zoom: state.zoom,
    viewportSize,
  });
  return {
    ...state,
    rotationDeg: nextRotation,
    offsetX: clamped.offsetX,
    offsetY: clamped.offsetY,
  };
}

/**
 * Computes exact canvas draw parameters for rendering the cropped image into any square target
 * canvas (both the interactive stage preview and the 512x512 final export canvas).
 */
export function computeCanvasDrawTransform(params: {
  state: AvatarCropState;
  naturalWidth: number;
  naturalHeight: number;
  stageSize: number;
  targetSize: number;
}): {
  translateX: number;
  translateY: number;
  rotationRad: number;
  drawWidth: number;
  drawHeight: number;
} {
  const safeStage = Math.max(1, params.stageSize);
  const safeTarget = Math.max(1, params.targetSize);
  const safeZoom = clampZoom(params.state.zoom);
  const clamped = clampCropOffset({
    offsetX: params.state.offsetX,
    offsetY: params.state.offsetY,
    naturalWidth: params.naturalWidth,
    naturalHeight: params.naturalHeight,
    rotationDeg: params.state.rotationDeg,
    zoom: safeZoom,
    viewportSize: safeStage,
  });
  const baseScale = computeBaseCoverScale(
    params.naturalWidth,
    params.naturalHeight,
    params.state.rotationDeg,
    safeTarget
  );
  const stageToTarget = safeTarget / safeStage;
  const totalScale = baseScale * safeZoom;

  return {
    translateX: safeTarget / 2 + clamped.offsetX * stageToTarget,
    translateY: safeTarget / 2 + clamped.offsetY * stageToTarget,
    rotationRad: (params.state.rotationDeg * Math.PI) / 180,
    drawWidth: params.naturalWidth * totalScale,
    drawHeight: params.naturalHeight * totalScale,
  };
}

/**
 * Validates a user-selected image file before opening it in the crop editor.
 */
export function validateAvatarFile(file: {
  type?: string;
  name?: string;
  size: number;
}): AvatarFileValidationResult {
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, reason: 'empty' };
  }
  if (file.size > MAX_AVATAR_SOURCE_BYTES) {
    return { ok: false, reason: 'too_large' };
  }
  const normalizedType = (file.type ?? '').trim().toLowerCase();
  if (normalizedType) {
    const allowed =
      normalizedType === 'image/png' ||
      normalizedType === 'image/jpeg' ||
      normalizedType === 'image/jpg' ||
      normalizedType === 'image/webp';
    return allowed ? { ok: true } : { ok: false, reason: 'unsupported_type' };
  }
  const ext = (file.name ?? '').split('.').pop()?.toLowerCase() ?? '';
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp') {
    return { ok: true };
  }
  return { ok: false, reason: 'unsupported_type' };
}

/**
 * Guard against unsafe URI schemes (e.g., javascript:, SVG data URIs, untrusted external hosts)
 * before binding an avatar URL into <img src>.
 */
export function isSafeAvatarUrl(url: string | null | undefined): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 3_000_000) return false;
  if (trimmed.startsWith('/api/users/') && !trimmed.includes('..')) {
    return true;
  }
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return true;
  }
  return false;
}
