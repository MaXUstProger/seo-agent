import { getAuditCrossAnalysis } from "@/lib/audit-cross-analysis";

export const runtime = "nodejs";

export async function GET() {
  return Response.json(await getAuditCrossAnalysis());
}
