import {
  getNormalizedYandexWebmasterData,
} from "@/lib/yandex-webmaster-normalizer";
import { YandexWebmasterError } from "@/lib/yandex-webmaster";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    return Response.json(await getNormalizedYandexWebmasterData(new URL(request.url).searchParams.get("hostname") ?? undefined));
  } catch (error) {
    const status = error instanceof YandexWebmasterError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Unable to normalize Yandex Webmaster data.";

    return Response.json({ connected: false, message }, { status });
  }
}
