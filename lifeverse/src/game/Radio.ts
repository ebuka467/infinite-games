/**
 * The car radio: six stations of invented music, DJs who talk too much, the island's advertisers and a newsroom that
 * reacts to what you have just done. There is no audio — the radio is text on the HUD while you drive (and a phone app
 * to tune it), the way subtitles would read it out. Everything here is fiction; the brands are the ones on the billboards.
 */
import type { Game, GameSystem } from './Game';
import { events } from '../core/Events';
import { ADS } from '../render/Signs';
import { spec as vehicleSpec } from '../vehicles/Fleet';

export interface Track { title: string; artist: string }
export interface Station { id: string; name: string; freq: string; genre: string; dj: string; color: string; tracks: Track[]; chatter: string[] }

export const STATIONS: Station[] = [
  { id: 'flamingo', name: 'Flamingo FM', freq: '98.6', genre: 'synthwave & sunburn', dj: 'Ricky Neon', color: '#ff5fa2',
    tracks: [{ title: 'Neon Heartbreak', artist: 'Velvet Vendetta' }, { title: 'Ocean Drive at 3 a.m.', artist: 'Chrome Lagoon' }, { title: 'Pastel Getaway', artist: 'The Saxophone Problem' }, { title: 'Hold Me (Like a Grudge)', artist: 'Miami Nice' }, { title: 'Convertible Tears', artist: 'Laser Flamingo' }, { title: 'Turbo Romance', artist: 'Gated Reverb' }, { title: 'Palm Tree Static', artist: 'Chrome Lagoon' }, { title: 'Dial Tone Dreams', artist: 'Synthia' }],
    chatter: ['Ricky Neon here, and yes, the shirt is louder than the song.', 'That was for everyone who bought a wedge-shaped car with wedge-shaped money.', 'Sunscreen reminder: the sun is a star and it does not like you.', 'Coming up: more saxophone than is medically advised.', 'If you are listening in traffic on Ocean Drive — you are the traffic.'] },
  { id: 'vibe', name: 'The Vibe', freq: '101.1', genre: 'afrobeats & hip hop', dj: 'DJ Shakara', color: '#ffd21f',
    tracks: [{ title: 'Sunset Bay Anthem', artist: 'Lil Danfo' }, { title: 'No Wahala', artist: 'Shakara & The Okada Boys' }, { title: 'Jollof Energy', artist: 'Ẹ̀kọ́ Sound System' }, { title: 'Pepper Dem', artist: 'Mama Put' }, { title: 'Third Mainland Nights', artist: 'Keke Kings' }, { title: 'Generator Blues', artist: 'NEPA Took Light' }, { title: 'Owambe Till Morning', artist: 'Aso Ebi Crew' }],
    chatter: ['DJ Shakara on The Vibe — if you are not dancing, see a doctor.', 'Shout-out to the danfo driver who just used the pavement as a lane. Bold.', 'Big tune, bigger traffic. Stay strong on Bay Road.', 'This next one is for the conductor shouting the wrong destination with full confidence.'] },
  { id: 'lagoon', name: 'Lagoon Lite', freq: '94.2', genre: 'soft rock for soft people', dj: 'Gentle Dave', color: '#7bdff2',
    tracks: [{ title: 'Easy Does Nothing', artist: 'The Beige Experience' }, { title: 'Sensible Shoes', artist: 'Dad Rock Orchestra' }, { title: 'Your Mother Was Right', artist: 'Mild Thunder' }, { title: 'Tea for One (Again)', artist: 'Cardigan Weather' }, { title: 'Reasonable Sunset', artist: 'The Beige Experience' }, { title: 'Nap Time, Baby', artist: 'Soft Landing' }],
    chatter: ['You are listening to Lagoon Lite, where the volume knob goes to five.', 'Gentle Dave here. Remember to hydrate, and to call someone you have been meaning to call.', 'That track was a seven on the calm scale. Lovely.', 'Traffic is moderate. Emotions are moderate. All is well.'] },
  { id: 'talk', name: 'Capitol Talk', freq: '640 AM', genre: 'angry men, all day', dj: 'Chuck Bellows', color: '#e04b3a',
    tracks: [{ title: 'THE BELLOWS HOUR', artist: 'with Chuck Bellows' }, { title: 'Caller Line Open', artist: 'nobody is calling' }, { title: 'Sponsored Rant', artist: 'brought to you by Fleecebank' }, { title: 'The Mailbag', artist: 'mostly complaints about the mailbag' }],
    chatter: ['CHUCK BELLOWS. CAPITOL TALK. And I will say it again: the ring highway is a CIRCLE. Wake up.', 'Caller, you are on the air — no, I will not calm down, calmness is how they get you.', 'The Capitol says the budget is balanced. Balanced on WHAT, Capitol? On WHAT?', 'Pelicans. Nobody is asking the hard questions about pelicans.', 'Today\'s outrage is sponsored by Mutual Mistrust Insurance. They doubt you too.'] },
  { id: 'klassik', name: 'Klassik Kaos', freq: '105.5', genre: 'classical, unsupervised', dj: 'Dr. Ludovica Fermata', color: '#b388ff',
    tracks: [{ title: 'Symphony No. 9 in D minor (abridged)', artist: 'Island Philharmonic' }, { title: 'Nocturne for Car Horn', artist: 'anon., 1987' }, { title: 'The Four Seasons (only the hot one)', artist: 'Island Philharmonic' }, { title: 'Fugue in Traffic', artist: 'J. S. Something' }, { title: 'Canon in D (ringtone version)', artist: 'Island Philharmonic' }],
    chatter: ['That was glorious, and you did not deserve it.', 'Dr. Fermata here. The composer died poor and misunderstood. Think about that at the lights.', 'Up next, forty minutes of oboe. Do not touch the dial. I will know.', 'The cellist has asked me to remind you that the cello is not a large violin.'] },
  { id: 'country', name: 'Harbour Country', freq: '88.1', genre: 'trucks, dogs, regret', dj: 'Big Earl', color: '#ffb347',
    tracks: [{ title: 'My Truck Left Me', artist: 'Dusty Boot' }, { title: 'Pickup Line', artist: 'Dale & the Flatbeds' }, { title: 'Dog Gone (Literally)', artist: 'Hank Tractor' }, { title: 'Hacienda Heartache', artist: 'Lupe & the Lanes' }, { title: 'Dirt Road to the Metro', artist: 'Dusty Boot' }, { title: 'Windmill of My Mind', artist: 'The Terrace Fields' }],
    chatter: ['Big Earl on Harbour Country. That one was about a truck. The next one is also about a truck.', 'Weather report: it is weather out there, folks.', 'Reminder from the port: a boat is just a truck that gave up.', 'This one goes out to the farm lane, where the speed limit is a suggestion and the tractor is the law.'] }
];

/** spoken ad copy, on every station (the billboards' advertisers, with a few radio-only sponsors) */
export const RADIO_ADS: string[] = [
  ...ADS.map((a) => `${a.brand}: ${a.line}`),
  'Pillz Pharmacy — ask your doctor if asking your doctor is right for you.',
  'Sunny Cabs: $3 flag fall, $1.40 a kilometre, and a driver who has opinions about your route.',
  'Cash 4 Regret Pawn: we buy your mistakes. Yes, that one too.',
  'Mutual Mistrust Insurance. Premiums up, confidence down. Call now before something happens to you.',
  'Bail Me Out Bonds — because the Police HQ release desk closes at six.',
  'Swole Patrol 24-hour gym: lift, grunt, repeat. Membership cancellation available in person, at 4 a.m., with a notary.',
  'Lemon Lot Used Cars: every car a story, most of them sad. Financing by Fleecebank, obviously.',
  'Gloop Energy. Technically a liquid. Legally a beverage.'
];

/** generic headlines when nothing you did is newsworthy */
export const NEWS_FILLER: string[] = [
  'Channel 9 news: the Capitol has approved a committee to study the previous committee.',
  'Police urge residents to lock their cars, then their doors, then their feelings.',
  'A pelican was removed from the Lucky Pelican Casino. Management says it was winning.',
  'The ring highway remains a circle, sources confirm.',
  'Weather: hot, with a chance of hot. Lagoon Lite listeners advised to take it easy.',
  'The Harbor fish market denies the fish are getting smaller. "You are getting bigger," said a spokesperson.',
  'Sunset Port union negotiations enter their third day of lunch.',
  'Airport officials say the 09/27 runway is open, closed, or both, depending on who you ask.'
];

type Segment = { kind: 'track' | 'dj' | 'ad' | 'news'; text: string; until: number };
const PATTERN: Segment['kind'][] = ['track', 'track', 'dj', 'track', 'ad', 'track', 'news', 'track', 'ad', 'dj'];
const LENGTH: Record<Segment['kind'], number> = { track: 22, dj: 9, ad: 10, news: 11 };
const RADIO_KEY = 'KeyK';

export class RadioSystem implements GameSystem {
  readonly name = 'radio';
  /** index into STATIONS, or -1 for off */
  station = 0;
  private segment: Segment | null = null; private t = 0; private step = 0; private rngState = 1;
  private recentNews: string[] = []; private offs: (() => void)[] = []; private wasOn = false;
  private spamAt = 0;
  constructor(private game: Game) {
    this.offs.push(events.on('police:wantedChanged', ({ level }) => {
      if (level >= 2) this.pushNews(`Breaking: police are pursuing a ${this.vehicleName()} through ${this.game.hudState.district || 'the island'}. Officers describe the driver as "committed".`);
      if (level >= 4) this.pushNews('The police helicopter has been scrambled. Channel 9\'s own helicopter is following it, for reasons.');
    }));
    this.offs.push(events.on('crime:committed', ({ kind }) => {
      if (kind === 'vehicle-theft') this.pushNews(`A ${this.vehicleName()} was reported stolen in ${this.game.hudState.district || 'town'}. The owner says it "had character".`);
      else if (kind === 'robbery') this.pushNews('A store on the island has been robbed. The cashier said the thief "seemed in a hurry, but polite".');
      else if (kind === 'hit-pedestrian') this.pushNews('A pedestrian was struck in a hit and run. Sue Nami & Associates have already issued a statement.');
    }));
    this.offs.push(events.on('time:hour', ({ hour }) => { if (hour % 4 === 1 && this.rand() < 0.6) this.spam(); }));
    this.offs.push(events.on('player:exitedVehicle', () => { this.wasOn = false; }));
  }
  dispose() { for (const o of this.offs) o(); }
  serialize() { return { station: this.station }; }
  deserialize(d: unknown) { const s = d as { station?: number }; if (s && typeof s.station === 'number' && s.station >= -1 && s.station < STATIONS.length) this.station = s.station; }

  /** tiny deterministic generator so the playlist order is reproducible per save */
  private rand() { this.rngState = (this.rngState * 1103515245 + 12345) & 0x7fffffff; return this.rngState / 0x7fffffff; }
  private pick<T>(list: T[]): T { return list[Math.floor(this.rand() * list.length) % list.length]; }
  private vehicleName() { const v = this.game.hudState.vehicle; if (v?.name) return v.name; try { return vehicleSpec('beige-sedan-car').name; } catch { return 'car'; } }
  pushNews(text: string) { this.recentNews.push(text); if (this.recentNews.length > 6) this.recentNews.shift(); }

  get current(): Station | null { return this.station >= 0 ? STATIONS[this.station] : null; }
  get nowPlaying(): { station: Station; text: string; kind: Segment['kind'] } | null { const st = this.current; if (!st || !this.segment) return null; return { station: st, text: this.segment.text, kind: this.segment.kind }; }
  /** HUD line: station · what is on */
  get line(): string | null { const np = this.nowPlaying; return np ? `${np.station.name} ${np.station.freq} · ${np.text}` : null; }

  tune(index: number) { this.station = Math.max(-1, Math.min(STATIONS.length - 1, index)); this.segment = null; this.t = 0; if (this.station >= 0) this.next(0); }
  next(now: number) {
    const st = this.current; if (!st) { this.segment = null; return; }
    const kind = PATTERN[this.step++ % PATTERN.length];
    let text: string;
    if (kind === 'track') { const tr = this.pick(st.tracks); text = `♪ ${tr.title} — ${tr.artist}`; }
    else if (kind === 'dj') text = `${st.dj}: ${this.pick(st.chatter)}`;
    else if (kind === 'ad') text = `AD · ${this.pick(RADIO_ADS)}`;
    else text = `NEWS · ${this.recentNews.length ? this.recentNews.shift()! : this.pick(NEWS_FILLER)}`;
    this.segment = { kind, text, until: now + LENGTH[kind] };
  }
  update(dt: number) {
    const g = this.game; const on = g.hudState.inVehicle && !!g.hudState.vehicle && !g.hudState.cinematic;
    if (!on) { if (this.wasOn) this.wasOn = false; g.hudState.radio = null; return; }
    if (!this.wasOn) { this.wasOn = true; this.rngState = (g.clock.day * 1440 + Math.floor(g.clock.minute)) | 1; if (this.station >= 0) this.next(this.t); }
    this.t += dt;
    if (g.input.consume('radio')) { this.tune(this.station + 1 >= STATIONS.length ? -1 : this.station + 1); const st = this.current; events.emit('ui:toast', { text: st ? `📻 ${st.name} ${st.freq} — ${st.genre}` : '📻 Radio off', kind: 'info' }); }
    if (this.station >= 0 && (!this.segment || this.t >= this.segment.until)) this.next(this.t);
    const st = this.current;
    g.hudState.radio = st && this.segment ? { station: `${st.name} ${st.freq}`, text: this.segment.text, color: st.color } : { station: 'Radio off', text: `press ${RADIO_KEY.replace('Key', '')} to tune`, color: '#888' };
  }
  /** a spam text from one of the island's finest businesses, straight to the phone */
  private spam() {
    const lines = [
      'FLEECEBANK: You have been pre-approved for a loan you cannot afford. Reply YES to regret.',
      'Fruut: Your Fruut 17 has finished listening. It has notes.',
      'Swipe Rite: 3 people near you swiped right. 2 were pelicans.',
      'Pillz Pharmacy: Your prescription for Sedatol is ready. So are the side effects.',
      'Lucky Pelican Casino: FREE $5 chip with your first $500. The house is also a pelican.',
      'Sue Nami & Associates: Were you injured today? Would you like to be? Call us.',
      'Snoop Home Security: Motion detected at your flat. It was you. We think.',
      'Kestrel Autos: 0% APR this weekend only (*Annual Pursuit Rate, see Police for details).',
      'Gloop Energy: You have not purchased Gloop in 4 hours. Everything OK?',
      'Bail Me Out Bonds: Hey. Just checking in. No reason.'
    ];
    const text = this.pick(lines); events.emit('phone:spam', { text });
  }
}
