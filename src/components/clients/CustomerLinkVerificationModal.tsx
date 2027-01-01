import { useState } from 'react';
import { ModalShell } from '../common/ModalShell';
import { verifyAndLinkCustomer, type PendingCustomerLink } from '../../lib/customerLinkVerification';

type Props = {
    open: boolean;
    onClose: () => void;
    pendingLink: PendingCustomerLink | null;
    onVerified: () => void;
};

export function CustomerLinkVerificationModal({ open, onClose, pendingLink, onVerified }: Props) {
    const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);

    if (!pendingLink) return null;

    const handleVerify = async () => {
        if (!selectedCustomerId) return;
        setLoading(true);
        try {
            await verifyAndLinkCustomer({
                organizationId: '',
                customerId: selectedCustomerId,
                userId: pendingLink.profileId,
                verifiedPhoneE164: pendingLink.phoneE164 ?? '',
            });
            onVerified();
            onClose();
        } catch (err) {
            console.error(err);
        } finally {
            setLoading(false);
        }
    };

    if (!open) return null;

    return (
        <ModalShell onClose={onClose} title="Validation de compte client">
            <div className="space-y-4">
                <div className="p-4 bg-zinc-50 rounded-lg border border-zinc-200">
                    <p className="text-sm font-medium text-zinc-800">Profil en attente de validation</p>
                    <p className="text-sm text-zinc-600 mt-1">{pendingLink.displayName || 'Sans nom'}</p>
                    <p className="text-sm text-zinc-500">{pendingLink.email}</p>
                    <p className="text-sm text-zinc-500">{pendingLink.phoneDisplay}</p>
                </div>

                {pendingLink.linkedCustomers.length > 0 ? (
                    <div className="space-y-2">
                        <p className="text-sm font-medium text-zinc-800">Correspondances suggérées</p>
                        {pendingLink.linkedCustomers.map((c) => (
                            <button
                                key={c.customerId}
                                onClick={() => setSelectedCustomerId(c.customerId)}
                                className={`w-full p-3 rounded-lg border text-left transition-all ${selectedCustomerId === c.customerId
                                    ? 'border-blue-500 bg-blue-50'
                                    : 'border-zinc-200 hover:border-zinc-300'
                                    }`}
                            >
                                <div className="flex items-center justify-between">
                                    <div>
                                        <p className="text-sm font-medium text-zinc-800">{c.customerName}</p>
                                        <p className="text-xs text-zinc-500">{c.customerPhone}</p>
                                    </div>
                                    <span
                                        className={`px-2 py-1 text-xs rounded-full font-medium ${c.matchScore >= 90
                                            ? 'bg-green-100 text-green-700'
                                            : c.matchScore >= 75
                                                ? 'bg-amber-100 text-amber-700'
                                                : 'bg-zinc-100 text-zinc-600'
                                            }`}
                                    >
                                        {c.matchScore}% correspondance
                                    </span>
                                </div>
                            </button>
                        ))}
                    </div>
                ) : (
                    <p className="text-sm text-zinc-500">Aucune correspondance trouvée dans la base clients.</p>
                )}

                <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <p className="text-xs text-amber-800">
                        ⚠️ Vérifiez manuellement que le numéro de téléphone correspond avant de valider.
                    </p>
                </div>

                <div className="flex gap-3 pt-2">
                    <button
                        onClick={onClose}
                        className="flex-1 px-4 py-2 text-sm font-medium text-zinc-700 bg-zinc-100 rounded-lg hover:bg-zinc-200"
                    >
                        Annuler
                    </button>
                    <button
                        onClick={handleVerify}
                        disabled={!selectedCustomerId || loading}
                        className="flex-1 px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {loading ? 'Validation...' : 'Valider et lier'}
                    </button>
                </div>
            </div>
        </ModalShell>
    );
}