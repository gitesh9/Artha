import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, Suspense } from "react";
import {
  approveGroup,
  createGroup,
  getGroup,
  inviteGroup,
  listGroups,
  removeGroupEntry,
  requestGroup,
  saveGroupEntry,
} from "@/features/groups/functions";
import { payloadSchema } from "@/features/planning/schema";
import { splitBalances } from "@/features/planning/service";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { PageError } from "@/shared/components/NavigationStatus";
import { DeleteAction } from "@/shared/components/DeleteAction";
import { requireSavedData } from "@/shared/query-loading";
import { CURRENCIES, formatMoney, toMinor } from "@/shared/money";
import { toISODate } from "@/shared/dates";
import { useOffline } from "@/core/offline/OfflineProvider";
import { toast } from "sonner";
const list = queryOptions({ queryKey: ["money", "groups"], queryFn: () => listGroups() });
const detail = (groupId: string) =>
  queryOptions({
    queryKey: ["money", "group", groupId],
    queryFn: () => getGroup({ data: { groupId } }),
  });
export const Route = createFileRoute("/_authenticated/groups")({
  head: () => ({
    meta: [
      { title: "Shared expenses — Artha" },
      {
        name: "description",
        content:
          "Invite approved members and keep shared expense balances separate from your personal money.",
      },
      { property: "og:title", content: "Shared expenses — Artha" },
      {
        property: "og:description",
        content: "Private membership, explicit invitations and shared settlements.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    requireSavedData(context.queryClient, list.queryKey);
    await context.queryClient.ensureQueryData(list);
  },
  errorComponent: PageError,
  component: Groups,
});
function Groups() {
  const { data } = useSuspenseQuery(list),
    { online } = useOffline(),
    qc = useQueryClient(),
    create = useServerFn(createGroup),
    join = useServerFn(requestGroup);
  const [selected, setSelected] = useState(""),
    [busy, setBusy] = useState(false),
    [token, setToken] = useState("");
  return (
    <>
      <PageHeader
        title="Shared expenses"
        subtitle="Membership never exposes your personal accounts or transactions"
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <Panel>
          <h2 className="text-xl font-semibold">Create a group</h2>
          <form
            className="mt-4 grid gap-3"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              setBusy(true);
              try {
                const result = await create({
                  data: {
                    name: String(f.get("name")),
                    currency: String(f.get("currency")) as (typeof CURRENCIES)[number],
                  },
                });
                await qc.invalidateQueries({ queryKey: list.queryKey });
                setSelected(result.id);
              } catch {
                toast.error("Group could not save. Your form is retained.");
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="grid gap-2 text-sm">
              Group name
              <Input name="name" required maxLength={80} />
            </label>
            <label className="grid gap-2 text-sm">
              Currency
              <select name="currency" className="min-h-11 rounded-md border bg-background px-3">
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <Button disabled={!online || busy}>Create private group</Button>
          </form>
        </Panel>
        <Panel>
          <h2 className="text-xl font-semibold">Request membership</h2>
          <p className="mt-3 text-sm text-muted-foreground">
            Paste the invitation code shared by the owner. They must approve your signed-in account
            before you can see entries.
          </p>
          <label className="mt-4 grid gap-2 text-sm">
            Invitation code
            <Input
              value={token}
              onChange={(e) => setToken(e.target.value)}
              maxLength={64}
              autoComplete="off"
            />
          </label>
          <Button
            className="mt-3"
            disabled={!online || busy || token.length !== 64}
            onClick={async () => {
              setBusy(true);
              try {
                await join({ data: { token } });
                setToken("");
                toast.success("Request sent; ask the owner to approve your account.");
              } catch {
                toast.error("Invitation unavailable or expired; request a new code.");
              } finally {
                setBusy(false);
              }
            }}
          >
            Request access
          </Button>
          <Button
            className="ml-2"
            variant="outline"
            disabled={!online}
            onClick={() => {
              void qc.invalidateQueries({ queryKey: list.queryKey });
              void qc.invalidateQueries({ queryKey: ["money", "group"] });
            }}
          >
            Refresh groups
          </Button>
        </Panel>
      </div>
      <div className="my-5 flex flex-wrap gap-2">
        {data.map((g) => (
          <Button
            key={g.id}
            variant={selected === g.id ? "default" : "outline"}
            onClick={() => setSelected(g.id)}
          >
            {g.name}
          </Button>
        ))}
      </div>
      {selected && (
        <Suspense fallback={<p role="status">Loading group…</p>}>
          <Group key={selected} groupId={selected} />
        </Suspense>
      )}
      {!online && (
        <p className="mt-4 text-sm">
          Reconnect to change membership or shared entries. Offline snapshots may reflect older
          membership; removal cannot erase information a member already saw.
        </p>
      )}
    </>
  );
}
function Group({ groupId }: { groupId: string }) {
  const { data } = useSuspenseQuery(detail(groupId)),
    { user } = Route.useRouteContext(),
    { online } = useOffline(),
    qc = useQueryClient();
  const invite = useServerFn(inviteGroup),
    approve = useServerFn(approveGroup),
    save = useServerFn(saveGroupEntry),
    remove = useServerFn(removeGroupEntry);
  const [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [kind, setKind] = useState<"split" | "settlement">("split"),
    [entryId, setEntryId] = useState<string | null>(null);
  const members = data.members.filter((m) => m.approved),
    name = (id: string) => data.members.find((m) => m.userId === id)?.name ?? "Former member",
    owner = data.group.ownerId === user.id;
  const balances = splitBalances(
    data.entries.map((e) => ({
      id: e.id,
      kind: e.kind === "split" ? "split" : "settlement",
      payload: e.payload,
      updatedAt: e.createdAt,
    })),
    data.group.currency,
  );
  return (
    <>
      <Panel>
        <h2 className="text-xl font-semibold">
          {data.group.name} · {data.group.currency}
        </h2>
        <Button
          className="mt-3"
          variant="outline"
          disabled={!online || busy}
          onClick={() => void qc.invalidateQueries({ queryKey: detail(groupId).queryKey })}
        >
          Refresh shared entries
        </Button>
        <h3 className="mt-5 font-semibold">Members</h3>
        <ul className="mt-3 divide-y">
          {data.members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                {m.name} · {m.approved ? "Approved" : "Request pending"}
                {m.userId === data.group.ownerId ? " · Owner" : ""}
              </span>
              {owner && m.userId !== user.id && (
                <Button
                  disabled={!online || busy}
                  variant="outline"
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await approve({ data: { groupId, userId: m.userId, approve: !m.approved } });
                      await qc.invalidateQueries({ queryKey: detail(groupId).queryKey });
                    } catch {
                      toast.error("Membership was not changed; retry.");
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {m.approved ? "Remove access" : "Approve account"}
                </Button>
              )}
            </li>
          ))}
        </ul>
        {owner && (
          <>
            <Button
              disabled={!online || busy}
              variant="outline"
              onClick={async () => {
                setBusy(true);
                try {
                  setCode((await invite({ data: { groupId } })).token);
                } catch {
                  toast.error("Could not make an invitation. Retry.");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Generate 7-day invitation
            </Button>
            {code && (
              <label className="mt-3 grid gap-2 text-sm">
                Share this code privately; it grants a request, not access
                <Input readOnly value={code} onFocus={(e) => e.target.select()} />
              </label>
            )}
            <Button
              className="ml-2"
              variant="ghost"
              onClick={() => void qc.invalidateQueries({ queryKey: detail(groupId).queryKey })}
            >
              Refresh requests
            </Button>
          </>
        )}
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Record a shared entry</h2>
        <div className="mt-3 flex gap-2">
          <Button
            variant={kind === "split" ? "default" : "outline"}
            onClick={() => setKind("split")}
          >
            Expense
          </Button>
          <Button
            variant={kind === "settlement" ? "default" : "outline"}
            onClick={() => setKind("settlement")}
          >
            Settlement
          </Button>
        </div>
        <form
          key={`${groupId}:${kind}`}
          className="mt-4 grid gap-4 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget),
              form = e.currentTarget;
            const id = entryId ?? crypto.randomUUID();
            setEntryId(id);
            setBusy(true);
            try {
              const payload = payloadSchema.parse({
                name: f.get("name"),
                currency: data.group.currency,
                date: f.get("date"),
                amountMinor: toMinor(Number(f.get("amount")), data.group.currency),
                participants: kind === "split" ? f.getAll("participants") : [],
                payer: String(f.get("payer") || ""),
                from: String(f.get("from") || ""),
                to: String(f.get("to") || ""),
              });
              await save({ data: { id, groupId, kind, payload } });
              await qc.invalidateQueries({ queryKey: detail(groupId).queryKey });
              form.reset();
              setEntryId(null);
              toast.success("Shared entry saved online");
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Entry not saved; form retained.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="grid gap-2 text-sm">
            Description
            <Input name="name" required maxLength={80} />
          </label>
          <label className="grid gap-2 text-sm">
            Amount · {data.group.currency}
            <Input name="amount" required type="number" min="0.01" step="0.01" />
          </label>
          <label className="grid gap-2 text-sm">
            Date
            <Input name="date" required type="date" defaultValue={toISODate(new Date())} />
          </label>
          {kind === "split" ? (
            <>
              <label className="grid gap-2 text-sm">
                Paid by
                <select name="payer" className="min-h-11 rounded-md border bg-background px-3">
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset>
                <legend className="text-sm">Equal-share participants · include payer</legend>
                <div className="mt-2 flex flex-wrap gap-4">
                  {members.map((m) => (
                    <label key={m.userId} className="flex min-h-11 items-center gap-2">
                      <input type="checkbox" name="participants" value={m.userId} defaultChecked />
                      {m.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          ) : (
            <>
              {(["from", "to"] as const).map((k) => (
                <label key={k} className="grid gap-2 text-sm">
                  {k === "from" ? "Paid from" : "Paid to"}
                  <select name={k} className="min-h-11 rounded-md border bg-background px-3">
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </>
          )}
          <div className="flex items-end">
            <Button disabled={!online || busy}>Confirm shared entry</Button>
          </div>
        </form>
        <p className="mt-3 text-sm text-muted-foreground">
          Shared entries do not change anyone's personal account balance. Record your own payment in
          Transactions separately.
        </p>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Balances</h2>
        <ul className="mt-3 divide-y">
          {balances.map((b) => (
            <li className="flex justify-between gap-3 py-3" key={b.person}>
              <span>{name(b.person)}</span>
              <span className="num">
                {formatMoney(Math.abs(b.amountMinor), data.group.currency)} ·{" "}
                {b.amountMinor > 0 ? "Receives" : b.amountMinor < 0 ? "Owes" : "Settled"}
              </span>
            </li>
          ))}
        </ul>
        <h3 className="mt-5 font-semibold">Entries</h3>
        <ul className="mt-3 divide-y">
          {data.entries.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span>
                {e.payload.name} · {e.payload.date} · {e.kind} ·{" "}
                {formatMoney(e.payload.amountMinor, data.group.currency)}
              </span>
              {(owner || e.createdBy === user.id) && (
                <DeleteAction
                  label={e.payload.name}
                  description="Remove this shared entry from the group. Personal account records remain unchanged."
                  onConfirm={async () => {
                    if (!online) throw new Error("Reconnect before removing entries");
                    await remove({ data: { groupId, id: e.id } });
                    await qc.invalidateQueries({ queryKey: detail(groupId).queryKey });
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
