/** One prepared file for every address of this page, see lib/useAddress.ts. */
export function generateStaticParams() { return [{ type: '_', orderId: '_' }]; }
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
