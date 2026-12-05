import type { DungeonSummaryDto } from '@arpg/game-protocol';
import { PublishedScenePreview } from './PublishedScenePreview';

const previews = import.meta.glob('../assets/locations/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
}) as Record<string, string>;

const names: Record<string, string> = {
  'reward.standard.ashen-wisp': 'Пепельный огонёк',
  'reward.standard.crypt-banner': 'Знамя склепа',
  'reward.greater.voidsigil': 'Печать Бездны',
  'reward.cosmetic.pale-lantern': 'Бледный фонарь',
};

export function firstClearName(summary: DungeonSummaryDto): string {
  const reward = summary.firstClearReward;
  return reward
    ? `${names[reward.id] ?? reward.title} за первое прохождение`
    : 'Опыт за прохождение';
}

export function DungeonPreview({ summary }: { summary: DungeonSummaryDto }) {
  const shot = previews[`../assets/locations/${summary.id}-${summary.templateId}.webp`];
  return (
    <figure className="location-preview">
      {shot ? (
        <img src={shot} alt={`Игровая сцена · ${summary.title}`} decoding="async" />
      ) : (
        <PublishedScenePreview
          key={summary.revisionHash}
          id={summary.id}
          revision={summary.revision}
          title={summary.title}
        />
      )}
    </figure>
  );
}
