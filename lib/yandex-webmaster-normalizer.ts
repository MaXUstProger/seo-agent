import {
  getYandexWebmasterData,
  type YandexWebmasterData,
} from "@/lib/yandex-webmaster";

type JsonRecord = Record<string, unknown>;

type NormalizedProblem = {
  code: string;
  severity: string | null;
  lastUpdated: string | null;
};

type NormalizedIndexing = {
  sampleSize: number;
  statusCounts: Record<"HTTP_2XX" | "HTTP_3XX" | "HTTP_4XX" | "HTTP_5XX" | "OTHER", number>;
  httpCodeCounts: Record<string, number>;
  problemUrls: Array<{
    url: string;
    status: string;
    httpCode: number | null;
    accessDate: string | null;
  }>;
};

type NormalizedInSearch = {
  sampleSize: number;
  items: Array<{
    url: string;
    title: string | null;
    lastAccess: string | null;
  }>;
};

type NormalizedSearchPerformance = {
  sampleSize: number;
  queries: Array<{
    queryId: string | null;
    query: string | null;
    shows: number | null;
    clicks: number | null;
    avgShowPosition: number | null;
    avgClickPosition: number | null;
  }>;
};

export type NormalizedYandexWebmasterData = {
  connected: true;
  host: {
    hostId: string;
    hostUrl: string;
  };
  summary: {
    sqi: number | null;
    searchablePages: number | null;
    excludedPages: number | null;
  } | null;
  problems: NormalizedProblem[];
  indexing: NormalizedIndexing | null;
  inSearch: NormalizedInSearch | null;
  searchPerformance: NormalizedSearchPerformance | null;
};

export async function getNormalizedYandexWebmasterData(
  hostname?: string,
): Promise<NormalizedYandexWebmasterData> {
  return normalizeYandexWebmasterData(await getYandexWebmasterData(hostname));
}

export function normalizeYandexWebmasterData(
  data: YandexWebmasterData,
): NormalizedYandexWebmasterData {
  return {
    connected: true,
    host: data.host,
    summary: normalizeSummary(data.summary),
    problems: normalizeProblems(data.diagnostics),
    indexing: normalizeIndexing(data.indexing),
    inSearch: normalizeInSearch(data.inSearch),
    searchPerformance: normalizeSearchPerformance(data.searchQueries),
  };
}

function normalizeSummary(section: YandexWebmasterData["summary"]) {
  if (!section.available || !isRecord(section.data)) {
    return null;
  }

  return {
    sqi: toNullableNumber(section.data.sqi),
    searchablePages: toNullableNumber(section.data.searchable_pages_count),
    excludedPages: toNullableNumber(section.data.excluded_pages_count),
  };
}

function normalizeProblems(section: YandexWebmasterData["diagnostics"]): NormalizedProblem[] {
  if (!section.available || !isRecord(section.data) || !isRecord(section.data.problems)) {
    return [];
  }

  return Object.entries(section.data.problems).flatMap(([code, problem]) => {
    if (!isRecord(problem) || problem.state !== "PRESENT") {
      return [];
    }

    return [{
      code,
      severity: toNullableString(problem.severity),
      lastUpdated: toNullableString(problem.last_state_update),
    }];
  });
}

function normalizeIndexing(section: YandexWebmasterData["indexing"]): NormalizedIndexing | null {
  const items = getAvailableItems(section);

  if (!items) {
    return null;
  }

  const statusCounts = {
    HTTP_2XX: 0,
    HTTP_3XX: 0,
    HTTP_4XX: 0,
    HTTP_5XX: 0,
    OTHER: 0,
  };
  const httpCodeCounts: Record<string, number> = {};
  const problemUrls: NormalizedIndexing["problemUrls"] = [];

  for (const item of items) {
    if (!isRecord(item)) {
      statusCounts.OTHER += 1;
      continue;
    }

    const status = toNullableString(item.status) ?? "OTHER";
    if (status in statusCounts) {
      statusCounts[status as keyof typeof statusCounts] += 1;
    } else {
      statusCounts.OTHER += 1;
    }

    const httpCode = toNullableNumber(item.http_code);
    if (httpCode !== null) {
      const code = String(httpCode);
      httpCodeCounts[code] = (httpCodeCounts[code] ?? 0) + 1;
    }

    const url = toNullableString(item.url);
    if (url && (status === "HTTP_3XX" || status === "HTTP_4XX" || status === "HTTP_5XX")) {
      problemUrls.push({
        url,
        status,
        httpCode,
        accessDate: toNullableString(item.access_date),
      });
    }
  }

  return {
    sampleSize: items.length,
    statusCounts,
    httpCodeCounts,
    problemUrls,
  };
}

function normalizeInSearch(section: YandexWebmasterData["inSearch"]): NormalizedInSearch | null {
  const items = getAvailableItems(section);

  if (!items) {
    return null;
  }

  return {
    sampleSize: items.length,
    items: items.flatMap((item) => {
      if (!isRecord(item)) {
        return [];
      }

      const url = toNullableString(item.url);
      if (!url) {
        return [];
      }

      return [{
        url,
        title: toNullableString(item.title),
        lastAccess: toNullableString(item.last_access),
      }];
    }),
  };
}

function normalizeSearchPerformance(
  section: YandexWebmasterData["searchQueries"],
): NormalizedSearchPerformance | null {
  const items = getAvailableItems(section);

  if (!items) {
    return null;
  }

  return {
    sampleSize: items.length,
    queries: items.map((item) => {
      const query = isRecord(item) ? item : {};
      const indicators = isRecord(query.indicators) ? query.indicators : {};

      return {
        queryId: toNullableString(query.query_id),
        query: toNullableString(query.query_text),
        shows: toNullableNumber(indicators.TOTAL_SHOWS),
        clicks: toNullableNumber(indicators.TOTAL_CLICKS),
        avgShowPosition: toNullableNumber(indicators.AVG_SHOW_POSITION),
        avgClickPosition: toNullableNumber(indicators.AVG_CLICK_POSITION),
      };
    }),
  };
}

function getAvailableItems(section: YandexWebmasterData["indexing"]): unknown[] | null {
  return section.available ? section.items : null;
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNullableString(value: unknown) {
  return typeof value === "string" ? value : null;
}

function toNullableNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  return null;
}
