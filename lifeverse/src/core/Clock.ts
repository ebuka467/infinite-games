import { events } from './Events';

/**
 * World calendar. One in-game day lasts `dayLengthMinutes` real minutes
 * (default 24 → 1 real minute = 1 game hour). Time only advances while the
 * simulation is unpaused; scenes may freeze it for cinematic consistency.
 */
export class Clock {
  day: number;
  /** minutes since midnight, fractional */
  minute: number;
  dayLengthMinutes = 24;
  frozen = false;
  private lastHour: number;

  constructor(day = 1, minute = 7 * 60 + 30) {
    this.day = day; this.minute = minute; this.lastHour = Math.floor(minute / 60);
  }
  get hour(): number { return this.minute / 60; }
  get hourInt(): number { return Math.floor(this.minute / 60); }
  /** 0 at midnight → 1 at next midnight */
  get dayFraction(): number { return this.minute / 1440; }
  get absoluteMinutes(): number { return (this.day - 1) * 1440 + this.minute; }
  get isNight(): boolean { return this.hour < 5.5 || this.hour > 20.5; }
  get label(): string {
    const h = Math.floor(this.minute / 60), m = Math.floor(this.minute % 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
  get weekday(): string { return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][(this.day - 1) % 7]; }
  get isWeekend(): boolean { return (this.day - 1) % 7 >= 5; }

  /** Advance by real seconds. */
  tick(dtSeconds: number) {
    if (this.frozen) return;
    this.advanceMinutes((dtSeconds / (this.dayLengthMinutes * 60)) * 1440);
  }
  advanceMinutes(minutes: number) {
    this.minute += minutes;
    while (this.minute >= 1440) {
      this.minute -= 1440; this.day += 1; this.lastHour = -1;
      events.emit('time:newDay', { day: this.day });
    }
    const h = Math.floor(this.minute / 60);
    if (h !== this.lastHour) { this.lastHour = h; events.emit('time:hour', { day: this.day, hour: h }); }
  }
  /** Skip to a given hour (today if ahead of now, else tomorrow). Used for sleep and story time skips. */
  skipTo(hour: number, extraDays = 0) {
    const target = hour * 60;
    let delta = target - this.minute; if (delta <= 0) delta += 1440;
    this.advanceMinutes(delta + extraDays * 1440);
  }
  /** Sun elevation in radians (-π/2..π/2): negative at night. */
  get sunElevation(): number {
    const t = (this.hour - 6) / 12; // sunrise 6, sunset 18
    return Math.sin(t * Math.PI) * 1.2;
  }
  /** 0 = full night, 1 = full day, smooth transitions around dawn/dusk */
  get daylight(): number {
    const h = this.hour;
    if (h < 5) return 0; if (h < 7) return (h - 5) / 2; if (h < 18) return 1; if (h < 20) return 1 - (h - 18) / 2; return 0;
  }
  serialize() { return { day: this.day, minute: this.minute }; }
}
