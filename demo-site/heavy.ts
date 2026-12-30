// The big part of the demo: the ERP's API and the database. sw.ts loads it when a page asks for data for the first time.
import { startServer } from './server';
import { files, onFile } from './node-shims';
import { empty, fillDemo, fillPapers, warehouse } from './fill/index';
(globalThis as any).__demoServer = { startServer, files, onFile, empty, fillDemo, fillPapers, warehouse };
