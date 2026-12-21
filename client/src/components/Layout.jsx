import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  FolderKanban,
  Clock,
  FileText,
  Sparkles,
  LogOut,
  Database,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import GlobalTimerBar from './GlobalTimerBar';

const navItems = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/clients', label: 'Clients', icon: Users },
  { to: '/projects', label: 'Projects & Tasks', icon: FolderKanban },
  { to: '/time-logs', label: 'Time Tracker', icon: Clock },
  { to: '/invoices', label: 'Invoices', icon: FileText },
];

export default function Layout({ children }) {
  const { user, logout, toggleDemoPlan, loadSampleData, toast, clearToast, showToast } =
    useAuth();
  const [loadingSample, setLoadingSample] = useState(false);
  const [togglingPlan, setTogglingPlan] = useState(false);

  const handleLoadSample = async () => {
    setLoadingSample(true);
    try {
      await loadSampleData();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoadingSample(false);
    }
  };

  const handleTogglePlan = async () => {
    setTogglingPlan(true);
    try {
      await toggleDemoPlan();
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setTogglingPlan(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 text-slate-900">
      <aside className="lg:w-64 bg-slate-900 text-slate-100 flex flex-col shrink-0">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <div className="text-base font-bold tracking-tight text-white flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-indigo-500 text-xs font-extrabold">
                FF
              </span>
              FreelanceFlow
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">Client · Time · Billing</div>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[11px] font-bold tracking-wide ${
              user?.plan === 'PRO'
                ? 'bg-amber-400/20 text-amber-300 border border-amber-400/40'
                : 'bg-slate-800 text-slate-300 border border-slate-700'
            }`}
          >
            {user?.plan || 'FREE'}
          </span>
        </div>

        <nav className="flex lg:flex-col gap-1 p-3 overflow-x-auto">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-colors ${
                  isActive
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto p-4 border-t border-slate-800 space-y-3 hidden lg:block">
          <div className="bg-slate-800/70 rounded-lg p-3 border border-slate-700/70">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">{user?.name}</div>
                <div className="text-[11px] text-slate-400 truncate">{user?.email}</div>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                  user?.plan === 'PRO'
                    ? 'bg-amber-400/20 text-amber-300'
                    : 'bg-slate-700 text-slate-300'
                }`}
              >
                {user?.plan}
              </span>
            </div>

            <button
              type="button"
              disabled={togglingPlan}
              onClick={handleTogglePlan}
              className="mt-3 w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-slate-700 hover:bg-slate-600 px-2.5 py-1.5 text-xs font-medium text-white disabled:opacity-50 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              Toggle Free / Pro (Demo)
            </button>
          </div>

          <button
            type="button"
            onClick={logout}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white border-b border-slate-200 px-4 lg:px-6 py-3 flex flex-wrap items-center gap-3 sticky top-0 z-20">
          <GlobalTimerBar />

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={loadingSample}
              onClick={handleLoadSample}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5" />
              {loadingSample ? 'Loading...' : 'Load Sample Data'}
            </button>

            <button
              type="button"
              disabled={togglingPlan}
              onClick={handleTogglePlan}
              className="lg:hidden inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              {user?.plan}
            </button>

            <button
              type="button"
              onClick={logout}
              className="lg:hidden inline-flex items-center rounded-lg border border-slate-200 p-1.5 text-slate-600 cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </header>

        {toast && (
          <div className="px-4 lg:px-6 pt-4">
            <div
              className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-sm ${
                toast.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : toast.type === 'info'
                  ? 'bg-slate-100 border-slate-200 text-slate-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <div className="flex items-center gap-2">
                {toast.type === 'error' ? (
                  <AlertCircle className="h-4 w-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                )}
                <span>{toast.message}</span>
              </div>
              <button
                type="button"
                onClick={clearToast}
                className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
