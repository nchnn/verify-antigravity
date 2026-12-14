/*
 * File: EditAccountModal.jsx
 * Created: 2026-12-13 11:55 PM
 * Last Modified: 2026-12-13 11:55 PM
 * Edit credentials, fallback password flag, and proxy for a queued account.
 */

import { useEffect, useState } from "react";
import { Pencil, Save } from "lucide-react";
import { toast } from "sonner";
import { api } from "../lib/api.js";
import { useAppStore } from "../lib/useAppStore.jsx";
import { Button } from "./ui/Button.jsx";
import { Modal } from "./ui/Modal.jsx";

export function EditAccountModal() {
  const { editAccountModal, closeEditAccountModal, refreshAccounts } = useAppStore();
  const { open, account } = editAccountModal;

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [useDefaultPw, setUseDefaultPw] = useState(true);
  const [proxy, setProxy] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && account) {
      setEmail(account.email || "");
      setPassword("");
      setUseDefaultPw(Boolean(account.is_fallback_password));
      setProxy(account.proxy || "");
      setSaving(false);
    }
  }, [open, account]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!account) return;

    const payload = {
      email: email.trim(),
      proxy: proxy.trim(),
      use_default_password: useDefaultPw && !password,
    };
    if (password) {
      payload.password = password;
      payload.use_default_password = false;
    }

    setSaving(true);
    try {
      const res = await api.updateAccount(account.email, payload);
      toast.success(`Updated ${res.account.email}`);
      closeEditAccountModal();
      await refreshAccounts();
    } catch (err) {
      toast.error(err.message);
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) closeEditAccountModal();
      }}
      title="Edit Account"
      icon={<Pencil className="w-4 h-4" aria-hidden="true" />}
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-5 space-y-4">
        <div>
          <label className="block text-xs font-medium text-theme-secondary mb-1">
            Email / Username
          </label>
          <input
            type="text"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="va-input w-full rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-theme-secondary mb-1">
            New Password (leave blank to keep current)
          </label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter new custom password..."
            className="va-input w-full rounded-lg px-3 py-2 text-sm"
          />
          <label className="mt-2 flex items-center gap-2 text-xs text-theme-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={useDefaultPw}
              onChange={(e) => setUseDefaultPw(e.target.checked)}
            />
            <span>Use DEFAULT_ACCOUNT_PASSWORD fallback</span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-medium text-theme-secondary mb-1">
            Proxy (optional)
          </label>
          <input
            type="text"
            value={proxy}
            onChange={(e) => setProxy(e.target.value)}
            placeholder="10.0.0.1:8080 or leave empty"
            className="va-input w-full rounded-lg px-3 py-2 text-sm"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" size="md" onClick={closeEditAccountModal} className="text-xs">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            loadingText="Saving..."
            className="text-xs font-semibold"
          >
            <Save className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Save Changes</span>
          </Button>
        </div>
      </form>
    </Modal>
  );
}
