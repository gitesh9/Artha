import { createServerFn } from "@tanstack/react-start";
import { requireUser } from "@/core/auth/middleware";

export const getCashflow = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => {
    const { loadCashflow } = await import("./cashflow.server");
    const { convert: _convert, records: _records, ...advice } = await loadCashflow(context.userId);
    return advice;
  });
