'use client';
import LiveOrPreview from '../../../components/management/LiveOrPreview';
import MastersWorkspace from '../../../components/setup/MastersWorkspace';
import Shell from '../../../components/Shell';
import { Alert } from '../../../components/ui';

export default function Page() { return <LiveOrPreview title="Masters" live={<MastersWorkspace />} preview={<Shell title="Masters"><Alert tone="info">Masters are kept on the ERP server, which is not connected.</Alert></Shell>} />; }
