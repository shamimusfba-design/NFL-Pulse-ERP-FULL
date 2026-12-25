// Its own file on the site, see pdf-parse.ts. bundle.mjs fits pdf.js to a service worker.
import pdfParse from 'pdf-parse/lib/pdf-parse.js';
(globalThis as any).__pdfParse = pdfParse;
