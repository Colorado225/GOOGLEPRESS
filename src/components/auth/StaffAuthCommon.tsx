import React from 'react';
import { Loader2, Lock, ShieldCheck } from 'lucide-react';
import { AuthAlert } from './AuthAlert';

export const staffShellClassName =
  'flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-50 px-4 py-8 text-zinc-950 dark:bg-zinc-950 dark:text-zinc-100';

export const staffPanelClassName =
  'w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900';

export const staffWidePanelClassName =
  'w-full max-w-xl rounded-2xl border border-zinc-200 bg-white p-6 dark:border-zinc-800 dark:bg-zinc-900';

export const staffLabelClassName =
  'text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300';

export const staffInputClassName =
  'h-12 w-full rounded-xl border border-zinc-200 bg-white px-4 text-[14.5px] text-zinc-950 outline-none transition placeholder:text-zinc-400 focus:border-[#0d6b66] focus:ring-4 focus:ring-[#0d6b66]/12 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-teal-400 dark:focus:ring-teal-400/15';

export const staffPrimaryButtonClassName =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0d6b66] px-5 text-[14.5px] font-semibold text-white transition hover:bg-[#0a5652] active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0d6b66]/25 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-400 dark:text-zinc-950 dark:hover:bg-teal-300';

export const staffSecondaryButtonClassName =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-5 text-[14px] font-semibold text-zinc-900 transition hover:bg-zinc-50 active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-zinc-900/10 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800';

export const StaffAuthHeader: React.FC<{ title: string; description: string }> = ({
  title,
  description,
}) => (
  <header>
    <p className="text-[12px] font-semibold text-blue-600 dark:text-blue-400">
      Accès personnel
    </p>
    <h1 className="font-display mt-1.5 text-[24px] sm:text-[26px] font-bold leading-tight tracking-tight text-zinc-950 dark:text-white">
      {title}
    </h1>
    <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-500 dark:text-zinc-400">
      {description}
    </p>
  </header>
);

export const StaffAuthAlert: React.FC<{
  tone: 'error' | 'success' | 'warning' | 'info';
  children: React.ReactNode;
  className?: string;
}> = ({ tone, children, className }) => (
  <AuthAlert tone={tone} className={className}>
    {children}
  </AuthAlert>
);

export const StaffAuthLoading: React.FC<{ label: string }> = ({ label }) => (
  <main className={staffShellClassName}>
    <div className="flex items-center gap-2.5 rounded-2xl border border-zinc-200 bg-white px-5 py-3.5 text-[13px] font-semibold text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
      <Loader2 className="h-4 w-4 animate-spin text-blue-600 dark:text-blue-400" aria-hidden="true" />
      <span role="status">{label}</span>
    </div>
  </main>
);

export const StaffAuthLink: React.FC<{
  path: string;
  onNavigate: (path: string, options?: { replace?: boolean }) => void;
  className?: string;
  children: React.ReactNode;
}> = ({ path, onNavigate, className, children }) => (
  <a
    href={path}
    className={className}
    onClick={(event) => {
      event.preventDefault();
      onNavigate(path);
    }}
  >
    {children}
  </a>
);

export const StaffSecurityNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="flex items-start gap-2 text-[12px] leading-relaxed text-zinc-500 dark:text-zinc-400">
    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    {children}
  </p>
);

export const StaffSessionNote: React.FC = () => (
  <p className="flex items-center justify-center gap-1.5 text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400">
    <Lock className="h-3 w-3" aria-hidden="true" />
    Session vérifiée côté serveur
  </p>
);
