import { NextResponse } from "next/server";
// Loaded for its side effect only. If the Admin SDK module fails to load on
// Vercel (as it did after the firebase-admin bump in #114, which made every
// dynamic route return 500), this route fails too, so health checks catch it.
import "@/lib/firebase/admin";

export const dynamic = "force-dynamic";

/**
 * Liveness check for the post-deploy smoke workflow and the scheduled uptime
 * check. Reports the deployed commit SHA. Makes no Firestore reads.
 */
export async function GET() {
  return NextResponse.json(
    { status: "ok", commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
