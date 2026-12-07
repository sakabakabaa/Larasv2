import React from 'react';

export type MobileSkeletonKind =
  | 'page'
  | 'dashboard'
  | 'list'
  | 'cards'
  | 'detail'
  | 'chat'
  | 'notifications';

/** A single shimmering bone. Decorative only. */
const Bone: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div aria-hidden="true" className={`laras-skel-bone ${className}`} />
);

const PageTitle: React.FC = () => (
  <div className="space-y-2">
    <Bone className="h-6 w-2/5 rounded-md" />
    <Bone className="h-3.5 w-3/5 rounded-md" />
  </div>
);

const ListRow: React.FC<{ avatar?: boolean }> = ({ avatar = true }) => (
  <div className="flex items-center gap-3 p-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]">
    {avatar && <Bone className="h-10 w-10 rounded-full shrink-0" />}
    <div className="flex-1 min-w-0 space-y-2">
      <Bone className="h-3.5 w-3/4 rounded-md" />
      <Bone className="h-3 w-1/2 rounded-md" />
    </div>
    <Bone className="h-6 w-12 rounded-full shrink-0" />
  </div>
);

const Card: React.FC<{ tall?: boolean }> = ({ tall }) => (
  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
    <Bone className={`${tall ? 'h-24' : 'h-16'} w-full rounded-xl`} />
    <Bone className="h-4 w-2/3 rounded-md" />
    <Bone className="h-3 w-1/2 rounded-md" />
  </div>
);

const Body: React.FC<{ kind: MobileSkeletonKind }> = ({ kind }) => {
  switch (kind) {
    case 'dashboard':
      return (
        <div className="space-y-5">
          <div className="space-y-2">
            <Bone className="h-3.5 w-1/3 rounded-md" />
            <Bone className="h-7 w-3/5 rounded-md" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Bone className="h-20 rounded-2xl" />
            <Bone className="h-20 rounded-2xl" />
          </div>
          <Bone className="h-4 w-1/4 rounded-md" />
          <div className="space-y-3">
            <ListRow />
            <ListRow />
            <ListRow />
          </div>
        </div>
      );
    case 'cards':
      return (
        <div className="space-y-5">
          <PageTitle />
          <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-3">
            <Card tall />
            <Card tall />
            <Card tall />
            <Card tall />
          </div>
        </div>
      );
    case 'list':
      return (
        <div className="space-y-5">
          <PageTitle />
          <div className="flex gap-2">
            <Bone className="h-8 w-16 rounded-full" />
            <Bone className="h-8 w-20 rounded-full" />
            <Bone className="h-8 w-16 rounded-full" />
          </div>
          <div className="space-y-3">
            {Array.from({ length: 5 }, (_, i) => (
              <ListRow key={i} />
            ))}
          </div>
        </div>
      );
    case 'detail':
      return (
        <div className="space-y-5">
          <Bone className="h-4 w-1/4 rounded-md" />
          <PageTitle />
          <Bone className="h-40 w-full rounded-2xl" />
          <div className="space-y-2.5">
            <Bone className="h-3.5 w-full rounded-md" />
            <Bone className="h-3.5 w-11/12 rounded-md" />
            <Bone className="h-3.5 w-4/5 rounded-md" />
            <Bone className="h-3.5 w-2/3 rounded-md" />
          </div>
        </div>
      );
    case 'chat':
      return (
        <div className="space-y-3">
          <div className="flex gap-2">
            <Bone className="h-8 w-8 rounded-full shrink-0" />
            <Bone className="h-12 w-3/5 rounded-2xl" />
          </div>
          <div className="flex justify-end">
            <Bone className="h-9 w-2/5 rounded-2xl" />
          </div>
          <div className="flex gap-2">
            <Bone className="h-8 w-8 rounded-full shrink-0" />
            <Bone className="h-16 w-2/3 rounded-2xl" />
          </div>
        </div>
      );
    case 'notifications':
      return (
        <div className="space-y-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-start gap-3">
              <Bone className="h-9 w-9 rounded-full shrink-0" />
              <div className="flex-1 min-w-0 space-y-2">
                <Bone className="h-3.5 w-5/6 rounded-md" />
                <Bone className="h-3 w-1/3 rounded-md" />
              </div>
            </div>
          ))}
        </div>
      );
    case 'page':
    default:
      return (
        <div className="space-y-5">
          <PageTitle />
          <Card tall />
          <div className="space-y-3">
            <ListRow />
            <ListRow />
          </div>
        </div>
      );
  }
};

interface MobileSkeletonProps {
  kind?: MobileSkeletonKind;
  label: string;
  /** Inline = sits inside a card/drawer; page = fills the content column with page padding. */
  layout?: 'page' | 'inline';
  className?: string;
}

/**
 * Mobile content skeleton. Replaces the logo loader below the `lg` breakpoint.
 * The real header and dock stay on screen; only the content area is skeletonised.
 */
export const MobileSkeleton: React.FC<MobileSkeletonProps> = ({
  kind = 'page',
  label,
  layout = 'page',
  className = '',
}) => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label={label}
    className={`lg:hidden w-full min-w-0 ${
      layout === 'page' ? 'px-4 pt-5 pb-6' : 'px-1 py-3'
    } ${className}`}
  >
    <span className="sr-only">{label}</span>
    <Body kind={kind} />
  </div>
);

/**
 * App-boot skeleton for mobile: shows the shell (header bar, content, dock pill)
 * so the first paint already has the final layout.
 */
export const MobileShellSkeleton: React.FC<{ label: string }> = ({ label }) => (
  <div
    role="status"
    aria-live="polite"
    aria-busy="true"
    aria-label={label}
    className="lg:hidden fixed inset-0 z-[100] bg-[var(--bg-canvas)] text-[var(--text-ink)] flex flex-col"
  >
    <span className="sr-only">{label}</span>
    <div className="pt-[var(--safe-top)] border-b border-[var(--border-subtle)]/70">
      <div className="h-[var(--app-header-h)] px-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Bone className="h-9 w-9 rounded-full" />
          <Bone className="h-5 w-20 rounded-md" />
        </div>
        <div className="flex items-center gap-2">
          <Bone className="h-9 w-9 rounded-full" />
          <Bone className="h-9 w-9 rounded-full" />
        </div>
      </div>
    </div>
    <div className="flex-1 min-h-0 overflow-hidden px-4 pt-5">
      <Body kind="dashboard" />
    </div>
    <div className="px-4 pb-[calc(12px+var(--safe-bottom))] flex justify-center">
      <div className="w-full max-w-[300px] h-[56px] rounded-full border border-[var(--border-subtle)]/90 bg-[var(--bg-surface)] flex items-center justify-around px-3">
        {Array.from({ length: 4 }, (_, i) => (
          <Bone key={i} className="h-6 w-6 rounded-full" />
        ))}
      </div>
    </div>
  </div>
);
