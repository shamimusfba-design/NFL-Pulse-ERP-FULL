import { NextResponse } from 'next/server';
import { NEST_CONFIGURED } from './lib/nest';

/**
 * The old sample screens and their data files are plain files, so they cannot ask who is reading.
 * They hold jobs of many buyers and are only used without a server: where the ERP server is set, they are not served at all.
 */
export function proxy() {
  return NEST_CONFIGURED ? new NextResponse('Not found', { status: 404 }) : NextResponse.next();
}

export const config = { matcher: ['/data/:path*', '/cutting/:path*', '/dyeing/:path*', '/finished-fabric/:path*', '/greige-store/:path*', '/merchandising/:path*', '/sample-room/:path*', '/technical/:path*', '/yarn-knitting/:path*'] };
