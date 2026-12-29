import { readFileSync } from 'node:fs';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { generateDungeon } from '@arpg/game-dungeon';

const usage = 'Usage: tsx scripts/generate-dungeon.ts [request.json | -] > dungeon.json';

function fail(code: string, message: string) {
  console.error(
    JSON.stringify({
      ok: false,
      diagnostics: [{ severity: 'error', code, jsonPointer: '', message }],
    }),
  );
  process.exitCode = 1;
}

function main(args: string[]) {
  const [file = '-'] = args;
  if (args.length === 1 && file === '--help') {
    console.log(usage);
    return;
  }
  if (
    args.length > 1 ||
    (file !== '-' && file.startsWith('-')) ||
    (file === '-' && process.stdin.isTTY)
  )
    return fail('USAGE', usage);

  let input: unknown;
  try {
    input = JSON.parse(readFileSync(file === '-' ? 0 : file, 'utf8'));
  } catch (error) {
    return fail(error instanceof SyntaxError ? 'INVALID_JSON' : 'INPUT_READ', String(error));
  }

  const result = generateDungeon(input, CONTENT_CATALOG);
  if (!result.ok) {
    console.error(JSON.stringify(result));
    process.exitCode = 1;
    return;
  }

  const { compiled, reachability, diagnostics } = result;
  console.error(
    JSON.stringify({
      ok: true,
      id: compiled.id,
      dungeonRevisionHash: compiled.dungeonRevisionHash,
      difficulty: compiled.difficulty,
      reachability,
      diagnostics: diagnostics.filter((issue) => issue.severity !== 'info'),
    }),
  );
  console.log(JSON.stringify(result.definition, null, 2));
}

main(process.argv.slice(2));
