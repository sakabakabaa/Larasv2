import React from 'react';
import { useLMS } from '../../context/LMSContext';
import { useT } from '../../i18n';
import { isNetzwerkFile, placeFile } from '../../shared/fileTidy';

/** Shows where an upload will go when its name already says so. Word sheets are read on the server. */
export const AutoFolderCheckbox: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  fileName: string;
}> = ({ checked, onChange, fileName }) => {
  const t = useT();
  const { files } = useLMS();
  const folder = fileName.trim()
    ? placeFile({ name: fileName.trim() }, isNetzwerkFile(fileName.trim()) || files.some((f) => isNetzwerkFile(f.name)))?.path.join(' / ')
    : undefined;
  return (
    <label className="flex items-start gap-2 text-xs text-[var(--text-ink-2)] cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 rounded border-[var(--border-strong)] text-[var(--brand-action)] focus:ring-[var(--brand-action)]"
      />
      <span>
        {t('files.tidy.autoFolder')}
        {checked && folder && <span className="block text-[var(--text-ink-3)]">{folder}</span>}
      </span>
    </label>
  );
};
