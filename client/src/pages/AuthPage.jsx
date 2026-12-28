import { useState } from 'react';
import { Rocket, Lock, Mail, User, AlertCircle, Sparkles } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

function generateLocalSecret() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export default function AuthPage() {
  const { login, register, loadSampleData } = useAuth();
  const [mode, setMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await register(name, email, password);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEvaluatorQuickStart = async () => {
    setError('');
    setSubmitting(true);
    try {
      const rand = generateLocalSecret().slice(0, 8);
      const demoEmail = `evaluator.${rand}@example.invalid`;
      const demoPassword = `Eval-${generateLocalSecret()}`;
      await register(`Evaluator ${rand.toUpperCase()}`, demoEmail, demoPassword);
      await loadSampleData();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid md:grid-cols-2 gap-6 items-stretch">
        <div className="bg-gradient-to-br from-indigo-600 to-slate-900 text-white rounded-2xl p-8 flex flex-col justify-between border border-indigo-500/30 shadow-xl">
          <div>
            <div className="inline-flex items-center gap-2 bg-white/10 border border-white/15 rounded-full px-3 py-1 text-xs font-semibold mb-6">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              FreelanceFlow
            </div>
            <h1 className="text-3xl font-bold tracking-tight">
              Clients, Time Tracking &amp; Invoicing
            </h1>
            <p className="mt-3 text-sm text-indigo-100 leading-relaxed">
              Manage your freelance clients, track project budgets and billable hours, and issue
              invoices from logged time.
            </p>
          </div>

          <div className="mt-8 bg-slate-950/50 border border-white/15 rounded-xl p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Rocket className="h-4 w-4 text-amber-300" />
              Quick Demo
            </div>
            <p className="mt-1.5 text-xs text-indigo-100 leading-relaxed">
              Creates a temporary Free-tier account and loads sample clients, projects, tasks, and
              unbilled time logs so you can test the app right away.
            </p>
            <button
              type="button"
              disabled={submitting}
              onClick={handleEvaluatorQuickStart}
              className="mt-4 w-full inline-flex items-center justify-center gap-2 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-semibold text-sm px-4 py-2.5 disabled:opacity-50 cursor-pointer transition-colors"
            >
              <Rocket className="h-4 w-4" />
              {submitting ? 'Setting up demo...' : 'Quick Start + Load Sample Data'}
            </button>
          </div>
        </div>

        <div className="bg-white rounded-2xl p-8 shadow-xl border border-slate-200 flex flex-col justify-center">
          <div className="flex border-b border-slate-200 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                mode === 'login'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError('');
              }}
              className={`pb-3 px-4 text-sm font-semibold border-b-2 transition-colors cursor-pointer ${
                mode === 'register'
                  ? 'border-indigo-600 text-indigo-600'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2.5 text-sm text-rose-700">
              <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Name
                </label>
                <div className="relative">
                  <User className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Alex Mercer"
                    className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Email Address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Password {mode === 'register' && <span className="text-slate-400">(min 8 chars)</span>}
              </label>
              <div className="relative">
                <Lock className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold text-sm py-2.5 disabled:opacity-50 cursor-pointer transition-colors"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'login'
                ? 'Sign In to Workspace'
                : 'Create Free Account'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
