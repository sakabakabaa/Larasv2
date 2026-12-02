import React from 'react';

/**
 * Gema Laras: quiet harmonic-wave artwork behind airy pages (home, course list).
 * Sits at z-index -1 inside an isolated shell, so cards and text stay on top.
 * Desktop gets the animated file, phones the static one. The SVGs carry their own
 * prefers-reduced-motion handling. Dense work pages do not render this.
 */
const THEMES = [
  { key: 'light', visibility: 'dark:hidden' },
  { key: 'dark', visibility: 'hidden dark:block' },
] as const;

export const AppBackdrop: React.FC = () => (
  <div
    aria-hidden="true"
    className="pointer-events-none fixed inset-0 -z-10 overflow-hidden opacity-[0.14] dark:opacity-[0.2]"
  >
    {THEMES.map(({ key, visibility }) => (
      <picture key={key} className={visibility}>
        <source
          media="(min-width: 1024px)"
          srcSet={`/brand/gema-laras-animated-${key}.svg`}
        />
        <img
          src={`/brand/gema-laras-static-${key}.svg`}
          alt=""
          draggable={false}
          className="h-full w-full select-none object-cover"
        />
      </picture>
    ))}
  </div>
);
