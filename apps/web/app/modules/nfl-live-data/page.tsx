'use client';
import NflLiveData from '../../../components/nfl-live/NflLiveData';
import ServerGate from '../../../components/ServerGate';

export default function Page() { return <ServerGate title="NFL Live Data"><NflLiveData /></ServerGate>; }
