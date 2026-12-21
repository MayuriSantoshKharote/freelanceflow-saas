import { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import {
  FolderKanban,
  Clock,
  CheckCircle2,
  Circle,
  AlertTriangle,
  Receipt,
  DollarSign,
  CalendarClock,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateShort, formatHours, formatMoney } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function DashboardPage() {
  const { dataVersion, bumpDataVersion, showToast } = useAuth();
  const [summary, setSummary] = useState(null);
  const [financials, setFinancials] = useState(null);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      const [dashRes, finRes] = await Promise.all([
        apiRequest('/api/dashboard/summary'),
        apiRequest('/api/analytics/financials'),
      ]);
      setSummary(dashRes);
      setFinancials(finRes);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard, dataVersion]);

  const handleCompleteTask = async (taskId) => {
    try {
      await apiRequest(`/api/tasks/${taskId}`, {
        method: 'PATCH',
        body: { isCompleted: true },
      });
      bumpDataVersion();
      showToast('success', 'Task marked completed.');
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const chartData = (financials?.monthly || []).map((row) => ({
    month: row.month,
    Invoiced: Number((row.invoicedMinor / 100).toFixed(2)),
    Paid: Number((row.paidMinor / 100).toFixed(2)),
    Outstanding: Number((row.outstandingMinor / 100).toFixed(2)),
  }));

  if (loading) {
    return <div className="text-sm text-slate-500 py-8">Loading dashboard metrics...</div>;
  }

  const kpis = [
    {
      label: 'Active Projects',
      value: summary?.activeProjectsCount ?? 0,
      sub: 'Currently in progress',
      icon: FolderKanban,
      tone: 'text-indigo-600 bg-indigo-50',
    },
    {
      label: 'Pending / Outstanding',
      value: formatMoney(financials?.summary?.totalOutstandingMinor ?? 0),
      sub: `${summary?.pendingInvoices?.count ?? 0} issued invoice(s)`,
      icon: Receipt,
      tone: 'text-amber-600 bg-amber-50',
    },
    {
      label: 'Paid Revenue',
      value: formatMoney(financials?.summary?.totalPaidMinor ?? 0),
      sub: `${summary?.paidInvoices?.count ?? 0} paid receipt(s)`,
      icon: DollarSign,
      tone: 'text-emerald-600 bg-emerald-50',
    },
    {
      label: 'Unbilled Value',
      value: formatMoney(financials?.summary?.totalUnbilledMinor ?? 0),
      sub: 'Ready to invoice',
      icon: Clock,
      tone: 'text-sky-600 bg-sky-50',
    },
    {
      label: 'Upcoming Deadlines',
      value: summary?.upcomingDeadlines?.length ?? 0,
      sub: 'Incomplete dated tasks',
      icon: CalendarClock,
      tone: 'text-rose-600 bg-rose-50',
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
        <p className="text-sm text-slate-500">
          Overview of active projects, invoice totals, burn rates, and deadlines.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
        {kpis.map(({ label, value, sub, icon: Icon, tone }) => (
          <div
            key={label}
            className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex items-start justify-between gap-3"
          >
            <div>
              <div className="text-xs font-medium text-slate-500">{label}</div>
              <div className="text-xl font-bold text-slate-900 mt-1 tabular-nums">{value}</div>
              <div className="text-[11px] text-slate-400 mt-1">{sub}</div>
            </div>
            <div className={`p-2 rounded-lg shrink-0 ${tone}`}>
              <Icon className="h-4 w-4" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Monthly Invoiced vs. Paid Receipts vs. Outstanding
              </h2>
              <p className="text-xs text-slate-500">
                Issued totals and paid receipts are tracked separately (USD).
              </p>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="h-64 flex items-center justify-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg">
              No invoices yet. Issue an invoice to see monthly totals here.
            </div>
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} tickFormatter={(v) => `$${v}`} />
                  <Tooltip formatter={(val) => `$${Number(val).toFixed(2)}`} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="Invoiced" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Paid" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="Outstanding" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col">
          <h2 className="text-sm font-semibold text-slate-900">Project Budget Burn Rate</h2>
          <p className="text-xs text-slate-500 mb-4">
            Logged billable value vs. active project budget.
          </p>

          {(summary?.activeProjects || []).length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400 border border-dashed border-slate-200 rounded-lg p-6 text-center">
              No active projects yet. Add one from Projects or load sample data.
            </div>
          ) : (
            <div className="space-y-4 overflow-y-auto max-h-72 pr-1">
              {summary.activeProjects.map((project) => {
                const pct = Math.min(100, project.burnRatePercent || 0);
                return (
                  <div key={project.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="font-semibold text-slate-800 truncate">{project.title}</div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {project.isOverBudget && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-semibold text-[10px]">
                            <AlertTriangle className="h-3 w-3" />
                            Over
                          </span>
                        )}
                        <span className="font-mono font-semibold text-slate-700">
                          {project.burnRatePercent}%
                        </span>
                      </div>
                    </div>

                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all ${
                          project.isOverBudget
                            ? 'bg-rose-500'
                            : project.burnRatePercent >= 80
                            ? 'bg-amber-500'
                            : 'bg-indigo-600'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    <div className="flex justify-between text-[11px] text-slate-500 tabular-nums">
                      <span>
                        {formatMoney(project.totalLoggedAmountMinor, project.client?.currency)} logged (
                        {formatHours(project.totalSeconds)})
                      </span>
                      <span>
                        Budget {formatMoney(project.budgetMinor, project.client?.currency)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Upcoming Deadlines</h2>
            <p className="text-xs text-slate-500">
              Incomplete tasks ordered by due date. Click to mark complete.
            </p>
          </div>
        </div>

        {(summary?.upcomingDeadlines || []).length === 0 ? (
          <div className="text-sm text-slate-400 py-6 text-center border border-dashed border-slate-200 rounded-lg">
            No pending deadlines.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {summary.upcomingDeadlines.map((task) => (
              <div
                key={task.id}
                className="py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg"
              >
                <button
                  type="button"
                  onClick={() => handleCompleteTask(task.id)}
                  className="flex items-center gap-3 text-left group cursor-pointer min-w-0"
                >
                  <Circle className="h-4 w-4 text-slate-400 group-hover:hidden shrink-0" />
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 hidden group-hover:block shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-800 truncate">{task.title}</div>
                    <div className="text-xs text-slate-500 truncate">{task.project?.title}</div>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {task.isOverdue && (
                    <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 text-[11px] font-semibold">
                      Overdue
                    </span>
                  )}
                  <span className="text-xs font-mono text-slate-600">
                    {formatDateShort(task.dueDate)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
