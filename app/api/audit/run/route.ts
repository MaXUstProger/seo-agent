import { runFullAudit } from "@/lib/audit-orchestrator";
import { validateAuditRequest } from "@/lib/audit-crawl";
import type { AuditStage } from "@/lib/audit-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type AuditRequest = { url?: unknown; limit?: unknown };

export async function POST(request: Request) {
  let payload: AuditRequest;

  try {
    payload = (await request.json()) as AuditRequest;
  } catch {
    return Response.json({ success: false, message: "Invalid audit request" }, { status: 400 });
  }

  const validation = validateAuditRequest(payload.url, payload.limit);
  if (!validation.ok) {
    return Response.json({ success: false, message: validation.message }, { status: validation.status });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: unknown) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };

      try {
        const outcome = await runFullAudit(validation.url, validation.limit, (stage: AuditStage) => {
          send({ type: "stage", stage });
        });

        if (outcome.ok) {
          send({ type: "result", result: outcome.result });
        } else {
          send({ type: "error", message: outcome.message });
        }
      } catch {
        send({ type: "error", message: "Не удалось завершить аудит сайта." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
