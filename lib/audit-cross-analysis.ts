import {
  getUnifiedAuditData,
  type UnifiedAuditData,
} from "@/lib/audit-data";

type CurrentCrawlMatch =
  | { found: false }
  | {
      found: true;
      statusCode: number | null;
      indexability: string;
    };

type HistoricalIndexingProblem = {
  url: string;
  yandex: {
    status: string;
    httpCode: number | null;
    accessDate: string | null;
  };
  currentCrawl: CurrentCrawlMatch;
};

type InSearchComparison = {
  url: string;
  hasQueryParameters: boolean;
  currentCrawl: CurrentCrawlMatch;
};

export type AuditCrossAnalysis =
  | {
      available: false;
      reason: string;
      sourceStatus: UnifiedAuditData["sourceStatus"];
    }
  | {
      available: true;
      sourceStatus: UnifiedAuditData["sourceStatus"];
      summary: {
        historicalIndexingProblemUrls: number;
        historicalProblemsFoundInCurrentCrawl: number;
        parameterizedUrlsInSearch: number;
        yandexInSearchSampleSize: number | null;
      };
      historicalIndexingProblems: HistoricalIndexingProblem[];
      inSearchComparison: InSearchComparison[];
      parameterizedUrlsInSearch: {
        count: number;
        items: Array<{
          url: string;
          title: string | null;
          lastAccess: string | null;
        }>;
      };
    };

export function normalizeUrlForComparison(url: string): string | null {
  try {
    const parsedUrl = new URL(url);

    parsedUrl.hostname = parsedUrl.hostname.toLowerCase();
    parsedUrl.hash = "";

    if (
      (parsedUrl.protocol === "http:" && parsedUrl.port === "80") ||
      (parsedUrl.protocol === "https:" && parsedUrl.port === "443")
    ) {
      parsedUrl.port = "";
    }

    if (parsedUrl.pathname !== "/") {
      parsedUrl.pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";
    }

    return parsedUrl.toString();
  } catch {
    return null;
  }
}

function hasQueryParameters(url: string) {
  try {
    return new URL(url).search !== "";
  } catch {
    return false;
  }
}

function createCrawlUrlMap(crawl: NonNullable<UnifiedAuditData["crawl"]>) {
  const pagesByUrl = new Map<string, (typeof crawl.pages)[number]>();

  for (const page of crawl.pages) {
    const normalizedUrl = normalizeUrlForComparison(page.url);

    if (normalizedUrl && !pagesByUrl.has(normalizedUrl)) {
      pagesByUrl.set(normalizedUrl, page);
    }
  }

  return pagesByUrl;
}

function findCurrentCrawlPage(
  url: string,
  pagesByUrl: Map<string, NonNullable<UnifiedAuditData["crawl"]>["pages"][number]>,
): CurrentCrawlMatch {
  const normalizedUrl = normalizeUrlForComparison(url);
  const page = normalizedUrl ? pagesByUrl.get(normalizedUrl) : undefined;

  if (!page) {
    return { found: false };
  }

  return {
    found: true,
    statusCode: page.statusCode,
    indexability: page.indexability,
  };
}

function getUnavailableReason(data: UnifiedAuditData) {
  const unavailableSources = Object.entries(data.sourceStatus)
    .filter(([, status]) => !status.available)
    .map(([source]) => source);

  return `${unavailableSources.join(" and ")} source unavailable`;
}

export function createAuditCrossAnalysis(data: UnifiedAuditData): AuditCrossAnalysis {
  if (!data.crawl || !data.yandex) {
    return {
      available: false,
      reason: getUnavailableReason(data),
      sourceStatus: data.sourceStatus,
    };
  }

  const pagesByUrl = createCrawlUrlMap(data.crawl);
  const historicalIndexingProblems = (data.yandex.indexing?.problemUrls ?? []).map((problem) => ({
    url: problem.url,
    yandex: {
      status: problem.status,
      httpCode: problem.httpCode,
      accessDate: problem.accessDate,
    },
    currentCrawl: findCurrentCrawlPage(problem.url, pagesByUrl),
  }));
  const inSearchItems = data.yandex.inSearch?.items ?? [];
  const inSearchComparison = inSearchItems.map((item) => ({
    url: item.url,
    hasQueryParameters: hasQueryParameters(item.url),
    currentCrawl: findCurrentCrawlPage(item.url, pagesByUrl),
  }));
  const parameterizedUrlsInSearch = inSearchItems.filter((item) => hasQueryParameters(item.url));

  return {
    available: true,
    sourceStatus: data.sourceStatus,
    summary: {
      historicalIndexingProblemUrls: historicalIndexingProblems.length,
      historicalProblemsFoundInCurrentCrawl: historicalIndexingProblems.filter(
        (problem) => problem.currentCrawl.found,
      ).length,
      parameterizedUrlsInSearch: parameterizedUrlsInSearch.length,
      yandexInSearchSampleSize: data.yandex.inSearch?.sampleSize ?? null,
    },
    historicalIndexingProblems,
    inSearchComparison,
    parameterizedUrlsInSearch: {
      count: parameterizedUrlsInSearch.length,
      items: parameterizedUrlsInSearch,
    },
  };
}

export async function getAuditCrossAnalysis(): Promise<AuditCrossAnalysis> {
  return createAuditCrossAnalysis(await getUnifiedAuditData());
}
