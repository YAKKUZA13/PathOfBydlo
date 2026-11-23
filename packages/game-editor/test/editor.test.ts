import { describe, expect, it } from 'vitest';
import { CONTENT_CATALOG, CRYPT_OF_ASHES } from '@arpg/game-content';
import { parseDungeon } from '@arpg/game-dungeon';
import {
  EditorSession,
  addPlacementCommand,
  copyDraft,
  normalizeRotation,
  snapToGrid,
} from '../src/index';

function session(): EditorSession {
  const draft = copyDraft(CRYPT_OF_ASHES, 'user_001', 'copy-crypt', 'My Crypt');
  return new EditorSession(draft, { catalog: CONTENT_CATALOG, authorId: 'user_001' });
}

describe('editor commands and undo/redo', () => {
  it('moves a placement on the 0.5 grid and restores exact JSON on undo', () => {
    const editor = session();
    const before = JSON.stringify(editor.getDraft());
    const result = editor.execute({
      kind: 'move-placement',
      placementId: 'p-pillar-nw',
      position: [3.27, 0, -2.13],
    });
    expect(result.changed).toBe(true);
    const moved = editor.getDraft().placements.find((p) => p.id === 'p-pillar-nw')!;
    expect(moved.position[0]).toBe(3.5);
    expect(moved.position[2]).toBe(-2);
    expect(editor.undo()).toBe(true);
    expect(JSON.stringify(editor.getDraft())).toBe(before);
    expect(editor.canRedo()).toBe(true);
    expect(editor.redo()).toBe(true);
    expect(editor.getDraft().placements.find((p) => p.id === 'p-pillar-nw')!.position[0]).toBe(3.5);
  });

  it('normalizes rotations and snapping helpers', () => {
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(snapToGrid(1.26)).toBe(1.5);
    expect(snapToGrid(-1.24)).toBe(-1);
  });

  it('adds and removes a placement with a deterministic id', () => {
    const editor = session();
    const draft = editor.getDraft();
    const command = addPlacementCommand(draft, 'crypt-brazier', -9.2, 7.9);
    editor.execute(command);
    expect(editor.getDraft().placements.length).toBe(draft.placements.length + 1);
    const added = editor.getDraft().placements.at(-1)!;
    expect(added.prefabId).toBe('crypt-brazier');
    expect(added.position).toEqual([-9, 0, 8]);
    editor.undo();
    expect(editor.getDraft().placements.length).toBe(draft.placements.length);
  });

  it('keeps top-level boss and combat.boss in sync when changing ability', () => {
    const editor = session();
    editor.execute({
      kind: 'set-boss-ability',
      slot: 2,
      abilityId: 'chaos-construct.crush',
    });
    const draft = editor.getDraft();
    expect(draft.boss.selectedAbilityIds[2]).toBe('chaos-construct.crush');
    expect(draft.combat!.boss.selectedAbilityIds[2]).toBe('chaos-construct.crush');
    expect(draft.boss.damageOverrides['chaos-construct.crush']).toBeUndefined();
  });

  it('surfaces a validation error and clears it on undo', () => {
    const editor = session();
    // Wall off the arena doorway with four wall panels.
    for (let i = 0; i < 6; i++) {
      editor.execute(
        addPlacementCommand(editor.getDraft(), 'crypt-wall-01', 11.4, -5 + i * 2.2, 90),
      );
    }
    const result = editor.validate();
    expect(result.valid).toBe(false);
    expect(
      result.diagnostics.some(
        (d) => d.code === 'ARENA_UNREACHABLE' || d.code === 'EXIT_UNREACHABLE',
      ),
    ).toBe(true);
    while (editor.canUndo()) editor.undo();
    expect(editor.validate().valid).toBe(true);
  });

  it('round-trips draft JSON without losing fields', () => {
    const editor = session();
    editor.execute({ kind: 'set-title', title: 'Ashes Revisited' });
    editor.execute({ kind: 'set-seed', seed: 777 });
    const json = JSON.stringify(editor.toJSON());
    const reloaded = EditorSession.fromJSON(json, {
      catalog: CONTENT_CATALOG,
      authorId: 'user_001',
    });
    expect(reloaded.ok).toBe(true);
    expect(JSON.stringify(reloaded.session!.toJSON())).toBe(JSON.stringify(editor.toJSON()));
    // And the schema still parses it.
    expect(parseDungeon(JSON.parse(json)).ok).toBe(true);
  });

  it('changes the playtest hash exactly when the authored JSON changes', () => {
    const editor = session();
    const initial = editor.draftHash();
    editor.execute({ kind: 'rotate-placement', placementId: 'p-barricade', rotationY: 0 });
    const changed = editor.draftHash();
    expect(changed).not.toBe(initial);
    editor.undo();
    expect(editor.draftHash()).toBe(initial);
  });

  it('resets history when loading a different draft', () => {
    const editor = session();
    editor.execute({ kind: 'set-title', title: 'X' });
    expect(editor.canUndo()).toBe(true);
    editor.replaceDraft(CRYPT_OF_ASHES);
    expect(editor.canUndo()).toBe(false);
    expect(editor.canRedo()).toBe(false);
  });
});
