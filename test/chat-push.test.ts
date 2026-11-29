import { expect, it, vi } from "vitest";
import { sendMessage } from "@/lib/server/chat/messages";
import { publish } from "@/lib/server/chat/sync";
import { pushToUser } from "@/lib/server/mail/push";

const { channel, message } = vi.hoisted(() => ({
  channel: { id: "dm", kind: "dm" },
  message: { id: "message", channelId: "dm", authorId: "sender", text: "Hello", createdAt: new Date() },
}));

vi.mock("cloudflare:workers", () => ({ env: { PUBLIC_APP_URL: "https://workinbox.io" } }));
vi.mock("@/lib/server/api", () => ({ HttpError: Error }));
vi.mock("@/lib/server/chat/sync", () => ({ publish: vi.fn(async () => new Set(["recipient"])) }));
vi.mock("@/lib/server/mail/push", () => ({ pushToUser: vi.fn(async () => {}) }));
vi.mock("@/lib/server/chat/access", () => ({
  requireChannel: async () => ({ channel, membership: {} }),
  audience: async () => ["sender", "recipient"],
}));
vi.mock("@/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/db")>();
  return {
    ...original,
    db: {
      select: () => ({
        from: (table: unknown) => ({
          where: () => table === original.chatReactions
            ? { orderBy: async () => [] }
            : Promise.resolve(table === original.chatMessages ? [message] : []),
        }),
      }),
      insert: () => ({ values: vi.fn() }),
      update: () => ({ set: () => ({ where: vi.fn() }) }),
      batch: vi.fn(),
    },
  };
});

it("pushes a DM to the recipient even when their chat socket receives it", async () => {
  await sendMessage({ orgId: "org", userId: "sender", role: "member" }, { channelId: channel.id, text: "Hello" });

  expect(publish).toHaveBeenCalledWith("org", { type: "message", message: expect.objectContaining({ id: message.id }) }, ["sender", "recipient"]);
  expect(pushToUser).toHaveBeenCalledExactlyOnceWith("org", "recipient", { kind: "chat", messageId: message.id });
});
