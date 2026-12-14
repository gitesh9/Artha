import { createMiddleware, createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUser } from "@/core/auth/middleware";
import { adviceAllowed } from "./access";
import { APPETITES, type Appetite } from "./rules";

const requireAdviceAccess = createMiddleware({ type: "function" })
  .middleware([requireUser])
  .server(async ({ next, context }) => {
    if (!adviceAllowed(process.env["ADVICE_ACCESS"], context.user))
      throw new Error("Suggestions are not enabled for this account.");
    return next();
  });

const input = z.object({
  appetite: z.enum(Object.keys(APPETITES) as [Appetite, ...Appetite[]]),
});

export const getAdviceAccess = createServerFn({ method: "GET" })
  .middleware([requireUser])
  .handler(async ({ context }) => ({
    allowed: adviceAllowed(process.env["ADVICE_ACCESS"], context.user),
    id: context.userId,
  }));

export const getPlan = createServerFn({ method: "GET" })
  .middleware([requireAdviceAccess])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const { buildPlan } = await import("./plan.server");
    return buildPlan(context.userId, data.appetite);
  });

export const explainPlan = createServerFn({ method: "POST" })
  .middleware([requireAdviceAccess])
  .inputValidator(input)
  .handler(async ({ data, context }) => {
    const key = process.env["OPENROUTER_API_KEY"],
      model = process.env["OPENROUTER_MODEL"];
    if (!key || !model) throw new Error("AI explanations are not configured.");
    const { buildPlan } = await import("./plan.server");
    const { completeText } = await import("@/core/integrations/openrouter.server");
    const { addsFigures, explainRules } = await import("./explain");
    const { formatMoney } = await import("@/shared/money");
    // Rebuilt here so only server-made figures are sent; goal names stay private.
    const plan = await buildPlan(context.userId, data.appetite);
    let goal = 0;
    const facts = JSON.stringify({
      spare: formatMoney(plan.surplus, plan.baseCurrency),
      warnings: plan.warnings,
      nothingToDo: plan.blocked,
      steps: plan.steps.map((s) => ({
        title: s.key === "goal" ? `Goal ${++goal}` : s.title,
        amount: formatMoney(s.amount, plan.baseCurrency),
        where: s.where,
        why: s.why,
      })),
    });
    const text = await completeText(explainRules, facts, key, model);
    if (addsFigures(text, facts))
      throw new Error("The AI added figures that are not in your plan, so its text is not shown.");
    return { text };
  });
