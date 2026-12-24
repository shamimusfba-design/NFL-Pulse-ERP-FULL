'use client';
import { Suspense } from 'react';
import SewingBoard from '../../components/sewing/SewingBoard';

/** Wall screen of a sewing floor. ?floor= keeps one floor on one TV. */
export default function Page() { return <Suspense><SewingBoard tv /></Suspense>; }
