import { runMigrations } from './migrator';

async function main(): Promise<void> {
  const url = process.env.DATABASE_ADMIN_URL ?? process.env.DB_OWNER_URL;
  if (!url) {
    throw new Error('Set DATABASE_ADMIN_URL or DB_OWNER_URL before running migrations');
  }
  await runMigrations(url);
  console.log('Migrations applied successfully');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
