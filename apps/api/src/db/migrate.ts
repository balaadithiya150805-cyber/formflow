import { runMigrations } from './migrator';
import { getAdminDbUrl } from './pg-pool';

async function main(): Promise<void> {
  const url = getAdminDbUrl();
  await runMigrations(url);
  console.log('Migrations applied successfully');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
