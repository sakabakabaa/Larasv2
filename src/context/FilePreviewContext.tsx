import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { getApi } from '../data/api';
import { parseInternalFileIdFromUrl } from '../shared/filePreview';
import { downloadTextFile } from '../utils/formatters';
import { useLMS } from './LMSContext';
import { useT } from '../i18n';
import { FilePreviewTarget } from '../components/preview/FilePreviewBody';
import { FilePreviewModal } from '../components/preview/FilePreviewModal';

interface FilePreviewContextValue {
  openPreview: (target: FilePreviewTarget) => void;
  closePreview: () => void;
}

const FilePreviewContext = createContext<FilePreviewContextValue>({
  openPreview: () => {},
  closePreview: () => {},
});

export function useFilePreview(): FilePreviewContextValue {
  return useContext(FilePreviewContext);
}

export const FilePreviewProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { downloadCourseFile, pushToast } = useLMS();
  const t = useT();
  const [activeTarget, setActiveTarget] = useState<FilePreviewTarget | null>(null);

  const openPreview = useCallback((target: FilePreviewTarget) => {
    setActiveTarget(target);
  }, []);

  const closePreview = useCallback(() => {
    setActiveTarget(null);
  }, []);

  const handleDefaultDownload = useCallback(async () => {
    if (!activeTarget) return;
    if (activeTarget.onDownload) {
      activeTarget.onDownload();
      return;
    }

    if (activeTarget.kind === 'courseFile') {
      await downloadCourseFile(activeTarget.fileId);
      return;
    }

    if (activeTarget.kind === 'submission') {
      const res = await getApi().grading.getAttachmentDownload(
        activeTarget.submissionId,
        activeTarget.version
      );
      if (!res.ok) {
        pushToast(res.error.message || t('preview.error.downloadFailed'), 'error');
        return;
      }
      const data = res.data;
      if (data.signedUrl) {
        const a = document.createElement('a');
        a.href = data.signedUrl;
        a.download = data.fileName;
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        return;
      }
      if (data.inlineContent) {
        downloadTextFile(data.fileName, data.inlineContent);
      }
      return;
    }

    if (activeTarget.kind === 'localFile') {
      const url = URL.createObjectURL(activeTarget.file);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeTarget.fileName || activeTarget.file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    if (activeTarget.kind === 'inlineText') {
      downloadTextFile(activeTarget.fileName, activeTarget.content);
      return;
    }

    if (activeTarget.kind === 'mediaUrl') {
      const internalFileId = parseInternalFileIdFromUrl(activeTarget.url);
      if (internalFileId) {
        await downloadCourseFile(internalFileId);
        return;
      }
      const a = document.createElement('a');
      a.href = activeTarget.url;
      a.download = activeTarget.fileName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
  }, [activeTarget, downloadCourseFile, pushToast, t]);

  const value = useMemo(
    () => ({ openPreview, closePreview }),
    [openPreview, closePreview]
  );

  return (
    <FilePreviewContext.Provider value={value}>
      {children}
      <FilePreviewModal
        target={activeTarget}
        onClose={closePreview}
        onDownload={activeTarget ? () => void handleDefaultDownload() : undefined}
      />
    </FilePreviewContext.Provider>
  );
};
