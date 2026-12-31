import type {
  CashRegisterData,
  DailyClosingReport,
  LaundryOrder,
  OrderPayment,
  PaymentMethod,
} from '../types';
import { todayISO } from './dates';
import { createLocalId } from './localPersistence';
import { toNonNegativeNumber } from './numbers';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const optionalAmount = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const amount = toNonNegativeNumber(value, Number.NaN);
  return Number.isFinite(amount) ? amount : null;
};

export const createEmptyCashRegister = (): CashRegisterData => ({
  date: todayISO(),
  cashAmount: 0,
  waveAmount: 0,
  momoAmount: 0,
  totalAmount: 0,
  floatAmount: 0,
  targetGoal: 0,
  monthAchieved: 0,
});

/**
 * Répare les caisses historiques incomplètes sans écraser les montants valides.
 * Si le total manque alors que des encaissements sont présents, il est recalculé.
 * Un objet distant vide conserve la dernière caisse locale valide.
 */
export const normalizeCashRegister = (
  value: unknown,
  fallback?: unknown
): CashRegisterData => {
  const source = isRecord(value) ? value : {};
  const base = isRecord(fallback) ? fallback : {};
  const empty = createEmptyCashRegister();

  const cashAmount = toNonNegativeNumber(
    source.cashAmount,
    toNonNegativeNumber(base.cashAmount, 0)
  );
  const waveAmount = toNonNegativeNumber(
    source.waveAmount,
    toNonNegativeNumber(base.waveAmount, 0)
  );
  const momoAmount = toNonNegativeNumber(
    source.momoAmount,
    toNonNegativeNumber(base.momoAmount, 0)
  );

  const sourceTotal = optionalAmount(source.totalAmount);
  const baseTotal = optionalAmount(base.totalAmount);
  const hasPaymentDetail =
    optionalAmount(source.cashAmount) !== null ||
    optionalAmount(source.waveAmount) !== null ||
    optionalAmount(source.momoAmount) !== null;
  const totalAmount =
    sourceTotal ??
    (hasPaymentDetail
      ? cashAmount + waveAmount + momoAmount
      : (baseTotal ?? cashAmount + waveAmount + momoAmount));

  return {
    date:
      typeof source.date === 'string' && source.date.trim()
        ? source.date
        : typeof base.date === 'string' && base.date.trim()
          ? base.date
          : empty.date,
    cashAmount,
    waveAmount,
    momoAmount,
    totalAmount,
    floatAmount: toNonNegativeNumber(
      source.floatAmount,
      toNonNegativeNumber(base.floatAmount, 0)
    ),
    targetGoal: toNonNegativeNumber(
      source.targetGoal,
      toNonNegativeNumber(base.targetGoal, 0)
    ),
    monthAchieved: toNonNegativeNumber(
      source.monthAchieved,
      toNonNegativeNumber(base.monthAchieved, 0)
    ),
  };
};

/**
 * Bascule la caisse vers une nouvelle journée comptable sans mélanger les
 * recettes de la veille avec celles du jour. Le fond de caisse et l'objectif
 * sont conservés ; `monthAchieved` n'est remis à zéro qu'au changement de mois.
 */
export const rolloverCashRegisterForDate = (
  register: unknown,
  targetDateISO: string
): CashRegisterData => {
  const current = normalizeCashRegister(register);
  if (current.date === targetDateISO) return current;
  const sameMonth = current.date.slice(0, 7) === targetDateISO.slice(0, 7);
  return {
    date: targetDateISO,
    cashAmount: 0,
    waveAmount: 0,
    momoAmount: 0,
    totalAmount: 0,
    floatAmount: current.floatAmount,
    targetGoal: current.targetGoal,
    monthAchieved: sameMonth ? current.monthAchieved : 0,
  };
};

/** Vrai si la caisse contient des encaissements ouverts sur une journée passée. */
export const isCashRegisterFromPreviousDay = (
  register: CashRegisterData,
  referenceDateISO = todayISO()
): boolean => register.date !== referenceDateISO && register.totalAmount > 0;

/**
 * Crédite la caisse en réparant d'abord les anciennes valeurs invalides.
 * Lorsque `paymentDateISO` est fourni, la caisse bascule automatiquement si le
 * jour comptable a changé et incrémente `monthAchieved`.
 */
export const creditCashRegister = (
  register: unknown,
  amount: number,
  method: string,
  paymentDateISO?: string
): CashRegisterData => {
  const current = paymentDateISO
    ? rolloverCashRegisterForDate(register, paymentDateISO)
    : normalizeCashRegister(register);
  const payment = toNonNegativeNumber(amount, 0);
  return {
    ...current,
    cashAmount: current.cashAmount + (method === 'especes' ? payment : 0),
    waveAmount: current.waveAmount + (method === 'wave' ? payment : 0),
    momoAmount:
      current.momoAmount + (method === 'momo' || method === 'om' ? payment : 0),
    totalAmount: current.totalAmount + payment,
    monthAchieved: paymentDateISO ? current.monthAchieved + payment : current.monthAchieved,
  };
};

/** Construit un rapport Z immuable à partir de l'état courant de la caisse. */
export const buildDailyClosingReport = (
  register: CashRegisterData,
  countedCash: number,
  closedAtISO: string,
  note?: string
): DailyClosingReport => {
  const current = normalizeCashRegister(register);
  const safeCounted = Math.max(0, Math.round(toNonNegativeNumber(countedCash, 0)));
  const theoreticalCash = current.cashAmount + current.floatAmount;
  const cleanNote = note?.trim();
  return {
    id: createLocalId('zrep'),
    date: current.date,
    closedAt: closedAtISO,
    cashAmount: current.cashAmount,
    waveAmount: current.waveAmount,
    momoAmount: current.momoAmount,
    totalAmount: current.totalAmount,
    floatAmount: current.floatAmount,
    theoreticalCash,
    countedCash: safeCounted,
    variance: safeCounted - theoreticalCash,
    ...(cleanNote ? { note: cleanNote } : {}),
  };
};

/** Remet la caisse journalière à zéro après validation d'une clôture Z. */
export const resetCashRegisterAfterClosing = (
  register: CashRegisterData,
  nextDateISO = todayISO()
): CashRegisterData => {
  const current = normalizeCashRegister(register);
  const sameMonth = current.date.slice(0, 7) === nextDateISO.slice(0, 7);
  return {
    date: nextDateISO,
    cashAmount: 0,
    waveAmount: 0,
    momoAmount: 0,
    totalAmount: 0,
    floatAmount: current.floatAmount,
    targetGoal: current.targetGoal,
    monthAchieved: sameMonth ? current.monthAchieved : 0,
  };
};

/** Vrai si la caisse distante doit être réenregistrée sous sa forme complète. */
export const cashRegisterNeedsRepair = (value: unknown): boolean => {
  if (!isRecord(value) || typeof value.date !== 'string' || !value.date.trim()) return true;
  return [
    'cashAmount',
    'waveAmount',
    'momoAmount',
    'totalAmount',
    'floatAmount',
    'targetGoal',
    'monthAchieved',
  ].some((field) => {
    const amount = value[field];
    return typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0;
  });
};

/**
 * Ajoute un encaissement horodaté au journal de la commande. Pour les commandes
 * historiques sans `payments`, on reconstitue d'abord l'acompte déjà perçu afin
 * de ne jamais perdre la traçabilité du paiement initial.
 */
export const appendOrderPayment = (
  order: Pick<LaundryOrder, 'payments' | 'depositPaid' | 'paymentMethod' | 'receivedAt'>,
  entry: Omit<OrderPayment, 'id'>
): OrderPayment[] => {
  const base: OrderPayment[] = Array.isArray(order.payments)
    ? [...order.payments]
    : order.depositPaid > 0
      ? [
          {
            id: createLocalId('pay'),
            amount: Math.round(order.depositPaid),
            method: order.paymentMethod,
            kind: 'deposit',
            recordedAt: order.receivedAt,
            note: 'Acompte historique',
          },
        ]
      : [];

  const safeAmount = Math.round(toNonNegativeNumber(entry.amount, 0));
  if (safeAmount <= 0) return base;
  return [
    ...base,
    {
      ...entry,
      id: createLocalId('pay'),
      amount: safeAmount,
    },
  ];
};

/** Ventile les encaissements enregistrés par moyen de paiement. */
export const summarizeOrderPayments = (
  payments: readonly OrderPayment[] | undefined
): Record<PaymentMethod, number> => {
  const totals: Record<PaymentMethod, number> = {
    especes: 0,
    wave: 0,
    momo: 0,
    om: 0,
  };
  if (!payments) return totals;
  for (const payment of payments) {
    if (!Number.isFinite(payment.amount) || payment.amount <= 0) continue;
    totals[payment.method] = (totals[payment.method] ?? 0) + Math.round(payment.amount);
  }
  return totals;
};
