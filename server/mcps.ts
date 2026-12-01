import { execCommand } from "@getpaseo/plugin/server";
import type { ProviderLaunch } from "@getpaseo/plugin/server/provider";
import type { AgencyMcpItem, AvailableMcpsResult } from "../shared/mcps.ts";
import type { AgencySettings } from "../shared/settings.ts";
import { agencyExecutable } from "./launch.ts";

export const DEFAULT_MCP_CACHE_TTL_MS = 60 * 60 * 1000;
const EXEC_TIMEOUT_MS = 10_000;

export function parseCopilotAvailableMcps(helpText: string): string[] {
  const lines = helpText.split(/\r?\n/);
  const names: string[] = [];
  const seen = new Set<string>();
  let headerIndent = -1;

  for (const line of lines) {
    if (headerIndent < 0) {
      const match = /^(\s*)Available MCPs:\s*$/i.exec(line);
      if (match) headerIndent = match[1].length;
      continue;
    }

    if (!line.trim()) {
      if (names.length > 0) break;
      continue;
    }

    const indent = line.length - line.trimStart().length;
    const trimmed = line.trim();
    if (indent <= headerIndent || trimmed.startsWith("-")) break;

    if (!/\s/.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      names.push(trimmed);
    }
  }

  return names;
}

export function parseAgencyMcpCommands(helpText: string): Map<string, string> {
  const lines = helpText.split(/\r?\n/);
  const descriptions = new Map<string, string>();
  let inCommands = false;
  let currentName: string | null = null;
  let commandIndent = -1;

  for (const line of lines) {
    if (!inCommands) {
      if (/^\s*Commands:\s*$/.test(line)) inCommands = true;
      continue;
    }

    if (!line.trim()) {
      currentName = null;
      continue;
    }

    const indent = line.length - line.trimStart().length;
    if (indent === 0) break;

    const entry = /^(\s+)([a-zA-Z0-9][a-zA-Z0-9_.-]*)(?:\s{2,}(.*))?$/.exec(line);
    if (entry && (commandIndent < 0 || entry[1].length <= commandIndent)) {
      commandIndent = entry[1].length;
      const name = entry[2];
      const description = (entry[3] ?? "").trim();
      if (name === "help") {
        currentName = null;
        continue;
      }
      currentName = name;
      descriptions.set(name, description);
      continue;
    }

    if (currentName && indent > commandIndent) {
      const prev = descriptions.get(currentName) ?? "";
      const next = line.trim();
      descriptions.set(currentName, prev ? `${prev} ${next}` : next);
    }
  }

  return descriptions;
}

export function mergeAgencyMcps(copilotHelp: string, mcpHelp: string): AgencyMcpItem[] {
  const copilotNames = parseCopilotAvailableMcps(copilotHelp);
  const descriptions = parseAgencyMcpCommands(mcpHelp);

  const items: AgencyMcpItem[] = copilotNames.length > 0
    ? copilotNames.map((name) => ({ name, description: descriptions.get(name) ?? "" }))
    : Array.from(descriptions.entries(), ([name, description]) => ({ name, description }));

  return items.sort((a, b) => a.name.localeCompare(b.name));
}

export type AgencyCommandRunner = (
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv,
) => Promise<string>;

const defaultRunner: AgencyCommandRunner = async (command, args, env) => {
  const { stdout } = await execCommand(command, args, { env, timeout: EXEC_TIMEOUT_MS });
  return stdout;
};

interface CacheEntry {
  cacheKey: string;
  mcps: AgencyMcpItem[];
  fetchedAtMs: number;
}

export interface AgencyMcpCatalogOptions {
  readSettings: () => Promise<AgencySettings>;
  getLaunch?: () => ProviderLaunch | undefined;
  runCommand?: AgencyCommandRunner;
  ttlMs?: number;
  refreshIntervalMs?: number;
  now?: () => number;
}

export interface AgencyMcpCatalog {
  list(input?: { forceRefresh?: boolean }): Promise<AvailableMcpsResult>;
  start(): void;
  dispose(): void;
}

export function createAgencyMcpCatalog(options: AgencyMcpCatalogOptions): AgencyMcpCatalog {
  const runCommand = options.runCommand ?? defaultRunner;
  const ttlMs = options.ttlMs ?? DEFAULT_MCP_CACHE_TTL_MS;
  const refreshIntervalMs = options.refreshIntervalMs ?? ttlMs;
  const now = options.now ?? (() => Date.now());

  let cache: CacheEntry | null = null;
  let inflight: { cacheKey: string; promise: Promise<CacheEntry> } | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let disposed = false;

  function resolveCommand(settings: AgencySettings): {
    command: string;
    baseArgs: string[];
    env: NodeJS.ProcessEnv;
    cacheKey: string;
  } {
    const hint = options.getLaunch?.();
    const command = agencyExecutable(settings, {
      command: hint?.command || "agency",
      args: hint?.args ?? [],
      env: hint?.env ?? {},
    });
    const baseArgs = [...(hint?.args ?? [])];
    const env: NodeJS.ProcessEnv = hint?.env ?? process.env;
    return { command, baseArgs, env, cacheKey: JSON.stringify([command, baseArgs]) };
  }

  async function fetchFresh(settings: AgencySettings): Promise<CacheEntry> {
    const { command, baseArgs, env, cacheKey } = resolveCommand(settings);
    if (inflight && inflight.cacheKey === cacheKey) return inflight.promise;

    const promise = (async (): Promise<CacheEntry> => {
      const [copilotResult, mcpResult] = await Promise.allSettled([
        runCommand(command, [...baseArgs, "copilot", "--help"], env),
        runCommand(command, [...baseArgs, "mcp", "--help"], env),
      ]);

      const copilotHelp = copilotResult.status === "fulfilled" ? copilotResult.value : "";
      const mcpHelp = mcpResult.status === "fulfilled" ? mcpResult.value : "";
      const mcps = mergeAgencyMcps(copilotHelp, mcpHelp);

      if (mcps.length === 0) {
        const failure = copilotResult.status === "rejected"
          ? copilotResult.reason
          : mcpResult.status === "rejected"
            ? mcpResult.reason
            : new Error("No MCP servers found in Agency help output.");
        const detail = failure instanceof Error ? failure.message : String(failure);
        throw new Error(`Cannot load Agency MCPs from ${command}: ${detail}`);
      }

      const entry: CacheEntry = { cacheKey, mcps, fetchedAtMs: now() };
      if (!disposed) cache = entry;
      return entry;
    })();

    inflight = { cacheKey, promise };
    try {
      return await promise;
    } finally {
      if (inflight?.promise === promise) inflight = null;
    }
  }

  async function backgroundRefresh(): Promise<void> {
    if (disposed) return;
    try {
      const settings = await options.readSettings();
      if (!settings.startupConsent || disposed) return;
      await fetchFresh(settings);
    } catch {
      // Background refresh keeps any previous cached catalog intact.
    }
  }

  return {
    async list(input = {}): Promise<AvailableMcpsResult> {
      const settings = await options.readSettings();
      if (!settings.startupConsent) {
        return {
          mcps: [],
          fetchedAt: null,
          cached: false,
          error: "Allow Agency startup and save settings to view supported MCPs.",
        };
      }

      const { cacheKey } = resolveCommand(settings);
      const matchingCache = cache && cache.cacheKey === cacheKey ? cache : null;
      const isFresh = matchingCache !== null && (now() - matchingCache.fetchedAtMs) < ttlMs;

      if (!input.forceRefresh && matchingCache) {
        if (!isFresh) void backgroundRefresh();
        return {
          mcps: matchingCache.mcps,
          fetchedAt: new Date(matchingCache.fetchedAtMs).toISOString(),
          cached: true,
          error: null,
        };
      }

      try {
        const fresh = await fetchFresh(settings);
        return {
          mcps: fresh.mcps,
          fetchedAt: new Date(fresh.fetchedAtMs).toISOString(),
          cached: false,
          error: null,
        };
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : String(cause);
        if (matchingCache) {
          return {
            mcps: matchingCache.mcps,
            fetchedAt: new Date(matchingCache.fetchedAtMs).toISOString(),
            cached: true,
            error,
          };
        }
        return { mcps: [], fetchedAt: null, cached: false, error };
      }
    },

    start() {
      if (disposed || timer) return;
      void backgroundRefresh();
      timer = setInterval(() => {
        void backgroundRefresh();
      }, refreshIntervalMs);
      timer.unref?.();
    },

    dispose() {
      disposed = true;
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
  };
}
