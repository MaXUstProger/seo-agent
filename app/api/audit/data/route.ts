import { getUnifiedAuditData } from "@/lib/audit-data";

export const runtime = "nodejs";

export async function GET() {
  const data = await getUnifiedAuditData();

  return Response.json(data);
}
