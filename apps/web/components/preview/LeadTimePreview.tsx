import Shell from '../Shell';
import JobHistoryWorkspace from '../JobHistoryWorkspace';
export default function Page(){return <Shell title="Lead Time & Delivery History" eyebrow="Central Planning · planned vs actual timing"><JobHistoryWorkspace mode="leadtime" /></Shell>}
