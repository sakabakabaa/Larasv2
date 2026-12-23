import React, { useCallback, useEffect, useState } from 'react';
import { reloadOnceForMissingChunk } from '../shared/chunkRecovery';
import { ErrorState, LogoLoader } from './states';

export type LazyView<P extends object> = React.FC<P> & { preload: () => Promise<void> };

/**
 * A screen whose code is downloaded when it is first needed. Unlike React.lazy it
 * renders at once when already preloaded, and a failed download can be retried
 * without losing the rest of the app.
 */
export function lazyView<P extends object>(
  load: () => Promise<React.ComponentType<P>>
): LazyView<P> {
  let Loaded: React.ComponentType<P> | null = null;
  let pending: Promise<void> | null = null;

  const preload = (): Promise<void> => {
    if (Loaded) return Promise.resolve();
    pending ??= load()
      .then((component) => {
        Loaded = component;
      })
      .finally(() => {
        pending = null;
      });
    return pending;
  };

  const View: React.FC<P> = (props) => {
    const [, setReady] = useState(Loaded !== null);
    const [failed, setFailed] = useState(false);

    const start = useCallback(async () => {
      try {
        await preload();
        setFailed(false);
        setReady(true);
      } catch {
        if (!reloadOnceForMissingChunk()) setFailed(true);
      }
    }, []);

    useEffect(() => {
      if (!Loaded) void start();
    }, [start]);

    if (Loaded) return <Loaded {...props} />;
    if (failed) {
      return (
        <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
          <ErrorState error={new TypeError('Failed to fetch')} onRetry={start} />
        </div>
      );
    }
    return <LogoLoader embedded delayMs={150} minHeightClass="min-h-[50vh]" />;
  };

  return Object.assign(View, { preload });
}
