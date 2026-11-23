/**
 * @arpg/game-dungeon — DungeonDefinitionV1 schema, semantic validation,
 * reachability/hazard assessment and deterministic compilation.
 */
import type {
  ContentCatalog,
  DungeonDefinitionV1,
  ValidationDiagnostic,
  ValidationResult,
  CompiledDungeon,
} from '@arpg/game-domain';
import { parseDungeonSchema } from './schema';
import { compileDungeon } from './compile';
import { validateDungeon } from './validation';

export * from './schema';
export * from './geometry';
export * from './validation';
export * from './compile';
export * from './expedition';

export interface ParseResult {
  readonly ok: boolean;
  readonly definition?: DungeonDefinitionV1;
  readonly diagnostics: readonly ValidationDiagnostic[];
}

/** Runtime parse of untrusted author JSON into the strict V1 contract. */
export function parseDungeon(input: unknown): ParseResult {
  const result = parseDungeonSchema(input);
  if (!result.ok || !result.value) {
    return {
      ok: false,
      diagnostics: result.issues.map((issue) => ({
        code: issue.code,
        jsonPointer: issue.jsonPointer,
        severity: 'error' as const,
        message: issue.message,
      })),
    };
  }
  return { ok: true, definition: result.value as DungeonDefinitionV1, diagnostics: [] };
}

export interface PipelineResult {
  readonly parsed: ParseResult;
  readonly validation?: ValidationResult;
  readonly compiled?: CompiledDungeon;
}

/** Parse → semantic validate → compile; never throws on author input. */
export function parseValidateCompile(input: unknown, catalog: ContentCatalog): PipelineResult {
  const parsed = parseDungeon(input);
  if (!parsed.ok || !parsed.definition) return { parsed };
  const validation = validateDungeon(parsed.definition, catalog);
  if (!validation.valid) return { parsed, validation };
  return { parsed, validation, compiled: compileDungeon(parsed.definition, catalog) };
}
