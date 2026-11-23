import { DAMAGE_TYPES, type DungeonDefinitionV1 } from '@arpg/game-domain';
import type { EditorCommand } from '@arpg/game-editor';
import { CATALOG } from '../content';
import { NumberField } from './EditorFields';

export function BossInspector({
  definition,
  run,
}: {
  definition: DungeonDefinitionV1;
  run: (command: EditorCommand) => void;
}) {
  const selection = definition.boss;
  const boss = CATALOG.bosses[selection.archetypeId];
  const patch = (value: Partial<DungeonDefinitionV1['boss']>) =>
    run({ kind: 'patch-draft', patch: { boss: { ...selection, ...value } } });
  return (
    <>
      <h2>Босс</h2>
      <label>
        Противник
        <select
          value={selection.archetypeId}
          onChange={(e) => run({ kind: 'set-boss-archetype', archetypeId: e.currentTarget.value })}
        >
          {Object.values(CATALOG.bosses).map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.title}
            </option>
          ))}
        </select>
      </label>
      {([0, 1, 2] as const).map((index) => {
        const id = selection.selectedAbilityIds[index];
        const ability = boss?.abilities.find((entry) => entry.abilityId === id);
        return (
          <div key={index} className="editor-context">
            <label>
              Способность {index + 1}
              <select
                value={id}
                onChange={(e) =>
                  run({ kind: 'set-boss-ability', slot: index, abilityId: e.currentTarget.value })
                }
              >
                {boss?.abilities.map((entry) => (
                  <option
                    key={entry.abilityId}
                    value={entry.abilityId}
                    disabled={
                      entry.abilityId !== id &&
                      selection.selectedAbilityIds.includes(entry.abilityId)
                    }
                  >
                    {entry.title}
                  </option>
                ))}
              </select>
            </label>
            {ability && (
              <label>
                Тип урона
                <select
                  value={selection.damageOverrides[id] ?? ability.allowedDamageTypes[0]}
                  onChange={(e) =>
                    run({
                      kind: 'set-boss-damage',
                      abilityId: id,
                      damageType: e.currentTarget.value,
                    })
                  }
                >
                  {ability.allowedDamageTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </label>
            )}
          </div>
        );
      })}
      <details className="editor-advanced">
        <summary>Характеристики босса</summary>
        <NumberField
          label="Здоровье ×"
          value={selection.healthMultiplier ?? 1}
          min={0.9}
          max={1.35}
          onChange={(healthMultiplier) => patch({ healthMultiplier })}
        />
        <NumberField
          label="Урон ×"
          value={selection.damageMultiplier ?? 1}
          min={0.8}
          max={1.25}
          onChange={(damageMultiplier) => patch({ damageMultiplier })}
        />
        <NumberField
          label="Скорость ×"
          value={selection.speedMultiplier ?? 1}
          min={0.85}
          max={1.15}
          onChange={(speedMultiplier) => patch({ speedMultiplier })}
        />
        {DAMAGE_TYPES.map((type) => (
          <NumberField
            key={type}
            label={`${type} сопротивление Δ`}
            value={selection.resistanceDelta?.[type] ?? 0}
            min={-0.15}
            max={0.2}
            onChange={(value) =>
              patch({ resistanceDelta: { ...selection.resistanceDelta, [type]: value } })
            }
          />
        ))}
      </details>
    </>
  );
}

export function RulesInspector({
  definition,
  run,
}: {
  definition: DungeonDefinitionV1;
  run: (command: EditorCommand) => void;
}) {
  return (
    <>
      <h2>Правила карты</h2>
      {Object.values(CATALOG.mapRules).map((rule) => {
        const instance = definition.combat?.mapRules.find((entry) => entry.ruleId === rule.ruleId);
        return (
          <section className="editor-context" key={rule.ruleId}>
            <label className="check-label">
              <input
                type="checkbox"
                checked={!!instance}
                onChange={(e) =>
                  e.currentTarget.checked
                    ? run({
                        kind: 'set-rule',
                        rule: {
                          ruleId: rule.ruleId,
                          version: rule.version,
                          parameters: Object.fromEntries(
                            rule.params.map((param) => [param.name, param.default]),
                          ),
                        },
                      })
                    : run({ kind: 'remove-rule', ruleId: rule.ruleId })
                }
              />
              {rule.title}
            </label>
            <p className="muted">{rule.description}</p>
            {instance &&
              rule.params.map((param) => (
                <NumberField
                  key={param.name}
                  label={param.name}
                  min={param.min}
                  max={param.max}
                  step={param.kind === 'int' ? 1 : 0.05}
                  value={instance.parameters[param.name] ?? param.default}
                  onChange={(value) =>
                    run({
                      kind: 'set-rule',
                      rule: {
                        ...instance,
                        parameters: { ...instance.parameters, [param.name]: value },
                      },
                    })
                  }
                />
              ))}
          </section>
        );
      })}
    </>
  );
}
