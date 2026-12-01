import React, { useRef, useState } from 'react';
import { Camera, Loader2, Trash2, Upload } from 'lucide-react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { UserAvatar } from './UserAvatar';

export const ProfilePictureSection: React.FC = () => {
  const { authUser, openAvatarEditor, removeProfileAvatar, pushToast } = useLMS();
  const t = useT();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [removing, setRemoving] = useState(false);

  if (!authUser) return null;

  const hasCustomAvatar = Boolean(authUser.avatarUrl);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      setConfirmRemove(false);
      openAvatarEditor(file);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      setConfirmRemove(false);
      openAvatarEditor(file);
    }
  };

  const handleConfirmRemove = async () => {
    setRemoving(true);
    try {
      await removeProfileAvatar();
      setConfirmRemove(false);
    } catch (err) {
      pushToast(
        err instanceof Error ? err.message : t('profileAvatar.error.removeFailed'),
        'error'
      );
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-4 pb-5 border-b border-[var(--border-subtle)]">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        onChange={handleFilePicked}
        className="sr-only"
        aria-label={t('profileAvatar.choosePhoto')}
      />

      <button
        type="button"
        onClick={() => openAvatarEditor()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        aria-label={t('profileAvatar.changePhoto')}
        className={`group relative rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-action)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] transition-transform ${
          dragOver ? 'scale-105 ring-2 ring-[var(--brand-action)]' : ''
        }`}
      >
        <UserAvatar
          name={authUser.name}
          initials={authUser.initials}
          avatarUrl={authUser.avatarUrl}
          size="2xl"
          className="border border-[var(--border-subtle)]"
        />
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-black/45 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
        >
          <Camera className="w-5 h-5" />
        </span>
      </button>

      <div className="min-w-0 flex-1 space-y-2">
        <div>
          <p className="text-xs font-semibold text-[var(--text-ink)]">
            {t('profileAvatar.sectionTitle')}
          </p>
          <p className="text-[11px] text-[var(--text-ink-3)] mt-0.5">
            {t('profileAvatar.formatHint')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={removing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--bg-surface-2)] text-[var(--text-ink)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] disabled:opacity-50 transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>
              {hasCustomAvatar
                ? t('profileAvatar.changePhoto')
                : t('profileAvatar.uploadPhoto')}
            </span>
          </button>

          {hasCustomAvatar &&
            (confirmRemove ? (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => void handleConfirmRemove()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-[var(--semantic-danger)] text-white hover:opacity-95 disabled:opacity-50 transition-opacity"
                >
                  {removing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {t('profileAvatar.confirmRemove')}
                </button>
                <button
                  type="button"
                  disabled={removing}
                  onClick={() => setConfirmRemove(false)}
                  className="px-2.5 py-1.5 rounded-xl text-xs font-medium text-[var(--text-ink-2)] hover:bg-[var(--bg-surface-2)] transition-colors"
                >
                  {t('common.cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={removing}
                onClick={() => setConfirmRemove(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-[var(--semantic-danger)] hover:bg-[var(--semantic-danger-tint)] disabled:opacity-50 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t('profileAvatar.removePhoto')}</span>
              </button>
            ))}
        </div>
      </div>
    </div>
  );
};
