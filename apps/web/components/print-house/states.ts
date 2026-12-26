import type { StatusMap } from '../fabric/kit';
export const PRINT_STATE = { APPROVAL: ['Approval due', 'red'], WASH: ['Wash test due', 'amber'], WASH_FAILED: ['Wash test failed', 'red'], PANELS: ['No panels yet', null], READY: ['Ready to print', 'blue'], RUN: ['Printing', 'amber'], DONE: ['Printed', 'green'] } satisfies StatusMap;
