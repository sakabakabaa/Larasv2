import 'dotenv/config';
import { createOrResetAdminAccount } from '../server/adminCli.ts';
import { closeDatabase, runMigrations } from '../server/db/client.ts';

function parseCliArgs(argv: string[]) {
  let email = '';
  let password = '';
  let name = '';
  let resetPassword = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--reset-password') {
      resetPassword = true;
    } else if (arg === '--email' && i + 1 < argv.length) {
      email = argv[++i] ?? '';
    } else if (arg.startsWith('--email=')) {
      email = arg.slice('--email='.length);
    } else if (arg === '--password' && i + 1 < argv.length) {
      password = argv[++i] ?? '';
    } else if (arg.startsWith('--password=')) {
      password = arg.slice('--password='.length);
    } else if (arg === '--name' && i + 1 < argv.length) {
      name = argv[++i] ?? '';
    } else if (arg.startsWith('--name=')) {
      name = arg.slice('--name='.length);
    }
  }

  return { email, password, name, resetPassword };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (!args.email || !args.password) {
    console.error(
      'Usage: npm run admin:create -- --email <email> --password <min-12-chars> [--name <name>] [--reset-password]'
    );
    process.exit(1);
  }

  await runMigrations();
  try {
    const result = await createOrResetAdminAccount({
      email: args.email,
      password: args.password,
      name: args.name || undefined,
      resetPassword: args.resetPassword,
    });
    console.log(
      `Admin ${result.action === 'created' ? 'created' : 'password reset'}: ${result.email} (id: ${result.adminId})`
    );
  } finally {
    await closeDatabase();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Admin CLI failed.');
  process.exit(1);
});
