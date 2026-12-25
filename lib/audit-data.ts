import { access, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";

import { parseInternalAllCsv } from "@/lib/screaming-frog-csv";
import { analyzePages, type SeoAnalysis } from "@/lib/seo-analysis";
import {
  getNormalizedYandexWebmasterData,
  type NormalizedYandexWebmasterData,
} from "@/lib/yandex-webmaster-normalizer";

export type SourceStatus =
  | { available: true }
  | { available: false; message: string };

export type CrawlAuditData = {
  siteUrl: string;
  checkedPages: number;
  pages: Array<{
    url: string;
    statusCode: number | null;
    indexability: string;
    indexabilityStatus: string;
    title: string;
    description: string;
    h1: string;
    canonical: string;
  }>;
  summary: SeoAnalysis["summary"];
  issues: {
    missingTitle: SeoAnalysis["issues"]["missingTitles"];
    missingDescription: SeoAnalysis["issues"]["missingDescriptions"];
    missingH1: SeoAnalysis["issues"]["missingH1"];
    duplicateTitles: SeoAnalysis["issues"]["duplicateTitles"];
    duplicateDescriptions: SeoAnalysis["issues"]["duplicateDescriptions"];
    duplicateH1: SeoAnalysis["issues"]["duplicateH1"];
    missingCanonical: SeoAnalysis["issues"]["missingCanonicals"];
    externalCanonical: SeoAnalysis["issues"]["crossDomainCanonicals"];
    zeroInternalInlinks: SeoAnalysis["issues"]["zeroUniqueInlinks"];
  };
  internalLinking: SeoAnalysis["internalLinking"];
};

export type UnifiedAuditData = {
  site: { url: string | null };
  sourceStatus: {
    screamingFrog: SourceStatus;
    yandex: SourceStatus;
  };
  crawl: Omit<CrawlAuditData, "siteUrl"> | null;
  yandex: NormalizedYandexWebmasterData | null;
};

async function findLatestInternalAllCsv() {
  const crawlsDirectory = join(process.cwd(), "data", "crawls");
  const entries = await readdir(crawlsDirectory, { withFileTypes: true });
  const crawlDirectories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((left, right) => right.localeCompare(left));

  for (const directory of crawlDirectories) {
    const csvPath = join(crawlsDirectory, directory, "internal_all.csv");

    try {
      await access(csvPath, constants.R_OK);
      return csvPath;
    } catch {
      // Try an older crawl if a directory has no completed Internal:All export.
    }
  }

  throw new Error("Не найдена завершённая выгрузка Screaming Frog internal_all.csv.");
}

function inferCrawlStartUrl(urls: string[]) {
  const rootUrl = urls.find((url) => {
    try {
      return new URL(url).pathname === "/";
    } catch {
      return false;
    }
  });
  const sourceUrl = rootUrl ?? urls[0];

  if (!sourceUrl) {
    throw new Error("В выгрузке Screaming Frog нет адресов страниц.");
  }

  const parsedUrl = new URL(sourceUrl);
  return `${parsedUrl.protocol}//${parsedUrl.host}/`;
}

export function createCrawlAuditData(
  siteUrl: string,
  pages: Awaited<ReturnType<typeof parseInternalAllCsv>>,
  analysis: SeoAnalysis,
): CrawlAuditData {
  return {
    siteUrl,
    checkedPages: analysis.summary.totalUrls,
    pages: pages.map((page) => ({
      url: page.url,
      statusCode: page.statusCode,
      indexability: page.indexability,
      indexabilityStatus: page.indexabilityStatus,
      title: page.title,
      description: page.description,
      h1: page.h1,
      canonical: page.canonical,
    })),
    summary: analysis.summary,
    issues: {
      missingTitle: analysis.issues.missingTitles,
      missingDescription: analysis.issues.missingDescriptions,
      missingH1: analysis.issues.missingH1,
      duplicateTitles: analysis.issues.duplicateTitles,
      duplicateDescriptions: analysis.issues.duplicateDescriptions,
      duplicateH1: analysis.issues.duplicateH1,
      missingCanonical: analysis.issues.missingCanonicals,
      externalCanonical: analysis.issues.crossDomainCanonicals,
      zeroInternalInlinks: analysis.issues.zeroUniqueInlinks,
    },
    internalLinking: analysis.internalLinking,
  };
}

async function getCrawlData(): Promise<CrawlAuditData> {
  const csvPath = await findLatestInternalAllCsv();
  const pages = await parseInternalAllCsv(csvPath);
  const siteUrl = inferCrawlStartUrl(pages.map((page) => page.url));
  const analysis = analyzePages(pages, siteUrl);

  return createCrawlAuditData(siteUrl, pages, analysis);
}

function toUnavailableStatus(source: "Screaming Frog" | "Яндекс Вебмастер"): SourceStatus {
  return {
    available: false,
    message: `${source}: данные временно недоступны.`,
  };
}

export function createUnifiedAuditData(
  crawl: CrawlAuditData | null,
  yandex: NormalizedYandexWebmasterData | null,
  yandexStatus?: SourceStatus,
): UnifiedAuditData {
  return {
    site: {
      url: crawl?.siteUrl ?? yandex?.host.hostUrl ?? null,
    },
    sourceStatus: {
      screamingFrog: crawl
        ? { available: true }
        : toUnavailableStatus("Screaming Frog"),
      yandex: yandex
        ? { available: true }
        : yandexStatus ?? toUnavailableStatus("Яндекс Вебмастер"),
    },
    crawl: crawl
      ? {
          checkedPages: crawl.checkedPages,
          pages: crawl.pages,
          summary: crawl.summary,
          issues: crawl.issues,
          internalLinking: crawl.internalLinking,
        }
      : null,
    yandex,
  };
}

export async function getUnifiedAuditData(): Promise<UnifiedAuditData> {
  const crawlResult = await Promise.allSettled([getCrawlData()]).then(([result]) => result);
  const hostname = crawlResult.status === "fulfilled" ? new URL(crawlResult.value.siteUrl).hostname : undefined;
  const [yandexResult] = await Promise.allSettled([getNormalizedYandexWebmasterData(hostname)]);

  const crawl = crawlResult.status === "fulfilled" ? crawlResult.value : null;
  const yandex = yandexResult.status === "fulfilled" ? yandexResult.value : null;

  return createUnifiedAuditData(
    crawl,
    yandex,
    yandexResult.status === "fulfilled" ? undefined : toUnavailableStatus("Яндекс Вебмастер"),
  );
}
