'use client';
import { useEffect } from 'react';
import { listenToKeys } from './keyboard';

/** In the frame of the whole site, so that no page can be without it. */
export default function Keyboard() { useEffect(listenToKeys, []); return null; }
