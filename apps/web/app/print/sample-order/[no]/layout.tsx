/** Prepared file for a site that only serves files; the page reads the number from the address (lib/useAddress.ts). */
export function generateStaticParams() { return [{ no: '_' }]; }
export default function Layout({ children }: { children: React.ReactNode }) { return children; }
