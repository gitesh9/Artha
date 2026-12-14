import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { exportFinancialData, restoreFinancialData } from "@/features/backup/functions";
import { encryptExport, decryptExport } from "@/features/backup/encryption";
import type { FinancialBackup } from "@/features/backup/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Panel } from "@/shared/components/PageHeader";
import { financialHead } from "@/shared/financial-page";
import { useOffline } from "@/core/offline/OfflineProvider";
import { invalidateMoney } from "@/shared/queries";
export const Route = createFileRoute("/_authenticated/backup")({
  head: () =>
    financialHead(
      "Encrypted backup",
      "Passphrase-protected financial export and reviewed append-only restore.",
    ),
  component: Backup,
});
function Backup() {
  const get = useServerFn(exportFinancialData),
    restore = useServerFn(restoreFinancialData),
    qc = useQueryClient(),
    { online, entries } = useOffline();
  const [pass, setPass] = useState(""),
    [backup, setBackup] = useState<FinancialBackup | null>(null),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(""),
    [error, setError] = useState("");
  async function download() {
    if (!online || busy) return;
    setBusy(true);
    setError("");
    try {
      const envelope = await encryptExport(await get(), pass);
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(envelope)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "artha-encrypted-backup.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setPass("");
      setStatus("Encrypted financial backup downloaded. Keep its passphrase separately.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Export failed; your data is unchanged.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeader
        title="Encrypted backup"
        subtitle="Your financial records, without passwords or service keys"
      />
      <Panel>
        <label className="grid max-w-md gap-2 text-sm">
          Export / restore passphrase · at least 12 characters
          <Input
            type="password"
            autoComplete="off"
            minLength={12}
            value={pass}
            onChange={(e) => setPass(e.target.value)}
          />
        </label>
        <p className="mt-4 max-w-2xl text-sm text-muted-foreground">
          A separate passphrase encrypts the file with AES-256-GCM and PBKDF2, 600,000 rounds. It is
          never sent online. Forgotten export passphrases cannot be recovered. Only acknowledged
          server records are exported; {entries.length} pending local entries are not included.
        </p>
        <Button
          className="mt-4"
          disabled={!online || busy || pass.length < 12}
          onClick={() => void download()}
        >
          {busy ? "Working…" : "Download encrypted backup"}
        </Button>
      </Panel>
      <Panel>
        <h2 className="text-xl font-semibold">Restore preview</h2>
        <label className="mt-4 grid gap-2 text-sm">
          Encrypted Artha backup
          <Input
            type="file"
            accept=".json"
            disabled={busy || pass.length < 12}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              setBusy(true);
              setBackup(null);
              setError("");
              try {
                if (f.size > 100000000) throw new Error("Choose a smaller backup.");
                setBackup(await decryptExport(JSON.parse(await f.text()), pass));
                setPass("");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Invalid backup");
              } finally {
                setBusy(false);
              }
            }}
          />
        </label>
        {backup && (
          <>
            <dl className="mt-4 grid gap-3 sm:grid-cols-3">
              <div>Accounts: {backup.accounts.length}</div>
              <div>Entries: {backup.transactions.length}</div>
              <div>Planning records: {backup.records.length}</div>
            </dl>
            <p className="mt-4 text-sm">
              Exported {backup.exportedAt}. Restore appends records to your signed-in account,
              sending decrypted financial fields to your server. It does not replace existing
              finances or preferences. Budget limits in this file are preview-only:{" "}
              {backup.budgets.length}. Review them manually before applying.
            </p>
            <Button
              className="mt-4"
              disabled={!online || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await restore({ data: { backup, confirm: true } });
                  await invalidateMoney(qc);
                  setStatus(result.note);
                  setBackup(null);
                } catch {
                  setError(
                    "Restore interrupted. Some rows may already be saved; retry the same file to continue without duplicate rows.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              Confirm append-only restore
            </Button>
          </>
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
    </>
  );
}
