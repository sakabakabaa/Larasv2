// One-way LARAS v1 -> Larasv2 importer (stages 1 to 3). See scripts/import-v1/README.md.
//   npx tsx scripts/import-v1/run.ts --snapshot <data.db> [--stages 1,2,3 | stage names] [--commit]
import 'dotenv/config';
import { ALL_STAGES, ImportAbort, closeDatabase, dbReason, parseStageList, runImport, type Stage } from './importer.ts';
import { renderReport } from './report.ts';

const USAGE = `Usage: npx tsx scripts/import-v1/run.ts --snapshot <path/to/data.db> [--stages 1,2,3 | ${ALL_STAGES.join(',')}] [--commit] [--allow-partial] [--no-migrate]

  --snapshot       consistent copy of the v1 data.db (sqlite3 data.db ".backup out.db"); opened read-only
  --stages         comma list of stage numbers (1, 2, 3) and/or stage names; default 1,2. Stage 3 (sectionmap, gradebook, live) is opt-in.
                   Always run in dependency order.
  --commit         write for real. Without it the run is a dry run (everything rolled back).
  --allow-partial  with --commit, keep the good rows even if some rows failed (default: any failure rolls back everything)
  --no-migrate     do not run database migrations first

Target: DATABASE_URL (Postgres) or PGLITE_DATA_DIR (PGlite, memory:// for a throwaway test).`;

function parseArgs(argv: string[]) {
  let snapshot = '';
  let stages: Stage[] | undefined;
  let commit = false;
  let allowPartial = false;
  let skipMigrations = false;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const value = (flag: string): string | undefined => {
      if (a === flag) return argv[++i];
      if (a.startsWith(`${flag}=`)) return a.slice(flag.length + 1);
      return undefined;
    };
    let v: string | undefined;
    if (a === '--commit') commit = true;
    else if (a === '--allow-partial') allowPartial = true;
    else if (a === '--no-migrate') skipMigrations = true;
    else if ((v = value('--snapshot')) !== undefined) snapshot = v;
    else if ((v = value('--stages')) !== undefined) {
      const list = v.split(',').map((s) => s.trim()).filter(Boolean);
      const parsed = parseStageList(list);
      if (parsed.unknown.length || list.length === 0) throw new Error(`Unknown stage(s): ${parsed.unknown.join(', ') || '(empty)'}`);
      stages = parsed.stages;
    } else throw new Error(`Unknown argument: ${a}`);
  }
  if (!snapshot) throw new Error('--snapshot is required.');
  return { snapshot, stages, commit, allowPartial, skipMigrations };
}

async function main(): Promise<number> {
  let args: ReturnType<typeof parseArgs>;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err instanceof Error ? err.message : 'Bad arguments.'}\n\n${USAGE}`);
    return 2;
  }
  try {
    const report = await runImport({
      snapshotPath: args.snapshot,
      stages: args.stages,
      commit: args.commit,
      allowPartial: args.allowPartial,
      skipMigrations: args.skipMigrations,
    });
    console.log(renderReport(report));
    return report.ok ? 0 : 1;
  } catch (err) {
    // Error text can come from drivers; print only our own messages.
    console.error(`Import aborted: ${err instanceof ImportAbort ? err.message : `unexpected error (${dbReason(err)})`}`);
    return 2;
  } finally {
    await closeDatabase();
  }
}

main().then((code) => process.exit(code));
