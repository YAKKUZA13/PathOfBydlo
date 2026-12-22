import type { StoreyPlan } from './terraces';

// Coordinates are local to each floor. The two courts above the cistern
// lead to opposite ends of its gallery.
export const TERRACE_PLANS: StoreyPlan[] = [
  {
    id: 'magma-spillway',
    title: 'Затонувшая крипта',
    seed: 1729,
    atlas: [844, 637],
    brief:
      'Две лестницы ведут из двора в цистерны. Пройдите через них в усыпальницу, разбейте три отряда и одолейте Костяного тирана.',
    floors: [
      {
        name: 'Входной двор',
        theme: 'ruins',
        rooms: { start: [0, 14, 10], garden: [-16, 14], chapel: [-16, 0], sluice: [0, 0, 10] },
        paths: [
          ['start', 'garden', 5],
          ['garden', 'chapel'],
          ['chapel', 'sluice'],
          ['start', 'sluice', 5],
        ],
        falls: [],
        landmarks: [
          ['chapel', -16, 19, 0],
          ['tomb', -21, 0, 0],
          ['tomb', -8, 7, 0],
        ],
      },
      {
        name: 'Затопленные цистерны',
        theme: 'cistern',
        rooms: {
          west: [-16, 14],
          east: [0, 14],
          shrine: [-16, 0],
          hall: [0, 0, 12],
          reservoir: [15, 0],
          drain: [15, -14],
          shaft: [0, -14],
        },
        paths: [
          ['west', 'east'],
          ['west', 'shrine'],
          ['east', 'hall', 5],
          ['shrine', 'hall'],
          ['hall', 'reservoir'],
          ['reservoir', 'drain'],
          ['drain', 'shaft'],
          ['hall', 'shaft'],
        ],
        falls: [
          [-9, 7, 6, 3],
          [9, -8, 5, 3],
          [-9, -9, 4, 2],
          [15, 7, 6, 4],
        ],
        landmarks: [
          ['chapel', -16, -6, 0],
          ['idol', -9, 7, 6],
          ['idol', 15, 7, 6],
        ],
      },
      {
        name: 'Усыпальница',
        theme: 'crypt',
        rooms: {
          landing: [0, 14],
          vault: [-14, 14],
          westHall: [-14, -2],
          watch: [0, -2, 10],
          gallery: [14, 14],
          gate: [14, -2],
          arena: [30, -2, 14],
        },
        paths: [
          ['landing', 'vault'],
          ['vault', 'westHall'],
          ['westHall', 'watch'],
          ['landing', 'gallery'],
          ['gallery', 'gate'],
          ['watch', 'gate'],
          ['gate', 'arena', 5],
        ],
        falls: [],
        landmarks: [
          ['tomb', -19, -2, 0],
          ['tomb', -19, 14, 0],
          ['tomb', -6, 6, 0],
          ['tomb', 6, 6, 0],
          ['chapel', 30, 7, 0],
        ],
      },
    ],
    stairs: [
      ['sluice', 'east', 5],
      ['chapel', 'west'],
      ['shaft', 'landing', 5],
    ],
    // Preserve the first publication below. Only the cistern pair changes in revision 2.
    revisedGroups: [
      {
        id: 'hall',
        spawnZoneId: 'hall',
        mobId: 'ash-stalker',
        count: 1,
        reinforcements: [{ mobId: 'crypt-channeler', count: 1, delayTicks: 0 }],
      },
    ],
    groups: [
      ['sluice', 'ash-stalker', 2],
      ['hall', 'ash-stalker', 2],
      ['watch', 'ash-stalker', 2],
      ['shrine', 'crypt-channeler', 1, true],
    ],
  },
];
