import {
  testYandexWebmasterConnection,
  YandexWebmasterError,
} from "@/lib/yandex-webmaster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    return Response.json(await testYandexWebmasterConnection(new URL(request.url).searchParams.get("hostname") ?? undefined));
  } catch (error) {
    const status = error instanceof YandexWebmasterError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Unable to test Yandex Webmaster connection.";

    return Response.json({ connected: false, message }, { status });
  }
}
