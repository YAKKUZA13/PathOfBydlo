import { feedbackFor } from './combatFeedback';
import type { CombatEvent, FrameSnapshot, SkillDefinitionV1 } from '@arpg/game-domain';

const voices = {
  draw: ['triangle', 330, 125, 0.075, 0.08],
  bolt: ['square', 160, 62, 0.07, 0.037],
  magic: ['sine', 540, 285, 0.14, 0.045],
  swing: ['triangle', 172, 65, 0.085, 0.031],
  body: ['triangle', 104, 49, 0.082, 0.07],
  armor: ['triangle', 815, 241, 0.1, 0.032],
  warning: ['triangle', 310, 525, 0.18, 0.078],
  exit: ['sawtooth', 196, 392, 0.24, 0.047],
  block: ['square', 262, 118, 0.095, 0.042],
  parry: ['sine', 840, 1650, 0.23, 0.083],
  avoid: ['sine', 335, 127, 0.12, 0.041],
  miss: ['triangle', 390, 102, 0.065, 0.029],
  heal: ['sine', 523, 784, 0.32, 0.065],
  break: ['triangle', 1500, 138, 0.215, 0.075],
  stagger: ['triangle', 228, 44, 0.29, 0.09],
  pin: ['triangle', 970, 420, 0.17, 0.048],
  form: ['sine', 247, 494, 0.26, 0.045],
  combo: ['triangle', 440, 715, 0.14, 0.035],
  fall: ['triangle', 165, 52, 0.22, 0.043],
} as const;

const transients = {
  draw: [2600, 0.036, 0.051],
  bolt: [1250, 0.055, 0.085],
  swing: [740, 0.08, 0.057],
  body: [450, 0.048, 0.06],
  armor: [3100, 0.05, 0.05],
} as const;
const noiseBuffers = new WeakMap<AudioContext, AudioBuffer>();

function playTransient(audio: AudioContext, cue: keyof typeof transients, now: number): void {
  let noise = noiseBuffers.get(audio);
  if (!noise) {
    noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.1), audio.sampleRate);
    const channel = noise.getChannelData(0);
    let seed = 193;
    for (let i = 0; i < channel.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      channel[i] = (seed / 0x100000000) * 2 - 1;
    }
    noiseBuffers.set(audio, noise);
  }
  const [frequency, duration, level] = transients[cue];
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const amp = audio.createGain();
  source.buffer = noise;
  filter.type = 'bandpass';
  filter.frequency.value = frequency;
  filter.Q.value = 0.7;
  amp.gain.setValueAtTime(level, now);
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  source.connect(filter);
  filter.connect(amp);
  amp.connect(audio.destination);
  source.onended = () => {
    source.disconnect();
    filter.disconnect();
    amp.disconnect();
  };
  source.start(now);
  source.stop(now + duration);
}

function cueFor(
  event: CombatEvent,
  frame: Readonly<FrameSnapshot> | null,
  skills: Readonly<Record<string, SkillDefinitionV1>>,
): keyof typeof voices | undefined {
  const result = feedbackFor(event);
  if (result) return result.cue;
  switch (event.kind) {
    case 'ProjectileSpawned': {
      const missile = frame?.entities.find((entity) => entity.id === event.projectileId);
      const source = frame?.entities.find((entity) => entity.id === event.sourceId);
      const id = missile?.archetypeId ?? source?.action?.actionId ?? '';
      if (id === 'ranger.basic_crossbow') return 'bolt';
      if (id.startsWith('ranger.') || missile?.projectile?.damageType === 'physical') return 'draw';
      return 'magic';
    }
    case 'ActionActivated': {
      const action = frame?.entities.find((entity) => entity.id === event.actorId)?.action;
      if (
        action?.instanceId === event.actionInstanceId &&
        skills[action.actionId]?.hit?.hitShape.kind === 'arcSector'
      )
        return 'swing';
      return;
    }
    case 'DamageDealt':
      return event.actionInstanceId.startsWith('dot:') ? 'body' : undefined;
    case 'TelegraphStarted':
      if (
        event.sourceId === 'player' ||
        frame?.entities.find((e) => e.id === event.sourceId)?.faction === 'player'
      )
        return;
      return event.walkOut ? 'exit' : 'warning';
    case 'ComboTriggered':
      return 'combo';
    case 'PlayerDied':
      return 'fall';
    default:
      return;
  }
}

type Cue = keyof typeof voices;
const priority: Cue[] = [
  'fall',
  'exit',
  'warning',
  'parry',
  'break',
  'block',
  'heal',
  'stagger',
  'avoid',
  'combo',
  'pin',
  'form',
  'armor',
  'body',
  'miss',
  'bolt',
  'draw',
  'magic',
  'swing',
];
const lastSound = new WeakMap<AudioContext, { time: number; cue: Cue }>();

export function combatCues(
  events: readonly CombatEvent[],
  frame: Readonly<FrameSnapshot> | null,
  skills: Readonly<Record<string, SkillDefinitionV1>>,
) {
  const cues = new Set<Cue>();
  for (const event of events) {
    const cue = cueFor(event, frame, skills);
    if (cue) cues.add(cue);
  }
  const ranked = priority.filter((c) => cues.has(c));
  // Keep the alert isolated. Other batches get at most one secondary voice.
  return ranked.slice(
    0,
    ranked[0] === 'exit' || ranked[0] === 'warning' || ranked[0] === 'fall' ? 1 : 2,
  );
}

export function playCombatAudio(
  audio: AudioContext,
  events: readonly CombatEvent[],
  frame: Readonly<FrameSnapshot> | null,
  skills: Readonly<Record<string, SkillDefinitionV1>>,
): void {
  if (audio.state !== 'running') return;
  const cues = combatCues(events, frame, skills);
  const now = audio.currentTime;
  const last = lastSound.get(audio);
  const primary = cues[0];
  if (
    !primary ||
    (last &&
      now - last.time < (last.cue === 'exit' || last.cue === 'warning' ? 0.16 : 0.055) &&
      priority.indexOf(last.cue) <= priority.indexOf(primary))
  )
    return;
  lastSound.set(audio, { time: now, cue: primary });
  for (const cue of cues) {
    const [wave, start, end, duration, level] = voices[cue];
    const oscillator = audio.createOscillator();
    const amp = audio.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(start, now);
    oscillator.frequency.exponentialRampToValueAtTime(end, now + duration);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(cue === primary ? level : level * 0.35, now + 0.006);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    oscillator.connect(amp);
    amp.connect(audio.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      amp.disconnect();
    };
    oscillator.start(now);
    oscillator.stop(now + duration);
    if (cue === primary && cue in transients)
      playTransient(audio, cue as keyof typeof transients, now);
  }
}
