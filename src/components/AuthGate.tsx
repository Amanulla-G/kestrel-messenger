import React, { useState } from 'react';
import { Sun, Moon, ArrowRight } from 'lucide-react';
import { OrviaMark } from './OrviaMark';
import { PWAInstallButton } from './PWAInstallButton';

interface AuthGateProps {
  onSignIn: () => Promise<void>;
  isDark: boolean;
  onToggleTheme: () => void;
  authError: string | null;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  onSignIn,
  isDark,
  onToggleTheme,
  authError,
}) => {
  const [loading, setLoading] = useState(false);

  const handleLogin = async () => {
    setLoading(true);
    try {
      await onSignIn();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F5F7F6] dark:bg-[#080B0D] text-zinc-900 dark:text-zinc-100">
      <header className="flex items-center justify-between gap-8 px-6 sm:px-10 py-4 border-b border-zinc-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-[#0F1418]/85 backdrop-blur-md">
        <div className="flex items-center gap-3 whitespace-nowrap shrink-0">
          <OrviaMark className="w-8 h-8" />
          <span className="text-lg font-bold tracking-tight font-display">Orvia</span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle color theme"
            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#161D22] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-10 sm:py-14">
        <div className="w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-7">
            <div className="space-y-4">
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-400 tracking-wide">
                End-to-End Encrypted · Android, iOS & Desktop
              </p>
              <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.12] font-display [text-wrap:balance]">
                Private messaging built for clarity, speed, and zero compromise.
              </h1>
              <p className="text-base text-zinc-600 dark:text-zinc-400 max-w-xl leading-relaxed">
                Every message, voice note, video, document, and app package is sealed on your device before it leaves your phone or browser.
              </p>
            </div>

            <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800/80 border-y border-zinc-200/80 dark:border-zinc-800/80">
              <div className="py-4 flex items-baseline gap-4">
                <span className="text-xs font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                  01.
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Sealed Device Vaults & Chat Lock
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Non-extractable vault sealing, individual chat passcodes, and automatic background privacy shields.
                  </p>
                </div>
              </div>

              <div className="py-4 flex items-baseline gap-4">
                <span className="text-xs font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                  02.
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Voice Notes, Media & App Sharing
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Adaptive low-data compression for photos and audio, plus encrypted videos, documents, and installers up to 8 MB.
                  </p>
                </div>
              </div>

              <div className="py-4 flex items-baseline gap-4">
                <span className="text-xs font-mono tabular-nums font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                  03.
                </span>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Passphrase Cloud Backup & Contact Sync
                  </h2>
                  <p className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                    Zero-knowledge encrypted backups and privacy-preserving phone number matching across your devices.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex items-center">
            <div className="w-full rounded-3xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0F1418] p-7 sm:p-9 shadow-sm">
              <div className="flex items-center gap-3">
                <OrviaMark className="w-10 h-10" />
                <div>
                  <h2 className="text-xl font-bold font-display">Sign in to Orvia</h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Your encryption workspace initializes automatically
                  </p>
                </div>
              </div>

              <p className="mt-5 text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Continue with Google to sync your profile, contacts, and passphrase-protected cloud backups across mobile and desktop.
              </p>

              {authError && (
                <div className="mt-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
                  {authError}
                </div>
              )}

              <button
                type="button"
                onClick={handleLogin}
                disabled={loading}
                className="mt-6 w-full inline-flex items-center justify-between rounded-2xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 disabled:opacity-60 px-5 py-3.5 text-sm font-semibold text-white transition-colors min-h-[50px]"
              >
                <span className="inline-flex items-center gap-3">
                  <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                    />
                  </svg>
                  <span>{loading ? 'Connecting...' : 'Continue with Google'}</span>
                </span>
                <ArrowRight className="w-4 h-4 opacity-80" />
              </button>

              <p className="mt-5 pt-5 border-t border-zinc-100 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Install as a standalone app on Android Chrome or iOS Safari for notifications, camera capture, and offline access.
              </p>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
