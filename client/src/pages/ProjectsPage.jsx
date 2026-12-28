import { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Circle,
  Trash2,
  AlertTriangle,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateShort, formatHours, formatMoney } from '../lib/format';
import { useAuth } from '../context/AuthContext';

export default function ProjectsPage() {
  const { dataVersion, bumpDataVersion, showToast } = useAuth();
  const [projects, setProjects] = useState([]);
  const [clients, setClients] = useState([]);
  const [tasksByProject, setTasksByProject] = useState({});
  const [expandedIds, setExpandedIds] = useState({});

  const [statusFilter, setStatusFilter] = useState('');
  const [clientFilter, setClientFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [projForm, setProjForm] = useState({
    clientId: '',
    title: '',
    description: '',
    budgetMajor: '500.00',
  });
  const [newTaskForms, setNewTaskForms] = useState({});

  const fetchData = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (clientFilter) params.set('clientId', clientFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';

      const [projRes, clientRes, taskRes] = await Promise.all([
        apiRequest(`/api/projects${qs}`),
        apiRequest('/api/clients'),
        apiRequest('/api/tasks'),
      ]);

      setProjects(projRes.projects || []);
      const clientList = clientRes.clients || [];
      setClients(clientList);
      setProjForm((prev) => ({
        ...prev,
        clientId: prev.clientId || clientList[0]?.id || '',
      }));

      const grouped = {};
      for (const t of taskRes.tasks || []) {
        if (!grouped[t.projectId]) grouped[t.projectId] = [];
        grouped[t.projectId].push(t);
      }
      setTasksByProject(grouped);
    } catch (err) {
      showToast('error', err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, clientFilter, showToast]);

  useEffect(() => {
    fetchData();
  }, [fetchData, dataVersion]);

  const handleCreateProject = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/projects', {
        method: 'POST',
        body: {
          clientId: projForm.clientId,
          title: projForm.title.trim(),
          description: projForm.description.trim() || null,
          budgetMinor: Math.max(0, Math.round(Number(projForm.budgetMajor) * 100)),
        },
      });
      setModalOpen(false);
      setProjForm((prev) => ({ ...prev, title: '', description: '', budgetMajor: '500.00' }));
      bumpDataVersion();
      showToast('success', 'Project created.');
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleToggleProjectStatus = async (project) => {
    const nextStatus = project.status === 'ACTIVE' ? 'COMPLETED' : 'ACTIVE';
    try {
      await apiRequest(`/api/projects/${project.id}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      bumpDataVersion();
      showToast('success', `Project marked ${nextStatus}.`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleDeleteProject = async (project) => {
    try {
      await apiRequest(`/api/projects/${project.id}`, { method: 'DELETE' });
      bumpDataVersion();
      showToast('success', `Deleted project "${project.title}".`);
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleAddTask = async (e, projectId) => {
    e.preventDefault();
    const draft = newTaskForms[projectId] || { title: '', dueDate: '' };
    if (!draft.title?.trim()) return;
    try {
      await apiRequest('/api/tasks', {
        method: 'POST',
        body: {
          projectId,
          title: draft.title.trim(),
          dueDate: draft.dueDate || null,
        },
      });
      setNewTaskForms((prev) => ({ ...prev, [projectId]: { title: '', dueDate: '' } }));
      bumpDataVersion();
      showToast('success', 'Task added.');
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleToggleTask = async (task) => {
    try {
      await apiRequest(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: { isCompleted: !task.isCompleted },
      });
      bumpDataVersion();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  const handleDeleteTask = async (taskId) => {
    try {
      await apiRequest(`/api/tasks/${taskId}`, { method: 'DELETE' });
      bumpDataVersion();
    } catch (err) {
      showToast('error', err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Projects &amp; Tasks</h1>
          <p className="text-sm text-slate-500">
            Track project budgets, billed vs. unbilled burn rates, and deliverable tasks.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setModalOpen(true)}
          disabled={clients.length === 0}
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold px-4 py-2 disabled:opacity-50 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          New Project
        </button>
      </div>

      <div className="flex flex-wrap gap-3 bg-white p-3 rounded-xl border border-slate-200">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          <option value="ACTIVE">Active</option>
          <option value="COMPLETED">Completed</option>
        </select>

        <select
          value={clientFilter}
          onChange={(e) => setClientFilter(e.target.value)}
          className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm bg-white"
        >
          <option value="">All Clients</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="text-sm text-slate-500">Loading projects...</div>
      ) : projects.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
          {clients.length === 0
            ? 'Create a client first before adding projects.'
            : 'No projects match the current filter.'}
        </div>
      ) : (
        <div className="space-y-4">
          {projects.map((project) => {
            const expanded = !!expandedIds[project.id];
            const projectTasks = tasksByProject[project.id] || [];
            const taskDraft = newTaskForms[project.id] || { title: '', dueDate: '' };
            const pct = Math.min(100, project.burnRatePercent || 0);

            return (
              <div
                key={project.id}
                className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
              >
                <div className="p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-bold text-slate-900">{project.title}</h2>
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                            project.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}
                        >
                          {project.status}
                        </span>
                        {project.isOverBudget && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                            <AlertTriangle className="h-3 w-3" />
                            Over Budget
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-1">
                        Client: <span className="font-medium text-slate-700">{project.client?.name}</span>
                        {project.description ? ` · ${project.description}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleProjectStatus(project)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        {project.status === 'ACTIVE' ? 'Mark Completed' : 'Reopen'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProject(project)}
                        className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50 cursor-pointer"
                        title="Delete project"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs bg-slate-50 rounded-lg p-3 border border-slate-100">
                    <div>
                      <div className="text-slate-500">Budget</div>
                      <div className="font-semibold font-mono text-slate-900 mt-0.5">
                        {formatMoney(project.budgetMinor, project.client?.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Logged ({formatHours(project.totalSeconds)})</div>
                      <div className="font-semibold font-mono text-slate-900 mt-0.5">
                        {formatMoney(project.totalLoggedAmountMinor, project.client?.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Billed / Unbilled</div>
                      <div className="font-mono text-slate-700 mt-0.5">
                        {formatMoney(project.billedAmountMinor, project.client?.currency)} /{' '}
                        {formatMoney(project.unbilledAmountMinor, project.client?.currency)}
                      </div>
                    </div>
                    <div>
                      <div className="flex justify-between text-slate-500 mb-1">
                        <span>Burn Rate</span>
                        <span className="font-mono font-semibold text-slate-800">
                          {project.burnRatePercent}%
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${
                            project.isOverBudget ? 'bg-rose-500' : 'bg-indigo-600'
                          }`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIds((prev) => ({ ...prev, [project.id]: !prev[project.id] }))
                    }
                    className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800 cursor-pointer"
                  >
                    {expanded ? (
                      <ChevronDown className="h-4 w-4" />
                    ) : (
                      <ChevronRight className="h-4 w-4" />
                    )}
                    Tasks ({projectTasks.length})
                  </button>
                </div>

                {expanded && (
                  <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4 space-y-3">
                    <form
                      onSubmit={(e) => handleAddTask(e, project.id)}
                      className="flex flex-wrap gap-2"
                    >
                      <input
                        type="text"
                        required
                        value={taskDraft.title}
                        onChange={(e) =>
                          setNewTaskForms((prev) => ({
                            ...prev,
                            [project.id]: { ...taskDraft, title: e.target.value },
                          }))
                        }
                        placeholder="New task title..."
                        className="flex-1 min-w-[200px] bg-white rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                      <input
                        type="date"
                        value={taskDraft.dueDate}
                        onChange={(e) =>
                          setNewTaskForms((prev) => ({
                            ...prev,
                            [project.id]: { ...taskDraft, dueDate: e.target.value },
                          }))
                        }
                        className="bg-white rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 text-xs font-semibold cursor-pointer"
                      >
                        Add Task
                      </button>
                    </form>

                    {projectTasks.length === 0 ? (
                      <div className="text-xs text-slate-400">No tasks added yet.</div>
                    ) : (
                      <div className="space-y-1.5">
                        {projectTasks.map((task) => (
                          <div
                            key={task.id}
                            className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm"
                          >
                            <button
                              type="button"
                              onClick={() => handleToggleTask(task)}
                              className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                            >
                              {task.isCompleted ? (
                                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                              ) : (
                                <Circle className="h-4 w-4 text-slate-400 shrink-0" />
                              )}
                              <span
                                className={`truncate ${
                                  task.isCompleted ? 'line-through text-slate-400' : 'text-slate-800'
                                }`}
                              >
                                {task.title}
                              </span>
                            </button>

                            <div className="flex items-center gap-3 shrink-0">
                              {task.dueDate && (
                                <span className="text-xs font-mono text-slate-500">
                                  {formatDateShort(task.dueDate)}
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteTask(task.id)}
                                className="text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-40 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-xl border border-slate-200">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">New Project</h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Client</label>
                <select
                  required
                  value={projForm.clientId}
                  onChange={(e) => setProjForm({ ...projForm, clientId: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatMoney(c.defaultRateMinor, c.currency)}/hr)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Project Title
                </label>
                <input
                  type="text"
                  required
                  value={projForm.title}
                  onChange={(e) => setProjForm({ ...projForm, title: e.target.value })}
                  placeholder="Website Redesign"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Description (optional)
                </label>
                <textarea
                  rows={2}
                  value={projForm.description}
                  onChange={(e) => setProjForm({ ...projForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Budget ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={projForm.budgetMajor}
                  onChange={(e) => setProjForm({ ...projForm, budgetMajor: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 text-sm font-semibold cursor-pointer"
                >
                  Create Project
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
