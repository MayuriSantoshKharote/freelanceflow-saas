import { useCallback, useEffect, useState } from 'react';
import { Plus, Pencil, Trash2, AlertCircle, Lock, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateShort, formatDuration, formatHours, formatMoney } from '../lib/format';
import { useAuth } from '../context/AuthContext';

function yesterdayIsoDate() {
  return new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
}

export default function TimeLogsPage() {
  const { dataVersion, bumpDataVersion, showToast } = useAuth();
  const [logs, setLogs] = useState([]);
  const [projects, setProjects] = useState([]);
  const [clients, setClients] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);

  const [entryMode, setEntryMode] = useState('duration');
  const [form, setForm] = useState({
    projectId: '',
    taskId: '',
    description: '',
    date: yesterdayIsoDate(),
    hours: '1',
    minutes: '30',
    startedAt: '',
    endedAt: '',
  });
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [filters, setFilters] = useState({
    projectId: '',
    clientId: '',
    billed: '',
    from: '',
    to: '',
  });

  const [editingLog, setEditingLog] = useState(null);
  const [editForm, setEditForm] = useState({ description: '', durationMinutes: '60' });

  const fetchData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filters.projectId) params.set('projectId', filters.projectId);
      if (filters.clientId) params.set('clientId', filters.clientId);
      if (filters.billed) params.set('billed', filters.billed);
      if (filters.from) params.set('from', filters.from);
      if (filters.to) params.set('to', filters.to);
      const qs = params.toString() ? `?${params.toString()}` : '';

      const [logsRes, projRes, clientRes, taskRes] = await Promise.all([
        apiRequest(`/api/time-logs${qs}`),
        apiRequest('/api/projects'),
        apiRequest('/api/clients'),
        apiRequest('/api/tasks'),
      ]);

      setLogs(logsRes.timeLogs || []);
      const projList = projRes.projects || [];
      setProjects(projList);
      setClients(clientRes.clients || []);
      setTasks(taskRes.tasks || []);

      setForm((prev) => ({
        ...prev,
        projectId: prev.projectId || projList[0]?.id || '',
      }));
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [filters, showToast]);

  useEffect(() => {
    fetchData();
  }, [fetchData, dataVersion]);

  const projectTasks = tasks.filter((t) => t.projectId === form.projectId);

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setSubmitting(true);

    try {
      const payload = {
        projectId: form.projectId,
        taskId: form.taskId || null,
        description: form.description.trim() || null,
      };

      if (entryMode === 'duration') {
        const totalMins = Math.round(Number(form.hours || 0) * 60 + Number(form.minutes || 0));
        if (!Number.isFinite(totalMins) || totalMins <= 0) {
          setFormError('Duration must be greater than 0 minutes.');
          setSubmitting(false);
          return;
        }
        payload.date = form.date;
        payload.durationMinutes = totalMins;
      } else {
        if (!form.startedAt || !form.endedAt) {
          setFormError('Both start and end timestamps are required.');
          setSubmitting(false);
          return;
        }
        payload.startedAt = new Date(form.startedAt).toISOString();
        payload.endedAt = new Date(form.endedAt).toISOString();
      }

      await apiRequest('/api/time-logs', {
        method: 'POST',
        body: payload,
      });

      setForm((prev) => ({ ...prev, description: '', taskId: '' }));
      bumpDataVersion();
      showToast('success', 'Manual time entry logged.');
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (log) => {
    setEditingLog(log);
    setEditForm({
      description: log.description || '',
      durationMinutes: String(Math.max(1, Math.round(log.durationSeconds / 60))),
    });
  };

  const handleEditSave = async (e) => {
    e.preventDefault();
    if (!editingLog) return;
    try {
      await apiRequest(`/api/time-logs/${editingLog.id}`, {
        method: 'PATCH',
        body: {
          description: editForm.description.trim() || null,
          durationMinutes: Number(editForm.durationMinutes),
        },
      });
      setEditingLog(null);
      bumpDataVersion();
      showToast('success', 'Time log updated.');
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleDelete = async (logId) => {
    try {
      await apiRequest(`/api/time-logs/${logId}`, { method: 'DELETE' });
      bumpDataVersion();
      showToast('success', 'Time log deleted.');
    } catch (err) {
      showToast('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Time Tracker &amp; Logs</h1>
        <p className="text-sm text-slate-500">
          Log manual hours or review entries recorded from the stopwatch.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <Plus className="h-4 w-4 text-indigo-600" />
            Manual Time Entry
          </h2>

          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50 text-xs">
            <button
              type="button"
              onClick={() => {
                setEntryMode('duration');
                setFormError('');
              }}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                entryMode === 'duration'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              Date + Hours/Minutes
            </button>
            <button
              type="button"
              onClick={() => {
                setEntryMode('range');
                setFormError('');
              }}
              className={`px-3 py-1 rounded-md font-medium cursor-pointer ${
                entryMode === 'range'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500'
              }`}
            >
              Start / End Timestamps
            </button>
          </div>
        </div>

        {formError && (
          <div className="flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{formError}</span>
          </div>
        )}

        <form onSubmit={handleManualSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-600 mb-1">Project</label>
            <select
              required
              value={form.projectId}
              onChange={(e) => setForm({ ...form, projectId: e.target.value, taskId: '' })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {projects.length === 0 ? (
                <option value="">No projects available</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} ({p.client?.name})
                  </option>
                ))
              )}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">
              Task (optional)
            </label>
            <select
              value={form.taskId}
              onChange={(e) => setForm({ ...form, taskId: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">None</option>
              {projectTasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          {entryMode === 'duration' ? (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(e) => setForm({ ...form, date: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Hours</label>
                  <input
                    type="number"
                    min="0"
                    max="24"
                    value={form.hours}
                    onChange={(e) => setForm({ ...form, hours: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mins</label>
                  <input
                    type="number"
                    min="0"
                    max="59"
                    value={form.minutes}
                    onChange={(e) => setForm({ ...form, minutes: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-sm"
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Started At
                </label>
                <input
                  type="datetime-local"
                  required
                  value={form.startedAt}
                  onChange={(e) => setForm({ ...form, startedAt: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Ended At</label>
                <input
                  type="datetime-local"
                  required
                  value={form.endedAt}
                  onChange={(e) => setForm({ ...form, endedAt: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                />
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Description</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Work summary..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="md:col-span-6 flex justify-end">
            <button
              type="submit"
              disabled={submitting || !form.projectId}
              className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Logging...' : 'Log Time Entry'}
            </button>
          </div>
        </form>
      </div>

      <div className="flex flex-wrap gap-3 bg-white p-3 rounded-xl border border-slate-200 text-sm">
        <select
          value={filters.clientId}
          onChange={(e) => setFilters({ ...filters, clientId: e.target.value })}
          className="rounded-lg border border-slate-200 px-3 py-1.5 bg-white"
        >
          <option value="">All Clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={filters.projectId}
          onChange={(e) => setFilters({ ...filters, projectId: e.target.value })}
          className="rounded-lg border border-slate-200 px-3 py-1.5 bg-white"
        >
          <option value="">All Projects</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title}
            </option>
          ))}
        </select>

        <select
          value={filters.billed}
          onChange={(e) => setFilters({ ...filters, billed: e.target.value })}
          className="rounded-lg border border-slate-200 px-3 py-1.5 bg-white"
        >
          <option value="">All Billing States</option>
          <option value="false">Unbilled</option>
          <option value="true">Billed</option>
        </select>

        <input
          type="date"
          value={filters.from}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5"
          aria-label="From date"
        />
        <input
          type="date"
          value={filters.to}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5"
          aria-label="To date"
        />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-x-auto">
        {loading ? (
          <div className="p-6 text-sm text-slate-500">Loading time logs...</div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            No time logs yet. Start the timer in the header or add an entry above.
          </div>
        ) : (
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Project / Task</th>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4">Duration</th>
                <th className="py-3 px-4">Rate Snapshot</th>
                <th className="py-3 px-4">Amount</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.map((log) => {
                const isBilled = log.invoiceId !== null;
                return (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatDateShort(log.startedAt)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{log.project?.title}</div>
                      <div className="text-xs text-slate-500">
                        {log.project?.client?.name}
                        {log.task ? ` · ${log.task.title}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 max-w-xs truncate">
                      {log.description || '—'}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-800 whitespace-nowrap">
                      {formatDuration(log.durationSeconds)}{' '}
                      <span className="text-xs text-slate-400">
                        ({formatHours(log.durationSeconds)})
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {formatMoney(log.hourlyRateMinorSnapshot, log.currencySnapshot)}/hr
                    </td>
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {formatMoney(log.amountMinor, log.currencySnapshot)}
                    </td>
                    <td className="py-3 px-4">
                      {isBilled ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold">
                          <Lock className="h-3 w-3" />
                          Billed
                        </span>
                      ) : (
                        <span className="inline-flex px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold">
                          Unbilled
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={isBilled}
                        onClick={() => openEditModal(log)}
                        title={isBilled ? 'Billed logs are immutable' : 'Edit time log'}
                        className="inline-flex items-center rounded border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={isBilled}
                        onClick={() => handleDelete(log.id)}
                        title={isBilled ? 'Billed logs are immutable' : 'Delete time log'}
                        className="inline-flex items-center rounded border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {editingLog && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">Edit Time Log</h2>
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleEditSave} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Duration (minutes)
                </label>
                <input
                  type="number"
                  min="1"
                  required
                  value={editForm.durationMinutes}
                  onChange={(e) => setEditForm({ ...editForm, durationMinutes: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description
                </label>
                <input
                  type="text"
                  value={editForm.description}
                  onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingLog(null)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 text-white px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
