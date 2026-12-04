/**
 * Money, bank, bills and a transaction log. Other systems call pay()/earn(); the HUD reads money.
 */
import type { Game, GameSystem } from './Game';
import { events } from '../core/Events';
import { fmtMoney } from '../ui/dom';

export interface Transaction { day: number; minute: number; amount: number; reason: string }
export interface PowerState { usage: number; balance: number; dueDay: number; cut: boolean; lastBill: number; lastBillDay: number }
export interface EconomyState { money: number; bank: number; debt: number; rentPerWeek: number; lastRentDay: number; owned: string[]; inventory: Record<string, number>; log: Transaction[]; totalEarned: number; totalSpent: number; creditScore: number; power?: PowerState }

export const START_MONEY = 320;

export class Economy implements GameSystem {
  readonly name = 'economy';
  money = START_MONEY; bank = 0; debt = 0;
  rentPerWeek = 180; lastRentDay = 0;
  /** owned wardrobe item ids */
  owned = new Set<string>();
  /** consumables & props the player carries */
  inventory = new Map<string, number>();
  log: Transaction[] = [];
  totalEarned = 0; totalSpent = 0; creditScore = 600;
  /** Electricity account: `usage` accrues per hour (more when you are home), billed every Thursday; unpaid after `dueDay` → power cut at home. */
  power: PowerState = { usage: 0, balance: 0, dueDay: 0, cut: false, lastBill: 0, lastBillDay: 0 };
  private offs: (() => void)[] = [];

  constructor(private game: Game) {
    this.offs.push(events.on('time:hour', ({ day, hour }) => this.onHour(day, hour)));
  }

  canAfford(amount: number) { return this.money >= amount - 1e-6; }
  pay(amount: number, reason: string, opts: { silent?: boolean; allowBank?: boolean } = {}): boolean {
    if (amount <= 0) return true;
    if (this.money < amount) {
      if (opts.allowBank && this.money + this.bank >= amount) { const fromBank = amount - this.money; this.bank -= fromBank; this.money += fromBank; }
      else { if (!opts.silent) events.emit('ui:toast', { text: `Not enough cash (${fmtMoney(amount)} needed)`, kind: 'warn' }); return false; }
    }
    this.money -= amount; this.totalSpent += amount; this.record(-amount, reason);
    events.emit('economy:paid', { amount, reason });
    if (!opts.silent) events.emit('ui:toast', { text: `−${fmtMoney(amount)}  ${reason}` });
    return true;
  }
  earn(amount: number, reason: string, silent = false) {
    if (amount <= 0) return; this.money += amount; this.totalEarned += amount; this.record(amount, reason);
    events.emit('economy:earned', { amount, reason });
    if (!silent) events.emit('ui:toast', { text: `+${fmtMoney(amount)}  ${reason}`, kind: 'good' });
  }
  deposit(amount: number) { amount = Math.min(amount, this.money); if (amount <= 0) return false; this.money -= amount; this.bank += amount; this.record(-amount, 'Deposit'); return true; }
  withdraw(amount: number) { amount = Math.min(amount, this.bank); if (amount <= 0) return false; this.bank -= amount; this.money += amount; this.record(amount, 'Withdrawal'); return true; }
  payDebt(amount: number) { amount = Math.min(amount, this.debt, this.money); if (amount <= 0) return false; this.money -= amount; this.debt -= amount; this.record(-amount, 'Debt repayment'); this.creditScore = Math.min(850, this.creditScore + 5); return true; }
  addItem(id: string, n = 1) { this.inventory.set(id, (this.inventory.get(id) ?? 0) + n); }
  useItem(id: string, n = 1) { const have = this.inventory.get(id) ?? 0; if (have < n) return false; if (have === n) this.inventory.delete(id); else this.inventory.set(id, have - n); return true; }
  count(id: string) { return this.inventory.get(id) ?? 0; }
  private record(amount: number, reason: string) { this.log.push({ day: this.game.clock.day, minute: Math.floor(this.game.clock.minute), amount, reason }); if (this.log.length > 60) this.log.shift(); }

  private onHour(day: number, hour: number) {
    // weekly rent every Monday 09:00
    if (hour === 9 && (day - 1) % 7 === 0 && day !== this.lastRentDay && day > 1) {
      this.lastRentDay = day;
      events.emit('economy:billDue', { kind: 'rent', amount: this.rentPerWeek });
      if (this.pay(this.rentPerWeek, 'Weekly rent', { silent: true, allowBank: true })) events.emit('ui:toast', { text: `Rent paid: ${fmtMoney(this.rentPerWeek)}` });
      else { this.debt += this.rentPerWeek; this.creditScore = Math.max(300, this.creditScore - 25); events.emit('ui:toast', { text: `Rent overdue — ${fmtMoney(this.rentPerWeek)} added to your debt`, kind: 'warn' }); }
    }
    // the meter runs all the time, faster while you are home with the lights on
    const p = this.power; const act = this.game.getSystem<GameSystem & { homeId: string | null }>('activities'); const inside = this.game.getSystem<GameSystem & { inside: { id: string } | null }>('interiors')?.inside; p.usage += act?.homeId && inside?.id === act.homeId ? 0.6 : 0.15;
    // power bill every Thursday 12:00 — standing charge + usage; three days to pay
    if (hour === 12 && (day - 1) % 7 === 3 && day !== p.lastBillDay && day > 2) {
      p.lastBillDay = day; const bill = Math.round(8 + p.usage * 0.5); p.usage = 0; p.lastBill = bill; p.balance += bill; p.dueDay = day + 3;
      events.emit('economy:billDue', { kind: 'power', amount: bill });
      events.emit('ui:toast', { text: `Power bill: ${fmtMoney(bill)} — pay it in the Bank app or at the City Power Office by day ${p.dueDay}`, kind: 'warn' });
    }
    // overdue → the lights go out at home until you pay
    if (p.balance > 0 && !p.cut && day > p.dueDay && hour === 9) { p.cut = true; this.creditScore = Math.max(300, this.creditScore - 10); events.emit('ui:toast', { text: `Power cut at home — unpaid bill of ${fmtMoney(p.balance)}. Pay it to get the lights back.`, kind: 'warn' }); }
    // bank interest (tiny) on Sundays
    if (hour === 0 && (day - 1) % 7 === 6 && this.bank > 0) { const i = Math.floor(this.bank * 0.004); if (i > 0) { this.bank += i; this.record(i, 'Interest'); } }
  }
  /** Settle the electricity balance (cash first, then bank). */
  payPower(): boolean {
    const p = this.power; if (p.balance <= 0) return false;
    if (!this.pay(p.balance, 'Power bill', { allowBank: true })) return false;
    p.balance = 0; p.dueDay = 0; if (p.cut) { p.cut = false; events.emit('ui:toast', { text: 'Power reconnected — welcome back to the 21st century', kind: 'good' }); }
    this.creditScore = Math.min(850, this.creditScore + 2); return true;
  }
  /** Estimated next bill from the meter so far. */
  get powerEstimate() { return Math.round(8 + this.power.usage * 0.5); }

  update() { this.game.hudState.money = this.money; }
  serialize(): EconomyState { return { money: this.money, bank: this.bank, debt: this.debt, rentPerWeek: this.rentPerWeek, lastRentDay: this.lastRentDay, owned: [...this.owned], inventory: Object.fromEntries(this.inventory), log: this.log.slice(-40), totalEarned: this.totalEarned, totalSpent: this.totalSpent, creditScore: this.creditScore, power: { ...this.power } }; }
  deserialize(d: Partial<EconomyState> | undefined) {
    if (!d) return;
    this.money = d.money ?? this.money; this.bank = d.bank ?? 0; this.debt = d.debt ?? 0; this.rentPerWeek = d.rentPerWeek ?? this.rentPerWeek; this.lastRentDay = d.lastRentDay ?? 0;
    this.owned = new Set(d.owned ?? []); this.inventory = new Map(Object.entries(d.inventory ?? {})); this.log = d.log ?? []; this.totalEarned = d.totalEarned ?? 0; this.totalSpent = d.totalSpent ?? 0; this.creditScore = d.creditScore ?? 600;
    if (d.power) this.power = { usage: d.power.usage ?? 0, balance: d.power.balance ?? 0, dueDay: d.power.dueDay ?? 0, cut: !!d.power.cut, lastBill: d.power.lastBill ?? 0, lastBillDay: d.power.lastBillDay ?? 0 };
  }
  dispose() { for (const o of this.offs) o(); }
}
