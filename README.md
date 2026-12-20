# ogpic

<!-- orunbase:about:start -->
> **Built with [Orunbase](https://orunbase.com)**, the foundation for your software factory. This product started from the [Lumen baseline](https://orunbase.com/baselines/lumen/) ([source on GitHub](https://github.com/sourceplane/lumen)), a well-architected starting point for its stack and business logic. Its standards, guardrails and pipelines are written down as intent with [orun](https://github.com/sourceplane/orun), platform discipline as code, so coding agents get full context and work within the platform's standards.
>
> **[Start from the Lumen baseline →](https://orunbase.com/baselines/lumen/)** · [Browse all baselines](https://orunbase.com/baselines/) · [orun docs](https://orun.dev/)
<!-- orunbase:about:end -->

Ogpic is a photography equipment rental marketplace. It is built on the reusable
Cloudflare + Supabase multi-tenant SaaS platform (forked from the Lumen
baseline), delivered as an [Orun](https://opencode.ai/docs) component-native
desired-state repo. The rental product is built on top of this platform; the
platform foundation below ships as-is. Identity,
organizations, projects, RBAC, audit, metering, billing, webhooks, and
notifications ship as separate bounded-context Cloudflare Workers behind a single
public edge API, with a Next.js console on Workers + Static Assets.

## Status

- **Runtime is live, per environment, through Orun.** The edge API, the
  bounded-context Workers, and the console deploy to `stage` and `prod` via
  `orun run` (no direct Wrangler/Terraform/pnpm in CI).
- **Data plane is provisioned by Terraform:** Supabase `stage` and `prod`
  projects, Cloudflare Hyperdrive (pooled Postgres for Workers), and the
  `api-edge` idempotency KV namespace, with credentials in AWS Secrets Manager.
- **Database migrations** run through the `db-migrate` component (plan on PRs,
  apply on merge to `main`).
- **Billing** is live end-to-end via the Polar adapter (embedded checkout,
  plan changes, multi-org fan-out).
- **Known credential-blocked tails** (see `specs/epics/saas-baseline/`): full
  production OAuth/magic-link auth and Stripe require human-supplied
  credentials. The notifications email provider is Cloudflare Email Service
  (`cloudflare-email`, no API key — the `send_email` binding is the
  credential); it needs one-time account setup: Workers Paid plan and the
  sending domain verified in Email Service (DKIM/SPF).
- The `dev` environment is verify-only (no provisioned Supabase project by
  design).

## Forking / rebranding

This baseline is built to be instantiated as new products. The mechanical
rename (repo slug, product name/domain, SDK class, CLI bin, worker prefixes,
user agents, workers.dev subdomain) is one script —
`node tooling/rebrand/rebrand.mjs --values my-brand.json` — and everything
that needs human hands is a checklist. Forks can also grow **a few
components at a time**: `tooling/fork/components.mjs` orders and validates
per-component copies against the full prerequisite graph (and keeps
`pnpm-lock.yaml` in sync). See **[FORKING.md](FORKING.md)**.

## Prerequisites

- Node.js >= 20 (CI and components run on Node 22)
- pnpm >= 10 (`npm install -g pnpm`)
- (Optional, for local Orun validation) the `kiox` CLI on your `PATH`. `kiox`
  pins the Orun provider declared in `kiox.yaml`; invoke Orun as
  `kiox -- orun ...`.

## Getting Started

```bash
# Install all workspace dependencies
pnpm install

# Type-check / lint / test / build across the workspace (Turborepo)
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Workspace Layout

```
apps/api-edge             Public HTTP entry point (Cloudflare Worker)
apps/identity-worker      Users, sessions, API keys, OAuth
apps/membership-worker    Organizations, members, invitations, role assignments
apps/projects-worker      Projects and environments
apps/policy-worker        Deny-by-default RBAC evaluation
apps/events-worker        Domain events, audit log, observability
apps/config-worker        Settings, feature flags, secret metadata
apps/metering-worker      Usage ingestion, quotas, rollups
apps/billing-worker       Plans, subscriptions, invoices (Polar adapter)
apps/notifications-worker Email delivery and preferences
apps/webhooks-worker      Outgoing webhooks: signing, delivery, replay
apps/admin-worker         Audited admin/support workflows
apps/web-console-next     Next.js console (Cloudflare Workers + Static Assets)

packages/contracts        Shared API, tenancy, event, and error types + validators
packages/policy-engine    RBAC evaluation logic
packages/db               Migration harness, manifest, and runner
packages/sdk              TypeScript SDK (contract-driven)
packages/cli              `ogpic` CLI
packages/notifications-client  Notifications client
packages/shared           Generic helpers (IDs, errors) — no domain logic
packages/testing          Test fixtures and utilities

infra/terraform/bootstrap          Verifies AWS state backend + Secrets access
infra/terraform/supabase           Supabase project provisioning (stage/prod)
infra/terraform/cloudflare-hyperdrive  Hyperdrive config fronting Supabase
infra/terraform/cloudflare-kv      api-edge idempotency KV namespace
infra/terraform/cloudflare-domain  Zone adoption + console custom domain
infra/db-migrate                   Database migration runner component

stack-tectonic            Repo-local Orun composition stack (execution contracts)
tooling/tsconfig          Shared TypeScript configurations
tooling/eslint            Shared ESLint configuration
tests/*                   Per-component contract and verifier test suites
```

## CI

CI is powered by [Orun](https://opencode.ai/docs) with the local Stack Tectonic
composition stack. `.github/workflows/ci.yml` calls only `orun plan` and
`orun run` — no direct `pnpm`, `turbo`, Wrangler, or Terraform commands run in
GitHub Actions. The Orun runtime is pinned in `kiox.yaml` (resolved digest in
`kiox.lock`); the workflow's `orun-action` `version:` matches that pin.

### Local Orun Verification

```bash
kiox -- orun compositions lock --intent intent.yaml
kiox -- orun validate --intent intent.yaml
kiox -- orun plan --changed --intent intent.yaml --output plan.json
kiox -- orun run --plan plan.json --dry-run --runner github-actions
```

Use `--changed` for PR-scoped checks; use a full plan when validating
environment promotion or cross-component dependencies (`--view dag`).

## Service catalog

Every commit publishes a **service catalog** to Orun Cloud. `orun plan` resolves
the repo into a catalog snapshot — one entity per component, plus the typed
relation graph (`dependsOn`, `providesApi`/`consumesApi`, `partOf`) and a
top-level `Repo` entity — and `execution.state.autopushCatalog: true` pushes it
after every successful plan on `main` (no extra CI step). The tenancy claim
(`execution.state.workspace`) scopes the push.

The catalog is authored **in the repo**, next to the code:

- **Workspace overview.** The `repo:` block in `intent.yaml` points at
  [`docs/overview.md`](docs/overview.md). Its markdown bytes are walked into the
  catalog closure as a content-addressed blob at plan time, so Orun Cloud renders
  the workspace front page without reaching back into git.
- **Per-component metadata.** Each `component.yaml` carries catalog-portal fields
  — `metadata.title`, `spec.language`, `spec.tags`, `spec.links`,
  `spec.providesApis`/`spec.consumesApis`, `spec.integrations`, and
  `spec.docs.overview` (a per-component `overview.md`).

Browse it locally with the object-model catalog commands:

```bash
kiox -- orun catalog refresh              # resolve the snapshot from the working tree
kiox -- orun catalog list                 # every entity
kiox -- orun catalog list --kind Repo     # the workspace Repo entity
kiox -- orun catalog describe api-edge    # one component's resolved manifest
```

## Infrastructure

Terraform provisions Supabase projects, Cloudflare Hyperdrive, and the
`api-edge` KV namespace for `stage` and `prod`. Credentials are generated by
Terraform and stored in AWS Secrets Manager under
`<org>/ogpic/<component>/<env>`. Terraform state uses the shared S3
buckets `sourceplane-<env>` (IAM roles and buckets are owned by the `aws-admin`
repo). See `specs/core/access-and-infra.md` for the access model and the
manual prerequisites.

## Adding a New Component

1. Create the directory under `apps/`, `packages/`, `tests/`, or `infra/`.
2. Add a `component.yaml` with the appropriate `spec.type` — one of
   `cloudflare-worker-turbo`, `cloudflare-workers-assets-turbo`, `terraform`,
   `db-migrate`, or `turbo-package` — plus `subscribe.environments` and the
   typed `parameters` the composition schema requires.
3. Orun discovers it automatically on the next plan (`discovery.roots` covers
   `apps/`, `infra/`, `packages/`, `tests/`). Validate with
   `kiox -- orun validate --intent intent.yaml`.

See `specs/core/orun-golden-path.md` for the intent/component/composition layer
rules before changing CI, infra, or `intent.yaml`.
