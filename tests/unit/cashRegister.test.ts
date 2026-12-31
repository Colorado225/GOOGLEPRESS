import { describe, expect, it } from 'vitest';
import {
  appendOrderPayment,
  buildDailyClosingReport,
  cashRegisterNeedsRepair,
  createEmptyCashRegister,
  creditCashRegister,
  isCashRegisterFromPreviousDay,
  normalizeCashRegister,
  resetCashRegisterAfterClosing,
  rolloverCashRegisterForDate,
  summarizeOrderPayments,
} from '../../src/lib/cashRegister';
import { toFiniteNumber } from '../../src/lib/numbers';

const validRegister = {
  date: '2026-10-29',
  cashAmount: 12000,
  waveAmount: 3000,
  momoAmount: 2000,
  totalAmount: 17000,
  floatAmount: 5000,
  targetGoal: 100000,
  monthAchieved: 45000,
};

describe('normalizeCashRegister', () => {
  it('crée une caisse réelle vide sans NaN', () => {
    const empty = createEmptyCashRegister();
    expect(empty.totalAmount).toBe(0);
    expect(empty.cashAmount).toBe(0);
    expect(Number.isFinite(empty.totalAmount)).toBe(true);
  });

  it('recalcule un total absent à partir des encaissements', () => {
    const result = normalizeCashRegister({
      date: '2026-10-29',
      cashAmount: 1000,
      waveAmount: 500,
      momoAmount: 250,
      totalAmount: null,
    });
    expect(result.totalAmount).toBe(1750);
    expect(result.cashAmount).toBe(1000);
  });

  it('conserve une caisse locale valide si la section distante est vide', () => {
    expect(normalizeCashRegister({}, validRegister)).toEqual(validRegister);
  });

  it('normalise les anciennes valeurs nulles ou textuelles', () => {
    const result = normalizeCashRegister({
      date: '2026-10-29',
      cashAmount: '12000',
      waveAmount: null,
      momoAmount: undefined,
      totalAmount: '12000',
      floatAmount: null,
      targetGoal: undefined,
      monthAchieved: '45000',
    });
    expect(result).toMatchObject({
      cashAmount: 12000,
      waveAmount: 0,
      momoAmount: 0,
      totalAmount: 12000,
      floatAmount: 0,
      targetGoal: 0,
      monthAchieved: 45000,
    });
  });

  it('ne modifie pas une caisse complète et valide', () => {
    expect(normalizeCashRegister(validRegister)).toEqual(validRegister);
    expect(cashRegisterNeedsRepair(validRegister)).toBe(false);
  });

  it('détecte une caisse distante à réenregistrer', () => {
    expect(cashRegisterNeedsRepair({})).toBe(true);
    expect(cashRegisterNeedsRepair({ ...validRegister, totalAmount: null })).toBe(true);
    expect(cashRegisterNeedsRepair({ ...validRegister, cashAmount: '12000' })).toBe(true);
  });

  it('crédite une ancienne caisse corrompue sans recréer NaN', () => {
    const result = creditCashRegister(
      { ...validRegister, cashAmount: Number.NaN, totalAmount: Number.NaN },
      2500,
      'wave'
    );
    expect(result.cashAmount).toBe(0);
    expect(result.waveAmount).toBe(5500);
    expect(result.momoAmount).toBe(2000);
    expect(result.totalAmount).toBe(7500);
    expect(Number.isFinite(result.totalAmount)).toBe(true);
  });
});

describe('toFiniteNumber', () => {
  it('protège les sommes contre NaN, null et les valeurs absentes', () => {
    expect(toFiniteNumber(Number.NaN)).toBe(0);
    expect(toFiniteNumber(null)).toBe(0);
    expect(toFiniteNumber(undefined)).toBe(0);
    expect(toFiniteNumber('2500')).toBe(2500);
    expect(toFiniteNumber(1.5)).toBe(1.5);
  });
});

describe('rolloverCashRegisterForDate & clôture Z', () => {
  it('bascule au jour suivant dans le même mois en conservant monthAchieved', () => {
    const rolled = rolloverCashRegisterForDate(validRegister, '2026-10-30');
    expect(rolled).toEqual({
      date: '2026-10-30',
      cashAmount: 0,
      waveAmount: 0,
      momoAmount: 0,
      totalAmount: 0,
      floatAmount: 5000,
      targetGoal: 100000,
      monthAchieved: 45000,
    });
  });

  it('remet monthAchieved à zéro au changement de mois', () => {
    const rolled = rolloverCashRegisterForDate(validRegister, '2026-11-01');
    expect(rolled.date).toBe('2026-11-01');
    expect(rolled.totalAmount).toBe(0);
    expect(rolled.monthAchieved).toBe(0);
    expect(rolled.floatAmount).toBe(5000);
    expect(rolled.targetGoal).toBe(100000);
  });

  it('détecte une caisse ouverte sur un jour précédent', () => {
    expect(isCashRegisterFromPreviousDay(validRegister, '2026-10-29')).toBe(false);
    expect(isCashRegisterFromPreviousDay(validRegister, '2026-10-30')).toBe(true);
    expect(
      isCashRegisterFromPreviousDay({ ...validRegister, totalAmount: 0 }, '2026-10-30')
    ).toBe(false);
  });

  it('crédite et bascule automatiquement avec paymentDateISO', () => {
    const next = creditCashRegister(validRegister, 4000, 'especes', '2026-10-30');
    expect(next.date).toBe('2026-10-30');
    expect(next.cashAmount).toBe(4000);
    expect(next.waveAmount).toBe(0);
    expect(next.totalAmount).toBe(4000);
    expect(next.monthAchieved).toBe(49000);
  });

  it('construit un rapport Z immuable puis réinitialise la caisse du jour', () => {
    const report = buildDailyClosingReport(
      validRegister,
      16500,
      '2026-10-29T19:30:00.000Z',
      ' Monnaie manquante '
    );
    expect(report.date).toBe('2026-10-29');
    expect(report.theoreticalCash).toBe(17000);
    expect(report.countedCash).toBe(16500);
    expect(report.variance).toBe(-500);
    expect(report.note).toBe('Monnaie manquante');

    const reset = resetCashRegisterAfterClosing(validRegister, '2026-10-29');
    expect(reset.totalAmount).toBe(0);
    expect(reset.cashAmount).toBe(0);
    expect(reset.floatAmount).toBe(5000);
    expect(reset.monthAchieved).toBe(45000);
  });
});

describe('appendOrderPayment & summarizeOrderPayments', () => {
  it('reconstitue l’acompte historique pour une commande sans payments[]', () => {
    const payments = appendOrderPayment(
      {
        payments: undefined,
        depositPaid: 3000,
        paymentMethod: 'wave',
        receivedAt: '2026-10-28T09:00:00.000Z',
      },
      {
        amount: 2000,
        method: 'especes',
        kind: 'balance',
        recordedAt: '2026-10-29T14:00:00.000Z',
        note: 'Remise comptoir',
      }
    );
    expect(payments).toHaveLength(2);
    expect(payments[0]).toMatchObject({ amount: 3000, method: 'wave', kind: 'deposit' });
    expect(payments[1]).toMatchObject({ amount: 2000, method: 'especes', kind: 'balance' });
    expect(summarizeOrderPayments(payments)).toEqual({
      especes: 2000,
      wave: 3000,
      momo: 0,
      om: 0,
    });
  });

  it('ignore un paiement de montant nul ou négatif', () => {
    const payments = appendOrderPayment(
      {
        payments: [],
        depositPaid: 0,
        paymentMethod: 'especes',
        receivedAt: '2026-10-29T10:00:00.000Z',
      },
      {
        amount: 0,
        method: 'especes',
        kind: 'balance',
        recordedAt: '2026-10-29T12:00:00.000Z',
      }
    );
    expect(payments).toEqual([]);
  });
});
