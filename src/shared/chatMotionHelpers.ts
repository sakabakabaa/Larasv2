export type ChatBubbleOrigin = 'own' | 'incoming';

export interface BubbleLaunchConfig {
  transformOrigin: string;
  initialX: number;
  initialY: number;
  initialScale: number;
}

export interface ScrollMetrics {
  scrollTop: number;
  scrollHeight: number;
  clientHeight: number;
}

export interface MobileSlideOffsets {
  enterX: string | number;
  exitX: string | number;
}

/**
 * Returns directional iMessage launch vectors for outgoing (bottom-right) vs
 * incoming (bottom-left) bubbles, collapsing to pure opacity fade under reduced motion.
 */
export function getBubbleLaunchConfig(
  origin: ChatBubbleOrigin,
  reducedMotion: boolean
): BubbleLaunchConfig {
  const transformOrigin = origin === 'own' ? 'bottom right' : 'bottom left';
  if (reducedMotion) {
    return {
      transformOrigin,
      initialX: 0,
      initialY: 0,
      initialScale: 1,
    };
  }
  if (origin === 'own') {
    return {
      transformOrigin,
      initialX: 8,
      initialY: 16,
      initialScale: 0.9,
    };
  }
  return {
    transformOrigin,
    initialX: -6,
    initialY: 12,
    initialScale: 0.92,
  };
}

/**
 * Determines whether a message scroll container is anchored near the bottom
 * within `thresholdPx` (default 84px). Returns true if container doesn't overflow.
 */
export function isNearScrollBottom(
  metrics: ScrollMetrics,
  thresholdPx = 84
): boolean {
  const { scrollTop, scrollHeight, clientHeight } = metrics;
  if (
    !Number.isFinite(scrollTop) ||
    !Number.isFinite(scrollHeight) ||
    !Number.isFinite(clientHeight)
  ) {
    return true;
  }
  const safeThreshold =
    Number.isFinite(thresholdPx) && thresholdPx >= 0 ? thresholdPx : 84;
  const distanceFromBottom = Math.max(0, scrollHeight - (scrollTop + clientHeight));
  return distanceFromBottom <= safeThreshold;
}

/**
 * History hydration guard: messages already present when a thread opens
 * skip entrance springs; only newly appended messages animate in.
 */
export function shouldAnimateAppendedMessage(
  messageId: string,
  hydratedIds: ReadonlySet<string>
): boolean {
  if (!messageId) return false;
  return !hydratedIds.has(messageId);
}

/**
 * Computes how many unseen messages should be added to the floating
 * Jump-to-Latest badge when the message count increases while scrolled up.
 */
export function computeUnseenDelta(
  prevCount: number,
  nextCount: number,
  isAtBottom: boolean,
  isOwnLatest: boolean
): number {
  if (isAtBottom || isOwnLatest) return 0;
  if (!Number.isFinite(prevCount) || !Number.isFinite(nextCount)) return 0;
  return Math.max(0, nextCount - prevCount);
}

/**
 * Returns horizontal push/pop slide offsets for mobile iOS drill-down
 * navigation (direction 1 = entering thread, -1 = returning to thread list).
 */
export function getMobileSlideOffsets(
  direction: 1 | -1,
  reducedMotion: boolean
): MobileSlideOffsets {
  if (reducedMotion) {
    return { enterX: 0, exitX: 0 };
  }
  return direction === 1
    ? { enterX: '24%', exitX: '-12%' }
    : { enterX: '-12%', exitX: '24%' };
}
