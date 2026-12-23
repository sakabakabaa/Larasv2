import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MAX_AUDIO_RECORDING_BYTES,
  buildAudioRecordingFileName,
  normalizeAudioMimeType,
  pickSupportedAudioMimeType,
} from '../shared/audioRecording';

/** Clear speech at about 20 minutes per 10 MiB. */
const AUDIO_BITS_PER_SECOND = 64_000;

export type AudioRecorderErrorKind =
  | 'unsupported'
  | 'denied'
  | 'empty'
  | 'tooLarge'
  | 'unknown';

export interface CapturedAudio {
  blob: Blob;
  url: string;
  mimeType: string;
  fileName: string;
  durationSec: number;
  sizeBytes: number;
}

export interface UseAudioRecorderOptions {
  filePrefix?: string;
  maxBytes?: number;
  /** Optional callback fired as soon as a non-empty recording finishes stopping. */
  onRecorded?: (audio: CapturedAudio) => void | Promise<void>;
}

export function readBlobAsBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read audio file.'));
    reader.readAsDataURL(blob);
  });
}

function revokeUrl(url: string | null | undefined) {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {
      // Ignore invalid or already revoked object URLs.
    }
  }
}

export function useAudioRecorder(options: UseAudioRecorderOptions = {}) {
  const { filePrefix = 'oral_recording', maxBytes = MAX_AUDIO_RECORDING_BYTES, onRecorded } = options;

  const [recording, setRecording] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [captured, setCaptured] = useState<CapturedAudio | null>(null);
  const [errorKind, setErrorKind] = useState<AudioRecorderErrorKind | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const startingRef = useRef(false);
  const unmountedRef = useRef(false);
  const currentUrlRef = useRef<string | null>(null);
  const onRecordedRef = useRef(onRecorded);
  onRecordedRef.current = onRecorded;

  const stopTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const clear = useCallback(() => {
    revokeUrl(currentUrlRef.current);
    currentUrlRef.current = null;
    setCaptured(null);
    setDurationSec(0);
    setErrorKind(null);
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopTimer();
      const rec = recorderRef.current;
      recorderRef.current = null;
      if (rec) {
        rec.ondataavailable = null;
        rec.onstop = null;
        if (rec.state !== 'inactive') {
          try {
            rec.stop();
          } catch {
            // Ignore recorder shutdown failures on unmount.
          }
        }
      }
      stopStream();
      chunksRef.current = [];
      revokeUrl(currentUrlRef.current);
      currentUrlRef.current = null;
    };
  }, [stopStream, stopTimer]);

  const start = useCallback(async () => {
    if (startingRef.current || recorderRef.current) return;
    setErrorKind(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setErrorKind('unsupported');
      return;
    }

    let stream: MediaStream;
    startingRef.current = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      if (!unmountedRef.current) setErrorKind('denied');
      return;
    } finally {
      startingRef.current = false;
    }

    if (unmountedRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }

    streamRef.current = stream;
    chunksRef.current = [];

    try {
      const preferredMime = pickSupportedAudioMimeType((mime) =>
        MediaRecorder.isTypeSupported(mime)
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: AUDIO_BITS_PER_SECOND })
        : new MediaRecorder(stream, { audioBitsPerSecond: AUDIO_BITS_PER_SECOND });

      recorderRef.current = recorder;
      startTimeRef.current = Date.now();
      setDurationSec(0);
      setRecording(true);

      let recordedBytes = 0;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
          recordedBytes += ev.data.size;
          // Stop before the upload limit so a long answer is kept instead of rejected.
          if (recordedBytes >= maxBytes * 0.95 && recorder.state === 'recording') recorder.stop();
        }
      };

      recorder.onstop = () => {
        stopTimer();
        stopStream();
        recorderRef.current = null;

        const chunks = chunksRef.current;
        chunksRef.current = [];

        if (unmountedRef.current) return;

        setRecording(false);
        const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
        const normalizedMime = normalizeAudioMimeType(rawMime) || 'audio/webm';
        const blob = new Blob(chunks, { type: rawMime || normalizedMime });

        if (blob.size === 0) {
          setDurationSec(0);
          setErrorKind('empty');
          return;
        }

        const elapsedSec = Math.max(1, Math.round((Date.now() - startTimeRef.current) / 1000));
        setDurationSec(elapsedSec);

        if (blob.size > maxBytes) {
          revokeUrl(currentUrlRef.current);
          currentUrlRef.current = null;
          setCaptured(null);
          setErrorKind('tooLarge');
          return;
        }

        revokeUrl(currentUrlRef.current);
        const url =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(blob)
            : '';
        currentUrlRef.current = url || null;

        const audio: CapturedAudio = {
          blob,
          url,
          mimeType: normalizedMime,
          fileName: buildAudioRecordingFileName(filePrefix, normalizedMime, Date.now()),
          durationSec: elapsedSec,
          sizeBytes: blob.size,
        };
        setCaptured(audio);
        setErrorKind(null);
        void onRecordedRef.current?.(audio);
      };

      recorder.start(1000);
      timerRef.current = window.setInterval(() => {
        setDurationSec(Math.floor((Date.now() - startTimeRef.current) / 1000));
      }, 500);
    } catch {
      stopTimer();
      stopStream();
      recorderRef.current = null;
      if (!unmountedRef.current) {
        setRecording(false);
        setErrorKind('unknown');
      }
    }
  }, [filePrefix, maxBytes, stopStream, stopTimer]);

  const stop = useCallback(() => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    } else {
      stopTimer();
      stopStream();
      setRecording(false);
    }
  }, [stopStream, stopTimer]);

  return {
    recording,
    durationSec,
    captured,
    errorKind,
    isOverLimit: Boolean(captured && captured.sizeBytes > maxBytes),
    start,
    stop,
    clear,
    setErrorKind,
  };
}
