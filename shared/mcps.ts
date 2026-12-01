import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const agencyMcpItemSchema = z.object({
  name: z.string().min(1),
  description: z.string(),
});

export type AgencyMcpItem = z.output<typeof agencyMcpItemSchema>;

export const availableMcpsRpc = defineRpc({
  name: "agency.mcps.list",
  input: z.object({
    forceRefresh: z.boolean().optional(),
  }).default({}),
  output: z.object({
    mcps: z.array(agencyMcpItemSchema),
    fetchedAt: z.string().nullable(),
    cached: z.boolean(),
    error: z.string().nullable(),
  }),
});

export type AvailableMcpsResult = z.output<typeof availableMcpsRpc.output>;
