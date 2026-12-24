'use client';
import ServerGate from '../../../components/ServerGate';
import { FabricCheckWorkspace } from '../../../components/fabric/DyeingWorkspace';

export default function Page() { return <ServerGate title="Dyeing Lab"><FabricCheckWorkspace kind="dyeing-lab" /></ServerGate>; }
