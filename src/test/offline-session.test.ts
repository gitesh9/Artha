import { describe, expect, it, vi } from "vitest";
import { sessionUser } from "@/core/offline/session";

const cached = async () => "cached";

describe("who may open private pages", () => {
  it("uses the server answer when it replies", async () => {
    await expect(sessionUser(async () => "server", cached, true)).resolves.toEqual({
      user: "server",
      verified: true,
    });
  });
  it("respects a signed-out answer even when an identity is cached", async () => {
    await expect(sessionUser(async () => null, cached, true)).resolves.toEqual({
      user: null,
      verified: true,
    });
  });
  it("opens the cached identity, unverified, when the server cannot be reached", async () => {
    await expect(
      sessionUser(
        async () => {
          throw new TypeError("Failed to fetch");
        },
        cached,
        true,
      ),
    ).resolves.toEqual({ user: "cached", verified: false });
  });
  it("stays closed when the server is unreachable and nothing valid is cached", async () => {
    await expect(
      sessionUser(
        async () => {
          throw new TypeError("Failed to fetch");
        },
        async () => null,
        true,
      ),
    ).rejects.toThrow("Failed to fetch");
  });
  it("stays closed when the server replies with an error", async () => {
    await expect(
      sessionUser(
        async () => {
          throw new Error("Unauthorized");
        },
        cached,
        true,
      ),
    ).rejects.toThrow("Unauthorized");
  });
  it("does not call the server while the device is offline", async () => {
    const server = vi.fn(async () => "server");
    await expect(sessionUser(server, cached, false)).resolves.toEqual({
      user: "cached",
      verified: false,
    });
    expect(server).not.toHaveBeenCalled();
  });
});
