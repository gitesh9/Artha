import { describe, expect, it } from "vitest";
import { qk } from "@/shared/queries";

describe("transaction cache keys", () => {
  it("treats empty filters as no filter, so preloaded data is found offline", () => {
    expect(qk.transactions({ tag: "", from: "", to: "", kind: undefined })).toEqual(
      qk.transactions({}),
    );
  });
  it("keeps real filters apart", () => {
    expect(qk.transactions({ tag: "petrol" })).not.toEqual(qk.transactions({}));
  });
});
