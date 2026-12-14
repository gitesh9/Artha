import { queryOptions } from "@tanstack/react-query";
import { getAdviceAccess, getPlan } from "./functions";
import type { Appetite } from "./rules";

export const accessQuery = queryOptions({
  queryKey: ["money", "advice-access"],
  queryFn: () => getAdviceAccess(),
});
export const planQuery = (appetite: Appetite) =>
  queryOptions({
    queryKey: ["money", "advice", appetite],
    queryFn: () => getPlan({ data: { appetite } }),
  });
