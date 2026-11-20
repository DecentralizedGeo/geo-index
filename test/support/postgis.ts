// Vitest global setup for the service suite: brings up PostGIS through docker
// compose. DB_PORT and COMPOSE_PROJECT_NAME pass through from the environment,
// so suites in separate worktrees can run at the same time. The container is
// left running for the next run; `docker compose down` stops it.
import { execFileSync } from 'node:child_process';

export function setup(): void {
  execFileSync('docker', ['compose', 'up', '--detach', '--wait', 'db'], { stdio: 'inherit' });
}
