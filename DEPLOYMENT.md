# RakthSetu Deployment Guide

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- MongoDB Atlas cluster or compatible MongoDB deployment
- Vercel account for hosting

## Local setup

The local demo uses a disposable single-member MongoDB replica set, separate from
the test database. It binds only to loopback port 27019 and stores database and
replica-set files in `tmpfs`.

1. Start the demo database from PowerShell:

   ```powershell
   docker compose -p rakhtsetu-demo -f compose.demo.yaml --profile demo up -d --wait --wait-timeout 90
   ```

2. In the same PowerShell session, explicitly select the demo database and start
   the application:

   ```powershell
   $env:NODE_ENV = 'development'
   $env:DEMO_MODE = 'true'
   $env:MONGODB_DEMO_URI = 'mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0'
   npm.cmd run dev
   ```

Demo mode requires the exact `MONGODB_DEMO_URI` above and does not fall back to
`MONGODB_URI`, including values loaded from `.env.local`. Missing or invalid demo
configuration fails closed. Do not overwrite `.env.local`; use local-only JWT and
seed secrets, and never use production credentials for a demo.

The seed endpoint deletes application collections. It is guarded by development
demo mode, the exact validated demo URI, the seed secret, and a connected-database
identity check before any deletion. Do not call it unless the disposable local
demo database is the intended target.

### Recover the local demo admin

For a lost local demo admin password, run the interactive, CLI-only recovery tool
from the repository root in a trusted terminal:

```powershell
npm run demo:admin-recover
```

The tool reads the existing environment without changing `.env.local`. It requires
development demo mode, the exact local `rakhtsetu_demo` URI, an interactive
terminal, and a connection verified as the local `rs0` primary on port 27019. It
does not expose an HTTP endpoint or invoke the seed route.

First type:

```text
RECOVER admin@demo.rakthsetu.in on rakhtsetu_demo
```

The tool then reports whether it will create the canonical admin or reset its
password. Type `CREATE admin@demo.rakthsetu.in` or
`RESET admin@demo.rakthsetu.in` as shown, then enter and confirm a new
12-128-character printable ASCII password; password input is hidden.

Creation is allowed only if no admin exists and the canonical email is unused.
Reset is allowed only for the single active, verified canonical admin. Other
admins, conflicting accounts, unexpected status, a wrong database, or a
non-interactive invocation cause the tool to stop without changes. A reset
invalidates existing sessions. This command is for the disposable local demo
only; never use it for production or Atlas.

Stop and remove only the demo container with:

```powershell
docker compose -p rakhtsetu-demo -f compose.demo.yaml --profile demo down -v
```

## Isolated MongoDB integration tests

MongoDB integration tests use a disposable, local single-member replica set. They do
not load `.env.local` and never use `MONGODB_URI`.

1. Copy the test-only template to `.env.test.local`:

   ```powershell
   Copy-Item tests\mongodb-test.env.example .env.test.local
   ```

2. Start the replica set:

   ```powershell
   docker compose -f compose.test.yaml --profile test up -d --wait --wait-timeout 90
   ```

3. Run MongoDB-independent tests with `npm test`. Run database integration tests
   separately with:

   ```powershell
   npm run test:mongodb
   ```

   The HTTP security E2E suite uses the same isolated database and test-only
   environment:

   ```powershell
   npm run test:security:e2e
   ```

4. Stop and remove the disposable container:

   ```powershell
   docker compose -f compose.test.yaml --profile test down
   ```

The Compose service binds MongoDB only to the host's IPv4/IPv6 loopback addresses,
uses temporary database storage, and advertises `localhost:27018` as its sole
`rs0` member. The test URI must target exactly `rakthsetu_test`, use
`replicaSet=rs0`, and contain no credentials or other options. Integration tests
fail rather than skip if configuration, replica-set discovery, database identity,
or cleanup validation fails. Fixture cleanup is limited to IDs recorded by each
test; tests never drop the database or broadly delete collections. Use synthetic
test fixtures only.

Do not set `MONGODB_URI` in a test process. If it is present, the test bootstrap
fails before loading application services. `.env.test.local` is ignored by Git.

## Environment variables

Create a production environment file using the project template:

```bash
cp .env.example .env.local
```

Then fill in real deployment values for each variable, without committing secrets to source control.

Required variables:

- `MONGODB_URI`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `NODE_ENV`
- `DEMO_MODE`
- `SEED_ON_STARTUP`
- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_APP_NAME`
- `NEXT_PUBLIC_MAP_TILE_URL`
- `NEXT_PUBLIC_MAP_ATTRIBUTION`
- `SEED_SECRET`

## MongoDB Atlas setup

1. Create a MongoDB Atlas cluster.
2. Create a database user with a strong password.
3. Add the deployment IP or use Vercel's outbound IPs / Private Networking if required.
4. Copy the connection string into `MONGODB_URI`.
5. Ensure the deployment environment can reach the Atlas cluster.

## Vercel configuration

Configure the following environment variables in Vercel:

- `MONGODB_URI`
- `JWT_ACCESS_SECRET`
- `JWT_REFRESH_SECRET`
- `NODE_ENV=production`
- `DEMO_MODE=false`
- `SEED_ON_STARTUP=false`
- `NEXT_PUBLIC_APP_URL=https://your-production-domain.com`
- `NEXT_PUBLIC_APP_NAME=RakthSetu`
- `NEXT_PUBLIC_MAP_TILE_URL=https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png`
- `NEXT_PUBLIC_MAP_ATTRIBUTION=...`
- `SEED_SECRET` only for demo operations if intentionally enabled

Store all secrets in Vercel environment variables, not in the repository.

## Build and deployment

```bash
npm run build
npm run start
```

For Vercel, use the platform's standard deployment flow with the repository connected to the project.

## Demo seeding

Demo seeding is intentionally restricted to development usage.

Do not enable this in production.

When demo data is needed in an isolated development environment:

1. Set `NODE_ENV=development`
2. Set `DEMO_MODE=true`
3. Set a strong `SEED_SECRET`
4. Send `x-seed-secret` header with the matching value to the seed endpoint
5. Ensure the request is made only by an administrator or trusted operator

## Security warnings

- Never commit real secrets or `.env.local` values.
- Do not expose server-only secrets in client code.
- Do not set `DEMO_MODE=true` in production.
- Do not allow ordinary users to trigger the seed route.
- Keep `NEXT_PUBLIC_` variables limited to public, non-sensitive values.
- Use HTTPS in production and keep cookies secure.

## Production defaults

```env
NODE_ENV=production
DEMO_MODE=false
SEED_ON_STARTUP=false
```
