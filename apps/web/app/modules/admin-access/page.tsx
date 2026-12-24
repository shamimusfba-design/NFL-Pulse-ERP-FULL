'use client';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import AdminAccessPreview from '../../../components/preview/AdminAccessPreview';
import AccountsWorkspace from '../../../components/setup/AccountsWorkspace';

export default function Page() { return <LiveOrPreview title="Admin Access Control" live={<AccountsWorkspace />} preview={<AdminAccessPreview />} />; }
