import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, Sparkles, AlertTriangle, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatMoney } from '../lib/format';
import { useAuth } from '../context/AuthContext';

const emptyForm = {
  name: '',
  email: '',
  phone: '',
  rateMajor: '50.00',
  currency: 'USD',
};

export default function ClientsPage() {
  const { user, dataVersion, bumpDataVersion, toggleDemoPlan, showToast } = useAuth();
  const [clients, setClients] = useState([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [limitError, setLimitError] = useState(null);

  const fetchClients = useCallback(async () => {
    try {
      const res = await apiRequest('/api/clients');
      setClients(res.clients || []);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchClients();
  }, [fetchClients, dataVersion]);

  const openCreateModal = () => {
    setEditingClient(null);
    setForm(emptyForm);
    setLimitError(null);
    setModalOpen(true);
  };

  const openEditModal = (client) => {
    setEditingClient(client);
    setForm({
      name: client.name,
      email: client.email,
      phone: client.phone || '',
      rateMajor: (client.defaultRateMinor / 100).toFixed(2),
      currency: client.currency || 'USD',
    });
    setLimitError(null);
    setModalOpen(true);
  };

  const buildPayload = () => ({
    name: form.name.trim(),
    email: form.email.trim(),
    phone: form.phone.trim() || null,
    defaultRateMinor: Math.max(0, Math.round(Number(form.rateMajor) * 100)),
    currency: form.currency.trim().toUpperCase() || 'USD',
  });

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setLimitError(null);

    try {
      const payload = buildPayload();
      if (editingClient) {
        await apiRequest(`/api/clients/${editingClient.id}`, {
          method: 'PATCH',
          body: payload,
        });
        showToast('success', 'Client updated.');
      } else {
        await apiRequest('/api/clients', {
          method: 'POST',
          body: payload,
        });
        showToast('success', 'Client created.');
      }
      setModalOpen(false);
      bumpDataVersion();
    } catch (err) {
      if (err.status === 403) {
        setLimitError(err.message);
      } else {
        showToast('error', err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUpgradeAndRetry = async () => {
    setSaving(true);
    try {
      await toggleDemoPlan('PRO');
      await apiRequest('/api/clients', {
        method: 'POST',
        body: buildPayload(),
      });
      setLimitError(null);
      setModalOpen(false);
      bumpDataVersion();
      showToast('success', 'Upgraded to PRO and created client.');
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (client) => {
    try {
      await apiRequest(`/api/clients/${client.id}`, { method: 'DELETE' });
      bumpDataVersion();
      showToast('success', `Deleted client "${client.name}".`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Clients</h1>
          <p className="text-sm text-slate-500">
            {user?.plan === 'FREE'
              ? `Free plan: ${clients.length}/2 clients used. Upgrade to Pro for unlimited clients.`
              : `Pro plan: ${clients.length} active client(s) (unlimited).`}
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Add Client
        </button>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading clients...</div>
      ) : clients.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center">
          <p className="text-sm text-slate-500">
            No clients yet. Add your first client to get started.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Contact</th>
                <th className="py-3 px-4">Default Rate</th>
                <th className="py-3 px-4">Projects</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {clients.map((client) => (
                <tr key={client.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-semibold text-slate-900">{client.name}</td>
                  <td className="py-3 px-4 text-slate-600">
                    <div>{client.email}</div>
                    {client.phone && <div className="text-xs text-slate-400">{client.phone}</div>}
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-800">
                    {formatMoney(client.defaultRateMinor, client.currency)}/hr
                  </td>
                  <td className="py-3 px-4 text-slate-600">{client._count?.projects ?? 0}</td>
                  <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(client)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(client)}
                      className="inline-flex items-center gap-1 rounded-md border border-rose-200 px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">
                {editingClient ? 'Edit Client' : 'New Client'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {limitError && (
              <div className="mb-4 rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-2">
                <div className="flex items-start gap-2 font-medium">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>{limitError}</span>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleUpgradeAndRetry}
                  className="inline-flex items-center gap-1.5 rounded-md bg-amber-500 hover:bg-amber-600 text-white font-semibold px-3 py-1.5 text-xs cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Upgrade to Pro &amp; Retry
                </button>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Client Name
                </label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="Northwind Studio"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="billing@northwind.invalid"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Phone (optional)
                </label>
                <input
                  type="text"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+1 555-0100"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Hourly Rate ($)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={form.rateMajor}
                    onChange={(e) => setForm({ ...form, rateMajor: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Currency (ISO)
                  </label>
                  <input
                    type="text"
                    maxLength={3}
                    required
                    value={form.currency}
                    onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingClient ? 'Save Changes' : 'Create Client'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
