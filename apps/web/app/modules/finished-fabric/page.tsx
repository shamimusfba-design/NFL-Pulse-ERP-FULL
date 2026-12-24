'use client';
import ServerGate from '../../../components/ServerGate';
import FabricReport from '../../../components/reports/FabricReport';

export default function Page() { return <ServerGate title="Finished Fabric Report"><FabricReport kind="finished" /></ServerGate>; }
