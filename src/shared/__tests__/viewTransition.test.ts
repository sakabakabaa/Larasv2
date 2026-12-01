import test from 'node:test';
import assert from 'node:assert/strict';
import {
  farthestCornerRadius,
  runWithViewTransition,
  shouldAnimate,
  supportsViewTransitions,
  type ViewTransitionDocument,
  type ViewTransitionHandle,
} from '../viewTransition.ts';

interface AnimateCall {
  keyframes: Record<string, string[] | number[]>;
  options: { duration: number; easing: string; pseudoElement: string };
}

function createFakeDoc(options?: {
  withStartViewTransition?: boolean;
  width?: number;
  height?: number;
  visibilityState?: string;
  rejectFinished?: boolean;
  deferReady?: boolean;
}) {
  const animateCalls: AnimateCall[] = [];
  let startCalls = 0;
  let skipCalls = 0;
  let resolveReady!: () => void;
  let resolveFinished!: () => void;

  const props = new Map<string, string>();
  const doc: ViewTransitionDocument = {
    visibilityState: options?.visibilityState ?? 'visible',
    defaultView: {
      innerWidth: options?.width ?? 1000,
      innerHeight: options?.height ?? 800,
    },
    documentElement: {
      dataset: {},
      style: {
        setProperty: (k, v) => props.set(k, v),
        removeProperty: (k) => {
          props.delete(k);
        },
      },
      animate: (keyframes, opts) => {
        animateCalls.push({ keyframes, options: opts });
        return {};
      },
    },
  };

  if (options?.withStartViewTransition !== false) {
    doc.startViewTransition = (updateCb) => {
      startCalls += 1;
      void updateCb();
      const ready = options?.deferReady
        ? new Promise<void>((res) => {
            resolveReady = res;
          })
        : Promise.resolve();
      const finished = options?.deferReady
        ? new Promise<void>((res) => {
            resolveFinished = res;
          })
        : options?.rejectFinished
        ? Promise.reject(new Error('Transition aborted'))
        : Promise.resolve();

      const handle: ViewTransitionHandle = {
        ready,
        finished,
        skipTransition: () => {
          skipCalls += 1;
          resolveReady?.();
          resolveFinished?.();
        },
      };
      return handle;
    };
  }

  return {
    doc,
    animateCalls,
    getStartCalls: () => startCalls,
    getSkipCalls: () => skipCalls,
    resolveDeferred: () => {
      resolveReady?.();
      resolveFinished?.();
    },
  };
}

test('farthestCornerRadius computes exact distance to the farthest viewport corner', () => {
  assert.equal(farthestCornerRadius(0, 0, 300, 400), 500);
  assert.equal(farthestCornerRadius(300, 0, 300, 400), 500);
  assert.equal(farthestCornerRadius(0, 400, 300, 400), 500);
  assert.equal(farthestCornerRadius(300, 400, 300, 400), 500);
  assert.equal(farthestCornerRadius(150, 200, 300, 400), 250);
});

test('shouldAnimate enforces supported, reducedMotion, initialLoad, and visibility gates', () => {
  assert.equal(shouldAnimate({ supported: true, reducedMotion: false }), true);
  assert.equal(shouldAnimate({ supported: false, reducedMotion: false }), false);
  assert.equal(shouldAnimate({ supported: true, reducedMotion: true }), false);
  assert.equal(shouldAnimate({ supported: true, reducedMotion: false, initialLoad: true }), false);
  assert.equal(shouldAnimate({ supported: true, reducedMotion: false, visible: false }), false);
});

test('supportsViewTransitions detects startViewTransition cleanly', () => {
  const withApi = createFakeDoc({ withStartViewTransition: true });
  const withoutApi = createFakeDoc({ withStartViewTransition: false });
  assert.equal(supportsViewTransitions(withApi.doc), true);
  assert.equal(supportsViewTransitions(withoutApi.doc), false);
});

test('unsupported API runs update once and returns without error', async () => {
  const { doc, animateCalls } = createFakeDoc({ withStartViewTransition: false });
  let runs = 0;
  await runWithViewTransition(
    () => {
      runs += 1;
    },
    { doc, kind: 'reveal', origin: { x: 100, y: 100 }, reducedMotion: false }
  );
  assert.equal(runs, 1);
  assert.equal(animateCalls.length, 0);
});

test('reducedMotion runs update once and never calls startViewTransition', async () => {
  const { doc, getStartCalls, animateCalls } = createFakeDoc({ withStartViewTransition: true });
  let runs = 0;
  await runWithViewTransition(
    () => {
      runs += 1;
    },
    { doc, kind: 'reveal', origin: { x: 50, y: 50 }, reducedMotion: true }
  );
  assert.equal(runs, 1);
  assert.equal(getStartCalls(), 0);
  assert.equal(animateCalls.length, 0);
});

test('reveal animation animates ::view-transition-new(root) with exact circle keyframes', async () => {
  const { doc, animateCalls, getStartCalls } = createFakeDoc({ width: 1000, height: 800 });
  let runs = 0;
  await runWithViewTransition(
    () => {
      runs += 1;
    },
    { doc, kind: 'reveal', origin: { x: 960, y: 40 }, durationMs: 500, reducedMotion: false }
  );
  assert.equal(runs, 1);
  assert.equal(getStartCalls(), 1);
  assert.equal(animateCalls.length, 1);
  const expectedRadius = Math.hypot(960, 760);
  assert.deepEqual(animateCalls[0].keyframes, {
    clipPath: ['circle(0px at 960px 40px)', `circle(${expectedRadius}px at 960px 40px)`],
  });
  assert.equal(animateCalls[0].options.duration, 500);
  assert.equal(animateCalls[0].options.easing, 'cubic-bezier(0.22, 1, 0.36, 1)');
  assert.equal(animateCalls[0].options.pseudoElement, '::view-transition-new(root)');
  assert.equal(doc.documentElement.dataset.vtKind, undefined);
});

test('overlapping call skips the running transition and applies the second update immediately', async () => {
  const { doc, getStartCalls, getSkipCalls } = createFakeDoc({ deferReady: true });
  const order: string[] = [];

  const first = runWithViewTransition(
    () => {
      order.push('first');
    },
    { doc, kind: 'reveal', origin: { x: 10, y: 10 }, reducedMotion: false }
  );

  await runWithViewTransition(
    () => {
      order.push('second');
    },
    { doc, kind: 'reveal', origin: { x: 20, y: 20 }, reducedMotion: false }
  );

  await first;
  assert.equal(getStartCalls(), 1);
  assert.equal(getSkipCalls(), 1);
  assert.deepEqual(order, ['first', 'second']);
});

test('rejected finished promise is swallowed cleanly', async () => {
  const { doc } = createFakeDoc({ rejectFinished: true });
  let ran = false;
  await assert.doesNotReject(async () => {
    await runWithViewTransition(
      () => {
        ran = true;
      },
      { doc, kind: 'fade', durationMs: 200, reducedMotion: false }
    );
  });
  assert.equal(ran, true);
});
