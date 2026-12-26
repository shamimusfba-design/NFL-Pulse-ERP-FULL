import React from 'react';
import { fmtDate } from '../../lib/format';

/** The browser's date field, which shows the date the way the factory writes it (ui/date.css) until somebody types in it. */
export function DateInput(p: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'>) { return <input {...p} type="date" data-date={p.value ? fmtDate(String(p.value)) : undefined} />; }
