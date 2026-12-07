import React from 'react';
import { DEFAULT_LOADING_DELAY_MS } from '../../shared/loadingDelay';
import { LogoLoader } from './LogoLoader';
import type { MobileSkeletonKind } from './MobileSkeleton';

export type LoadingSkeletonVariant =
  | 'dashboard'
  | 'course-list'
  | 'card-grid'
  | 'list'
  | 'detail'
  | 'chat'
  | 'table'
  | 'notifications'
  | 'drawer-detail'
  | 'attendance-matrix';

export interface LoadingSkeletonProps {
  variant?: LoadingSkeletonVariant;
  count?: number;
  label?: string;
  delayMs?: number;
  className?: string;
}

const MOBILE_KIND: Record<LoadingSkeletonVariant, MobileSkeletonKind> = {
  dashboard: 'dashboard',
  'course-list': 'cards',
  'card-grid': 'cards',
  list: 'list',
  detail: 'detail',
  chat: 'chat',
  table: 'list',
  notifications: 'notifications',
  'drawer-detail': 'detail',
  'attendance-matrix': 'list',
};

/**
 * Compatibility wrapper for inline/embedded loading states (tables, lists,
 * drawers, popovers, chat threads) backed by the unified LARAS LogoLoader.
 */
export const LoadingSkeleton: React.FC<LoadingSkeletonProps> = ({
  variant = 'list',
  label,
  delayMs = DEFAULT_LOADING_DELAY_MS,
  className = '',
}) => {
  const isCompact = variant === 'notifications' || variant === 'chat';
  return (
    <LogoLoader
      size="sm"
      embedded
      skeleton={MOBILE_KIND[variant]}
      label={label}
      delayMs={delayMs}
      showLabel={!isCompact}
      minHeightClass={isCompact ? 'min-h-[140px] py-6' : 'min-h-[180px] py-8'}
      className={className}
    />
  );
};
