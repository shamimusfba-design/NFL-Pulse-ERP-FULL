const configured = process.env.NEST_API_URL?.trim().replace(/\/+$/, '');

/** Address of the NestJS API, ending in /api. The variable may be written with or without /api. */
export const NEST_API_URL = configured ? (configured.endsWith('/api') ? configured : `${configured}/api`) : 'http://127.0.0.1:4000/api';

/** True when an API address was set. Then sample data must never stand in for an API that is down. */
export const NEST_CONFIGURED = Boolean(configured);
