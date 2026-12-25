import type { CrawledPage } from "@/lib/screaming-frog-csv";

export type DuplicateIssue = {
  value: string;
  urls: string[];
};

export type CanonicalDomainIssue = {
  url: string;
  canonical: string;
};

export type InlinksIssue = {
  url: string;
  uniqueInlinks: number;
};

export type InternalLinkingPage = {
  url: string;
  uniqueInlinks: number | null;
  uniqueOutlinks: number | null;
};

export type SeoAnalysis = {
  summary: {
    totalUrls: number;
    statusCodes: Record<string, number>;
    indexable: number;
    nonIndexable: number;
  };
  issues: {
    missingTitles: string[];
    missingDescriptions: string[];
    missingH1: string[];
    missingCanonicals: string[];
    crossDomainCanonicals: CanonicalDomainIssue[];
    zeroUniqueInlinks: InlinksIssue[];
    duplicateTitles: DuplicateIssue[];
    duplicateDescriptions: DuplicateIssue[];
    duplicateH1: DuplicateIssue[];
  };
  internalLinking: InternalLinkingPage[];
};

export function analyzePages(pages: CrawledPage[], crawlStartUrl: string): SeoAnalysis {
  const statusCodes: Record<string, number> = {};
  let indexable = 0;
  let nonIndexable = 0;

  for (const page of pages) {
    const statusCode = page.statusCode === null ? "Unknown" : String(page.statusCode);
    statusCodes[statusCode] = (statusCodes[statusCode] ?? 0) + 1;

    if (page.indexability.trim().toLowerCase() === "indexable") {
      indexable += 1;
    } else if (page.indexability.trim().toLowerCase() === "non-indexable") {
      nonIndexable += 1;
    }
  }

  return {
    summary: {
      totalUrls: pages.length,
      statusCodes,
      indexable,
      nonIndexable,
    },
    issues: {
      missingTitles: findMissing(pages, (page) => page.title),
      missingDescriptions: findMissing(pages, (page) => page.description),
      missingH1: findMissing(pages, (page) => page.h1),
      missingCanonicals: findMissingCanonicals(pages),
      crossDomainCanonicals: findCrossDomainCanonicals(pages),
      zeroUniqueInlinks: findZeroUniqueInlinks(pages, crawlStartUrl),
      duplicateTitles: findDuplicates(pages, (page) => page.title),
      duplicateDescriptions: findDuplicates(pages, (page) => page.description),
      duplicateH1: findDuplicates(pages, (page) => page.h1),
    },
    internalLinking: getInternalLinkingPages(pages),
  };
}

function findMissing(pages: CrawledPage[], getValue: (page: CrawledPage) => string) {
  return pages.filter((page) => !getValue(page).trim()).map((page) => page.url);
}

function findDuplicates(
  pages: CrawledPage[],
  getValue: (page: CrawledPage) => string,
): DuplicateIssue[] {
  const groups = new Map<string, Set<string>>();

  for (const page of pages) {
    const value = getValue(page).trim();

    if (!value) {
      continue;
    }

    const urls = groups.get(value) ?? new Set<string>();
    urls.add(page.url);
    groups.set(value, urls);
  }

  return [...groups.entries()]
    .filter(([, urls]) => urls.size >= 2)
    .map(([value, urls]) => ({ value, urls: [...urls].sort() }))
    .sort((first, second) => first.value.localeCompare(second.value));
}

function findMissingCanonicals(pages: CrawledPage[]) {
  return pages
    .filter((page) => isIndexableHtml(page) && !page.canonical.trim())
    .map((page) => page.url);
}

function findCrossDomainCanonicals(pages: CrawledPage[]): CanonicalDomainIssue[] {
  return pages.flatMap((page) => {
    const canonical = page.canonical.trim();

    if (!canonical) {
      return [];
    }

    try {
      const pageUrl = new URL(page.url);
      const canonicalUrl = new URL(canonical, page.url);

      return pageUrl.hostname.toLowerCase() === canonicalUrl.hostname.toLowerCase()
        ? []
        : [{ url: page.url, canonical }];
    } catch {
      return [];
    }
  });
}

function findZeroUniqueInlinks(pages: CrawledPage[], crawlStartUrl: string): InlinksIssue[] {
  return pages
    .filter(
      (page) =>
        isIndexableHtml(page) &&
        page.uniqueInlinks === 0 &&
        !isCrawlStartUrl(page.url, crawlStartUrl),
    )
    .map((page) => ({ url: page.url, uniqueInlinks: 0 }));
}

function getInternalLinkingPages(pages: CrawledPage[]): InternalLinkingPage[] {
  return pages
    .filter(isIndexableHtml)
    .map((page) => ({
      url: page.url,
      uniqueInlinks: page.uniqueInlinks,
      uniqueOutlinks: page.uniqueOutlinks,
    }))
    .sort((first, second) => first.url.localeCompare(second.url));
}

function isIndexableHtml(page: CrawledPage) {
  return (
    page.indexability.trim().toLowerCase() === "indexable" &&
    page.contentType.toLowerCase().includes("html")
  );
}

function isCrawlStartUrl(pageUrl: string, crawlStartUrl: string) {
  try {
    const page = new URL(pageUrl);
    const crawlStart = new URL(crawlStartUrl);
    page.hash = "";
    crawlStart.hash = "";
    return page.href === crawlStart.href;
  } catch {
    return pageUrl === crawlStartUrl;
  }
}
