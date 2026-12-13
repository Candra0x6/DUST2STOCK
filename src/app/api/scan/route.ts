import { address, isAddress } from '@solana/kit';
import { z } from 'zod';
import { UpstreamRateLimitError } from '@/lib/coingecko/client';
import {
  checkRateLimit,
  getClientIp,
  jsonApiError,
} from '@/lib/coingecko/rate-limit';
import { RpcUpstreamError, scanWallet } from '@/lib/coingecko/scan';

export const dynamic = 'force-dynamic';

const ScanBodySchema = z.object({
  walletAddress: z.string(),
  includePnl: z.boolean().optional(),
});

const SCAN_RATE_LIMIT = 20;
const SCAN_RATE_WINDOW_MS = 60_000;

export async function POST(request: Request): Promise<Response> {
  const clientIp = getClientIp(request);
  if (!checkRateLimit('scan', clientIp, SCAN_RATE_LIMIT, SCAN_RATE_WINDOW_MS)) {
    return jsonApiError(
      429,
      'RATE_LIMITED',
      'Too many scan requests. Please wait a moment and try again.',
      true,
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonApiError(
      400,
      'INVALID_BODY',
      'Request body must be valid JSON.',
      false,
    );
  }

  const parsedBody = ScanBodySchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return jsonApiError(
      400,
      'INVALID_BODY',
      'Request body must include walletAddress as a string.',
      false,
    );
  }

  const trimmedAddress = parsedBody.data.walletAddress.trim();
  if (!isAddress(trimmedAddress)) {
    return jsonApiError(
      400,
      'INVALID_ADDRESS',
      'walletAddress must be a valid Solana base58 public key.',
      false,
    );
  }

  let validatedAddress: string;
  try {
    validatedAddress = address(trimmedAddress);
  } catch {
    return jsonApiError(
      400,
      'INVALID_ADDRESS',
      'walletAddress must be a valid Solana base58 public key.',
      false,
    );
  }

  try {
    const snapshot = await scanWallet(validatedAddress, {
      includePnl: parsedBody.data.includePnl ?? false,
    });

    return Response.json(snapshot, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    if (error instanceof UpstreamRateLimitError) {
      return jsonApiError(
        429,
        'RATE_LIMITED',
        'Upstream rate limit reached while scanning wallet. Please wait a moment and try again.',
        true,
      );
    }
    if (error instanceof RpcUpstreamError) {
      return jsonApiError(
        502,
        'RPC_ERROR',
        'Unable to fetch wallet holdings from Solana RPC.',
        true,
      );
    }

    return jsonApiError(
      502,
      'UPSTREAM_ERROR',
      'Unable to complete wallet scan.',
      true,
    );
  }
}
