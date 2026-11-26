import React, { useId } from 'react';

interface LarasLogoProps {
  variant?: 'full' | 'icon';
  size?: 'sm' | 'md' | 'lg';
  tone?: 'auto' | 'light' | 'dark' | 'mono-white';
  showTagline?: boolean;
  className?: string;
}

const ICON_SIZES = {
  sm: 28,
  md: 34,
  lg: 44,
};

export const LarasLogo: React.FC<LarasLogoProps> = ({
  variant = 'full',
  size = 'md',
  tone = 'auto',
  showTagline = true,
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const iconPx = ICON_SIZES[size];
  const isMonoWhite = tone === 'mono-white';

  const wordmarkColorClass =
    tone === 'light'
      ? 'text-[var(--brand-900)]'
      : tone === 'dark' || tone === 'mono-white'
        ? 'text-[var(--on-brand)]'
        : 'text-[var(--brand-900)] dark:text-[var(--text-ink)]';

  const taglineColorClass =
    tone === 'light'
      ? 'text-[var(--text-ink-2)]'
      : tone === 'dark' || tone === 'mono-white'
        ? 'text-[var(--on-brand)]/75'
        : 'text-[var(--text-ink-2)] dark:text-[var(--text-ink-3)]';

  const wordmarkSizeClass =
    size === 'lg'
      ? 'text-[26px] leading-none tracking-[0.06em]'
      : size === 'sm'
        ? 'text-[16px] leading-none tracking-[0.05em]'
        : 'text-[20px] leading-none tracking-[0.06em]';

  const taglineSizeClass =
    size === 'lg'
      ? 'text-[9.5px] tracking-[0.26em] mt-1'
      : size === 'sm'
        ? 'text-[7px] tracking-[0.2em] mt-0.5'
        : 'text-[8px] tracking-[0.23em] mt-0.5';

  return (
    <div className={`inline-flex items-center gap-2.5 select-none shrink-0 ${className}`}>
      <svg
        width={iconPx}
        height={iconPx}
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        {!isMonoWhite && (
          <defs>
            <linearGradient id={`${uid}-left`} x1="12" y1="50" x2="26" y2="14" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#6e1410" />
              <stop offset="60%" stopColor="#a61f18" />
              <stop offset="100%" stopColor="#d63027" />
            </linearGradient>
            <linearGradient id={`${uid}-mid`} x1="24" y1="45" x2="36" y2="8" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#9b2118" />
              <stop offset="55%" stopColor="#dc2f26" />
              <stop offset="100%" stopColor="#f05442" />
            </linearGradient>
            <linearGradient id={`${uid}-right`} x1="28" y1="45" x2="54" y2="29" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#b3261e" />
              <stop offset="100%" stopColor="#f05442" />
            </linearGradient>
            <linearGradient id={`${uid}-base`} x1="14" y1="53" x2="56" y2="51" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#7f1d16" />
              <stop offset="50%" stopColor="#c9342b" />
              <stop offset="100%" stopColor="#f05442" />
            </linearGradient>
          </defs>
        )}
        {/* Back-left sculpted wing */}
        <path
          d="M11 23C11 18.6 14.4 15.2 20.8 12.6V41.5C20.8 45.2 18.1 48 14.6 48.6C12.3 45 11 40.2 11 35V23Z"
          fill={isMonoWhite ? '#ffffff' : `url(#${uid}-left)`}
        />
        {/* Tall central blade */}
        <path
          d="M23.8 7.5C30.8 10.6 35.8 17.2 35.8 25.4C35.8 32.8 32 39.2 24.4 44.6L23.8 45V7.5Z"
          fill={isMonoWhite ? '#ffffff' : `url(#${uid}-mid)`}
        />
        {/* Sweeping right petal */}
        <path
          d="M27.4 45.2C32.4 36.8 40.6 31.2 52.8 30.2C50.2 38 43.4 43.4 34 45.2H27.4Z"
          fill={isMonoWhite ? '#ffffff' : `url(#${uid}-right)`}
        />
        {/* Curved open-book base swoosh */}
        <path
          d="M14.8 50.8C23.8 46.6 40.5 45.2 55 54C46.5 53.3 32.4 52.8 19.2 54.8C16.6 55.2 14.8 53.3 14.8 50.8Z"
          fill={isMonoWhite ? '#ffffff' : `url(#${uid}-base)`}
        />
      </svg>

      {variant === 'full' && (
        <div className="flex flex-col justify-center leading-none">
          <span className={`font-display font-bold whitespace-nowrap ${wordmarkSizeClass} ${wordmarkColorClass}`}>
            LARAS
          </span>
          {showTagline && (
            <span className={`font-medium uppercase whitespace-nowrap ${taglineSizeClass} ${taglineColorClass}`}>
              Academic Workspace
            </span>
          )}
        </div>
      )}
    </div>
  );
};
