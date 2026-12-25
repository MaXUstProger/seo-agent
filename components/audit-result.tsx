import type { AuditResponse } from "@/components/audit-form";
import type { AiAnalysisItem } from "@/lib/ai/provider";

type AuditResultProps = {
  result: AuditResponse | null;
  onExport: () => void;
  isExporting: boolean;
};

export default function AuditResult({ result, onExport, isExporting }: AuditResultProps) {
  return (
    <section aria-labelledby="audit-result-heading" aria-live="polite" className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <h2 id="audit-result-heading" className="text-xl font-semibold">Результат аудита</h2>
      {result ? (
        <div className="mt-5 rounded-xl border border-emerald-100 bg-emerald-50 p-4 text-sm text-slate-700">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-semibold text-emerald-900">Аудит завершён</p>
            <button type="button" onClick={onExport} disabled={isExporting} className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-emerald-400">
              {isExporting ? "Готовим Excel..." : "Скачать Excel"}
            </button>
          </div>
          <dl className="mt-3 grid gap-2 sm:grid-cols-[140px_1fr]">
            <dt className="text-slate-500">URL сайта</dt>
            <dd className="break-all font-medium text-slate-800">{result.url}</dd>
            <dt className="text-slate-500">Лимит</dt>
            <dd className="font-medium text-slate-800">{result.limit} страниц</dd>
          </dl>

          <div className="mt-6 border-t border-emerald-100 pt-5">
            <h3 className="font-semibold text-slate-900">Сводка</h3>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
              <SummaryItem label="Проверено страниц" value={result.crawl.analysis.summary.totalUrls} />
              <SummaryItem label="Доступны для индексации" value={result.crawl.analysis.summary.indexable} />
              <SummaryItem label="Не индексируются" value={result.crawl.analysis.summary.nonIndexable} />
              <SummaryItem
                label="Коды ответа"
                description="HTTP-ответы страниц, например 200 — страница доступна, 404 — не найдена."
                value={Object.entries(result.crawl.analysis.summary.statusCodes)
                  .map(([status, count]) => `${status}: ${count}`)
                  .join(", ") || "Нет данных"}
              />
            </dl>
          </div>

          <div className="mt-6 border-t border-emerald-100 pt-5">
            <h3 className="font-semibold text-slate-900">Найденные проблемы</h3>
            <div className="mt-3 space-y-2">
              <UrlIssue
                label="Страницы без Title"
                description="Title — это заголовок страницы, который обычно отображается в результатах поиска."
                urls={result.crawl.analysis.issues.missingTitles}
              />
              <UrlIssue
                label="Страницы без Description"
                description="Description — краткое описание страницы для поисковых систем. Оно может отображаться в сниппете поиска."
                urls={result.crawl.analysis.issues.missingDescriptions}
              />
              <UrlIssue
                label="Страницы без H1"
                description="H1 — основной заголовок страницы, который помогает понять её главную тему."
                urls={result.crawl.analysis.issues.missingH1}
              />
              <UrlIssue
                label="Страницы без Canonical"
                description="Canonical указывает поисковой системе, какой URL считать основной версией страницы."
                urls={result.crawl.analysis.issues.missingCanonicals}
              />
              <CanonicalIssue
                label="Canonical ведёт на другой сайт"
                description="Основной URL страницы указан на другом домене. Это может быть нормально, но такую настройку стоит проверить."
                issues={result.crawl.analysis.issues.crossDomainCanonicals}
              />
              <InlinksIssue
                label="Страницы без внутренних ссылок на них"
                description="На эти страницы не ведут ссылки с других просканированных страниц сайта."
                issues={result.crawl.analysis.issues.zeroUniqueInlinks}
              />
              <DuplicateIssue
                label="Одинаковые Title"
                description="У нескольких страниц одинаковый Title. Это может мешать поисковой системе различать страницы."
                groups={result.crawl.analysis.issues.duplicateTitles}
              />
              <DuplicateIssue
                label="Одинаковые Description"
                description="У нескольких страниц одинаковое описание."
                groups={result.crawl.analysis.issues.duplicateDescriptions}
              />
              <DuplicateIssue
                label="Одинаковые H1"
                description="У нескольких страниц одинаковый основной заголовок."
                groups={result.crawl.analysis.issues.duplicateH1}
              />
            </div>
          </div>

          <InternalLinking pages={result.crawl.analysis.internalLinking} />
          <YandexSummary result={result} />
          <AiReport result={result} />
        </div>
      ) : (
        <p className="mt-3 text-sm leading-6 text-slate-600">После запуска здесь появится SEO-отчёт.</p>
      )}
    </section>
  );
}

function SummaryItem({
  label,
  value,
  description,
}: {
  label: string;
  value: string | number;
  description?: string;
}) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-1 font-medium text-slate-800">{value}</dd>
      {description ? <p className="mt-1 text-xs leading-5 text-slate-500">{description}</p> : null}
    </div>
  );
}

function UrlIssue({
  label,
  description,
  urls,
}: {
  label: string;
  description: string;
  urls: string[];
}) {
  return (
    <details className="rounded-lg border border-emerald-100 bg-white px-4 py-3">
      <summary className="cursor-pointer font-medium text-slate-800">
        <span className="block">{label} — {urls.length}</span>
        <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">{description}</span>
      </summary>
      {urls.length > 0 ? (
        <ul className="mt-3 space-y-2 break-all text-xs text-slate-600">
          {urls.map((url) => (
            <li key={url}>{url}</li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Проблем не найдено.</p>
      )}
    </details>
  );
}

function DuplicateIssue({
  label,
  description,
  groups,
}: {
  label: string;
  description: string;
  groups: AuditResponse["crawl"]["analysis"]["issues"]["duplicateTitles"];
}) {
  return (
    <details className="rounded-lg border border-emerald-100 bg-white px-4 py-3">
      <summary className="cursor-pointer font-medium text-slate-800">
        <span className="block">{label} — {groups.length}</span>
        <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">{description}</span>
      </summary>
      {groups.length > 0 ? (
        <div className="mt-3 space-y-4">
          {groups.map((group) => (
            <div key={group.value} className="border-l-2 border-emerald-200 pl-3">
              <p className="break-words text-xs font-semibold text-slate-800">{group.value}</p>
              <ul className="mt-2 space-y-1 break-all text-xs text-slate-600">
                {group.urls.map((url) => (
                  <li key={url}>{url}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Проблем не найдено.</p>
      )}
    </details>
  );
}

function CanonicalIssue({
  label,
  description,
  issues,
}: {
  label: string;
  description: string;
  issues: AuditResponse["crawl"]["analysis"]["issues"]["crossDomainCanonicals"];
}) {
  return (
    <details className="rounded-lg border border-emerald-100 bg-white px-4 py-3">
      <summary className="cursor-pointer font-medium text-slate-800">
        <span className="block">{label} — {issues.length}</span>
        <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">{description}</span>
      </summary>
      {issues.length > 0 ? (
        <ul className="mt-3 space-y-3 break-all text-xs text-slate-600">
          {issues.map((issue) => (
            <li key={`${issue.url}-${issue.canonical}`}>
              <p>{issue.url}</p>
              <p className="mt-1 text-slate-500">Canonical: {issue.canonical}</p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Проблем не найдено.</p>
      )}
    </details>
  );
}

function InlinksIssue({
  label,
  description,
  issues,
}: {
  label: string;
  description: string;
  issues: AuditResponse["crawl"]["analysis"]["issues"]["zeroUniqueInlinks"];
}) {
  return (
    <details className="rounded-lg border border-emerald-100 bg-white px-4 py-3">
      <summary className="cursor-pointer font-medium text-slate-800">
        <span className="block">{label} — {issues.length}</span>
        <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">{description}</span>
      </summary>
      {issues.length > 0 ? (
        <ul className="mt-3 space-y-2 break-all text-xs text-slate-600">
          {issues.map((issue) => (
            <li key={issue.url}>
              {issue.url} <span className="text-slate-500">({issue.uniqueInlinks})</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-slate-500">Проблем не найдено.</p>
      )}
    </details>
  );
}

function InternalLinking({
  pages,
}: {
  pages: AuditResponse["crawl"]["analysis"]["internalLinking"];
}) {
  return (
    <details className="mt-6 rounded-lg border border-emerald-100 bg-white px-4 py-3">
      <summary className="cursor-pointer font-medium text-slate-800">
        <span className="block">Внутренняя перелинковка — {pages.length} url</span>
        <span className="mt-1 block text-xs font-normal leading-5 text-slate-500">
          Показывает, сколько уникальных внутренних ссылок ведёт на страницу и сколько ссылок ведёт с неё на другие страницы сайта.
        </span>
      </summary>
      <div className="mt-4 overflow-x-auto rounded-lg border border-emerald-100 bg-white">
        <table className="min-w-full text-left text-xs text-slate-700">
          <thead className="bg-emerald-50 text-slate-600">
            <tr>
              <th className="px-3 py-2 font-medium">URL</th>
              <th className="px-3 py-2 font-medium" title="Сколько внутренних ссылок ведёт на эту страницу">
                Входящие ссылки
              </th>
              <th className="px-3 py-2 font-medium" title="Сколько внутренних ссылок ведёт с этой страницы">
                Исходящие ссылки
              </th>
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => (
              <tr key={page.url} className="border-t border-emerald-50">
                <td className="break-all px-3 py-2">{page.url}</td>
                <td className="px-3 py-2">{page.uniqueInlinks ?? "Нет данных"}</td>
                <td className="px-3 py-2">{page.uniqueOutlinks ?? "Нет данных"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function YandexSummary({ result }: { result: AuditResponse }) {
  const summary = result.unifiedData.yandex?.summary;

  if (!summary) {
    return (
      <div className="mt-6 border-t border-emerald-100 pt-5">
        <h3 className="font-semibold text-slate-900">Яндекс Вебмастер</h3>
        <p className="mt-2 text-sm text-slate-600">
          {result.yandex.message ?? "Данные Яндекс Вебмастера временно недоступны."}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-6 border-t border-emerald-100 pt-5">
      <h3 className="font-semibold text-slate-900">Яндекс Вебмастер</h3>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        {summary.sqi !== null ? <SummaryItem label="ИКС" value={summary.sqi} /> : null}
        {summary.searchablePages !== null ? <SummaryItem label="Страниц в поиске Яндекса" value={summary.searchablePages} /> : null}
        {summary.excludedPages !== null ? <SummaryItem label="Исключено страниц Яндексом" value={summary.excludedPages} /> : null}
        <SummaryItem label="Активные диагностики" value={result.unifiedData.yandex?.problems.length ?? 0} />
      </dl>
    </div>
  );
}

function AiReport({ result }: { result: AuditResponse }) {
  if (result.ai.status !== "completed") {
    return (
      <div className="mt-6 border-t border-emerald-100 pt-5">
        <h3 className="font-semibold text-slate-900">AI-анализ</h3>
        <p className="mt-2 text-sm text-slate-600">{result.ai.errorMessage}</p>
        <p className="mt-1 text-xs text-slate-500">Код: {result.ai.errorCode}</p>
        {result.ai.status === "error" && result.ai.errorDetail ? <p className="mt-1 text-xs text-slate-500">Детали: {result.ai.errorDetail}</p> : null}
        {result.ai.status === "budget-limit" && result.ai.budget ? (
          <p className="mt-2 text-xs text-slate-500">Лимит: {result.ai.budget.limitRub} ₽, потрачено: {result.ai.budget.spentRub} ₽, осталось: {result.ai.budget.remainingRub} ₽.</p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="mt-6 border-t border-emerald-100 pt-5">
      <h3 className="font-semibold text-slate-900">AI-анализ</h3>
      <AiSection title="Что обнаружено" items={result.ai.analysis.findings} />
      <AiSection title="Что это означает" items={result.ai.analysis.interpretation} />
      <AiSection title="Что делать" items={result.ai.analysis.actions} />
    </div>
  );
}

function AiSection({ title, items }: { title: string; items: AiAnalysisItem[] }) {
  return (
    <section className="mt-5">
      <h4 className="text-sm font-semibold text-slate-800">{title}</h4>
      {items.length === 0 ? <p className="mt-2 text-sm text-slate-600">Нет обоснованных рекомендаций в текущем AI-анализе.</p> : (
        <div className="mt-3 space-y-3">
          {items.map((item, index) => (
            <article key={`${item.statement}-${index}`} className="rounded-lg border border-emerald-100 bg-white p-4">
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className="rounded-full bg-emerald-50 px-2 py-1 text-emerald-800">Важность: {item.priority}</span>
                <span className="rounded-full bg-slate-100 px-2 py-1 text-slate-700">Уверенность: {item.confidence}</span>
                <span className="rounded-full bg-sky-50 px-2 py-1 text-sky-800">{sourceLabel(item.source)}</span>
              </div>
              <p className="mt-3 text-sm leading-6 text-slate-800">{item.statement}</p>
              {item.evidence.length > 0 ? <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-5 text-slate-600">{item.evidence.map((evidence) => <li key={evidence}>{evidence}</li>)}</ul> : null}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function sourceLabel(source: string) {
  const labels: Record<string, string> = {
    "screaming-frog": "Screaming Frog",
    "yandex-webmaster": "Яндекс Вебмастер",
    "cross-analysis": "Сопоставление данных",
    combined: "Сопоставление источников",
  };
  return labels[source] ?? source;
}
