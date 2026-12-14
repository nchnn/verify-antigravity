/*
 * File: AddAccountModal.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Single & Bulk Paste add account modal with sliding SegmentedControl tabs and live preview.
 */

import { useEffect, useMemo, useState } from "react";
import { Plus, Upload, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { normalizeEmailPreview } from "../lib/utils.js";
import { Button } from "./ui/Button.jsx";
import { Modal } from "./ui/Modal.jsx";
import { SegmentedControl } from "./ui/SegmentedControl.jsx";

export function AddAccountModal() {
  const { addAccountModal, closeAddAccountModal, refreshAccounts, refreshHealth } = useAppStore();
  const { open, defaultMode } = addAccountModal;

  const [mode, setMode] = useState(defaultMode || "single");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [proxy, setProxy] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(defaultMode || "single");
      setEmail("");
      setPassword("");
      setProxy("");
      setBulkText("");
      setSubmitting(false);
    }
  }, [open, defaultMode]);

  const emailPreview = useMemo(() => {
    const val = email.trim();
    if (!val) return { text: "Bare usernames auto-append @gmail.com", cls: "text-theme-muted" };
    const norm = normalizeEmailPreview(val);
    if (norm) return { text: `Normalized: ${norm}`, cls: "text-emerald-400" };
    return { text: "Invalid email or username format", cls: "text-rose-400" };
  }, [email]);

  const bulkStats = useMemo(() => {
    const lines = bulkText
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
    let valid = 0;
    let invalid = 0;
    lines.forEach((line) => {
      const rawEmail = line.includes(":") ? line.split(":", 1)[0].trim() : line;
      if (normalizeEmailPreview(rawEmail)) valid += 1;
      else invalid += 1;
    });
    return { total: lines.length, valid, invalid };
  }, [bulkText]);

  const handleSingleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.addAccount({
        email: email.trim(),
        password,
        proxy: proxy.trim() || null,
      });
      toast.success(`Added ${res.account.email}`);
      closeAddAccountModal();
      await Promise.all([refreshAccounts(), refreshHealth()]);
    } catch (err) {
      toast.error(err.message);
      setSubmitting(false);
    }
  };

  const handleBulkSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.addAccountsBulk(bulkText);
      const msg = `Added ${res.added.length}, skipped ${res.skipped_duplicates.length} duplicate(s), ${res.invalid_lines.length} invalid`;
      if (res.added.length > 0) toast.success(msg);
      else toast.warning(msg);
      closeAddAccountModal();
      await Promise.all([refreshAccounts(), refreshHealth()]);
    } catch (err) {
      toast.error(err.message);
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) closeAddAccountModal();
      }}
      title="Add Accounts to Queue"
      icon={<UserPlus className="w-4 h-4" aria-hidden="true" />}
      maxWidth="max-w-lg"
    >
      <div className="px-5 pt-4">
        <SegmentedControl
          layoutId="add-account-mode-tab"
          value={mode}
          onChange={setMode}
          options={[
            {
              value: "single",
              label: "Single Account",
              icon: <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />,
            },
            {
              value: "bulk",
              label: "Bulk Paste",
              icon: <Upload className="w-3.5 h-3.5" aria-hidden="true" />,
            },
          ]}
        />
      </div>

      <div className="p-5">
        {mode === "single" ? (
          <form onSubmit={handleSingleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-theme-secondary mb-1">
                Username or Email
              </label>
              <input
                type="text"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="testaccount or user@domain.com"
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
              <div className={`mt-1.5 text-xs font-mono ${emailPreview.cls}`}>
                {emailPreview.text}
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-theme-secondary mb-1">
                Password (optional)
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank to use DEFAULT_ACCOUNT_PASSWORD"
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-theme-secondary mb-1">
                Proxy (optional)
              </label>
              <input
                type="text"
                value={proxy}
                onChange={(e) => setProxy(e.target.value)}
                placeholder="10.0.0.1:8080 or user:pass@host:port"
                className="va-input w-full rounded-lg px-3 py-2 text-sm"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="md" onClick={closeAddAccountModal} className="text-xs">
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={submitting}
                loadingText="Adding..."
                className="text-xs font-semibold"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Account</span>
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleBulkSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-theme-secondary mb-1">
                Paste lines (user, user@gmail.com, user:pass, user:pass:proxy)
              </label>
              <textarea
                rows={7}
                required
                autoFocus
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"testaccount1\ntestaccount2:CustomPass123\nuser@company.com:Pass:10.0.0.1:8080"}
                className="va-input w-full rounded-lg px-3 py-2 text-xs font-mono"
              />
              <div className="mt-1.5 text-xs font-mono tabular-nums text-theme-muted">
                {bulkStats.total === 0
                  ? "0 lines ready"
                  : `${bulkStats.valid} valid line(s), ${bulkStats.invalid} invalid`}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" size="md" onClick={closeAddAccountModal} className="text-xs">
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={submitting}
                loadingText="Importing..."
                className="text-xs font-semibold"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import Accounts</span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
