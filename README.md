# RakhtSetu

RakhtSetu is a local blood emergency coordination prototype built with Next.js.

## Local demo

Requirements: Node.js 20.19+ or 22.12+, npm, and Docker Desktop.

Start the disposable local MongoDB replica set from PowerShell:

```powershell
docker compose -p rakhtsetu-demo -f compose.demo.yaml --profile demo up -d --wait --wait-timeout 90
```

In the same PowerShell session, explicitly select the demo database and start the app:

```powershell
$env:NODE_ENV = 'development'
$env:DEMO_MODE = 'true'
$env:MONGODB_DEMO_URI = 'mongodb://localhost:27019/rakhtsetu_demo?replicaSet=rs0'
npm.cmd run dev
```

Demo mode requires that exact local URI. It never falls back to `MONGODB_URI`; invalid or missing demo configuration fails closed. Keep local-only JWT and seed secrets in your ignored `.env.local`; never copy production credentials into a demo environment.

The demo database binds only to loopback port 27019 and uses temporary storage. Its data is discarded when the container is removed. It is separate from the MongoDB test database on port 27018.

The seed endpoint clears collections and is intended only for the validated local demo database. Do not call it against any other database. To stop and remove the disposable demo container:

```powershell
docker compose -p rakhtsetu-demo -f compose.demo.yaml --profile demo down -v
```

See [DEPLOYMENT.md](./DEPLOYMENT.md) for isolated database testing and deployment notes. Run MongoDB-independent tests with `npm test`.
