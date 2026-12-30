# LovableJS

LovableJS is an AI app-builder stack: an Express API, a Temporal worker that runs
the planning/decision agents, PostgreSQL, Temporal, and the Temporal Web UI.

This guide covers first-time setup. Choose either:

- **Local development** — run the Node processes on your machine and the
  dependencies with Docker Compose. Best for everyday coding.
- **Kubernetes (kind)** — build the container images and deploy the Helm chart
  with KEDA autoscaling and Envoy Gateway (Gateway API) routing.

For chart values, migrations, and advanced options, see
[`deploy/helm/lovable/README.md`](deploy/helm/lovable/README.md).

## Prerequisites

Required for both paths:

- **Node.js 26** (see `.nvmrc`) and **pnpm 11** (verified with `11.5.0`)
- **Docker Desktop** (or Docker Engine with Compose)
- An **OpenAI API key** for the agent features (without one the API still starts
  and falls back to a default plan)

For the Kubernetes path, also install:

- **kubectl** and a Kubernetes 1.25+ cluster (kind is used below)
- **Helm 3.8+**
- **kind** (or k3d/minikube; image-loading commands differ)
- Enough Docker memory: at least ~4 GiB, 6 GiB or more recommended

On macOS with Homebrew, the Kubernetes tools can be installed with:

```bash
brew install kind helm kubectl
```

## Option 1: Local development (Docker Compose + pnpm)

### 1. Install dependencies

From the repository root:

```bash
pnpm install
```

### 2. Create `server/.env`

Create `server/.env` with your local settings. It is gitignored — never commit it.

```dotenv
API_PORT=3000
DATABASE_URL=postgresql://vibe:vibe@localhost:5433/lovablejs
TEMPORAL_ADDRESS=127.0.0.1:7233
TEMPORAL_TASK_QUEUE=coding-agent

OPENAI_API_KEY=sk-your-key-here
E2B_API_KEY=e2b-your-key-here
OPENAI_MODEL=gpt-4o-mini
OPENAI_PLANNING_MODEL=gpt-4o-mini
OPENAI_RESPONSES_URL=https://api.openai.com/v1/responses
OPENAI_REASONING_EFFORT=medium

# Optional: open a PR containing generated files under output/<projectId>/
GITHUB_REPOSITORY=owner/repository
GITHUB_BASE_BRANCH=main
GITHUB_TOKEN=github_pat_your_fine_grained_token
GITHUB_OUTPUT_REPO_WORKDIR=/home/user/lovable-output-repo
GITHUB_OUTPUT_SANDBOX_TIMEOUT_MS=300000
```

The GitHub token can be limited to the target repository. It needs repository
Contents read/write access for branch pushes and Pull requests write access for
opening the PR. Generated pull requests are checked to contain changes only
under `output/<projectId>/`; the `server/` directory is never staged.

### 3. Generate the Prisma client

The generated Prisma client (`server/generated/prisma`) is not committed, so
generate it once after installing dependencies:

```bash
pnpm db:generate
```

Re-run this command after changing `server/prisma/schema.prisma`.

### 4. Start PostgreSQL, Temporal, Temporal UI, and pgAdmin

```bash
pnpm docker:up
```

This starts the Compose stack and waits for its health checks. It also stops any
local processes already listening on ports `5432`, `5433`, `7233`, or `8233`.

| Service | URL / address | Credentials |
| --- | --- | --- |
| PostgreSQL | `localhost:5433` (`lovablejs`) | `vibe` / `vibe` |
| Temporal | `localhost:7233` | — |
| Temporal UI | <http://localhost:8233> | — |
| pgAdmin | <http://localhost:5050> | `admin@example.com` / `admin` |

### 5. Run database migrations

Liquibase owns the database schema (do not use `prisma db push`). Run it in the
migration container:

```bash
docker compose --profile migrate run --rm liquibase
```

Alternatively, if you have the Liquibase CLI installed locally, run
`pnpm db:migrate`.

### 6. Start the API and worker

```bash
pnpm dev:all
```

This starts both processes with watch mode:

- API on <http://localhost:3000>
- Temporal worker polling the `coding-agent` task queue

`pnpm dev` starts only the API and `pnpm dev:worker` starts only the worker; use
`pnpm dev:all` for the full stack.

### 7. Verify

```bash
curl http://localhost:3000/api/health
# {"status":"ok"}

curl -X POST http://localhost:3000/api/projects \
  -H 'Content-Type: application/json' \
  -d '{"message":"Build a todo app with filters"}'
```

The `POST /api/projects` response contains the created project and a
`workflowId`. The API starts a Temporal workflow; the worker executes the agent
activities in the background, so you can follow progress in the Temporal UI.

### Stop local services

Stop `pnpm dev:all` with `Ctrl+C`, then stop the containers:

```bash
pnpm docker:down
```

Add `-v` (`docker compose down -v`) if you also want to delete the Postgres volume.

## Option 2: Kubernetes with kind

The `deploy/helm/lovable` chart runs the API, worker, PostgreSQL, Temporal,
Temporal UI, and a Liquibase migration Job. `deploy/helm/lovable/values-kind.yaml`
enables the KEDA-friendly and Gateway API settings for local kind clusters.

### 1. Create the kind cluster

```bash
kind create cluster --name lovable
```

### 2. Install KEDA

KEDA is required because the chart creates a `ScaledObject` and
`TriggerAuthentication` using the `keda.sh/v1alpha1` CRDs.

```bash
helm repo add kedacore https://kedacore.github.io/charts
helm repo update
helm install keda kedacore/keda \
  --namespace keda --create-namespace --wait
```

### 3. Install Envoy Gateway and its GatewayClass

```bash
helm install eg oci://docker.io/envoyproxy/gateway-helm \
  --version v1.10.1 \
  --namespace envoy-gateway-system --create-namespace --wait
kubectl wait --timeout=5m -n envoy-gateway-system \
  deployment/envoy-gateway --for=condition=Available
kubectl apply -f deploy/kind/envoy-gateway.yaml
```

`deploy/kind/envoy-gateway.yaml` creates the `eg` GatewayClass used by the
chart's `Gateway`. If you do not want Envoy Gateway, skip this step and install
the chart with `--set gateway.enabled=false`.

### 4. Build and load the images

Build from the repository root. `values-kind.yaml` sets `image.pullPolicy: Never`,
so the images must exist inside the kind node before installing the chart.

```bash
docker build -f server/Dockerfile -t lovable-server:latest .
docker build -f docker/migrate.Dockerfile -t lovable-migrate:latest .
kind load docker-image lovable-server:latest lovable-migrate:latest --name lovable
```

### 5. Install the Helm chart

The real `deploy/helm/lovable/values-kind.yaml` is gitignored because it holds
local API keys. If your checkout does not have one, copy the template and fill
in your keys:

```bash
cp deploy/helm/lovable/values-kind.example.yaml deploy/helm/lovable/values-kind.yaml
# edit secrets.openaiApiKey and secrets.e2bApiKey in values-kind.yaml
```

Never commit a real key. Alternatively skip the local file and add
`--set secrets.openaiApiKey="$OPENAI_API_KEY"` and
`--set secrets.e2bApiKey="$E2B_API_KEY"` to the install command below.

```bash
helm upgrade --install lovable deploy/helm/lovable \
  --namespace lovable --create-namespace \
  -f deploy/helm/lovable/values-kind.yaml \
  --wait --timeout 10m
```

The install runs the migration Job as a Helm hook. Check status with:

```bash
kubectl -n lovable get pods,svc,gateway,httproute,scaledobject,job
```

### 6. Access the deployed stack

Direct port-forwarding:

```bash
# API
kubectl -n lovable port-forward svc/lovable-api 3000:80
curl http://localhost:3000/api/health

# Temporal UI
kubectl -n lovable port-forward svc/lovable-temporal-ui 8080:8080
# open http://localhost:8080
```

Through Envoy Gateway (`lovable.local` for the API, `temporal.lovable.local` for
the Temporal UI):

```bash
printf '127.0.0.1 lovable.local temporal.lovable.local\n' | sudo tee -a /etc/hosts

kubectl -n envoy-gateway-system port-forward svc/$(kubectl -n envoy-gateway-system get svc \
  -l gateway.envoyproxy.io/owning-gateway-name=lovable-gateway \
  -o jsonpath='{.items[0].metadata.name}') 8088:80

curl http://lovable.local:8088/api/health
# Temporal UI: http://temporal.lovable.local:8088
```

On kind, the Envoy proxy Service is a `LoadBalancer` without an external
address, so the Gateway status shows `Programmed=False`; the port-forward still
routes traffic correctly. The Gateway uses local port `8088` so it can run
alongside the direct Temporal UI forward on `8080`.

The worker starts at zero replicas when idle (`keda.minReplicaCount: 0`).
Creating a project adds Temporal tasks and KEDA scales the worker up. Watch it
with:

```bash
kubectl -n lovable get deploy lovable-worker -w
```

### Tear down

```bash
helm uninstall lovable --namespace lovable
kind delete cluster --name lovable
```

## Project layout

```text
server/                 Express API + Temporal worker (TypeScript)
server/prisma/          Prisma schema (client generated into server/generated)
server/liquibase/       Liquibase changelog and migrations
docker/                 Migration Dockerfile, Postgres init script, pgAdmin config
deploy/helm/lovable/    Helm chart (API, worker, Postgres, Temporal, Gateway API)
deploy/kind/            GatewayClass for Envoy Gateway
docker-compose.yml      Local PostgreSQL, Temporal, Temporal UI, pgAdmin
```

## Troubleshooting

- **Prisma client missing / cannot find module `generated/prisma`**: run
  `pnpm db:generate`.
- **`no matches for kind "ScaledObject"`**: KEDA is not installed yet (or its
  CRDs are not ready). Install KEDA before the Lovable chart.
- **`no matches for kind "Gateway"` / GatewayClass not found**: install Envoy
  Gateway and apply `deploy/kind/envoy-gateway.yaml`, or set
  `gateway.enabled=false`.
- **Gateway routes return 404 or connection refused**: port-forward the Envoy
  proxy Service from `envoy-gateway-system` (not `lovable`) and send the matching
  `Host` header, or add the hostnames to `/etc/hosts`.
- **Port already in use**: `pnpm docker:up` clears conflicts on the Compose
  ports; for Kubernetes port-forwards, stop any overlapping local process first.
- **Migration Job fails**: inspect `kubectl -n lovable logs job/lovable-migrate`.
  Check the database credentials and connectivity.
- **LLM requests fail**: confirm `OPENAI_API_KEY` is set (in `server/.env`
  locally or `secrets.openaiApiKey` in the Helm values) and that the pods can
  reach `api.openai.com`.
