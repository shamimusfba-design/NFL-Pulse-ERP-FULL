'use client';
import ServerGate from '../../../components/ServerGate';
import FabricReport from '../../../components/reports/FabricReport';

export default function Page() { return <ServerGate title="Dyeing Report"><FabricReport kind="dyeing" /></ServerGate>; }
