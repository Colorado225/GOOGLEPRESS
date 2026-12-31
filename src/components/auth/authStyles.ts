/**
 * Jetons de style des pages d'accès publiques (connexion, inscription,
 * nouveau mot de passe) alignés sur le système Atelier Clair.
 */

export const authInputClassName =
  'h-12 w-full rounded-xl border border-zinc-200 bg-white px-4 text-[14.5px] text-zinc-950 outline-none transition placeholder:text-zinc-400 hover:border-zinc-300 focus:border-[#0d6b66] focus:ring-4 focus:ring-[#0d6b66]/12 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-teal-400 dark:focus:ring-teal-400/15 dark:disabled:bg-zinc-900/50';

export const authLabelClassName =
  'text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-300';

export const authHintClassName =
  'mt-1.5 text-[12px] leading-relaxed text-zinc-500 dark:text-zinc-400';

export const authLinkClassName =
  'rounded font-semibold text-[#0d6b66] underline-offset-4 transition hover:underline focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0d6b66]/20 dark:text-teal-300';

export const authPrimaryButtonClassName =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0d6b66] px-5 text-[14.5px] font-semibold text-white transition hover:bg-[#0a5652] active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-[#0d6b66]/25 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-teal-400 dark:text-zinc-950 dark:hover:bg-teal-300';

export const authSecondaryButtonClassName =
  'inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white px-5 text-[14px] font-semibold text-zinc-900 transition hover:bg-zinc-50 active:scale-[0.98] focus:outline-none focus-visible:ring-4 focus-visible:ring-zinc-900/10 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:hover:bg-zinc-800';
