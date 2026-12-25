const apiBaseUrl = "https://api.webmaster.yandex.net/v4";

type UserResponse = {
  user_id: number;
};

type Host = {
  host_id: string;
  ascii_host_url?: string;
  unicode_host_url?: string;
  main_mirror?: {
    ascii_host_url?: string;
    unicode_host_url?: string;
  };
};

type HostsResponse = {
  hosts: Host[];
};

type SampleResponse = {
  samples?: unknown[];
};

type SearchQueriesResponse = {
  queries?: unknown[];
};

type YandexDataSection<T> =
  | { available: true; data: T }
  | { available: false; error: string };

type YandexItemsSection =
  | { available: true; count: number; items: unknown[] }
  | { available: false; error: string };

type TargetHost = {
  hostId: string;
  hostUrl: string;
};

export type YandexWebmasterFailureReason =
  | "site_not_found"
  | "auth_error"
  | "network_error"
  | "api_error"
  | "configuration_error";

export type YandexWebmasterConnection = {
  connected: true;
  userId: number;
  targetHost: TargetHost | null;
  message?: string;
};

export type YandexWebmasterData = {
  connected: true;
  host: TargetHost;
  summary: YandexDataSection<Record<string, unknown>>;
  diagnostics: YandexDataSection<Record<string, unknown>>;
  indexing: YandexItemsSection;
  inSearch: YandexItemsSection;
  searchQueries: YandexItemsSection;
};

export class YandexWebmasterError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason: YandexWebmasterFailureReason,
  ) {
    super(message);
  }
}

export async function testYandexWebmasterConnection(
  hostname?: string,
): Promise<YandexWebmasterConnection> {
  if (!hostname) {
    const user = await yandexWebmasterFetch<UserResponse>("/user");
    return { connected: true, userId: user.user_id, targetHost: null };
  }
  const { userId, targetHost } = await getYandexWebmasterContext(hostname);

  if (!targetHost) {
    return {
      connected: true,
      userId,
      targetHost: null,
      message: `${hostname} не найден среди доступных сайтов Яндекс Вебмастера`,
    };
  }

  return {
    connected: true,
    userId,
    targetHost,
  };
}

export async function getYandexWebmasterData(
  hostname?: string,
): Promise<YandexWebmasterData> {
  if (!hostname || !normalizeYandexHostname(hostname)) {
    throw new YandexWebmasterError("Укажите домен сайта.", 400, "configuration_error");
  }
  const { userId, targetHost } = await getYandexWebmasterContext(hostname);

  if (!targetHost) {
    throw new YandexWebmasterError(
      `${hostname} не найден среди доступных сайтов Яндекс Вебмастера`,
      404,
      "site_not_found",
    );
  }

  const hostPath = `/user/${userId}/hosts/${encodeURIComponent(targetHost.hostId)}`;
  const [summary, diagnostics, indexing, inSearch, searchQueries] = await Promise.all([
    getDataSection(() => yandexWebmasterFetch<Record<string, unknown>>(`${hostPath}/summary`)),
    getDataSection(() => yandexWebmasterFetch<Record<string, unknown>>(`${hostPath}/diagnostics`)),
    getItemsSection(() => yandexWebmasterFetch<SampleResponse>(`${hostPath}/indexing/samples?limit=100`), "samples"),
    getItemsSection(() => yandexWebmasterFetch<SampleResponse>(`${hostPath}/search-urls/in-search/samples?limit=100`), "samples"),
    getItemsSection(
      () =>
        yandexWebmasterFetch<SearchQueriesResponse>(
          `${hostPath}/search-queries/popular?order_by=TOTAL_SHOWS&query_indicator=TOTAL_SHOWS&query_indicator=TOTAL_CLICKS&query_indicator=AVG_SHOW_POSITION&query_indicator=AVG_CLICK_POSITION&device_type_indicator=ALL&limit=100`,
        ),
      "queries",
    ),
  ]);

  return {
    connected: true,
    host: targetHost,
    summary,
    diagnostics,
    indexing,
    inSearch,
    searchQueries,
  };
}

export async function yandexWebmasterFetch<T>(path: string): Promise<T> {
  const token = process.env.YANDEX_WEBMASTER_TOKEN;

  if (!token) {
    throw new YandexWebmasterError("YANDEX_WEBMASTER_TOKEN is not configured.", 500, "configuration_error");
  }

  let response: Response;

  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      headers: {
        Accept: "application/json",
        Authorization: `OAuth ${token}`,
      },
      cache: "no-store",
    });
  } catch {
    throw new YandexWebmasterError("Unable to reach Yandex Webmaster API.", 502, "network_error");
  }

  if (!response.ok) {
    throw new YandexWebmasterError(
      `Yandex Webmaster API request failed with status ${response.status}.`,
      response.status,
      response.status === 401 || response.status === 403 ? "auth_error" : "api_error",
    );
  }

  return (await response.json()) as T;
}

async function getYandexWebmasterContext(targetHostname: string) {
  const user = await yandexWebmasterFetch<UserResponse>("/user");
  const hosts = await yandexWebmasterFetch<HostsResponse>(`/user/${user.user_id}/hosts`);
  const matchingHost = hosts.hosts.find((host) => matchesTargetHost(host, targetHostname));

  return {
    userId: user.user_id,
    targetHost: matchingHost ? toTargetHost(matchingHost) : null,
  };
}

async function getDataSection<T>(load: () => Promise<T>): Promise<YandexDataSection<T>> {
  try {
    return { available: true, data: await load() };
  } catch (error) {
    return { available: false, error: getSafeSectionError(error) };
  }
}

async function getItemsSection<T extends Record<string, unknown>>(
  load: () => Promise<T>,
  itemsKey: string,
): Promise<YandexItemsSection> {
  try {
    const data = await load();
    const items = Array.isArray(data[itemsKey]) ? data[itemsKey] : [];

    return { available: true, count: items.length, items };
  } catch (error) {
    return { available: false, error: getSafeSectionError(error) };
  }
}

function getSafeSectionError(error: unknown) {
  if (error instanceof YandexWebmasterError) {
    return `Yandex Webmaster API request failed with status ${error.status}.`;
  }

  return "Yandex Webmaster API request failed.";
}

function matchesTargetHost(host: Host, targetHostname: string) {
  const normalizedTarget = normalizeYandexHostname(targetHostname);
  return normalizedTarget !== null && getHostUrls(host).some(
    (hostUrl) => normalizeYandexHostname(hostUrl) === normalizedTarget,
  );
}

function toTargetHost(host: Host): TargetHost {
  return {
    hostId: host.host_id,
    hostUrl: host.unicode_host_url ?? host.ascii_host_url ?? host.host_id,
  };
}

function getHostUrls(host: Host) {
  return [
    host.host_id,
    host.ascii_host_url,
    host.unicode_host_url,
    host.main_mirror?.ascii_host_url,
    host.main_mirror?.unicode_host_url,
  ].filter((hostUrl): hostUrl is string => Boolean(hostUrl));
}

export function normalizeYandexHostname(hostUrl: string) {
  const raw = hostUrl.trim();
  if (/^[^/:?#]+$/.test(raw)) {
    return raw.toLowerCase().replace(/^www\./, "");
  }

  try {
    return new URL(raw).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    const match = /^(?:https?):\/{0,2}([^/:?#]+)(?::\d+)?\/?$/i.exec(raw);
    return match?.[1]?.toLowerCase().replace(/^www\./, "") ?? null;
  }
}

export function doesYandexHostMatch(host: Host, hostname: string) {
  return matchesTargetHost(host, hostname);
}
