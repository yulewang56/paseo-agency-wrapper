import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSettings } from "../shared/settings.ts";
import {
  createAgencyMcpCatalog,
  mergeAgencyMcps,
  parseAgencyMcpCommands,
  parseCopilotAvailableMcps,
} from "./mcps.ts";

const sampleCopilotHelp = `
Options:
      --mcp <MCPS>
          Add built-in MCP servers.

          Available MCPs:
            teams
            ado
            workiq
            ado

      --no-default-mcps
          Skip loading default MCP servers
`;

const sampleMcpHelp = `
Mcp tools

Commands:
  ado       Azure DevOps MCP server via HTTP proxy
  gateway   MCP Gateway (not in copilot --mcp list)
  teams     Microsoft Teams MCP server
            via HTTP proxy
  help      Print this message

Options:
  -h, --help
`;

test("parses and merges Agency copilot --mcp list with mcp command descriptions", () => {
  assert.deepEqual(parseCopilotAvailableMcps(sampleCopilotHelp), ["teams", "ado", "workiq"]);
  const commands = parseAgencyMcpCommands(sampleMcpHelp);
  assert.equal(commands.get("teams"), "Microsoft Teams MCP server via HTTP proxy");
  assert.equal(commands.has("help"), false);

  assert.deepEqual(mergeAgencyMcps(sampleCopilotHelp, sampleMcpHelp), [
    { name: "ado", description: "Azure DevOps MCP server via HTTP proxy" },
    { name: "teams", description: "Microsoft Teams MCP server via HTTP proxy" },
    { name: "workiq", description: "" },
  ]);
});

test("falls back to agency mcp commands when copilot help omits Available MCPs", () => {
  assert.deepEqual(mergeAgencyMcps("Usage: agency copilot", sampleMcpHelp), [
    { name: "ado", description: "Azure DevOps MCP server via HTTP proxy" },
    { name: "gateway", description: "MCP Gateway (not in copilot --mcp list)" },
    { name: "teams", description: "Microsoft Teams MCP server via HTTP proxy" },
  ]);
});

test("refuses to run Agency before startup consent", async () => {
  let calls = 0;
  const catalog = createAgencyMcpCatalog({
    readSettings: async () => defaultSettings(),
    runCommand: async () => {
      calls += 1;
      return sampleCopilotHelp;
    },
  });

  const result = await catalog.list();
  assert.equal(calls, 0);
  assert.deepEqual(result.mcps, []);
  assert.match(result.error ?? "", /Allow Agency startup/);
});

test("caches results, serves stale while revalidating, and supports forceRefresh", async () => {
  let clock = 1_000_000;
  let copilotCalls = 0;
  let version = 1;
  const settings = { ...defaultSettings(), startupConsent: true };

  const catalog = createAgencyMcpCatalog({
    readSettings: async () => settings,
    ttlMs: 1_000,
    now: () => clock,
    runCommand: async (_cmd, args) => {
      if (args.includes("copilot")) {
        copilotCalls += 1;
        return version === 1
          ? sampleCopilotHelp
          : "          Available MCPs:\n            ado\n            kusto\n";
      }
      return sampleMcpHelp;
    },
  });

  const first = await catalog.list();
  assert.equal(first.cached, false);
  assert.equal(copilotCalls, 1);
  assert.deepEqual(first.mcps.map((item) => item.name), ["ado", "teams", "workiq"]);

  const second = await catalog.list();
  assert.equal(second.cached, true);
  assert.equal(copilotCalls, 1);

  version = 2;
  clock += 2_000;
  const stale = await catalog.list();
  assert.equal(stale.cached, true);
  assert.deepEqual(stale.mcps.map((item) => item.name), ["ado", "teams", "workiq"]);

  // Wait for background revalidation to finish
  await new Promise((resolve) => setTimeout(resolve, 10));
  const revalidated = await catalog.list();
  assert.equal(revalidated.cached, true);
  assert.deepEqual(revalidated.mcps.map((item) => item.name), ["ado", "kusto"]);
  assert.equal(copilotCalls, 2);

  const forced = await catalog.list({ forceRefresh: true });
  assert.equal(forced.cached, false);
  assert.equal(copilotCalls, 3);
  catalog.dispose();
});

test("keeps cached MCPs alongside error when forceRefresh fails", async () => {
  let shouldFail = false;
  const settings = { ...defaultSettings(), startupConsent: true };
  const catalog = createAgencyMcpCatalog({
    readSettings: async () => settings,
    runCommand: async (_cmd, args) => {
      if (shouldFail) throw new Error("boom");
      return args.includes("copilot") ? sampleCopilotHelp : sampleMcpHelp;
    },
  });

  const initial = await catalog.list();
  assert.equal(initial.mcps.length, 3);

  shouldFail = true;
  const failed = await catalog.list({ forceRefresh: true });
  assert.equal(failed.cached, true);
  assert.equal(failed.mcps.length, 3);
  assert.match(failed.error ?? "", /boom/);
  catalog.dispose();
});
