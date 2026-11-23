import type { RewardDefinitionV1 } from '@arpg/game-domain';

/**
 * Reward catalog. Authors propose a tier; only the server decides the grant.
 * S1/S2 rewards are cosmetic only: no combat stats, no XP multipliers.
 */
export const REWARDS: Record<string, RewardDefinitionV1> = {
  'reward.standard.ashen-wisp': {
    schemaVersion: 1,
    id: 'reward.standard.ashen-wisp',
    title: 'Ashen Wisp Familiar',
    description: 'A cosmetic wisp that trails your witch through the atlas.',
    tier: 'standard',
    kind: 'cosmetic',
    cosmeticId: 'cosmetic.ashen-wisp',
  },
  'reward.standard.crypt-banner': {
    schemaVersion: 1,
    id: 'reward.standard.crypt-banner',
    title: 'Crypt Banner',
    description: 'A tattered banner for your profile card.',
    tier: 'standard',
    kind: 'cosmetic',
    cosmeticId: 'cosmetic.crypt-banner',
  },
  'reward.greater.voidsigil': {
    schemaVersion: 1,
    id: 'reward.greater.voidsigil',
    title: 'Void Sigil',
    description: 'Animated profile sigil reserved for greater author challenges.',
    tier: 'greater',
    kind: 'cosmetic',
    cosmeticId: 'cosmetic.void-sigil',
  },
  'reward.cosmetic.pale-lantern': {
    schemaVersion: 1,
    id: 'reward.cosmetic.pale-lantern',
    title: 'Pale Lantern',
    description: 'A small lantern glow on the atlas map.',
    tier: 'cosmetic',
    kind: 'cosmetic',
    cosmeticId: 'cosmetic.pale-lantern',
  },
};

export const REWARD_TIER_DEFAULT: Record<string, string> = {
  standard: 'reward.standard.ashen-wisp',
  greater: 'reward.greater.voidsigil',
  cosmetic: 'reward.cosmetic.pale-lantern',
};
