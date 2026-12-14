import { queryOptions } from "@tanstack/react-query";
import { getMessages } from "./functions";

export const messagesQuery = queryOptions({
  queryKey: ["money", "sms"],
  queryFn: () => getMessages(),
});
