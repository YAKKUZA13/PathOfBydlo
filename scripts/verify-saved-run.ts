import { readFileSync } from 'node:fs';
import { CONTENT_CATALOG } from '@arpg/game-content';
import { verifySavedRun } from '../apps/server/src/replay';
import type { Db } from '../apps/server/src/store';

const [, , file, runId] = process.argv;
if (!file || !runId) throw new Error('tsx scripts/verify-saved-run.ts <db.json> <runId>');
const db = JSON.parse(readFileSync(file, 'utf8')) as Db;
const { outcome, durationTicks, stateHash } = verifySavedRun(db, runId, CONTENT_CATALOG);
console.log(JSON.stringify({ runId, outcome, durationTicks, stateHash }));
