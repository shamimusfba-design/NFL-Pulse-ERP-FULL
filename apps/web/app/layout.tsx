import './globals.css';
import '../components/ui/tokens.css';
import '../components/fx/fx.css';
import TableExportEnhancer from '../components/TableExportEnhancer';
import FxEnhancer from '../components/fx/FxEnhancer';
import { PaperMode } from '../components/print/PagePrint';
import Keyboard from '../components/shell/KeyListener';
import PwaRegister from '../components/PwaRegister';
import LiveEntries from '../components/shell/LiveEntries';
import Screens from '../components/shell/Screens';

export const metadata = {
  title: 'NFL PULSE ERP · Northern Fashions Limited & Northern Clothing Ltd.',
  description: 'NFL PULSE ERP – Integrated Garment & Textile Manufacturing Operations Control',
  manifest: '/manifest.webmanifest',
  applicationName: 'NFL ERP',
  appleWebApp: { capable: true, title: 'NFL ERP', statusBarStyle: 'default' as const },
  icons: {
    icon: [{ url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }, { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/icons/apple-touch-icon.png', sizes: '180x180' }],
  },
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#12213d',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var t=localStorage.getItem('nos-theme')||'light';document.documentElement.dataset.theme=t;var c=localStorage.getItem('nos-colours');if(c){var s=document.createElement('style');s.id='nos-colours';s.textContent=c;document.head.appendChild(s);}}catch(e){}})();`
          }}
        />
      </head>
      <body>
        <TableExportEnhancer />
        <FxEnhancer />
        <PwaRegister />
        <Keyboard />
        <PaperMode />
        <LiveEntries />
        <Screens>{children}</Screens>
      </body>
    </html>
  );
}
