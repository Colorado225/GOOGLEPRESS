import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Clock3,
  Loader2,
  Mail,
  Phone,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { ModalShell } from '../common/ModalShell';
import { Badge, type BadgeVariant } from '../common/DataTable';
import { formatLongDateTime, parseStoredDateTime } from '../../lib/dates';
import {
  approveCustomerLinkRequest,
  formatPhoneDisplay,
  formatRelativeRequestAge,
  isExactPhoneMatch,
  LINK_REQUEST_STATUS_LABELS,
  listCustomerLinkCandidates,
  REJECTION_REASON_LABELS,
  REJECTION_REASON_OPTIONS,
  rejectCustomerLinkRequest,
  VERIFICATION_METHOD_LABELS,
  VERIFICATION_METHOD_OPTIONS,
  type CustomerLinkCandidate,
  type CustomerLinkRequestItem,
  type CustomerLinkRequestStatus,
  type RejectionReasonCode,
  type VerificationMethod,
} from '../../lib/customerLinkVerification';

interface CustomerLinkVerificationModalProps {
  open: boolean;
  onClose: () => void;
  request: CustomerLinkRequestItem | null;
  onCompleted: (message: string) => void;
}

const STATUS_BADGE_VARIANTS: Record<CustomerLinkRequestStatus, BadgeVariant> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'destructive',
  cancelled: 'secondary',
};

const formatDateTime = (value: string | null | undefined): string => {
  const date = parseStoredDateTime(value);
  return date ? formatLongDateTime(date) : 'Non renseigné';
};

export const CustomerLinkVerificationModal: React.FC<CustomerLinkVerificationModalProps> = ({
  open,
  onClose,
  request,
  onCompleted,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [candidates, setCandidates] = useState<CustomerLinkCandidate[]>([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [candidatesError, setCandidatesError] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [verificationMethod, setVerificationMethod] = useState<VerificationMethod>('in_person');
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [rejectPanelOpen, setRejectPanelOpen] = useState(false);
  const [reasonCode, setReasonCode] = useState<RejectionReasonCode>('phone_mismatch');
  const [rejectionMessage, setRejectionMessage] = useState('');
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const isPending = request?.status === 'pending';

  useEffect(() => {
    if (!open || !request) return;
    setSearchTerm('');
    setCandidates([]);
    setCandidatesError(null);
    setSelectedCustomerId(request.matchedCustomerId);
    setVerificationMethod('in_person');
    setHumanConfirmed(false);
    setRejectPanelOpen(false);
    setReasonCode('phone_mismatch');
    setRejectionMessage('');
    setSubmitting(null);
    setActionError(null);
  }, [open, request?.id, request?.matchedCustomerId]);

  const fetchCandidates = useCallback(
    async (requestId: string, query: string) => {
      setCandidatesLoading(true);
      setCandidatesError(null);
      try {
        const rows = await listCustomerLinkCandidates(requestId, query);
        setCandidates(rows);
        // Aucune sélection automatique : même si un seul numéro correspond
        // exactement, le personnel doit choisir manuellement la fiche CRM
        // puis confirmer la vérification humaine (Partie 6.1/6.2).
        setSelectedCustomerId((current) =>
          current && rows.some((row) => row.id === current) ? current : null
        );
      } catch (err: unknown) {
        setCandidatesError(
          err instanceof Error
            ? err.message
            : 'Impossible de rechercher les fiches CRM pour cette demande.'
        );
      } finally {
        setCandidatesLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (!open || !request || !isPending) return;
    const timer = window.setTimeout(() => {
      void fetchCandidates(request.id, searchTerm);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fetchCandidates, isPending, open, request, searchTerm]);

  const selectedCandidate = useMemo(
    () => candidates.find((candidate) => candidate.id === selectedCustomerId) ?? null,
    [candidates, selectedCustomerId]
  );

  const phoneComparison = useMemo(() => {
    if (!request) return 'none' as const;
    if (!request.submittedPhoneE164) return 'declared_missing' as const;
    if (!selectedCandidate) return 'no_candidate' as const;
    if (!selectedCandidate.phoneE164) return 'crm_missing' as const;
    if (
      selectedCandidate.exactPhoneMatch &&
      isExactPhoneMatch(request.submittedPhoneE164, selectedCandidate.phoneE164)
    ) {
      return 'exact_match' as const;
    }
    return 'mismatch' as const;
  }, [request, selectedCandidate]);

  const canApprove =
    Boolean(isPending) &&
    Boolean(selectedCandidate) &&
    phoneComparison === 'exact_match' &&
    !selectedCandidate?.hasActiveLink &&
    humanConfirmed &&
    submitting === null;

  if (!open || !request) return null;

  const handleApprove = async () => {
    if (!canApprove || !selectedCandidate) return;
    setSubmitting('approve');
    setActionError(null);
    try {
      await approveCustomerLinkRequest({
        requestId: request.id,
        customerId: selectedCandidate.id,
        verificationMethod,
        humanVerificationConfirmed: humanConfirmed,
      });
      onCompleted(
        `Demande approuvée : le compte est désormais relié à la fiche « ${selectedCandidate.fullName} ».`
      );
      onClose();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Impossible de valider cette demande de rattachement.'
      );
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    if (!isPending || submitting !== null) return;
    setSubmitting('reject');
    setActionError(null);
    try {
      await rejectCustomerLinkRequest({
        requestId: request.id,
        reasonCode,
        rejectionMessage,
      });
      onCompleted('Demande refusée et conservée dans l’historique.');
      onClose();
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Impossible de refuser cette demande.'
      );
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <ModalShell
      onClose={() => {
        if (submitting === null) onClose();
      }}
      title={isPending ? 'Examiner la demande de liaison' : 'Détail de la demande de liaison'}
      subtitle={`${request.shopName}${request.shopCity ? ` · ${request.shopCity}` : ''}`}
      icon={<UserCheck className="w-5 h-5" aria-hidden="true" />}
      maxWidthClass="max-w-2xl"
    >
      <div className="p-5 space-y-5">
        {/* Bloc 1 — Identité du compte demandeur */}
        <section className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/80 dark:bg-zinc-800/60 p-4 space-y-2.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                1. Identité du compte demandeur
              </p>
              <h4 className="text-[16px] font-bold text-zinc-950 dark:text-zinc-50 mt-0.5">
                {request.submittedName}
              </h4>
            </div>
            <Badge variant={STATUS_BADGE_VARIANTS[request.status]} size="sm">
              {LINK_REQUEST_STATUS_LABELS[request.status]}
            </Badge>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[12.5px] text-zinc-700 dark:text-zinc-300">
            <p className="flex items-center gap-1.5 min-w-0">
              <Mail className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{request.submittedEmail}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span className="font-mono font-semibold tabular-nums">
                {request.submittedPhoneDisplay}
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                ({request.submittedPhoneE164})
              </span>
            </p>
            <p className="flex items-center gap-1.5">
              <Building2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>{request.shopName}</span>
            </p>
            <p className="flex items-center gap-1.5">
              <Clock3 className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>
                {formatDateTime(request.createdAt)} · {formatRelativeRequestAge(request.createdAt)}
              </span>
            </p>
          </div>
        </section>

        {isPending ? (
          <>
            {/* Bloc 2 — Recherche CRM côté serveur */}
            <section className="space-y-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                  2. Recherche de la fiche CRM (organisation courante)
                </p>
                <p className="text-[12px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  La correspondance exige une égalité stricte du numéro normalisé E.164.
                </p>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
                <input
                  type="search"
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                  placeholder="Rechercher par nom ou téléphone dans le CRM…"
                  aria-label="Rechercher une fiche CRM"
                  className="w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 pl-9 pr-3 py-2.5 text-[13px] text-zinc-950 dark:text-zinc-50 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
                />
              </div>

              {candidatesLoading ? (
                <p className="flex items-center gap-2 text-[12.5px] text-zinc-500 dark:text-zinc-400 py-3">
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Recherche des fiches CRM…
                </p>
              ) : candidatesError ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-3 text-[12.5px] text-rose-800 dark:text-rose-200">
                  {candidatesError}
                </div>
              ) : candidates.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-200 dark:border-zinc-700 p-4 text-center text-[12.5px] text-zinc-500 dark:text-zinc-400">
                  Aucune fiche CRM trouvée pour cette recherche.
                </p>
              ) : (
                <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {candidates.map((candidate) => {
                    const selected = selectedCustomerId === candidate.id;
                    return (
                      <li key={candidate.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedCustomerId(candidate.id);
                            setHumanConfirmed(false);
                            setActionError(null);
                          }}
                          className={`w-full text-left rounded-xl border p-3 transition-colors ${
                            selected
                              ? 'border-blue-500 bg-blue-50/70 dark:border-blue-400 dark:bg-blue-950/35'
                              : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-zinc-300 dark:hover:border-zinc-600'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-bold text-zinc-950 dark:text-zinc-50 truncate">
                                {candidate.fullName}
                              </p>
                              <p className="text-[12px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums mt-0.5">
                                {candidate.phoneDisplay || 'Téléphone non renseigné'}
                                {candidate.phoneE164 ? ` (${candidate.phoneE164})` : ''}
                                {' · '}
                                {candidate.depositsCount} dépôt(s)
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              {candidate.exactPhoneMatch ? (
                                <Badge variant="success" size="sm">
                                  Numéro identique
                                </Badge>
                              ) : candidate.phoneE164 ? (
                                <Badge variant="destructive" size="sm">
                                  Numéro différent
                                </Badge>
                              ) : (
                                <Badge variant="warning" size="sm">
                                  Numéro CRM absent
                                </Badge>
                              )}
                              {candidate.hasActiveLink && (
                                <Badge variant="warning" size="sm">
                                  Déjà liée
                                </Badge>
                              )}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Bloc 3 — Contrôle téléphonique strict */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-700 p-4 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                3. Contrôle téléphonique normalisé (E.164)
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12.5px]">
                <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800 p-3">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Déclaré par le client
                  </p>
                  <p className="font-mono font-bold text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
                    {request.submittedPhoneE164 || 'Manquant'}
                  </p>
                </div>
                <div className="rounded-lg bg-zinc-50 dark:bg-zinc-800 p-3">
                  <p className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                    Enregistré dans la fiche CRM
                  </p>
                  <p className="font-mono font-bold text-zinc-950 dark:text-zinc-50 mt-1 tabular-nums">
                    {selectedCandidate
                      ? selectedCandidate.phoneE164 || 'Manquant'
                      : 'Sélectionnez une fiche'}
                  </p>
                </div>
              </div>

              {phoneComparison === 'exact_match' && !selectedCandidate?.hasActiveLink && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40 p-3 text-[12.5px] text-emerald-900 dark:text-emerald-100">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Correspondance exacte confirmée. Vous pouvez procéder à la vérification humaine ci-dessous.
                  </span>
                </div>
              )}

              {phoneComparison === 'exact_match' && selectedCandidate?.hasActiveLink && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 p-3 text-[12.5px] text-amber-900 dark:text-amber-100">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Cette fiche CRM est déjà reliée à un compte client actif. La validation est bloquée pour éviter un doublon.
                  </span>
                </div>
              )}

              {phoneComparison === 'mismatch' && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-3 text-[12.5px] text-rose-900 dark:text-rose-100">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Les numéros normalisés diffèrent. La validation est bloquée côté interface et côté serveur. Refusez la demande avec le motif « Numéro de téléphone différent » si nécessaire.
                  </span>
                </div>
              )}

              {phoneComparison === 'crm_missing' && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-3 text-[12.5px] text-rose-900 dark:text-rose-100">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    La fiche CRM sélectionnée ne possède pas de numéro E.164 valide. Complétez la fiche CRM ou refusez la demande.
                  </span>
                </div>
              )}

              {phoneComparison === 'declared_missing' && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-3 text-[12.5px] text-rose-900 dark:text-rose-100">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Le numéro déclaré est manquant. La validation est impossible.
                  </span>
                </div>
              )}
            </section>

            {/* Bloc 4 — Vérification humaine */}
            <section className="rounded-xl border border-zinc-200 dark:border-zinc-700 p-4 space-y-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                4. Vérification humaine réalisée
              </p>

              <fieldset
                className="space-y-2"
                disabled={
                  phoneComparison !== 'exact_match' ||
                  Boolean(selectedCandidate?.hasActiveLink) ||
                  submitting !== null
                }
              >
                {VERIFICATION_METHOD_OPTIONS.map((option) => (
                  <label
                    key={option.value}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer transition-colors ${
                      verificationMethod === option.value
                        ? 'border-blue-500 bg-blue-50/50 dark:border-blue-400 dark:bg-blue-950/25'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="verification-method"
                      value={option.value}
                      checked={verificationMethod === option.value}
                      onChange={() => setVerificationMethod(option.value)}
                      className="mt-1 accent-blue-600"
                    />
                    <span className="min-w-0">
                      <span className="block text-[13px] font-semibold text-zinc-950 dark:text-zinc-50">
                        {option.label}
                      </span>
                      <span className="block text-[11.5px] text-zinc-500 dark:text-zinc-400">
                        {option.description}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <label className="flex items-start gap-2.5 pt-1 text-[12.5px] text-zinc-700 dark:text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={humanConfirmed}
                  onChange={(event) => setHumanConfirmed(event.target.checked)}
                  disabled={
                    phoneComparison !== 'exact_match' ||
                    Boolean(selectedCandidate?.hasActiveLink) ||
                    submitting !== null
                  }
                  className="mt-0.5 h-4 w-4 accent-blue-600"
                />
                <span>
                  Je confirme avoir vérifié humainement l’identité du client et l’exactitude du numéro avant d’autoriser l’accès à ses commandes.
                </span>
              </label>
            </section>

            {/* Bloc 5 — Décision */}
            {rejectPanelOpen && (
              <section className="rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 p-4 space-y-3">
                <p className="text-[12.5px] font-bold text-rose-900 dark:text-rose-100">
                  Refuser cette demande de rattachement
                </p>
                <div>
                  <label
                    htmlFor="rejection-reason-select"
                    className="block text-[11.5px] font-semibold text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Motif structuré
                  </label>
                  <select
                    id="rejection-reason-select"
                    value={reasonCode}
                    onChange={(event) => setReasonCode(event.target.value as RejectionReasonCode)}
                    disabled={submitting !== null}
                    className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-[13px] text-zinc-950 dark:text-zinc-50"
                  >
                    {REJECTION_REASON_OPTIONS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="rejection-message-textarea"
                    className="block text-[11.5px] font-semibold text-zinc-700 dark:text-zinc-300 mb-1"
                  >
                    Message complémentaire au client (optionnel)
                  </label>
                  <textarea
                    id="rejection-message-textarea"
                    rows={2}
                    maxLength={500}
                    value={rejectionMessage}
                    onChange={(event) => setRejectionMessage(event.target.value)}
                    disabled={submitting !== null}
                    placeholder="Ex. Passez au comptoir avec votre reçu pour vérifier votre numéro."
                    className="w-full rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-[13px] text-zinc-950 dark:text-zinc-50"
                  />
                </div>
                <div className="flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRejectPanelOpen(false)}
                    disabled={submitting !== null}
                    className="min-h-[38px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3.5 text-[12.5px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
                  >
                    Annuler le refus
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleReject()}
                    disabled={submitting !== null}
                    className="min-h-[38px] rounded-xl bg-rose-600 hover:bg-rose-700 px-4 text-[12.5px] font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {submitting === 'reject' ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <XCircle className="w-4 h-4" aria-hidden="true" />
                    )}
                    Confirmer le refus
                  </button>
                </div>
              </section>
            )}

            {actionError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40 p-3 text-[12.5px] font-medium text-rose-800 dark:text-rose-200">
                {actionError}
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting !== null}
                className="min-h-[42px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 text-[13px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50"
              >
                Fermer
              </button>
              <div className="flex flex-col sm:flex-row gap-2">
                {!rejectPanelOpen && (
                  <button
                    type="button"
                    onClick={() => {
                      setRejectPanelOpen(true);
                      if (phoneComparison === 'mismatch') setReasonCode('phone_mismatch');
                      else if (candidates.length === 0) setReasonCode('no_matching_customer');
                      setActionError(null);
                    }}
                    disabled={submitting !== null}
                    className="min-h-[42px] rounded-xl border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 px-4 text-[13px] font-semibold text-rose-700 dark:text-rose-300 inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <XCircle className="w-4 h-4" aria-hidden="true" />
                    Refuser
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleApprove()}
                  disabled={!canApprove}
                  className="min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-700 px-4 text-[13px] font-semibold text-white inline-flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting === 'approve' ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  )}
                  Valider et rattacher
                </button>
              </div>
            </div>
          </>
        ) : (
          /* Résumé en lecture seule pour l'historique */
          <section className="space-y-4">
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 p-4 space-y-2.5 text-[13px]">
              <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Décision enregistrée
              </p>
              <p>
                <span className="text-zinc-500 dark:text-zinc-400">Statut : </span>
                <span className="font-semibold text-zinc-950 dark:text-zinc-50">
                  {LINK_REQUEST_STATUS_LABELS[request.status]}
                </span>
              </p>
              {request.reviewedAt && (
                <p>
                  <span className="text-zinc-500 dark:text-zinc-400">Traitée le : </span>
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">
                    {formatDateTime(request.reviewedAt)}
                  </span>
                </p>
              )}
              {request.status === 'approved' && (
                <>
                  <p>
                    <span className="text-zinc-500 dark:text-zinc-400">Téléphone vérifié (CRM) : </span>
                    <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
                      {request.verifiedPhoneE164 ? formatPhoneDisplay(request.verifiedPhoneE164) : '—'}
                    </span>
                  </p>
                  {request.verificationMethod && (
                    <p>
                      <span className="text-zinc-500 dark:text-zinc-400">Méthode : </span>
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {VERIFICATION_METHOD_LABELS[request.verificationMethod]}
                      </span>
                    </p>
                  )}
                </>
              )}
              {request.status === 'rejected' && (
                <>
                  <p>
                    <span className="text-zinc-500 dark:text-zinc-400">Motif : </span>
                    <span className="font-semibold text-rose-700 dark:text-rose-300">
                      {request.rejectionReasonCode
                        ? REJECTION_REASON_LABELS[request.rejectionReasonCode]
                        : 'Non précisé'}
                    </span>
                  </p>
                  {request.rejectionMessage && (
                    <p className="rounded-lg bg-zinc-50 dark:bg-zinc-800 p-3 text-[12.5px] text-zinc-700 dark:text-zinc-200">
                      {request.rejectionMessage}
                    </p>
                  )}
                </>
              )}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 text-[13px] font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800"
              >
                Fermer
              </button>
            </div>
          </section>
        )}
      </div>
    </ModalShell>
  );
};