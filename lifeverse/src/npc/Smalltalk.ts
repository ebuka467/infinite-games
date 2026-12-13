/**
 * Generated small talk for the island's residents: greetings, reactions by tone, local tips,
 * gossip and job chatter. Deterministic per (person, day, hour) so re-asking repeats sensibly.
 */
import { Rng, hashString } from '../core/Random';
import type { Person } from './Census';
import type { Tone } from '../ui/Dialogue';

export interface Relationship { affinity: number; met: number; lastDay: number; lastTone: Tone | null; name: string }
export interface TalkContext { hour: number; day: number; weekend: boolean; weather: string; district: string; rel: Relationship; playerName: string; nearbyVenue: string | null; nearbyVenueKind: string | null; wanted: number; playerLooksRough: boolean }

const pick = <T,>(rng: Rng, a: T[]) => a[rng.int(0, a.length - 1)];

export function greeting(p: Person, c: TalkContext): string {
  const rng = new Rng(hashString(p.id) ^ (c.day * 131 + Math.floor(c.hour)));
  const name = c.rel.met > 1 ? c.playerName : '';
  const tod = c.hour < 12 ? 'morning' : c.hour < 18 ? 'afternoon' : 'evening';
  if (c.wanted > 0) return pick(rng, ['Aren\'t you the one the police are after? I\'m not talking to you.', 'Keep walking. I don\'t want any trouble.', 'Shouldn\'t you be hiding somewhere?']);
  if (c.rel.lastTone === 'rude' && c.rel.lastDay >= c.day - 2) return pick(rng, ['Oh. You again.', 'Last time you were quite rude, you know.', 'What do you want now?', 'Hm. Hello, I suppose.']);
  if (c.rel.affinity >= 5) return pick(rng, [`${name}! Good to see you.`, `There you are, ${name}. How\'s the day treating you?`, `My favourite neighbour. Hello!`, `${name}! I was just thinking about you.`]);
  if (p.age === 'child') return pick(rng, ['Hi! Do you want to see my scooter?', 'Are you a grown-up? You look like a grown-up.', 'My mum says not to talk to strangers. But hi.', 'Have you seen a brown dog? He runs off sometimes.', 'I can count to a hundred. Want to hear?']);
  if (p.age === 'teen') return pick(rng, ['Hey.', 'Sup.', 'Oh, hey. Didn\'t see you there.', 'You lost or something?', 'If you\'re looking for the arcade, it\'s on Tokyo Street.']);
  if (p.age === 'elder') return pick(rng, [`Good ${tod} to you.`, 'Ah, a new face. Or an old one I\'ve forgotten.', 'In my day this whole bay was fishing boats.', 'Lovely weather for the knees. Terrible, I mean.', 'You look like you could use a cup of tea.']);
  if (p.role === 'officer') return pick(rng, ['Everything all right here, citizen?', 'Move along, nothing to see.', 'Afternoon. Stay out of trouble.', 'You seen anything suspicious around the port?']);
  if (p.role === 'medic') return pick(rng, ['You look healthy enough. Keep it up.', 'Long shift. Don\'t make it longer, eh?', 'Drink water. Everybody forgets to drink water.']);
  if (p.role === 'teacher') return pick(rng, ['Are you a parent? Pick-up is at three.', 'Thirty children and one of me. Send help.', 'Do you know anything about volcanoes? Year 5 has questions.']);
  if (p.role === 'staff' && p.job) return pick(rng, [`Welcome in. I\'m ${p.first}, I work here.`, 'Let me know if you need anything.', 'Busy day, busy day.', `We\'re the best ${p.job.family} on the island, honestly.`]);
  const warmth = p.personality.warmth;
  if (warmth > 0.66) return pick(rng, [`Good ${tod}! Beautiful day on the island, isn\'t it?`, 'Hello there! New in Sunset Bay?', 'Hi! I don\'t think we\'ve met. I\'m ' + p.first + '.', 'Oh hello! Lovely to see a friendly face.']);
  if (warmth > 0.33) return pick(rng, [`Good ${tod}.`, 'Hello.', 'Hi. Can I help you?', 'Yes?']);
  return pick(rng, ['What.', 'I\'m in a hurry.', 'Do I know you?', '…Yes?']);
}

export function playerChoices(p: Person, c: TalkContext): { text: string; tone: Tone; hint?: string }[] {
  const list: { text: string; tone: Tone; hint?: string }[] = [];
  const rng = new Rng(hashString(p.id) ^ (c.day * 17));
  list.push({ text: pick(rng, ['Lovely day, isn\'t it?', 'How are you doing today?', 'Hi! I\'m new around here — nice to meet you.', 'I like your style.']), tone: 'kind', hint: 'kind' });
  list.push({ text: pick(rng, ['Any news around here?', 'What do you do?', 'Know a good place to eat nearby?', 'Been living here long?']), tone: 'ask', hint: 'ask' });
  if (p.personality.humour > 0.4 || c.rel.affinity > 2) list.push({ text: pick(rng, ['Why did the seagull cross the harbour? To get to the other tide.', 'I hear the fish here are very well read. They\'re always in schools.', 'Nice island. Shame about the ferry prices, right?']), tone: 'joke', hint: 'joke' });
  list.push({ text: pick(rng, ['Out of my way.', 'Why are you still talking to me?', 'Nobody asked you.']), tone: 'rude', hint: 'rude' });
  return list.slice(0, 4);
}

export function reaction(p: Person, c: TalkContext, tone: Tone): string {
  const rng = new Rng(hashString(p.id) ^ (c.day * 71 + Math.floor(c.hour * 2)) ^ hashString(tone));
  const warm = p.personality.warmth, patient = p.personality.patience;
  if (tone === 'kind') {
    if (p.age === 'child') return pick(rng, ['Thanks! I like you.', 'You\'re nice. Bye!', 'Okay! Want to see me jump?']);
    if (warm > 0.5) return pick(rng, ['Isn\'t it just! The light on the water this time of day…', 'Doing well, thanks for asking. You?', 'Welcome to the island! You\'ll love it here.', 'That\'s kind of you. Have a wonderful day.']);
    return pick(rng, ['Hm. Fine, I suppose.', 'Yes. Well. Nice of you to say.', 'It\'s all right. Bit windy.']);
  }
  if (tone === 'rude') {
    if (p.age === 'child') return pick(rng, ['That\'s mean! I\'m telling my mum.', '…Okay.', 'You\'re a grumpy one.']);
    if (p.role === 'officer') return pick(rng, ['Careful. I\'ve arrested people for less attitude.', 'Watch your tone with an officer.']);
    if (patient > 0.6) return pick(rng, ['All right, all right. No need for that.', 'Someone woke up on the wrong side of the island.', 'Have a nice day anyway. Try to, at least.']);
    return pick(rng, ['Excuse me?! Charming.', 'Right back at you, sunshine.', 'And people wonder why I don\'t like newcomers.', 'Rude. Noted.']);
  }
  if (tone === 'joke') {
    if (p.personality.humour > 0.55) return pick(rng, ['Ha! That\'s terrible. I love it.', 'Oh no. Oh, that\'s awful. Tell me another one.', 'Heh. Not bad, newcomer.']);
    return pick(rng, ['…Right.', 'Is that a joke? I can never tell.', 'Hm. My kids would like that one.']);
  }
  if (tone === 'ask') return answer(p, c, rng);
  return pick(rng, ['See you around.', 'Take care now.', 'Right then.']);
}

function answer(p: Person, c: TalkContext, rng: Rng): string {
  const job = p.job; const opts: string[] = [];
  if (job) opts.push(`I'm a ${job.title}. Pays the rent, mostly. ${job.family === 'hospital' ? 'The night shifts are brutal.' : job.family === 'office' ? 'Lots of spreadsheets.' : job.family === 'warehouse' ? 'You learn to love forklifts.' : ''}`.trim());
  if (p.role === 'retiree') opts.push('Retired. Forty years at the port, and now I mostly feed the gulls and complain about the council.');
  if (p.role === 'student') opts.push('Still at school. Exams soon. Don\'t remind me.');
  if (p.role === 'homemaker') opts.push('I run the house — which is more work than any office, believe me.');
  if (c.nearbyVenue) opts.push(`If you're hungry, ${c.nearbyVenue} is just around the corner. ${c.nearbyVenueKind === 'ramen' ? 'Get the tonkotsu.' : c.nearbyVenueKind === 'cafe' ? 'The coffee is strong.' : c.nearbyVenueKind === 'bakery' ? 'Go early — the croissants sell out.' : 'Decent prices.'}`);
  opts.push(pick(rng, [
    'News? The council wants to widen the ring highway again. Nobody asked us.',
    'They say the lighthouse keeper hasn\'t left the rock in twenty years. I think he just likes the quiet.',
    'Watch out for the trams on Capitol Avenue. They do not stop for anyone.',
    'If you want work, check the notice boards — the port and the warehouses are always hiring.',
    'The market in the Capital has the best fruit. Tuesdays.',
    'There\'s a boat you can rent down at the marina. Bring a jumper; it gets cold out on the bay.',
    'My neighbour swears she saw a deer in the Pine Wilderness. On a bicycle. The deer, not her.',
    'The school fair is next week. Someone always falls in the duck pond.',
    'Venice Canals flood every winter and every winter they act surprised.',
    `Been here ${p.age === 'elder' ? 'all my life' : rng.int(2, 20) + ' years'}. Wouldn't live anywhere else.`,
    'Avoid the airport road at rush hour. Trust me.',
    'If you see a man selling "genuine" watches by the station — they are not genuine.'
  ]));
  return pick(rng, opts);
}

export function bumpLine(p: Person, speed: number): string {
  const rng = new Rng(hashString(p.id) ^ Math.floor(speed * 100));
  if (p.age === 'child') return pick(rng, ['Ow!', 'Hey! Watch it!', 'You bumped me!']);
  if (p.role === 'officer') return pick(rng, ['Oi! Watch where you\'re going.', 'Slow down, citizen.', 'That\'s a warning.']);
  if (speed > 7) return pick(rng, ['Hey! Watch it!', 'What is wrong with you?!', 'Are you blind?!', 'Seriously?!']);
  return pick(rng, ['Oops — sorry.', 'Careful there.', 'Excuse you.', 'Hey.']);
}
export function idleLine(p: Person, c: TalkContext): string | null {
  const rng = new Rng(hashString(p.id) ^ (Math.floor(c.hour * 6) + c.day * 999));
  if (rng.next() > 0.5) return null;
  if (c.weather === 'rain' || c.weather === 'storm') return pick(rng, ['Ugh, this rain.', 'Forgot my umbrella again.', 'Lovely weather for ducks.']);
  if (c.hour >= 22 || c.hour < 5) return pick(rng, ['Should be in bed.', 'Long night.', '*yawns*']);
  if (p.age === 'child') return pick(rng, ['La la la…', 'I\'m a dinosaur! Rawr.', 'Race you to the corner!']);
  if (p.role === 'worker' && c.hour >= 7 && c.hour < 9) return pick(rng, ['Late, late, late…', 'Coffee first. Then everything else.', 'Where did I put my pass…']);
  if (c.district === 'flamingo-strip' && rng.next() < 0.7) return pick(rng, c.hour >= 19 || c.hour < 5
    ? ['The neon\'s prettier than the people.', 'Lost the rent at the Pelican. Again.', 'Ocean Drive, baby. Ocean Drive.', '*adjusts sunglasses, at night*', 'Is that the Channel 9 chopper?', 'Pastel suit, pastel problems.']
    : ['Sunscreen. Sunscreen. Sunscreen.', 'Look at that convertible. LOOK at it.', 'Flamingo Avenue is a vibe, isn\'t it?', 'Where did I park the Breeze…', '*hums synthwave*', 'The Marlin does a mean daiquiri.', 'Too hot for a blazer. Wearing it anyway.']);
  return pick(rng, ['Hm, hm, hm…', 'Nice day.', '*checks phone*', 'Did I lock the door?', 'Milk, bread, eggs…']);
}
