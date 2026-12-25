import { runCrawlAudit, validateAuditRequest } from "@/lib/audit-crawl";

export const runtime = "nodejs";

type AuditRequest = {
  url?: unknown;
  limit?: unknown;
};

export async function POST(request: Request) {
  try {
    const { url, limit } = (await request.json()) as AuditRequest;

    const validation = validateAuditRequest(url, limit);
    if (!validation.ok) {
      return Response.json({ success: false, message: validation.message }, { status: validation.status });
    }

    const execution = await runCrawlAudit(validation.url, validation.limit);
    return Response.json(execution.response, { status: execution.ok ? 200 : execution.status });
  } catch (error) {
    return Response.json(
      {
        success: false,
        message: "Unable to prepare Screaming Frog crawl",
        error: error instanceof Error ? error.message : "Unknown error",
      },
      { status: 500 },
    );
  }
}
