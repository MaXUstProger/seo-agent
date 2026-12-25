import {
  getYandexWebmasterData,
  YandexWebmasterError,
} from "@/lib/yandex-webmaster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    return Response.json(await getYandexWebmasterData(new URL(request.url).searchParams.get("hostname") ?? undefined));
  } catch (error) {
    const status = error instanceof YandexWebmasterError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Unable to retrieve Yandex Webmaster data.";

    return Response.json({ connected: false, message }, { status });
  }
}
