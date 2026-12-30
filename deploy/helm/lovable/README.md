# LovableJS Helm chart

Helm **v3** chart for deploying the LovableJS stack on Kubernetes:

| Component     | Kind                                                            | Notes                                                                      |
| ------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `api`         | Deployment + Service (+ optional Ingress or Gateway API routes) | Express API, probes on `/api/health`                                       |
| `worker`      | Deployment                                                      | Temporal worker, scaled by a KEDA `ScaledObject` using the Temporal scaler |
| `gateway`     | Gateway + HTTPRoutes                                            | Optional Envoy Gateway (Gateway API) routes for the API and Temporal UI    |
| `migration`   | Helm hook Job                                                   | Liquibase migration using the changelog baked into the migration image     |
| `postgres`    | StatefulSet + Service (optional)                                | PostgreSQL 16, initialises the Temporal role/databases                     |
| `temporal`    | Deployment + Service (optional)                                 | `temporalio/auto-setup` against PostgreSQL                                 |
| `temporal-ui` | Deployment + Service (optional)                                 | Temporal Web UI                                                            |

PostgreSQL and Temporal are included so the chart works out of the box. Both can
be disabled to use external services.

## Prerequisites

- Kubernetes 1.25+
- Helm 3.8+ (the chart uses `apiVersion: v2` and works with Helm 3 and 4)
- KEDA installed in the cluster. The chart uses the KEDA `temporal` scaler
  (available in KEDA 2.17+). `includeRunningWorkflowCount` requires a KEDA
  version that supports it (2.21+); see `keda.temporal.includeRunningWorkflowCount`.
- For Gateway API routing (`gateway.enabled`, on by default in
  `values-kind.yaml`): Envoy Gateway and its GatewayClass, see below.
- Docker for building the two images
- An OpenAI API key for the planner/LLM features (the app falls back to the
  default plan if no key is configured)
- An E2B API key for sandbox execution (`secrets.e2bApiKey` or `E2B_API_KEY` in
  `secrets.existingSecret`)

## Images

Build from the repository root:

```bash
docker build -f server/Dockerfile -t lovable-server:latest .
docker build -f docker/migrate.Dockerfile -t lovable-migrate:latest .
```

The server image runs both processes (the worker overrides the command):

- API: `node --import tsx src/index.ts`
- Worker: `node --import tsx src/temporal/worker.ts`

The server image uses Debian `node:26-bookworm-slim` rather than Alpine because
the Temporal worker's native `@temporalio/core-bridge` binary requires glibc;
it fails to load on musl-based Alpine. `ca-certificates` and `openssl` are
installed for OpenAI HTTPS calls and Prisma's query engine.

For a real cluster, push these images to your registry and set
`image.repository`, `migration.image.repository`, and a non-`latest` tag.

## Quick start with kind

```bash
# 1. Create a local cluster
kind create cluster --name lovable

# 2. Install KEDA
helm repo add kedacore https://kedacore.github.io/charts
helm repo update
helm install keda kedacore/keda --namespace keda --create-namespace --wait

# 3. Install Envoy Gateway and register its GatewayClass
helm install eg oci://docker.io/envoyproxy/gateway-helm \
  --version v1.10.1 --namespace envoy-gateway-system --create-namespace --wait
kubectl wait --timeout=5m -n envoy-gateway-system deployment/envoy-gateway --for=condition=Available
kubectl apply -f deploy/kind/envoy-gateway.yaml

# 4. Build and load local images
docker build -f server/Dockerfile -t lovable-server:latest .
docker build -f docker/migrate.Dockerfile -t lovable-migrate:latest .
kind load docker-image lovable-server:latest lovable-migrate:latest --name lovable

# 5. Create your local values file (gitignored) from the example and add your key
cp deploy/helm/lovable/values-kind.example.yaml deploy/helm/lovable/values-kind.yaml
#    then edit secrets.openaiApiKey and secrets.e2bApiKey, or override with
#    --set secrets.openaiApiKey="$OPENAI_API_KEY" --set secrets.e2bApiKey="$E2B_API_KEY"
#    (never commit a real key)
helm upgrade --install lovable deploy/helm/lovable \
  --namespace lovable --create-namespace \
  -f deploy/helm/lovable/values-kind.yaml \
  --wait --timeout 10m
```

The chart's Gateway API resources need Envoy Gateway's Gateway API CRDs and the
`eg` GatewayClass (`deploy/kind/envoy-gateway.yaml`). If you do not install
Envoy Gateway, disable them with `--set gateway.enabled=false`.

If your cluster has a default dynamic StorageClass (kind v0.33+, Docker
Desktop, minikube, most managed clusters), remove
`postgres.persistence.enabled: false` (or pass
`--set postgres.persistence.enabled=true`) to keep database data across pod
restarts.

For minikube/k3d, load the images with `minikube image load ...` / `k3d image
import ...` instead of `kind load`.

## Access

```bash
kubectl -n lovable get pods,svc

# API
kubectl -n lovable port-forward svc/lovable-api 3000:80
curl http://localhost:3000/api/health

# Temporal UI
kubectl -n lovable port-forward svc/lovable-temporal-ui 8080:8080
# open http://localhost:8080
```

### Access through Envoy Gateway (Gateway API)

With `gateway.enabled=true` (the default in `values-kind.yaml`) the chart creates
a `lovable-gateway` Gateway and `HTTPRoute`s for the API (`gateway.hosts.api`,
default `lovable.local`) and Temporal UI (`gateway.hosts.temporalUi`, default
`temporal.lovable.local`). Envoy Gateway provisions an Envoy proxy Service for the Gateway in its own
namespace (`envoy-gateway-system` with a default install). On kind the Service is
a `LoadBalancer` with a pending external address (the Gateway reports
`Programmed=False` with `AddressNotAssigned`), so port-forward it:

```bash
# Map the hostnames to localhost for browser access
printf '127.0.0.1 lovable.local temporal.lovable.local\n' | sudo tee -a /etc/hosts

# Find and port-forward the Gateway's Envoy proxy Service
kubectl -n envoy-gateway-system get svc -l gateway.envoyproxy.io/owning-gateway-name=lovable-gateway
kubectl -n envoy-gateway-system port-forward svc/$(kubectl -n envoy-gateway-system get svc \
  -l gateway.envoyproxy.io/owning-gateway-name=lovable-gateway \
  -o jsonpath='{.items[0].metadata.name}') 8088:80

curl http://lovable.local:8088/api/health
# Temporal UI: http://temporal.lovable.local:8088
```

Local port `8088` keeps the Gateway forward separate from the direct Temporal UI
forward on `8080`.

Check the Gateway and routes:

```bash
kubectl -n lovable get gateway,httproute
kubectl -n lovable describe gateway lovable-gateway
```

The Gateway listener allows routes from other namespaces
(`gateway.allowRoutesFromOtherNamespaces: true`), so `HTTPRoute` resources in
other namespaces can attach to the Gateway without changing this release.

## Verify KEDA autoscaling

The `ScaledObject` targets the `lovable-worker` Deployment and reads the Temporal
task queue configured by `config.temporalTaskQueue` (default `coding-agent`).
It creates an HPA named `keda-hpa-lovable-worker`.

```bash
kubectl -n lovable get scaledobject,hpa
kubectl -n lovable describe scaledobject lovable-worker

# Watch the worker deployment scale up when work arrives
kubectl -n lovable get deploy lovable-worker -w
```

Submit a workflow through the API to create Temporal backlog:

```bash
curl -X POST http://localhost:3000/api/projects \
  -H 'Content-Type: application/json' \
  -d '{"message":"Build a todo app with filters"}'
```

The scaler scales workers between `keda.minReplicaCount` (default `0`) and
`keda.maxReplicaCount` (default `10`). With the default `values.yaml`, idle
scale-down is intentionally slow (`cooldownPeriod: 300`); `values-kind.yaml`
shortens it for demos.

Scaling notes:

- `queueTypes: workflow,activity` counts both task queues polled by the worker.
- `includeRunningWorkflowCount: true` keeps the scaler active while workflows are
  running even if the backlog is momentarily zero. This avoids scaling down a
  worker that is still executing an activity or waiting on an approval signal.
  If your KEDA version does not support it, set it to `false` and keep
  `minReplicaCount: 1`.
- The worker handles `SIGTERM`/`SIGINT` by calling `worker.shutdown()` for
  graceful shutdown during rollouts and scale-down.
- KEDA must be installed before this chart because the `ScaledObject` and
  `TriggerAuthentication` resources use `keda.sh/v1alpha1` CRDs.

## Migrations

When `migration.enabled` is true, a Job runs as a `post-install,post-upgrade`
Helm hook. It waits for PostgreSQL with `pg_isready`, then runs:

```text
liquibase --defaultsFile=/workspace/liquibase/liquibase.properties update
```

The changelog is copied from `server/liquibase` into the migration image by
`docker/migrate.Dockerfile`, so the chart does not duplicate or template SQL.
Hook logs are available with:

```bash
kubectl -n lovable logs job/lovable-migrate
```

## Using external PostgreSQL and Temporal

Disable the embedded dependencies, for example:

```bash
helm upgrade --install lovable deploy/helm/lovable \
  --namespace lovable --create-namespace \
  --set postgres.enabled=false \
  --set externalDatabase.host=my-postgres.example.internal \
  --set externalDatabase.port=5432 \
  --set externalDatabase.username=lovable \
  --set externalDatabase.password='...' \
  --set externalDatabase.database=lovablejs \
  --set temporal.enabled=false \
  --set temporal.externalAddress=temporal-frontend.temporal.svc.cluster.local:7233 \
  --set secrets.openaiApiKey="$OPENAI_API_KEY" \
  --set secrets.e2bApiKey="$E2B_API_KEY"
```

- External PostgreSQL must already contain the Lovable schema or be reachable by
  the migration Job. If `externalDatabase.url` is set it is used verbatim for
  the app `DATABASE_URL`; keep `host`/`port`/`username`/`password`/`database`
  populated for the migration Job. `secrets.databaseUrl` overrides both
  `externalDatabase.url` and the URL built from the values; use it for extra
  Prisma connection parameters or together with `postgres.auth.existingSecret`.
- If you keep `temporal.enabled=true` with an external PostgreSQL server, create
  the `temporal` role and the `temporal` and `temporal_visibility` databases
  first (the embedded PostgreSQL init script only runs for the embedded
  StatefulSet).
- If Temporal is external, the external namespace must match
  `config.temporalNamespace` (default `default`).

## Secrets

By default the chart creates:

- `<release>-app`: `DATABASE_URL`, `OPENAI_API_KEY`, and `E2B_API_KEY`
- `<release>-postgres`: `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`
  (when `postgres.enabled`)
- `<release>-temporal-db`: `POSTGRES_USER`, `POSTGRES_PWD` (when
  `temporal.enabled`)

To use your own application Secret:

```bash
--set secrets.existingSecret=my-lovable-secret
```

The Secret must contain `DATABASE_URL`, `OPENAI_API_KEY`, and `E2B_API_KEY`. For the embedded
Postgres StatefulSet you can also set `postgres.auth.existingSecret` with
`POSTGRES_USER`, `POSTGRES_PASSWORD`, and `POSTGRES_DB`; because Helm cannot read
that Secret during rendering, also set `secrets.databaseUrl` (or
`secrets.existingSecret`) so the app gets the matching connection string.

## Important values

| Key                                               | Default                                    | Description                                                                                  |
| ------------------------------------------------- | ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `image.repository` / `image.tag`                  | `lovable-server` / `latest`                | Image used by API and worker                                                                 |
| `migration.image.repository` / `tag`              | `lovable-migrate` / `latest`               | Liquibase migration image                                                                    |
| `secrets.existingSecret`                          | `""`                                       | Existing app Secret (`DATABASE_URL`, `OPENAI_API_KEY`, `E2B_API_KEY`)                        |
| `secrets.databaseUrl`                             | `""`                                       | Full `DATABASE_URL` override for the generated app Secret                                    |
| `secrets.openaiApiKey`                            | `""`                                       | Rendered into the generated app Secret                                                       |
| `secrets.e2bApiKey`                               | `""`                                       | Rendered into the generated app Secret                                                       |
| `config.temporalTaskQueue`                        | `coding-agent`                             | Temporal queue polled by the worker and watched by KEDA                                      |
| `config.temporalNamespace`                        | `default`                                  | Temporal namespace                                                                           |
| `keda.enabled`                                    | `true`                                     | Create the `ScaledObject` (requires KEDA CRDs)                                               |
| `keda.minReplicaCount` / `maxReplicaCount`        | `0` / `10`                                 | Worker scaling bounds                                                                        |
| `keda.pollingInterval` / `cooldownPeriod`         | `15` / `300`                               | KEDA polling and scale-down cooldown (seconds)                                               |
| `keda.temporal.targetQueueSize`                   | `5`                                        | Backlog per replica before scaling up                                                        |
| `keda.temporal.activationTargetQueueSize`         | `0`                                        | Backlog threshold to activate from zero                                                      |
| `keda.temporal.queueTypes`                        | `workflow,activity`                        | Task queue types summed by the scaler                                                        |
| `keda.temporal.includeRunningWorkflowCount`       | `true`                                     | Keep active while workflows are running                                                      |
| `postgres.enabled`                                | `true`                                     | Deploy embedded PostgreSQL                                                                   |
| `postgres.persistence.enabled` / `size`           | `true` / `5Gi`                             | Embedded PostgreSQL PVC                                                                      |
| `temporal.enabled`                                | `true`                                     | Deploy embedded Temporal auto-setup                                                          |
| `temporal.ui.enabled`                             | `true`                                     | Deploy Temporal Web UI                                                                       |
| `temporal.externalAddress`                        | `""`                                       | Required when `temporal.enabled=false`                                                       |
| `migration.enabled`                               | `true`                                     | Run Liquibase hook Job                                                                       |
| `ingress.enabled` / `hosts`                       | `false` / `lovable.local`                  | API Ingress                                                                                  |
| `gateway.enabled`                                 | `false` (`true` in `values-kind.yaml`)     | Create the Envoy Gateway `Gateway` and API/Temporal UI `HTTPRoute`s (needs Gateway API CRDs) |
| `gateway.className`                               | `eg`                                       | GatewayClass (Envoy Gateway installs `eg` via `deploy/kind/envoy-gateway.yaml`)              |
| `gateway.name`                                    | `""`                                       | Gateway name; defaults to `<fullname>-gateway`                                               |
| `gateway.port` / `allowRoutesFromOtherNamespaces` | `80` / `true`                              | Listener port; allow `HTTPRoute`s from other namespaces to attach                            |
| `gateway.hosts.api` / `gateway.hosts.temporalUi`  | `lovable.local` / `temporal.lovable.local` | Hostnames for the API and Temporal UI routes; empty disables a route                         |
| `api.replicaCount`                                | `1`                                        | API replicas (not KEDA-managed)                                                              |
| `worker.replicaCount`                             | `1`                                        | Worker replicas used only when `keda.enabled=false`                                          |

`values.yaml` contains the full set of options, including resources, probes,
node selectors/tolerations/affinity, and image pull secrets.

## Local chart validation

```bash
helm lint deploy/helm/lovable
helm template lovable deploy/helm/lovable --set secrets.openaiApiKey=test --set secrets.e2bApiKey=test | less
```

## Troubleshooting

- **`no matches for kind "ScaledObject"`**: install KEDA first (and wait for its
  CRDs), or temporarily install with `--set keda.enabled=false`.
- **`no matches for kind "Gateway"` / `GatewayClass not found`**: install Envoy
  Gateway and apply `deploy/kind/envoy-gateway.yaml` first, or install the chart
  with `--set gateway.enabled=false`.
- **Gateway routes not reachable on kind**: the Envoy proxy Service lives in
  `envoy-gateway-system` and is a `LoadBalancer` with a pending external address
  (so the Gateway reports `Programmed=False`/`AddressNotAssigned`). Port-forward
  the Service labeled `gateway.envoyproxy.io/owning-gateway-name=lovable-gateway`
  and send the matching `Host` header (or add the hostnames to `/etc/hosts`).
- **Migration Job fails**: inspect `kubectl -n lovable logs job/lovable-migrate`.
  Check the database credentials and that PostgreSQL is reachable at the
  configured host/port. With embedded PostgreSQL and Temporal, the init script
  only runs on a fresh data directory.
- **Worker is at 0 replicas**: expected when there is no Temporal backlog.
  Submit a project or workflow to create tasks; check
  `kubectl -n lovable describe scaledobject lovable-worker` and KEDA operator
  logs in the `keda` namespace.
- **Pod stuck Pending with embedded Postgres**: the cluster may not have a
  dynamic StorageClass. Set `postgres.persistence.enabled=false` for local
  clusters or configure `postgres.persistence.storageClass`.
