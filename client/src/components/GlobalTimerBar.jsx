import { useCallback, useEffect, useState } from 'react';
import { Play, Square, Trash2, Clock } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { computeLiveAmountMinor, formatDuration, formatMoney } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function GlobalTimerBar() {
  const { user, dataVersion, bumpDataVersion, showToast } = useAuth();
  const cacheKey = user ? `ff_timer_cache_${user.id}` : null;

  // localStorage is just for UI fallback; server startedAt is source of truth
  const [activeTimer, setActiveTimer] = useState(() => {
    if (!cacheKey) return null;
    try {
      const cached = localStorage.getItem(cacheKey);
      return cached ? JSON.parse(cached) : null;
    } catch {
      return null;
    }
  });
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const syncTimerAndOptions = useCallback(async () => {
    if (!user) return;
    try {
      const [timerRes, projRes, taskRes] = await Promise.all([
        apiRequest('/api/timer/active'),
        apiRequest('/api/projects?status=ACTIVE'),
        apiRequest('/api/tasks?isCompleted=false'),
      ]);

      if (timerRes.now) {
        const serverNow = new Date(timerRes.now).getTime();
        if (!Number.isNaN(serverNow)) {
          setClockOffsetMs(serverNow - Date.now());
        }
      }

      setActiveTimer(timerRes.activeTimer);
      if (cacheKey) {
        if (timerRes.activeTimer) {
          localStorage.setItem(cacheKey, JSON.stringify(timerRes.activeTimer));
        } else {
          localStorage.removeItem(cacheKey);
        }
      }

      if (timerRes.activeTimer) {
        setDescription(timerRes.activeTimer.description || '');
      }

      const activeProjects = projRes.projects || [];
      setProjects(activeProjects);
      setTasks(taskRes.tasks || []);

      setSelectedProjectId((prev) => {
        if (prev && activeProjects.some((p) => p.id === prev)) return prev;
        return activeProjects[0]?.id || '';
      });
    } catch {
      // Keep UI recovery cache if offline briefly
    }
  }, [user, cacheKey]);

  useEffect(() => {
    syncTimerAndOptions();
  }, [syncTimerAndOptions, dataVersion]);

  useEffect(() => {
    const onFocus = () => syncTimerAndOptions();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [syncTimerAndOptions]);

  useEffect(() => {
    if (!activeTimer) return undefined;
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [activeTimer]);

  const projectTasks = tasks.filter((t) => t.projectId === selectedProjectId);

  useEffect(() => {
    if (selectedTaskId && !projectTasks.some((t) => t.id === selectedTaskId)) {
      setSelectedTaskId('');
    }
  }, [selectedProjectId, tasks, selectedTaskId]);

  let elapsedSeconds = 0;
  if (activeTimer?.startedAt) {
    const startedMs = new Date(activeTimer.startedAt).getTime();
    if (!Number.isNaN(startedMs)) {
      elapsedSeconds = Math.max(0, Math.floor((nowMs + clockOffsetMs - startedMs) / 1000));
    }
  }

  const liveValueMinor = activeTimer
    ? computeLiveAmountMinor(elapsedSeconds, activeTimer.hourlyRateMinorSnapshot || 0)
    : 0;

  const handleStart = async (e) => {
    e.preventDefault();
    if (!selectedProjectId) {
      showToast('error', 'Create an active project before starting the timer.');
      return;
    }
    setBusy(true);
    try {
      const res = await apiRequest('/api/timer/start', {
        method: 'POST',
        body: {
          projectId: selectedProjectId,
          taskId: selectedTaskId || null,
          description: description.trim() || null,
        },
      });
      setActiveTimer(res.activeTimer);
      setNowMs(Date.now());
      if (cacheKey) localStorage.setItem(cacheKey, JSON.stringify(res.activeTimer));
      showToast('success', 'Server-authoritative timer started.');
    } catch (err) {
      showToast('error', err.message);
      await syncTimerAndOptions();
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      const res = await apiRequest('/api/timer/stop', {
        method: 'POST',
        body: { description: description.trim() || null },
      });
      setActiveTimer(null);
      setDescription('');
      if (cacheKey) localStorage.removeItem(cacheKey);
      bumpDataVersion();
      showToast(
        'success',
        `Logged ${formatDuration(res.timeLog.durationSeconds)} (${formatMoney(
          res.timeLog.amountMinor,
          res.timeLog.currencySnapshot
        )}).`
      );
    } catch (err) {
      showToast('error', err.message);
      await syncTimerAndOptions();
    } finally {
      setBusy(false);
    }
  };

  const handleDiscard = async () => {
    setBusy(true);
    try {
      await apiRequest('/api/timer/active', { method: 'DELETE' });
      setActiveTimer(null);
      setDescription('');
      if (cacheKey) localStorage.removeItem(cacheKey);
      showToast('info', 'Active timer discarded.');
    } catch (err) {
      showToast('error', err.message);
      await syncTimerAndOptions();
    } finally {
      setBusy(false);
    }
  };

  if (activeTimer) {
    return (
      <div className="flex flex-wrap items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex-1 min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-emerald-900 truncate">
              {activeTimer.project?.title || 'Active Project'}
              {activeTimer.task ? ` · ${activeTimer.task.title}` : ''}
            </div>
            <div className="text-[11px] text-emerald-700 truncate">
              {activeTimer.project?.client?.name || ''} ·{' '}
              {formatMoney(activeTimer.hourlyRateMinorSnapshot, activeTimer.currencySnapshot)}/hr
            </div>
          </div>
        </div>

        <input
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What are you working on?"
          className="flex-1 min-w-[160px] bg-white border border-emerald-200 rounded-md px-2.5 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />

        <div className="flex items-center gap-3 ml-auto">
          <div className="text-right">
            <div className="font-mono text-sm font-bold text-emerald-950 tabular-nums">
              {formatDuration(elapsedSeconds)}
            </div>
            <div className="text-[11px] font-medium text-emerald-700 tabular-nums">
              {formatMoney(liveValueMinor, activeTimer.currencySnapshot)}
            </div>
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleStop}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Stop & Log
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={handleDiscard}
            title="Discard running timer"
            className="inline-flex items-center justify-center rounded-md border border-slate-300 bg-white p-1.5 text-slate-600 hover:text-rose-600 hover:border-rose-300 disabled:opacity-50 cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleStart}
      className="flex flex-wrap items-center gap-2 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 flex-1 min-w-0"
    >
      <Clock className="h-4 w-4 text-slate-400 shrink-0 hidden sm:block" />

      <select
        value={selectedProjectId}
        onChange={(e) => setSelectedProjectId(e.target.value)}
        aria-label="Timer project"
        className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-800 max-w-[180px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        {projects.length === 0 ? (
          <option value="">No active projects</option>
        ) : (
          projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.client?.name})
            </option>
          ))
        )}
      </select>

      <select
        value={selectedTaskId}
        onChange={(e) => setSelectedTaskId(e.target.value)}
        aria-label="Timer task"
        disabled={projectTasks.length === 0}
        className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs text-slate-700 max-w-[150px] disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      >
        <option value="">No task</option>
        {projectTasks.map((t) => (
          <option key={t.id} value={t.id}>
            {t.title}
          </option>
        ))}
      </select>

      <input
        type="text"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Quick timer note..."
        className="flex-1 min-w-[140px] bg-white border border-slate-200 rounded-md px-2.5 py-1 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
      />

      <button
        type="submit"
        disabled={busy || !selectedProjectId}
        className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer ml-auto"
      >
        <Play className="h-3.5 w-3.5 fill-current" />
        Start Timer
      </button>
    </form>
  );
}
