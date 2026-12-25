import { runAiAuditAnalysis } from "@/lib/ai/audit-analysis";
import { AiProviderError } from "@/lib/ai/provider";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
  try {
    return Response.json({ success: true, ...(await runAiAuditAnalysis()) });
  } catch (error) {
    const status = error instanceof AiProviderError ? error.status : 500;
    const debug = process.env.AI_DEBUG === "true" && error instanceof AiProviderError ? error.debug : undefined;

    return Response.json(
      {
        success: false,
        message: error instanceof AiProviderError
          ? error.message
          : "AI analysis is currently unavailable.",
        ...(error instanceof AiProviderError && error.code ? { code: error.code } : {}),
        ...(error instanceof AiProviderError && error.details ? error.details : {}),
        ...(debug ? { debug } : {}),
      },
      { status },
    );
  }
}
