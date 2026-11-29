import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';

interface CourseCoverImageProps {
  src?: string | null;
  alt: string;
  code?: string;
  accentColor?: string;
  className?: string;
}

/**
 * Renders a course cover image with a clean CSS gradient fallback when no thumbnail
 * is uploaded or if an image fails to load, ensuring zero broken image placeholders.
 */
export const CourseCoverImage: React.FC<CourseCoverImageProps> = ({
  src,
  alt,
  code,
  accentColor = '#b3261e',
  className = 'w-full h-full object-cover',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const cleanSrc = typeof src === 'string' ? src.trim() : '';

  if (!cleanSrc || failed) {
    return (
      <div
        role="img"
        aria-label={alt}
        className={`relative flex items-center justify-center overflow-hidden select-none ${className}`}
        style={{
          background: `linear-gradient(135deg, ${accentColor} 0%, color-mix(in srgb, ${accentColor} 68%, #0f172a) 100%)`,
        }}
      >
        <div
          className="absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              'radial-gradient(circle at 20% 20%, rgba(255,255,255,0.45), transparent 55%), radial-gradient(circle at 85% 80%, rgba(15,23,42,0.45), transparent 50%)',
          }}
        />
        <div className="relative flex flex-col items-center gap-1.5 text-white/90 px-4 text-center">
          <BookOpen className="w-7 h-7 opacity-80" aria-hidden="true" />
          {code && (
            <span className="font-mono-tabular text-xs font-bold tracking-wider uppercase opacity-90">
              {code}
            </span>
          )}
        </div>
      </div>
    );
  }

  return (
    <img
      src={cleanSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
