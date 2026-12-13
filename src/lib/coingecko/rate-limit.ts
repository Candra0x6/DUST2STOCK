import 'server-only';

import type { ApiErrorResponse } from '@/lib/sweep/types';

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_TRACKED_KEYS = 2000;
const rateBuckets = new Map<string, RateBucket>();

function extractRightmostIp(headerValue: string | null): string | null {
  if (!headerValue) {
    return null;
  }
  const parts = headerValue
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  const rightmost = parts[parts.length - 1];
  if (rightmost && rightmost.length <= 64) {
    return rightmost;
  }
  return null;
}

export function getClientIp(request: Request): string {
  const vercelForwarded = extractRightmostIp(
    request.headers.get('x-vercel-forwarded-for'),
  );
  if (vercelForwarded) {
    return vercelForwarded;
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp && realIp.length > 0 && realIp.length <= 64) {
    return realIp;
  }

  const forwarded = extractRightmostIp(request.headers.get('x-forwarded-for'));
  if (forwarded) {
    return forwarded;
  }

  return 'local';
}

export function checkRateLimit(
  namespace: string,
  ip: string,
  limit: number,
  windowMs: number,
): boolean {
  const now = Date.now();
  const key = `${namespace}:${ip}`;
  const existing = rateBuckets.get(key);

  if (!existing || now >= existing.resetAt) {
    if (rateBuckets.size >= MAX_TRACKED_KEYS) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey !== undefined) {
        rateBuckets.delete(oldestKey);
      }
    }
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  if (existing.count >= limit) {
    return false;
  }

  existing.count += 1;
  return true;
}

export function jsonApiError(
  status: number,
  code: string,
  message: string,
  retryable: boolean,
): Response {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      retryable,
    },
  };

  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
    },
  });
}
