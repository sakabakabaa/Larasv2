import React from 'react';
import { useT } from '../i18n';

interface LarasLogoProps {
  variant?: 'full' | 'icon';
  size?: 'sm' | 'md' | 'lg';
  tone?: 'auto' | 'light' | 'dark' | 'mono-white';
  showTagline?: boolean;
  className?: string;
}

/** Height in px of the mark when shown alone or beside the typeset wordmark. */
const MARK_PX = { sm: 28, md: 34, lg: 44 };
/** Height in px of the full lockup image (mark + LARAS lettering + tagline). */
const LOCKUP_PX = { sm: 38, md: 46, lg: 60 };

const MARK_SRC = '/brand/laras-mark.png';
const WHITE_MARK_SRC = '/brand/laras-leaf-mark.webp';
const LOCKUP_SRC = '/brand/laras-lockup.png';
/** Same lockup with the tagline recoloured white so it reads on dark surfaces. */
const LOCKUP_DARK_SRC = '/brand/laras-lockup-dark.png';

/**
 * LARAS logo built from the official brand files in /public/brand.
 * - icon: the red mark.
 * - full on light surfaces: the official lockup image.
 * - full on dark surfaces: the same lockup with a white tagline. Without the tagline
 *   the mark sits beside typeset white lettering instead.
 */
export const LarasLogo: React.FC<LarasLogoProps> = ({
  variant = 'full',
  size = 'md',
  tone = 'auto',
  showTagline = true,
  className = '',
}) => {
  const t = useT();
  const logoLabel = t('brand.logoLabel');
  const markPx = MARK_PX[size];
  const onDarkBrand = tone === 'dark' || tone === 'mono-white';

  const wordmarkSize =
    size === 'lg'
      ? 'text-[26px] tracking-[0.06em]'
      : size === 'sm'
        ? 'text-[16px] tracking-[0.05em]'
        : 'text-[20px] tracking-[0.06em]';
  const taglineSize =
    size === 'lg'
      ? 'text-[9.5px] tracking-[0.26em] mt-1'
      : size === 'sm'
        ? 'text-[7px] tracking-[0.2em] mt-0.5'
        : 'text-[8px] tracking-[0.23em] mt-0.5';

  if (variant === 'icon') {
    return (
      <img
        src={onDarkBrand && tone === 'mono-white' ? WHITE_MARK_SRC : MARK_SRC}
        alt="LARAS"
        height={markPx}
        style={{ height: markPx, width: 'auto' }}
        className={`select-none shrink-0 ${className}`}
        draggable={false}
      />
    );
  }

  const Markless = ({ light }: { light: boolean }) => (
    <div className="inline-flex items-center gap-2.5">
      <img
        src={tone === 'mono-white' ? WHITE_MARK_SRC : MARK_SRC}
        alt=""
        aria-hidden="true"
        style={{ height: markPx, width: 'auto' }}
        className="shrink-0"
        draggable={false}
      />
      <div className="flex flex-col justify-center leading-none">
        <span
          className={`font-display font-bold whitespace-nowrap leading-none ${wordmarkSize} ${
            light ? 'text-[var(--on-brand)]' : 'text-[var(--brand-900)]'
          }`}
        >
          LARAS
        </span>
        {showTagline && (
          <span
            className={`font-medium uppercase whitespace-nowrap ${taglineSize} ${
              light ? 'text-[var(--on-brand)]/75' : 'text-[var(--text-ink-2)]'
            }`}
          >
            Academic Workspace
          </span>
        )}
      </div>
    </div>
  );

  const lockupImage = (src: string) => (
    <img
      src={src}
      alt={logoLabel}
      style={{ height: LOCKUP_PX[size], width: 'auto' }}
      className="shrink-0"
      draggable={false}
    />
  );
  const lockup = lockupImage(LOCKUP_SRC);

  let body: React.ReactNode;
  if (onDarkBrand) {
    body = (
      <span role="img" aria-label={logoLabel}>
        <Markless light />
      </span>
    );
  } else if (tone === 'light') {
    body = showTagline ? lockup : <Markless light={false} />;
  } else {
    // auto: follow the theme. The lockup on light; the white-tagline lockup on dark.
    body = (
      <>
        <span className="dark:hidden inline-flex">{showTagline ? lockup : <Markless light={false} />}</span>
        <span
          className="hidden dark:inline-flex"
          {...(showTagline ? {} : { role: 'img', 'aria-label': logoLabel })}
        >
          {showTagline ? lockupImage(LOCKUP_DARK_SRC) : <Markless light />}
        </span>
      </>
    );
  }

  return <div className={`inline-flex items-center select-none shrink-0 ${className}`}>{body}</div>;
};
