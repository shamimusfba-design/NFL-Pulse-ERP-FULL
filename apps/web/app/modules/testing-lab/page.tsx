'use client';
import ServerGate from '../../../components/ServerGate';
import { FabricCheckWorkspace } from '../../../components/fabric/DyeingWorkspace';

export default function Page() { return <ServerGate title="Testing Lab"><FabricCheckWorkspace kind="testing-lab" /></ServerGate>; }
