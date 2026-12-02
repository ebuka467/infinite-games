/**
 * Money, bank, bills and a transaction log. Other systems call pay()/earn(); the HUD reads money.
 */
import type { Game, GameSystem } from './Game';
import { events } from '../core/Events';
import { fmtMoney } from '../ui/dom';

export interface Transaction { day: number; minute: number; amount: number; reason: string }
export interface EconomyState { money: number; bank: number; debt: number; rentPerWeek: number; lastRentDay: number; owned: string[]; inventory: Record<string, number>; log: Transaction[]; totalEarned: number; totalSpent: number; creditScore: number }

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
    // bank interest (tiny) on Sundays
    if (hour === 0 && (day - 1) % 7 === 6 && this.bank > 0) { const i = Math.floor(this.bank * 0.004); if (i > 0) { this.bank += i; this.record(i, 'Interest'); } }
  }

  update() { this.game.hudState.money = this.money; }
  serialize(): EconomyState { return { money: this.money, bank: this.bank, debt: this.debt, rentPerWeek: this.rentPerWeek, lastRentDay: this.lastRentDay, owned: [...this.owned], inventory: Object.fromEntries(this.inventory), log: this.log.slice(-40), totalEarned: this.totalEarned, totalSpent: this.totalSpent, creditScore: this.creditScore }; }
  deserialize(d: Partial<EconomyState> | undefined) {
    if (!d) return;
    this.money = d.money ?? this.money; this.bank = d.bank ?? 0; this.debt = d.debt ?? 0; this.rentPerWeek = d.rentPerWeek ?? this.rentPerWeek; this.lastRentDay = d.lastRentDay ?? 0;
    this.owned = new Set(d.owned ?? []); this.inventory = new Map(Object.entries(d.inventory ?? {})); this.log = d.log ?? []; this.totalEarned = d.totalEarned ?? 0; this.totalSpent = d.totalSpent ?? 0; this.creditScore = d.creditScore ?? 600;
  }
  dispose() { for (const o of this.offs) o(); }
}
