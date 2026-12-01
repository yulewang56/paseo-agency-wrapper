import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { ProviderLaunch } from "@getpaseo/plugin/server/provider";
import { createAgencyMcpCatalog } from "./server/mcps.ts";
import { createAgencyProvider } from "./server/provider.ts";
import { availableMcpsRpc } from "./shared/mcps.ts";
import { agencySettings } from "./shared/settings.ts";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(agencySettings);
  const readSettings = async () => {
    const state = await settings.read();
    if (state.status !== "ready") throw new Error(`Invalid Agency settings: ${state.error}`);
    return state.values;
  };

  let launchHint: ProviderLaunch | undefined;
  const mcpCatalog = createAgencyMcpCatalog({
    readSettings,
    getLaunch: () => launchHint,
  });

  server.registerProvider(createAgencyProvider(readSettings, (launch) => {
    launchHint = launch;
  }));
  server.handle(availableMcpsRpc, (input) => mcpCatalog.list(input));
  mcpCatalog.start();

  return () => {
    mcpCatalog.dispose();
  };
}
