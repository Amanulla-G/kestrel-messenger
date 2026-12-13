import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Lock, LogOut, X } from 'lucide-react';
import { OrviaMark } from './OrviaMark';

interface AppLockOverlayProps {
  mode: 'app' | 'chat' | 'privacy';
  chatTitle?: string;
  lockoutUntil: number;
  failedAttempts: number;
  onVerifyPasscode: (passcode: string) => Promise<boolean>;
  onCancel?: () => void;
  onSignOut?: () => Promise<void>;
}

export const AppLockOverlay: React.FC<AppLockOverlayProps> = ({
  mode,
  chatTitle,
  lockoutUntil,
  failedAttempts,
  onVerifyPasscode,
  onCancel,
  onSignOut,
}) => {
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const remainingCooldownSec = Math.max(0, Math.ceil((lockoutUntil - nowMs) / 1000));

  useEffect(() => {
    if (lockoutUntil <= Date.now()) return;
    const timer = setInterval(() => setNowMs(Date.now()), 500);
    return () => clearInterval(timer);
  }, [lockoutUntil]);

  if (mode === 'privacy') {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#080B0D]/95 backdrop-blur-2xl text-white p-6 select-none">
        <div className="w-16 h-16 rounded-3xl bg-teal-600/15 border border-teal-500/30 flex items-center justify-center">
          <OrviaMark className="w-9 h-9" />
        </div>
        <h2 className="mt-4 text-lg font-bold font-display">Orvia Privacy Shield</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Conversations hidden while app is in the background.
        </p>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (remainingCooldownSec > 0 || !passcode) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await onVerifyPasscode(passcode);
      if (ok) {
        setPasscode('');
      } else {
        setPasscode('');
        setError(
          failedAttempts + 1 >= 5
            ? 'Too many incorrect attempts. Temporarily locked.'
            : 'Incorrect passcode. Please try again.'
        );
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080B0D]/80 backdrop-blur-xl p-4">
      <div className="w-full max-w-sm rounded-3xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0F1418] p-6 sm:p-7 shadow-2xl space-y-5 relative">
        {mode === 'chat' && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel unlock"
            className="absolute top-4 right-4 p-2 rounded-xl text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 rounded-2xl bg-teal-700/10 dark:bg-teal-500/15 text-teal-700 dark:text-teal-400 flex items-center justify-center">
            {mode === 'chat' ? <Lock className="w-7 h-7" /> : <OrviaMark className="w-8 h-8" />}
          </div>
          <h2 className="mt-4 text-lg font-bold font-display text-zinc-900 dark:text-zinc-100">
            {mode === 'chat' ? 'Protected Chat' : 'Orvia Locked'}
          </h2>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {mode === 'chat'
              ? `Enter your chat protection passcode to open ${chatTitle || 'this conversation'}.`
              : 'Enter your passcode to unlock your end-to-end encrypted chats.'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="relative">
            <input
              type={showPasscode ? 'text' : 'password'}
              value={passcode}
              onChange={(e) => setPasscode(e.target.value)}
              placeholder="Enter passcode"
              autoFocus
              autoComplete="current-password"
              disabled={busy || remainingCooldownSec > 0}
              className="w-full rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-[#161D22] px-4 py-3 pr-11 text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-teal-700/30 dark:focus:ring-teal-500/30 min-h-[48px]"
            />
            <button
              type="button"
              onClick={() => setShowPasscode((v) => !v)}
              aria-label={showPasscode ? 'Hide passcode' : 'Show passcode'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
            >
              {showPasscode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>

          {remainingCooldownSec > 0 && (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300 tabular-nums">
              Too many failed attempts. Wait {remainingCooldownSec}s before trying again.
            </div>
          )}

          {error && remainingCooldownSec === 0 && (
            <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !passcode || remainingCooldownSec > 0}
            className="w-full rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-50 py-3 text-sm font-semibold text-white min-h-[48px] transition-colors"
          >
            {busy ? 'Verifying...' : 'Unlock'}
          </button>
        </form>

        {mode === 'app' && onSignOut && (
          <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex justify-center">
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 py-2 min-h-[40px]"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out of this device</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
