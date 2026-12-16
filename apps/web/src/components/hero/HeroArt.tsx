import { TouchIcon } from '../TouchArtwork';
import { items } from './hero-model';

const gearArt = import.meta.glob('../../assets/relics/*.png', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

export function ItemArt({ id }: { id: string }) {
  const source = gearArt[`../../assets/relics/${id.split('.')[1]}.png`];
  const slot = items[id]?.slot;
  return (
    <span className="hero-item-art" aria-hidden="true">
      {source ? (
        <img src={source} alt="" draggable={false} />
      ) : (
        <TouchIcon name={slot === 'weapon' ? 'attack' : slot === 'armor' ? 'guard' : 'rune'} />
      )}
    </span>
  );
}

const sigils = {
  sword: 'M4 20l5-5m-4-3 7 7M8 13l9-10h4v4l-10 9M3 19l2 2',
  cleave: 'M3 16Q7 2 21 5Q10 8 3 16ZM7 20l10-10m-3 7 6-4',
  whirl: 'M20 6a10 10 0 1 0 1 10M20 2v5h-5m2 6a5 5 0 1 1-5-6l-2 5h4',
  heart: 'M12 20 4.3 12.4C0 8.2 6.5 2.4 12 8c5.5-5.6 12 .2 7.7 4.4L12 20Z',
  shield: 'M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6l-7-3Zm0 3v11',
  drop: 'M12 3c3.8 5.6 6 8.5 6 11a6 6 0 1 1-12 0c0-2.5 2.2-5.4 6-11Z',
  star: 'M12 2l2.6 6.8L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-3.2L12 2Z',
  flame: 'M12 22c-5 0-8-4-6-9 1-2 3-3 3-6 3 2 2 4 3 5 3-3 3-6 2-9 7 6 8 12 5 16-2 2-4 3-7 3Z',
  arrow: 'm3 20 16-16m-7 0h7v7M3 14l7-1-1 7',
  spear: 'm3 21 11-11m0 0 1-5 6-2-2 6-5 1Zm-3 0 3 3',
  roots: 'M12 3v9m0-1L5 5m7 6 7-6M12 11v4m0 0-8 5m8-5 8 5m-8-5v7',
  paw: 'M12 20c-2-1-6 1-6-3 0-2 3-5 6-5s6 3 6 5c0 4-4 2-6 3ZM5 11 3 8l2-2 2 3-2 2ZM10 9 8 5l3-2 1 4-2 2Zm4 0-1-2 1-4 3 2-2 4Zm5 2-2-2 2-3 2 2-2 3Z',
  wolf: 'm4 3 5 5h6l5-5-1 10-7 8-7-8L4 3Zm4 10 2 1m6-1-2 1m-3 4h2',
  shard: 'M12 2 19 9l-2 9-5 4-5-4-2-9 7-7Zm0 0v20M5 9l7 4 7-4',
  key: 'M9 13a5 5 0 1 1 4-4l8 8-3 3-2-2-2 2-2-2 2-2-5-3Z',
  bolt: 'M4 20 20 4M14 4h6v6M4 14l6 0v6M5 19l2 2',
  bow: 'M4 16c1-8 4-11 12-12L4 16Zm5 3L19 9m-4 0h4v4',
  crossbow: 'M4 7c9 0 13 4 13 13M4 7l13 13m-9-3L20 5m-4 0h4v4',
  circle: 'M12 2 22 12 12 22 2 12l10-10Zm0 5 5 5-5 5-5-5 5-5Z',
};

type Sigil = keyof typeof sigils;
const skillArt: Record<string, Sigil> = {
  'knight.basic_cut': 'sword',
  'knight.cleave': 'cleave',
  'knight.verdict': 'star',
  'knight.whirl': 'whirl',
  'witch.blood_sigil': 'drop',
  'witch.abyss_detonation': 'star',
  'witch.summon_wisp': 'flame',
  'druid.entangling_roots': 'roots',
  'druid.form_bear': 'paw',
  'druid.form_wolf': 'wolf',
  'ranger.shrapnel_volley': 'shard',
  'ranger.pinning_arrow': 'arrow',
  'ranger.spear_sweep': 'spear',
  'ranger.basic_piercing_shot': 'bow',
  'ranger.basic_crossbow': 'crossbow',
  'ranger.basic_spear': 'spear',
  'witch.basic_void_bolt': 'bolt',
  'druid.basic_primal_swipe': 'paw',
  'druid.basic_bear': 'paw',
  'druid.basic_wolf': 'wolf',
};
const passiveArt: Record<string, Sigil> = {
  abyss: 'star',
  mana: 'drop',
  armor: 'shield',
  hp: 'heart',
  essence: 'shard',
  crit: 'arrow',
  critdmg: 'arrow',
  shield: 'shield',
  move: 'roots',
  cross: 'paw',
};

export function SigilArt({ name }: { name: Sigil }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={sigils[name]} />
    </svg>
  );
}

export function SkillArt({ id }: { id: string }) {
  return (
    <span className={`hero-skill-art ${id.split('.')[0]}`} aria-hidden="true">
      <SigilArt name={skillArt[id] ?? 'circle'} />
    </span>
  );
}

export function PassiveArt({ id }: { id: string }) {
  return <SigilArt name={passiveArt[id.replace(/^w\.|\d+$/g, '')] ?? 'circle'} />;
}
