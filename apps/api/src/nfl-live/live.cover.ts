import { BadRequestException } from '@nestjs/common';

/** Rows that came from NFL Live carry this instead of a user, and an id that starts with "live:". */
export const LIVE_USER = 'nfl-live', isLive = (id: string) => id.startsWith('live:');
export function notLive(id: string) { if (isLive(id)) throw new BadRequestException('This entry came from NFL Live. Correct it there, or enter the right figure here: the ERP entry counts'); }
