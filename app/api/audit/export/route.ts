import { createAuditFilename, createAuditWorkbook, isAuditRunResult } from "@/lib/audit-excel";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxRequestBytes = 1_500_000;

export async function POST(request: Request) {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > maxRequestBytes) {
    return Response.json({ message: "Audit result is too large to export." }, { status: 413 });
  }

  let bodyText: string;
  try {
    bodyText = await request.text();
  } catch {
    return Response.json({ message: "Invalid export request." }, { status: 400 });
  }

  if (Buffer.byteLength(bodyText, "utf8") > maxRequestBytes) {
    return Response.json({ message: "Audit result is too large to export." }, { status: 413 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(bodyText);
  } catch {
    return Response.json({ message: "Invalid export request." }, { status: 400 });
  }

  const result = isRecord(payload) ? payload.result : undefined;
  if (!isAuditRunResult(result)) {
    return Response.json({ message: "Invalid audit result for export." }, { status: 400 });
  }

  const workbook = await createAuditWorkbook(result);
  const filename = createAuditFilename(result.url, result.completedAt);

  return new Response(workbook, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Cache-Control": "no-store",
    },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
