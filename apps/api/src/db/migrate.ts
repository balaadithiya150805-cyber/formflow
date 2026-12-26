import { runMigrations } from './migrator';

async function main(): Promise<void> {
  const url =
    process.env.DATABASE_ADMIN_URL ??
    process.env.DB_OWNER_URL ??
    'postgres://postgres:postgres@127.0.0.1:5433/formflow';
  await runMigrations(url);
  console.log('Migrations applied successfully');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
