// What '@prisma/client' means inside the demo: the same client, on the database in the browser.
import { PrismaClient as Client } from './generated/client';
let adapter: any;
export const setAdapter = (value: any) => { adapter = value; };
export const PrismaClient = class extends (Client as any) { constructor() { super({ adapter }); } } as typeof Client;
export * from './generated/enums';
export { Prisma } from './generated/client';
