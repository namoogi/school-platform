import { NextResponse } from 'next/server';
import { jwks } from '@/lib/annex-oidc';

/** 148차: 신분 토큰 서명 확인 키(공개 키만) */
export async function GET() {
  return NextResponse.json(await jwks(), { headers: { 'cache-control': 'public, max-age=300' } });
}
