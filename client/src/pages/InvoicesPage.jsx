import { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  Download,
  ExternalLink,
  CheckCircle2,
  Ban,
  Sparkles,
  AlertTriangle,
  Receipt,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile, getApiUrl } from '../lib/api';
import { formatDateShort, formatHours, formatMoney } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function InvoicesPage() {
  const { user, dataVersion, bumpDataVersion, toggleDemoPlan, showToast } = useAuth();
  const [clients, setClients] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);

  // Invoice Wizard state
  const [clientId, setClientId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [issuing, setIssuing] = useState(false);

  const [proGateInvoice, setProGateInvoice] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [voidReason, setVoidReason] = useState('');

  const fetchInvoicesAndClients = useCallback(async () => {
    try {
      const [invRes, clientRes] = await Promise.all([
        apiRequest('/api/invoices'),
        apiRequest('/api/clients'),
      ]);
      setInvoices(invRes.invoices || []);
      const clientList = clientRes.clients || [];
      setClients(clientList);
      setClientId((prev) => prev || clientList[0]?.id || '');
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchInvoicesAndClients();
  }, [fetchInvoicesAndClients, dataVersion]);

  const fetchPreview = useCallback(async () => {
    if (!clientId) {
      setPreview(null);
      return;
    }
    setPreviewLoading(true);
    try {
      const params = new URLSearchParams({ clientId });
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      const res = await apiRequest(`/api/invoices/preview?${params.toString()}`);
      setPreview(res);
      setIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      setPreview(null);
      showToast('error', err.message);
    } finally {
      setPreviewLoading(false);
    }
  }, [clientId, fromDate, toDate, showToast]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview, dataVersion]);

  const handleIssueInvoice = async () => {
    if (!clientId || !preview || preview.lines.length === 0) return;
    setIssuing(true);
    try {
      const res = await apiRequest('/api/invoices', {
        method: 'POST',
        body: {
          clientId,
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
          idempotencyKey,
          notes: notes.trim() || null,
        },
      });
      setNotes('');
      setIdempotencyKey(crypto.randomUUID());
      bumpDataVersion();
      showToast(
        'success',
        `Issued ${res.invoice.invoiceNumber} (${formatMoney(
          res.invoice.totalMinor,
          res.invoice.currency
        )}).`
      );
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setIssuing(false);
    }
  };

  const handleMarkPaid = async (invoice) => {
    try {
      await apiRequest(`/api/invoices/${invoice.id}/mark-paid`, { method: 'POST' });
      bumpDataVersion();
      showToast('success', `${invoice.invoiceNumber} marked PAID.`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleConfirmVoid = async (e) => {
    e.preventDefault();
    if (!voidTarget) return;
    try {
      await apiRequest(`/api/invoices/${voidTarget.id}/void`, {
        method: 'POST',
        body: { reason: voidReason.trim() || 'Voided by owner' },
      });
      setVoidTarget(null);
      setVoidReason('');
      bumpDataVersion();
      showToast('info', `${voidTarget.invoiceNumber} voided.`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleDownloadPdf = async (invoice) => {
    setProGateInvoice(null);
    try {
      await downloadProtectedFile(
        `/api/invoices/${invoice.id}/pdf`,
        `${invoice.invoiceNumber}.pdf`
      );
      showToast('success', `Downloaded ${invoice.invoiceNumber}.pdf`);
    } catch (err) {
      if (err.status === 403) {
        setProGateInvoice(invoice);
      } else {
        showToast('error', err.message);
      }
    }
  };

  const handleUpgradeAndDownload = async () => {
    if (!proGateInvoice) return;
    try {
      await toggleDemoPlan('PRO');
      await downloadProtectedFile(
        `/api/invoices/${proGateInvoice.id}/pdf`,
        `${proGateInvoice.invoiceNumber}.pdf`
      );
      setProGateInvoice(null);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Invoices</h1>
        <p className="text-sm text-slate-500">
          Preview unbilled time logs, issue invoices, and export printable HTML or Pro PDFs.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="h-4 w-4 text-indigo-600" />
            Create Invoice Wizard
          </h2>
          <span className="text-[11px] font-mono text-slate-400">
            Idempotency Key: {idempotencyKey.slice(0, 8)}...
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">1. Client</label>
            <select
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {clients.length === 0 ? (
                <option value="">No clients available</option>
              ) : (
                clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              2. From Date (opt)
            </label>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              To Date (opt)
            </label>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Invoice Notes (opt)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Net 15 - Thank you!"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div className="bg-slate-50 rounded-lg border border-slate-200 p-4">
          {previewLoading ? (
            <div className="text-xs text-slate-500">Loading unbilled preview...</div>
          ) : !preview || preview.lines.length === 0 ? (
            <div className="text-xs text-slate-500">
              No unbilled completed time logs match this client and date range.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-semibold text-slate-700">
                3. Preview ({preview.lines.length} unbilled item(s))
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-1.5 pr-3">Description</th>
                      <th className="py-1.5 px-3 text-right">Hours</th>
                      <th className="py-1.5 px-3 text-right">Rate</th>
                      <th className="py-1.5 pl-3 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70">
                    {preview.lines.map((line) => (
                      <tr key={line.timeLogId}>
                        <td className="py-1.5 pr-3 text-slate-800">{line.description}</td>
                        <td className="py-1.5 px-3 text-right font-mono">
                          {formatHours(line.seconds)}
                        </td>
                        <td className="py-1.5 px-3 text-right font-mono">
                          {formatMoney(line.rateMinor, preview.currency)}/hr
                        </td>
                        <td className="py-1.5 pl-3 text-right font-mono font-semibold">
                          {formatMoney(line.amountMinor, preview.currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                <div className="text-xs text-slate-500">{preview.taxNotice}</div>
                <div className="flex items-center gap-4">
                  <div className="text-sm font-bold text-slate-900 font-mono">
                    Total: {formatMoney(preview.totalMinor, preview.currency)}
                  </div>
                  <button
                    type="button"
                    disabled={issuing}
                    onClick={handleIssueInvoice}
                    className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {issuing ? 'Issuing...' : '4. Issue Invoice'}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {proGateInvoice && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-sm text-amber-900">
            <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold">
                PDF export for {proGateInvoice.invoiceNumber} requires a Pro plan
              </div>
              <div className="text-xs text-amber-800">
                Your current account is on the {user?.plan} tier. Printable HTML is free, or toggle
                to Pro (Demo) to download server-rendered PDFs.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleUpgradeAndDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white font-semibold text-xs px-3.5 py-2 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Upgrade to Pro &amp; Download PDF
          </button>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-x-auto">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading invoices...</div>
        ) : invoices.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No invoices yet. Select a client above to preview and issue your first invoice.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Client</th>
                <th className="py-3 px-4">Issued</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Total</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-slate-50">
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900">
                    <div className="flex items-center gap-1.5">
                      <FileText className="h-4 w-4 text-slate-400" />
                      {inv.invoiceNumber}
                    </div>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{inv.client?.name}</td>
                  <td className="py-3 px-4 font-mono text-xs text-slate-600">
                    <div>{formatDateShort(inv.issuedAt)}</div>
                    {inv.paidAt && (
                      <div className="text-emerald-600">Paid {formatDateShort(inv.paidAt)}</div>
                    )}
                    {inv.voidedAt && (
                      <div className="text-rose-600">Voided {formatDateShort(inv.voidedAt)}</div>
                    )}
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded text-xs font-semibold ${
                        inv.status === 'PAID'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : inv.status === 'VOID'
                          ? 'bg-rose-50 text-rose-700 border border-rose-200'
                          : 'bg-amber-50 text-amber-700 border border-amber-200'
                      }`}
                    >
                      {inv.status}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-mono font-bold text-slate-900">
                    {formatMoney(inv.totalMinor, inv.currency)}
                  </td>
                  <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                    {inv.status === 'ISSUED' && (
                      <>
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(inv)}
                          className="inline-flex items-center gap-1 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-xs font-semibold cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Mark Paid
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setVoidTarget(inv);
                            setVoidReason('');
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50 px-2.5 py-1 text-xs font-medium cursor-pointer"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Void
                        </button>
                      </>
                    )}

                    <a
                      href={getApiUrl(`/api/invoices/${inv.id}/html`)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      HTML
                    </a>

                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(inv)}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {voidTarget && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <h2 className="text-lg font-bold text-slate-900">
              Void {voidTarget.invoiceNumber}
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Voiding marks this invoice VOID with an explicit audit reason while preserving its
              immutable line history.
            </p>
            <form onSubmit={handleConfirmVoid} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Audit Reason
                </label>
                <input
                  type="text"
                  required
                  value={voidReason}
                  onChange={(e) => setVoidReason(e.target.value)}
                  placeholder="Client requested cancellation"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setVoidTarget(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-rose-600 hover:bg-rose-700 text-white px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  Confirm Void
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
