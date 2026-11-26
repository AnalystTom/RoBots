import { z } from "zod";

export interface TailnetServe {
  port: number;
  target: string;
}

const serveStatusSchema = z.object({
  TCP: z.record(z.string(), z.object({}).passthrough()).optional(),
  Web: z
    .record(
      z.string(),
      z.object({ Handlers: z.record(z.string(), z.object({ Proxy: z.string().optional() })).optional() }),
    )
    .optional(),
});

export function tailnetServes(status: unknown, tailnetHost: string): TailnetServe[] {
  const parsed = serveStatusSchema.parse(status ?? {});
  return Object.keys(parsed.TCP ?? {}).map((portText) => ({
    port: Number(portText),
    target: parsed.Web?.[`${tailnetHost}:${portText}`]?.Handlers?.["/"]?.Proxy ?? "",
  }));
}

export function tailnetServeConflicts(
  current: readonly TailnetServe[],
  wanted: readonly TailnetServe[],
): TailnetServe[] {
  return current.filter((existing) =>
    wanted.some((serve) => serve.port === existing.port && serve.target !== existing.target),
  );
}
