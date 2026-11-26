import React from 'react';
import { useLMS } from '../../context/LMSContext';
import { AdminSupportBoardView } from './AdminSupportBoardView';
import { ForbiddenState } from '../states';

interface AdminSupportViewProps {
  initialTicketRef?: string;
}

export const AdminSupportView: React.FC<AdminSupportViewProps> = ({ initialTicketRef }) => {
  const { role, navigate } = useLMS();
  if (role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-5 sm:px-8 pt-6">
        <ForbiddenState onBack={() => navigate({ view: 'beranda' })} />
      </div>
    );
  }
  return <AdminSupportBoardView initialTicketRef={initialTicketRef} />;
};

