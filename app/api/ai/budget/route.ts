import { getAiBudgetSummary } from "@/lib/ai/budget";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await getAiBudgetSummary());
}
