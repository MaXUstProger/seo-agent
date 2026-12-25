import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";

const usageFilePath = join(process.cwd(), "data", "ai-usage.json");
const inputEstimateOverheadTokens = 512;

export type AiBudgetSummary = {
  limitRub: number;
  spentRub: number;
  remainingRub: number;
};

type AiUsageRecord = {
  timestamp: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costRub: number;
};

type AiUsageFile = {
  totalCostRub: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  requests: AiUsageRecord[];
};

type AiBudgetConfiguration = {
  limitRub: number;
  inputPricePer1kRub: number;
  outputPricePer1kRub: number;
};

export type BudgetReservation = {
  id: string;
  maximumCostRub: number;
};

export class AiBudgetLimitError extends Error {
  constructor(public readonly summary: AiBudgetSummary) {
    super("AI budget limit reached.");
    this.name = "AiBudgetLimitError";
  }
}

const reservations = new Map<string, number>();
let lock = Promise.resolve();

function getConfiguredNumber(name: string, fallback: number) {
  const value = process.env[name]?.trim();

  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative number.`);
  }

  return parsed;
}

function getConfiguration(): AiBudgetConfiguration {
  return {
    limitRub: getConfiguredNumber("AI_BUDGET_LIMIT_RUB", 200),
    inputPricePer1kRub: getConfiguredNumber("AI_PRICE_INPUT_PER_1K_RUB", 0.5),
    outputPricePer1kRub: getConfiguredNumber("AI_PRICE_OUTPUT_PER_1K_RUB", 1.2),
  };
}

function createInitialUsage(): AiUsageFile {
  // Usage tracking starts at this implementation; prior AI calls are intentionally not reconstructed.
  return {
    totalCostRub: 0,
    totalInputTokens: 0,
    totalOutputTokens: 0,
    requests: [],
  };
}

function isUsageFile(value: unknown): value is AiUsageFile {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }

  const usage = value as Record<string, unknown>;
  return (
    typeof usage.totalCostRub === "number" &&
    typeof usage.totalInputTokens === "number" &&
    typeof usage.totalOutputTokens === "number" &&
    Array.isArray(usage.requests)
  );
}

async function readUsage(): Promise<AiUsageFile> {
  try {
    const content = await readFile(usageFilePath, "utf8");
    const usage: unknown = JSON.parse(content);

    if (!isUsageFile(usage)) {
      throw new Error("AI usage file has an invalid format.");
    }

    return usage;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      const initialUsage = createInitialUsage();
      await writeUsage(initialUsage);
      return initialUsage;
    }

    throw error;
  }
}

async function writeUsage(usage: AiUsageFile) {
  await mkdir(dirname(usageFilePath), { recursive: true });
  await writeFile(usageFilePath, `${JSON.stringify(usage, null, 2)}\n`, "utf8");
}

function toSummary(usage: AiUsageFile, configuration: AiBudgetConfiguration): AiBudgetSummary {
  return {
    limitRub: configuration.limitRub,
    spentRub: usage.totalCostRub,
    remainingRub: Math.max(0, configuration.limitRub - usage.totalCostRub),
  };
}

function getReservedCost() {
  return Array.from(reservations.values()).reduce((total, cost) => total + cost, 0);
}

async function runExclusively<T>(operation: () => Promise<T>) {
  let release!: () => void;
  const previous = lock;
  lock = new Promise<void>((resolve) => {
    release = resolve;
  });

  await previous;
  try {
    return await operation();
  } finally {
    release();
  }
}

export function estimateMaximumInputTokens(texts: string[]) {
  return texts.reduce((total, text) => total + Buffer.byteLength(text, "utf8"), inputEstimateOverheadTokens);
}

export function calculateAiCost(inputTokens: number, outputTokens: number) {
  const configuration = getConfiguration();

  return (
    (inputTokens / 1000) * configuration.inputPricePer1kRub +
    (outputTokens / 1000) * configuration.outputPricePer1kRub
  );
}

export async function reserveAiBudget(inputTokensUpperBound: number, maxOutputTokens: number) {
  const maximumCostRub = calculateAiCost(inputTokensUpperBound, maxOutputTokens);

  return runExclusively(async () => {
    const configuration = getConfiguration();
    const usage = await readUsage();
    const summary = toSummary(usage, configuration);

    if (usage.totalCostRub + getReservedCost() + maximumCostRub > configuration.limitRub) {
      throw new AiBudgetLimitError(summary);
    }

    const reservation: BudgetReservation = {
      id: randomUUID(),
      maximumCostRub,
    };
    reservations.set(reservation.id, reservation.maximumCostRub);
    return reservation;
  });
}

export async function recordAiUsage(
  reservation: BudgetReservation,
  request: Omit<AiUsageRecord, "timestamp" | "costRub">,
) {
  return runExclusively(async () => {
    if (!reservations.delete(reservation.id)) {
      throw new Error("AI budget reservation was not found.");
    }

    const usage = await readUsage();
    const costRub = calculateAiCost(request.inputTokens, request.outputTokens);
    const nextUsage: AiUsageFile = {
      totalCostRub: usage.totalCostRub + costRub,
      totalInputTokens: usage.totalInputTokens + request.inputTokens,
      totalOutputTokens: usage.totalOutputTokens + request.outputTokens,
      requests: [
        ...usage.requests,
        {
          ...request,
          timestamp: new Date().toISOString(),
          costRub,
        },
      ],
    };

    await writeUsage(nextUsage);
    return toSummary(nextUsage, getConfiguration());
  });
}

export async function releaseAiBudgetReservation(reservation: BudgetReservation) {
  await runExclusively(async () => {
    reservations.delete(reservation.id);
  });
}

export async function getAiBudgetSummary() {
  return runExclusively(async () => toSummary(await readUsage(), getConfiguration()));
}
