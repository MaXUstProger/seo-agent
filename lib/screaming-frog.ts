import { access, mkdir, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { basename, join, relative } from "node:path";
import { spawn } from "node:child_process";

type ProcessResult = {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  spawnError?: string;
  stderr: string;
  stdout: string;
};

export type CrawlResult = ProcessResult & {
  files: string[];
  internalAllCsv?: string;
  outputFolder: string;
};

const crawlsDirectory = join(process.cwd(), "data", "crawls");
const configPath = join(process.cwd(), "config", "screaming-frog-50.seospiderconfig");

export async function runScreamingFrogCrawl(url: string): Promise<CrawlResult> {
  const cliPath = process.env.SCREAMING_FROG_CLI;

  if (!cliPath) {
    throw new Error("SCREAMING_FROG_CLI is not configured.");
  }

  await ensureConfigExists();

  const outputFolder = join(crawlsDirectory, createCrawlTimestamp());
  await mkdir(outputFolder, { recursive: true });

  const processResult = await runProcess(cliPath, [
    "--headless",
    "--config",
    configPath,
    "--crawl",
    url,
    "--output-folder",
    outputFolder,
    "--export-format",
    "csv",
    "--overwrite",
    "--export-tabs",
    "Internal:All",
  ]);
  const files = await listOutputFiles(outputFolder);

  return {
    ...processResult,
    files,
    internalAllCsv: files.find(isInternalAllCsv),
    outputFolder,
  };
}

async function ensureConfigExists() {
  try {
    await access(configPath, constants.R_OK);
  } catch {
    throw new Error(`Screaming Frog config file was not found: ${configPath}`);
  }
}

function createCrawlTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function runProcess(command: string, args: string[]): Promise<ProcessResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      shell: false,
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (result: ProcessResult) => {
      if (!settled) {
        settled = true;
        resolve(result);
      }
    };

    child.stdout.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      finish({ exitCode: null, signal: null, spawnError: error.message, stderr, stdout });
    });
    child.on("close", (exitCode, signal) => {
      finish({ exitCode, signal, stderr, stdout });
    });
  });
}

async function listOutputFiles(directory: string, rootDirectory = directory): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = join(directory, entry.name);

      if (entry.isDirectory()) {
        return listOutputFiles(entryPath, rootDirectory);
      }

      return [relative(rootDirectory, entryPath)];
    }),
  );

  return files.flat().sort();
}

function isInternalAllCsv(filePath: string) {
  const name = basename(filePath).toLowerCase();
  return name === "internal_all.csv" || (name.endsWith(".csv") && name.includes("internal") && name.includes("all"));
}
