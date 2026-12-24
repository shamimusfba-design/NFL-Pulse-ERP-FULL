'use client';
import DataImportCenter from '../DataImportCenter';
import Shell from '../Shell';

/** Factory workbooks that go straight into the database. Daily entries are made on the department screens. */
export default function ImportCentre() { return <Shell title="Excel Import"><DataImportCenter /></Shell>; }
