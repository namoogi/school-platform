import { NextResponse } from 'next/server';
import { discovery, issuerFor } from '@/lib/annex-oidc';

/** 148차(ADR 0057): 별관 앱이 읽는 OIDC 안내 문서 */
export async function GET(req: Request) {
  return NextResponse.json(discovery(issuerFor(req)), { headers: { 'cache-control': 'public, max-age=300' } });
}
