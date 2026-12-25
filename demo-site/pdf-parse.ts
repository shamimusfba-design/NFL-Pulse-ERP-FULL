// A PDF is read in the browser itself, by the same pdf-parse as on a server. It is 1 MB more, so sw.ts loads it (pdf.ts) with the first PDF.
declare const module: any;
module.exports = async (...args: unknown[]) => (await (globalThis as any).__demoPdf())(...args);
