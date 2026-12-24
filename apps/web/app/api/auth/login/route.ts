import { NEST_API_URL } from '../../../../lib/nest';
import { NextRequest, NextResponse } from 'next/server';


export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const targetEmail = (body.email || '').trim();
    const targetPassword = body.password || '';

    const res = await fetch(`${NEST_API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: targetEmail,
        password: targetPassword
      }),
      cache: 'no-store'
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data?.accessToken) {
      return NextResponse.json(
        { message: data.message || 'Invalid email or password' },
        { status: res.status || 401 }
      );
    }

    return NextResponse.json({
      success: true,
      accessToken: data.accessToken,
      refreshToken: data.refreshToken,
      user: data.user
    });
  } catch (err) {
    return NextResponse.json(
      { message: 'The ERP server (API) is not reachable on port 4000. Start the API and try again.' },
      { status: 502 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    status: 'ok',
    message: 'Auth login endpoint ready'
  });
}
