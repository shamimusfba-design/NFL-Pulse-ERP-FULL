'use client';
import { Suspense } from 'react';
import { SewingWall } from '../../components/sewing/SewingWorkspace';

/** Wall screen of a sewing floor. ?floor= keeps one floor on one TV. */
export default function Page() { return <Suspense><SewingWall /></Suspense>; }
