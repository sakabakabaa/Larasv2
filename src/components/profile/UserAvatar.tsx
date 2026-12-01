import React, { useEffect, useState } from 'react';
import { isSafeAvatarUrl } from '../../shared/avatarCrop';

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | '2xl';
export type UserAvatarShape = 'circle' | 'rounded';

const SIZE_CLASSES: Record<UserAvatarSize, string> = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-7 h-7 text-[11px]',
  md: 'w-9 h-9 text-xs',
  lg: 'w-11 h-11 text-sm',
  xl: 'w-16 h-16 text-lg',
  '2xl': 'w-[72px] h-[72px] text-xl',
};

const SHAPE_CLASSES: Record<UserAvatarShape, string> = {
  circle: 'rounded-full',
  rounded: 'rounded-xl',
};

function deriveInitials(name: string, initials?: string): string {
  const clean = (initials ?? '').trim();
  if (clean) return clean.slice(0, 2).toUpperCase();
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export interface UserAvatarProps {
  name: string;
  initials?: string;
  avatarUrl?: string | null;
  size?: UserAvatarSize;
  shape?: UserAvatarShape;
  className?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  name,
  initials,
  avatarUrl,
  size = 'md',
  shape = 'circle',
  className = '',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);

  const safeUrl = isSafeAvatarUrl(avatarUrl) ? avatarUrl!.trim() : null;
  const displayInitials = deriveInitials(name, initials);

  return (
    <span
      className={`inline-flex items-center justify-center overflow-hidden bg-[var(--brand-tint)] text-[var(--brand-text)] font-semibold select-none shrink-0 ${SIZE_CLASSES[size]} ${SHAPE_CLASSES[shape]} ${className}`}
    >
      {safeUrl && !failed ? (
        <img
          src={safeUrl}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <span aria-hidden="true">{displayInitials}</span>
      )}
    </span>
  );
};
