import React from 'react';
import { useLMS } from '../../context/LMSContext';
import { AuditLogsView } from '../SettingsHelpAuditViews';
import { ForbiddenState } from '../states';

export const AdminAuditView: React.FC = () => {
  const { role, navigate } = useLMS();
  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }
  return <AuditLogsView />;
};
