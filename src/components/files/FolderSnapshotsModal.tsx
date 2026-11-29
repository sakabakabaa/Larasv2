import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Camera, Clock, FileText, History, RotateCcw, Trash2, X } from 'lucide-react';
import type { CourseFile, CourseFolderSnapshot } from '../../types/lms';
import { generateRequestId, getApi } from '../../data/api';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { AnimatedModal } from '../motion';

interface FolderSnapshotsModalProps {
  open: boolean;
  courseId: string;
  folderId: string | null;
  folderName: string;
  activeFilesInFolder: CourseFile[];
  onClose: () => void;
  onRestored: () => Promise<void>;
}

export const FolderSnapshotsModal: React.FC<FolderSnapshotsModalProps> = ({
  open,
  courseId,
  folderId,
  folderName,
  activeFilesInFolder,
  onClose,
  onRestored,
}) => {
  const t = useT();
  const { pushToast } = useLMS();
  const [snapshots, setSnapshots] = useState<CourseFolderSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [confirmSnap, setConfirmSnap] = useState<CourseFolderSnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSnapshots = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const res = await getApi().files.listFolderSnapshots(courseId, folderId);
    if (res.ok) setSnapshots(res.data.snapshots);
    else setErrorMsg(res.error.message);
    setLoading(false);
  }, [courseId, folderId]);

  useEffect(() => {
    if (!open) return;
    setConfirmSnap(null);
    setLabel('');
    void loadSnapshots();
  }, [open, loadSnapshots]);

  const handleCreateSnapshot = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = label.trim() || t('files.snapshots.defaultLabel', { folder: folderName });
    setCreating(true);
    setErrorMsg(null);
    try {
      const res = await getApi().files.createFolderSnapshot(
        courseId,
        { folderId, label: clean },
        generateRequestId()
      );
      if (res.ok) {
        setLabel('');
        pushToast(t('files.snapshots.toastCreated'), 'success');
        await loadSnapshots();
      } else {
        setErrorMsg(res.error.message);
      }
    } finally {
      setCreating(false);
    }
  };

  const newerFilesForConfirm = useMemo(() => {
    if (!confirmSnap) return [];
    const manifestIds = new Set(confirmSnap.manifest.map((m) => m.fileId));
    return activeFilesInFolder.filter((f) => !manifestIds.has(f.id));
  }, [confirmSnap, activeFilesInFolder]);

  const handleConfirmRestore = async () => {
    if (!confirmSnap) return;
    setRestoringId(confirmSnap.id);
    setErrorMsg(null);
    try {
      const res = await getApi().files.restoreFolderSnapshot(
        courseId,
        confirmSnap.id,
        generateRequestId()
      );
      if (res.ok) {
        await onRestored();
        pushToast(
          t('files.snapshots.toastRestored', {
            restored: res.data.restoredCount,
            trashed: res.data.trashedNewerCount,
          }),
          'success'
        );
        setConfirmSnap(null);
        await loadSnapshots();
      } else {
        setErrorMsg(res.error.message);
      }
    } finally {
      setRestoringId(null);
    }
  };

  return (
    <AnimatedModal
      open={open}
      onBackdropClick={onClose}
      ariaLabelledBy="folder-snapshots-modal-title"
      scrimClassName="bg-[var(--scrim)] backdrop-blur-xs"
      panelClassName="bg-[var(--bg-surface)] border border-[var(--border-subtle)] rounded-xl shadow-xl max-w-2xl w-full max-h-[85vh] flex flex-col overflow-hidden"
    >
      <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
          <div className="min-w-0">
            <h3 id="folder-snapshots-modal-title" className="text-sm font-semibold text-[var(--text-ink)] truncate">
              {t('files.snapshots.modalTitle')}
            </h3>
            <p className="text-xs text-[var(--text-ink-3)] truncate">
              {t('files.snapshots.scopeLabel', { folder: folderName, count: activeFilesInFolder.length })}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('common.close')}
          className="p-1.5 rounded-lg text-[var(--text-ink-3)] hover:bg-[var(--bg-surface-2)] hover:text-[var(--text-ink)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 overflow-y-auto flex-1 space-y-4">
        {/* Create snapshot form */}
        <form onSubmit={(e) => void handleCreateSnapshot(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={140}
            placeholder={t('files.snapshots.labelPlaceholder')}
            className="flex-1 px-3 py-2 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] text-xs text-[var(--text-ink)] focus:outline-none focus:border-[var(--brand-action)]"
          />
          <button
            type="submit"
            disabled={creating}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50 whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            {creating ? t('common.saving') : t('files.snapshots.takeBtn')}
          </button>
        </form>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-lg border border-[var(--semantic-danger)]/35 bg-[var(--semantic-danger-tint)] px-3 py-2 text-xs text-[var(--semantic-danger)]"
          >
            {errorMsg}
          </div>
        )}

        {/* Restore confirmation panel */}
        {confirmSnap && (
          <div className="rounded-xl border border-[var(--semantic-warning)]/40 bg-[var(--semantic-warning-tint)] p-4 space-y-3 text-xs">
            <div>
              <p className="font-semibold text-[var(--text-ink)]">
                {t('files.snapshots.confirmTitle', { label: confirmSnap.label })}
              </p>
              <p className="text-[var(--text-ink-2)] mt-1">
                {t('files.snapshots.confirmDesc', {
                  restored: confirmSnap.manifest.length,
                  trashed: newerFilesForConfirm.length,
                })}
              </p>
            </div>
            {newerFilesForConfirm.length > 0 && (
              <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2.5 space-y-1">
                <p className="text-[11px] font-medium text-[var(--text-ink-2)] flex items-center gap-1.5">
                  <Trash2 className="w-3 h-3 text-[var(--semantic-warning)]" />
                  {t('files.snapshots.newerToTrashHeading')}
                </p>
                <ul className="text-[11px] text-[var(--text-ink-3)] list-disc pl-4 space-y-0.5">
                  {newerFilesForConfirm.map((f) => (
                    <li key={f.id}>{f.name}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(restoringId)}
                onClick={() => setConfirmSnap(null)}
                className="px-3 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)]"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={Boolean(restoringId)}
                onClick={() => void handleConfirmRestore()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--brand-action)] text-white text-xs font-medium hover:bg-[var(--brand-action-hover)] disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {restoringId ? t('common.saving') : t('files.snapshots.confirmRestoreBtn')}
              </button>
            </div>
          </div>
        )}

        {/* Snapshot list */}
        {loading ? (
          <p className="text-xs text-[var(--text-ink-3)] py-6 text-center">{t('common.loading')}</p>
        ) : snapshots.length === 0 ? (
          <div className="py-8 text-center space-y-1">
            <p className="text-sm font-medium text-[var(--text-ink)]">
              {t('files.snapshots.emptyTitle')}
            </p>
            <p className="text-xs text-[var(--text-ink-3)]">
              {t('files.snapshots.emptyDesc')}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[var(--text-ink)] truncate">
                      {snap.label}
                    </p>
                    <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5 flex items-center gap-2 flex-wrap font-mono tabular-nums">
                      <span>{t('files.snapshots.fileCount', { count: snap.fileCount })}</span>
                      <span>·</span>
                      <span className="inline-flex items-center gap-1 font-sans">
                        <Clock className="w-3 h-3" />
                        {new Date(snap.createdAt).toLocaleString()}
                      </span>
                      {snap.createdByName && (
                        <>
                          <span>·</span>
                          <span className="font-sans">{snap.createdByName}</span>
                        </>
                      )}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(restoringId)}
                    onClick={() => setConfirmSnap(snap)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border-strong)] text-xs font-medium text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-50 shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    {t('files.snapshots.restoreBtn')}
                  </button>
                </div>

                {snap.manifest.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[var(--border-subtle)]">
                    {snap.manifest.slice(0, 8).map((entry) => (
                      <span
                        key={entry.fileId}
                        className="inline-flex items-center gap-1 text-[11px] text-[var(--text-ink-2)] bg-[var(--bg-surface-2)] px-2 py-0.5 rounded-md"
                      >
                        <FileText className="w-3 h-3 text-[var(--text-ink-3)]" />
                        <span className="truncate max-w-[160px]">{entry.name}</span>
                      </span>
                    ))}
                    {snap.manifest.length > 8 && (
                      <span className="text-[11px] text-[var(--text-ink-3)] px-1 py-0.5">
                        +{snap.manifest.length - 8}
                      </span>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </AnimatedModal>
  );
};
