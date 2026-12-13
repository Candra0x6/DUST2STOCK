import type { HealthResponse } from '@/lib/sweep/types';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const payload: HealthResponse = {
    ok: true,
    cluster: 'mainnet-beta',
    timestamp: new Date().toISOString(),
  };

  return Response.json(payload, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
