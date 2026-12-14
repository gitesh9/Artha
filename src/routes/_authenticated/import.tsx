import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Upload, FileText, ScanText, Save } from "lucide-react";
import Papa from "papaparse";
import { listAccounts } from "@/features/accounts/functions";
import { recordedQuery, recentRecordedQuery } from "@/features/transactions/queries";
import {
  fingerprint,
  markDuplicates,
  recordedKeys,
  receiptTotal,
  type ImportRow,
} from "@/features/imports/service";
import { parseFile, ocrPdf, PasswordNeeded } from "@/features/imports/parse";
import { parseQuickText } from "@/features/imports/sms";
import { buildRows, findTable, MAX_ROWS, type ColumnMap } from "@/features/imports/table";
import { readEncrypted, writeEncrypted } from "@/core/offline/vault";
import { enqueueEntries } from "@/core/offline/storage";
import { useOffline } from "@/core/offline/OfflineProvider";
import { fromMinor } from "@/shared/money";
import { toISODate } from "@/shared/dates";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { PageError } from "@/shared/components/NavigationStatus";
import { requireSavedData } from "@/shared/query-loading";
import { toast } from "sonner";
import { validDate } from "@/features/insights/service";
import { taggedNote } from "@/features/transactions/tags";
import { useDraft } from "@/shared/components/DraftProvider";

// Review rows drawn at a time.
const PAGE_SIZE = 100;
const aq = { queryKey: ["accounts"], queryFn: () => listAccounts() };
export const Route = createFileRoute("/_authenticated/import")({
  head: () => ({
    meta: [
      { title: "Import statements — Artha" },
      {
        name: "description",
        content: "Review bank statements, receipts and SMS entries before saving.",
      },
      { property: "og:title", content: "Import statements — Artha" },
      {
        property: "og:description",
        content: "Private on-device parsing with confirmed, duplicate-aware entries.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  loader: async ({ context }) => {
    requireSavedData(context.queryClient, aq.queryKey);
    await context.queryClient.ensureQueryData(aq);
  },
  errorComponent: PageError,
  component: ImportPage,
});
function ImportPage() {
  const { user } = Route.useRouteContext();
  const { data: accounts } = useSuspenseQuery(aq);
  const qc = useQueryClient();
  const { records } = useOffline();
  const [accountId, setAccount] = useState(accounts[0]?.id ?? ""),
    [rows, setRows] = useState<ImportRow[]>([]),
    [grid, setGrid] = useState<string[][]>([]),
    [text, setText] = useState(""),
    [file, setFile] = useState<File | null>(null),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState("");
  const [map, setMap] = useState<ColumnMap>({
    date: 0,
    note: 1,
    debit: 2,
    credit: 3,
    amount: -1,
    type: -1,
    balance: -1,
    format: "DMY",
  });
  const [header, setHeader] = useState(0),
    [locked, setLocked] = useState(false),
    [password, setPassword] = useState(""),
    [shown, setShown] = useState(PAGE_SIZE);
  const [quick, setQuick] = useState(""),
    [tags, setTags] = useState("");
  const account = accounts.find((a) => a.id === accountId);
  const draftKey = `artha:import:v1:${user.id}`;
  const { draft, setDraft } = useDraft();
  useEffect(() => {
    let active = true;
    void readEncrypted<{ rows: ImportRow[]; accountId: string; tags?: string }>(user.id, draftKey)
      .then((v) => {
        if (active && v) {
          setRows(v.rows);
          setAccount(v.accountId);
          setTags(v.tags ?? "");
        }
      })
      .catch(() =>
        setError("Saved review could not open. Your encrypted copy has not been deleted."),
      );
    return () => {
      active = false;
    };
  }, [user.id, draftKey]);
  async function upload(f: File, key?: string) {
    setFile(f);
    setBusy(true);
    setError("");
    setLocked(false);
    setGrid([]);
    setText("");
    setRows([]);
    setStatus("Reading on this device…");
    try {
      const result = await parseFile(f, setStatus, key);
      setGrid(result.grid);
      setText(result.text);
      const table = findTable(result.grid);
      setHeader(table?.header ?? 0);
      if (table) {
        setMap(table.map);
        review(
          result.grid,
          table.header,
          table.map,
          await recordedFor(result.grid, table.header, table.map),
        );
      } else
        setStatus(
          result.grid.length
            ? "No heading row recognised. Choose it and the columns, then preview."
            : "Extracted text ready for review.",
        );
    } catch (e) {
      setStatus("");
      if (e instanceof PasswordNeeded) setLocked(true);
      setError(e instanceof Error ? e.message : "Could not read this file.");
    } finally {
      setBusy(false);
    }
  }
  /** Recorded entries in the statement's dates; without a connection, the saved recent ones. */
  async function recordedFor(source: string[][], headerRow: number, columns: ColumnMap) {
    const dates = buildRows(source, headerRow, columns, () => "")
      .rows.map((r) => r.date)
      .filter(Boolean)
      .sort();
    const saved = qc.getQueryData(recentRecordedQuery().queryKey) ?? [];
    if (!dates.length) return { entries: saved, complete: true };
    if (navigator.onLine)
      try {
        const query = recordedQuery(dates[0]!, dates.at(-1)!);
        return { entries: await qc.fetchQuery({ ...query, staleTime: 0 }), complete: true };
      } catch {
        /* Fall back to the saved copy and say so. */
      }
    return { entries: saved, complete: false };
  }
  function review(
    source: string[][],
    headerRow: number,
    columns: ColumnMap,
    { entries, complete }: Awaited<ReturnType<typeof recordedFor>>,
  ) {
    const queued = (completed: boolean) =>
      records
        .filter((t) => t.data.accountId === accountId && (t.status === "completed") === completed)
        .map((t) =>
          fingerprint({
            date: t.data.occurredOn,
            amount: t.data.amount,
            kind: t.data.kind,
            note: t.data.note ?? "",
          }),
        );
    const recorded = recordedKeys(
      entries
        .filter((t) => t.accountId === accountId)
        .map((t) =>
          fingerprint({
            date: t.occurredOn,
            amount: fromMinor(t.amountMinor, t.currency),
            kind: t.kind,
            note: t.note ?? "",
          }),
        ),
      queued(true),
      queued(false),
    );
    const built = buildRows(source, headerRow, columns, () => crypto.randomUUID());
    setRows(markDuplicates(built.rows, recorded));
    setShown(PAGE_SIZE);
    setError("");
    setStatus(
      built.truncated
        ? `Showing the first ${MAX_ROWS} transactions; ${built.truncated} more were left out. Split the statement to import the rest.`
        : `${built.rows.length} transactions found. Check them below, then confirm.${complete ? "" : " Older duplicates could not be checked without a connection."}`,
    );
  }
  const textGrid = () => Papa.parse<string[]>(text, { skipEmptyLines: true, delimiter: "\t" }).data;
  async function preview() {
    const source = grid.length ? grid : textGrid();
    review(source, header, map, await recordedFor(source, header, map));
  }
  async function saveDraft() {
    try {
      await writeEncrypted(user.id, draftKey, { rows, accountId, tags });
      toast.success("Review saved encrypted on this device");
    } catch {
      setError("Review could not save. Keep this page open and retry.");
    }
  }
  async function confirm() {
    if (!account || busy) return;
    setBusy(true);
    setError("");
    let saved = 0;
    try {
      const entries = rows
        .filter((r) => r.selected && !records.some((s) => s.data.clientId === r.id))
        .map((row) => {
          if (
            !validDate(row.date) ||
            !Number.isFinite(row.amount) ||
            row.amount <= 0 ||
            row.amount > 1e12 ||
            row.error
          )
            throw new Error("Correct unresolved dates and positive amounts before saving.");
          return {
            data: {
              clientId: row.id,
              accountId,
              amount: row.amount,
              category: row.category || "Other",
              kind: row.kind,
              note: taggedNote(row.note, tags),
              occurredOn: row.date,
            },
            currency: account.currency,
            createdAt: Date.now(),
          };
        });
      // One write for the whole batch: all rows are queued, or none are.
      await enqueueEntries(user.id, entries);
      saved = entries.length;
      setStatus(
        `${saved} entries saved encrypted on this device. Sync history shows online acknowledgement.`,
      );
      await writeEncrypted(user.id, draftKey, { rows: [], accountId });
    } catch (e) {
      setError(
        `${saved ? `${saved} rows saved. ` : "Nothing was saved. "}${e instanceof Error ? e.message : "Retry to continue safely."}`,
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Import"
        subtitle="Statements, receipts and quick capture"
        actions={
          <Button asChild variant="outline">
            <Link to="/sync-history">Sync results</Link>
          </Button>
        }
      />
      <p className="mb-6 text-sm text-muted-foreground">
        Files are read on this device, not sent to AI. Only confirmed entry fields sync. Raw files
        are not stored. OCR loads its engine and English reading data from this app.
      </p>
      <label className="mb-5 grid max-w-md gap-2 text-sm">
        Take a receipt photo
        <Input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={busy}
          onChange={(e) => {
            const photo = e.target.files?.[0];
            if (photo) void upload(photo);
          }}
        />
      </label>
      {draft?.target === "import" && (
        <div className="mb-5 border-y py-4">
          <p className="text-sm">
            Assistant entry draft · choose an account and review before saving.
          </p>
          <Button
            className="mt-3"
            variant="outline"
            onClick={() => {
              setQuick(
                `Spent ${draft.draft.amount ?? ""} ${draft.draft.note ?? draft.draft.name ?? ""}`,
              );
              setDraft(null);
            }}
          >
            Apply draft text
          </Button>
        </div>
      )}
      <Panel>
        <div className="grid gap-5 md:grid-cols-2">
          <label className="grid gap-2 text-sm">
            Destination account
            <select
              className="min-h-11 rounded-md border bg-background px-3"
              value={accountId}
              disabled={busy || records.some((r) => rows.some((row) => row.id === r.data.clientId))}
              onChange={(e) => {
                setAccount(e.target.value);
                setRows([]);
              }}
            >
              <option value="">Select account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {a.currency}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm">
            <span className="flex items-center gap-2">
              <Upload aria-hidden="true" className="h-4 w-4" />
              Statement or receipt · up to 20 MB
            </span>
            <Input
              type="file"
              accept=".pdf,.csv,.tsv,.txt,.xls,.xlsx,.jpg,.jpeg,.png,.webp"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
          </label>
        </div>
        {!account && (
          <p className="mt-3 text-sm">
            Create an account before importing.{" "}
            <Link to="/accounts" className="text-primary underline">
              Accounts
            </Link>
          </p>
        )}
        {locked && file && (
          <form
            className="mt-4 flex max-w-md flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (password) void upload(file, password);
            }}
          >
            <label className="grid flex-1 gap-2 text-sm">
              PDF password
              <Input
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <Button type="submit" disabled={busy || !password}>
              Open PDF
            </Button>
            <p className="w-full text-xs text-muted-foreground">
              Banks often use your customer ID or date of birth. It is used on this device only and
              is not saved.
            </p>
          </form>
        )}
        {status && (
          <p className="mt-4 text-sm" role="status">
            {status}
          </p>
        )}
        {error && (
          <p className="mt-4 text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </Panel>
      {(grid.length > 0 || file?.name.endsWith(".pdf") || text) && (
        <Panel>
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <FileText aria-hidden="true" />
            Map statement columns
          </h2>
          {grid.length === 0 && (
            <>
              <label className="mt-4 grid gap-2 text-sm">
                Review extracted text · tab-separated columns, first row contains headings
                <textarea
                  className="min-h-48 w-full rounded-md border bg-background p-3 font-mono text-sm"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                />
              </label>
              {file?.name.endsWith(".pdf") && (
                <Button
                  variant="outline"
                  disabled={busy}
                  className="mt-3"
                  onClick={async () => {
                    if (!file) return;
                    setBusy(true);
                    try {
                      setText(await ocrPdf(file, setStatus, password || undefined));
                    } catch (e) {
                      setError(
                        e instanceof Error ? e.message : "OCR failed; your file remains unchanged.",
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  <ScanText aria-hidden="true" />
                  Read scanned PDF
                </Button>
              )}
            </>
          )}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <label className="grid gap-2 text-sm">
              Heading row
              <Input
                type="number"
                min={1}
                max={(grid.length ? grid : textGrid()).length || 1}
                value={header + 1}
                onChange={(e) => setHeader(Math.max(0, Number(e.target.value) - 1))}
              />
            </label>
            {(["date", "note", "debit", "credit", "amount", "type", "balance"] as const).map(
              (k) => (
                <label key={k} className="grid gap-2 text-sm capitalize">
                  {k === "type" ? "Dr/Cr" : k} column
                  <select
                    className="min-h-11 rounded-md border bg-background px-3"
                    value={map[k]}
                    onChange={(e) => setMap((v) => ({ ...v, [k]: Number(e.target.value) }))}
                  >
                    <option value={-1}>Not present</option>
                    {((grid.length ? grid : textGrid())[header] ?? []).map((h, i) => (
                      <option key={i} value={i}>
                        {i + 1}: {h.slice(0, 35)}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
            <label className="grid gap-2 text-sm">
              Date format
              <select
                className="min-h-11 rounded-md border bg-background px-3"
                value={map.format}
                onChange={(e) => {
                  const format = e.target.value;
                  if (format === "DMY" || format === "MDY" || format === "YMD")
                    setMap((v) => ({ ...v, format }));
                }}
              >
                <option>DMY</option>
                <option>MDY</option>
                <option>YMD</option>
              </select>
            </label>
          </div>
          <p className="mt-3 text-sm text-muted-foreground">
            Signed amount column: negative = expense, positive = income. Use debit/credit columns
            when present.
          </p>
          <Button className="mt-4" disabled={busy || !account} onClick={() => void preview()}>
            Preview rows
          </Button>
        </Panel>
      )}
      {text && (
        <Panel>
          <h2 className="text-xl font-semibold">Receipt total</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Only a clearly labelled total is suggested. Verify the amount, date and account against
            your receipt; OCR can make mistakes.
          </p>
          <Button
            className="mt-3"
            variant="outline"
            disabled={busy || !account}
            onClick={() => {
              const amount = receiptTotal(text);
              if (amount === null) {
                setError(
                  "No single clear receipt total found. Add a review row and enter the amount from your receipt.",
                );
                return;
              }
              setShown(Number.MAX_SAFE_INTEGER);
              setRows((v) => [
                ...v,
                {
                  id: crypto.randomUUID(),
                  date: toISODate(new Date()),
                  amount,
                  kind: "expense",
                  note: "Receipt expense",
                  category: "Other",
                  selected: false,
                  duplicate: false,
                  error: "",
                },
              ]);
            }}
          >
            Review detected receipt total
          </Button>
        </Panel>
      )}
      <Panel>
        <h2 className="text-xl font-semibold">Expense text or SMS</h2>
        <label className="mt-4 grid gap-2 text-sm">
          Text
          <Input
            placeholder="Spent 250 on lunch"
            value={quick}
            onChange={(e) => setQuick(e.target.value)}
          />
        </label>
        <Button
          className="mt-3"
          variant="outline"
          onClick={() => {
            const parsed = parseQuickText(quick);
            if (!parsed) {
              setError(
                "No payment found. OTPs, failed and upcoming debits are ignored. Add a review row if needed.",
              );
              return;
            }
            setShown(Number.MAX_SAFE_INTEGER);
            setRows((v) => [
              ...v,
              {
                ...parsed,
                id: crypto.randomUUID(),
                date: parsed.date || toISODate(new Date()),
                selected: true,
                duplicate: false,
                error: "",
              },
            ]);
          }}
        >
          Review suggested entry
        </Button>
      </Panel>
      <Panel>
        <label className="mb-4 grid max-w-md gap-2 text-sm">
          Tags for selected entries
          <Input
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            placeholder="hospital, car-maintenance"
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-semibold">
            Review · {rows.length} rows · {account?.currency ?? "Select currency via account"}
          </h2>
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              setShown(Number.MAX_SAFE_INTEGER);
              setRows((v) => [
                ...v,
                {
                  id: crypto.randomUUID(),
                  date: toISODate(new Date()),
                  amount: 0,
                  kind: "expense",
                  note: "",
                  category: "Other",
                  selected: false,
                  duplicate: false,
                  error: "Review the amount",
                },
              ]);
            }}
          >
            Add review row
          </Button>
        </div>
        <div
          className="mt-4 overflow-x-auto"
          tabIndex={0}
          role="region"
          aria-label="Imported rows to review"
        >
          <table className="w-full min-w-[850px] text-left text-sm">
            <caption className="sr-only">Confirm selected statement entries</caption>
            <thead>
              <tr>
                {["Keep", "Date", "Amount", "Kind", "Category", "Note / #tags", "Status"].map(
                  (h) => (
                    <th key={h} className="py-3">
                      {h}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((row) => {
                const synced = records.find((r) => r.data.clientId === row.id);
                const patch = (v: Partial<ImportRow>) =>
                  setRows((rows) =>
                    rows.map((r) => (r.id === row.id ? { ...r, ...v, error: "" } : r)),
                  );
                return (
                  <tr key={row.id} className="border-t">
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Keep ${row.note || row.date}`}
                        checked={row.selected}
                        disabled={Boolean(synced)}
                        onChange={(e) => patch({ selected: e.target.checked })}
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        aria-label="Row date"
                        type="date"
                        value={row.date}
                        disabled={Boolean(synced)}
                        onChange={(e) => patch({ date: e.target.value })}
                      />
                    </td>
                    <td className="w-32 p-1">
                      <Input
                        aria-label="Row amount"
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={row.amount}
                        disabled={Boolean(synced)}
                        onChange={(e) => patch({ amount: Number(e.target.value) })}
                      />
                    </td>
                    <td>
                      <select
                        aria-label="Row kind"
                        className="min-h-11 rounded-md border bg-background"
                        value={row.kind}
                        disabled={Boolean(synced)}
                        onChange={(e) =>
                          patch({ kind: e.target.value === "income" ? "income" : "expense" })
                        }
                      >
                        <option>expense</option>
                        <option>income</option>
                      </select>
                    </td>
                    <td className="p-1">
                      <Input
                        aria-label="Row category"
                        value={row.category}
                        maxLength={40}
                        disabled={Boolean(synced)}
                        onChange={(e) => patch({ category: e.target.value })}
                      />
                    </td>
                    <td className="p-1">
                      <Input
                        aria-label="Row note"
                        value={row.note}
                        maxLength={200}
                        disabled={Boolean(synced)}
                        onChange={(e) => patch({ note: e.target.value })}
                      />
                    </td>
                    <td>
                      {synced?.status ??
                        (row.error ||
                          (row.duplicate
                            ? "Possible duplicate · excluded by default"
                            : "Ready for confirmation"))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {rows.length > shown && (
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <p className="text-sm text-muted-foreground">
              Showing {shown} of {rows.length}. Confirming includes every ticked row.
            </p>
            <Button variant="outline" onClick={() => setShown(shown + PAGE_SIZE)}>
              Show more
            </Button>
          </div>
        )}
        <div className="mt-5 flex flex-wrap gap-3">
          <Button
            onClick={() => void confirm()}
            disabled={
              busy ||
              !account ||
              !rows.some((r) => r.selected && !records.some((s) => s.data.clientId === r.id))
            }
          >
            Confirm {rows.filter((r) => r.selected).length || ""} selected entries
          </Button>
          <Button
            variant="outline"
            onClick={() => void saveDraft()}
            disabled={busy || !rows.length}
          >
            <Save aria-hidden="true" />
            Save encrypted review
          </Button>
        </div>
      </Panel>
    </>
  );
}
