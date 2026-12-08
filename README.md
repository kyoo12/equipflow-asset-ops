# EquipFlow

**EquipFlow** is a European B2B technical-equipment rental operations platform combining serialized asset dispatch, a token-scoped customer self-service portal, asynchronous two-way CRM/ERP integration synchronization, and human-in-the-loop AI exception triage.

## Core Capabilities

- **Ops Control Room**: Live infrastructure telemetry (`MySQL 8.0`, `Redis 7`, `Celery Workers`, AI parser mode), operational KPIs, filterable dispatch board, serialized fleet matrix with maintenance-hold release, and split-pane booking & integration audit inspector.
- **Transactional Conflict Protection**: `READ COMMITTED` MySQL 8.0 transactions with canonical `ORDER BY id ASC FOR UPDATE` asset row locking prevent double-bookings across overlapping date ranges while permitting non-overlapping future reservations on units currently out on rental.
- **Post-Return Inspection & Billing Pipeline**: Per-item inspection grading (`PASS_CLEAN`, `MINOR_WEAR`, `DAMAGE_HOLD`) transitions damaged assets automatically to `MAINTENANCE_HOLD` and queues finalized bookings for EU accounting ERP invoicing and payment link generation.
- **Client Self-Service Portal**: B2B studio portal authenticated via `X-Portal-Token` with real-time range availability checks, equipment reservation requests, and natural-language schedule/gear change requests.
- **Asynchronous CRM/ERP Sync & AI Exception Triage**: Celery 5 workers backed by Redis 7 parse inbound change requests (`EXTEND_DATES`, `RESCHEDULE_SLOT`, `ADD_ASSET`, `REPORT_FAULT`, `MANUAL_REVIEW`), evaluate dry-run date/asset conflicts, and execute retriable integrations against HubSpot CRM, EU Accounting ERP, Payment Link, and Dispatch Planner endpoints.

## Interface Previews

| Ops Control Room & Dispatch Board | Split-Pane Inspection & Sync Audit |
|---|---|
| ![Ops Dispatch Board](docs/screenshots/01-ops-dispatch-board.png) | ![Booking Inspector & Sync Trail](docs/screenshots/02-booking-inspector-sync.png) |
| **AI Exception Triage Queue** | **Client Self-Service Rental Portal** |
| ![AI Triage Queue](docs/screenshots/03-ai-triage-queue.png) | ![Client Self-Service Portal](docs/screenshots/04-client-self-service-portal.png) |

---

## System Architecture

```mermaid
flowchart LR
    Browser[Ops Staff & EU Studio Browsers] -->|HTTP :5174| Web[equipflow-web<br/>React 19 + Vite Proxy]
    Web -->|/api/v1/* -> http://api:5000| Api[equipflow-api<br/>Flask 3.x + Gunicorn]
    Api -->|SQLAlchemy 2.0 + PyMySQL<br/>FOR UPDATE / READ COMMITTED| MySQL[(equipflow-mysql<br/>MySQL 8.0 :3308)]
    Api -->|Enqueue tasks post-commit| Redis[(equipflow-redis<br/>Redis 7 :6381)]
    Redis -->|Consume tasks| Worker[equipflow-worker<br/>Celery 5 concurrency=4]
    Worker -->|Read/Write state & sync logs| MySQL
    Worker -->|INTERNAL_API_BASE_URL=http://api:5000<br/>HubSpot / ERP / Dispatch| MockReceivers[API Mock Receivers<br/>/api/v1/integrations/mock/*]
    Api --> MockReceivers
    Worker -.->|Optional GEMINI_API_KEY<br/>else deterministic-rule-parser| Gemini[Gemini Structured NLP]
```

## Booking Lifecycle State Machine

```mermaid
stateDiagram-v2
    [*] --> RESERVED: POST /api/v1/bookings or /portal/bookings
    RESERVED --> DISPATCHED: Assets -> OUT_ON_RENTAL
    RESERVED --> CANCELLED: Booking cancelled (assets stay READY)
    DISPATCHED --> ACTIVE_ON_SITE: Delivered to customer site
    ACTIVE_ON_SITE --> RETURN_SCHEDULED: Return slot confirmed
    RETURN_SCHEDULED --> IN_INSPECTION: Assets -> IN_INSPECTION
    IN_INSPECTION --> COMPLETED: All items graded (DAMAGE_HOLD -> MAINTENANCE_HOLD) + Invoice DRAFT_QUEUED
    COMPLETED --> [*]
    CANCELLED --> [*]
```

---

## Service Topology & Ports

| Service | Container Name | Image / Build | Host Port | Container Port | Purpose |
|---|---|---|---|---|---|
| `web` | `equipflow-web` | `./frontend/Dockerfile` | `5174` | `80` | Multi-stage React 19 production bundle + Nginx `/api/` reverse proxy |
| `api` | `equipflow-api` | `./backend/Dockerfile` | `5001` | `5000` | Flask 3.x REST API (`2` Gunicorn workers, `8` threads) |
| `worker` | `equipflow-worker` | `./backend/Dockerfile` | — | — | Celery 5 worker (`concurrency=4`) for sync & triage |
| `mysql` | `equipflow-mysql` | `mysql:8.0` | `3308` | `3306` | Primary `equipflow` & test `equipflow_test` databases |
| `redis` | `equipflow-redis` | `redis:7-alpine` | `6381` | `6379` | Celery broker (`db 0`) & result backend (`db 1`) |

---

## Quick Start

### 1. Environment Configuration

```bash
cp .env.example .env
```

All defaults in `.env.example` match the Docker Compose stack out of the box. Set `GEMINI_API_KEY` only if you want Gemini structured parsing instead of the built-in `deterministic-rule-parser`.

### 2. Boot the Full Stack

```bash
docker compose up -d --build
```

Verify all five containers are running and healthy:

```bash
docker compose ps
```

Check API, MySQL, Redis, and Celery worker health:

```bash
curl http://localhost:5001/api/v1/health
```

Access the application:

- **Web Application (Ops Control Room & Client Portal)**: `http://localhost:5174`
- **Backend REST API Base**: `http://localhost:5001/api/v1`

### 3. Demo Data Seeding (90-Day EU Operations History)

On initial boot, `python -m app.bootstrap` seeds only the 3 reference EU studio accounts and 8 serialized equipment units. To populate a deterministic 90-day operational dataset (6 EU studios across NL/DE/BE, 14 serialized units at ~50% active utilization, 40 non-overlapping bookings across all lifecycle stages, 14 AI triage items including live conflict checks, and ~125 CRM/ERP/dispatch sync logs):

```bash
docker compose exec api python -m app.seed_history --reset
```

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `DATABASE_URL` | `mysql+pymysql://equipflow:equipflow_dev@mysql:3306/equipflow?charset=utf8mb4` | Primary MySQL 8.0 SQLAlchemy connection URI |
| `TEST_DATABASE_URL` | `mysql+pymysql://equipflow:equipflow_dev@mysql:3306/equipflow_test?charset=utf8mb4` | Isolated MySQL 8.0 test database used by `pytest` |
| `CELERY_BROKER_URL` | `redis://redis:6379/0` | Redis broker URL for Celery task queues |
| `CELERY_RESULT_BACKEND` | `redis://redis:6379/1` | Redis result backend URL for Celery task state |
| `REDIS_URL` | `redis://redis:6379/0` | Redis URL used by API health diagnostics |
| `INTERNAL_API_BASE_URL` | `http://api:5000` | Internal Docker service URL called by Celery workers |
| `GEMINI_API_KEY` | *(empty)* | Optional Gemini API key; empty falls back to `deterministic-rule-parser` |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Gemini model identifier when `GEMINI_API_KEY` is configured |
| `VITE_API_PROXY_TARGET` | `http://api:5000` | Vite dev server proxy target for `/api` requests |

---

## Seeded Reference Catalog

On initial startup, `python -m app.bootstrap` runs before Gunicorn forks and seeds only the EU studio accounts and serialized physical equipment catalog (zero mock bookings, triage items, or sync logs are inserted automatically).

### EU Studio Portal Access Tokens

Portal requests authenticate via the `X-Portal-Token` HTTP header or the Client Self-Service Portal account switcher:

| Studio | Country | VAT Number | Contact | Portal Access Token (`X-Portal-Token`) |
|---|---|---|---|---|
| **Lichtwerk Studio Amsterdam B.V.** | `NL` | `NL862491032B01` | Sander Vermeer (`ops@lichtwerk-studio.nl`) | `ef_portal_nl_lichtwerk_2026` |
| **KinoKraft Technik GmbH** | `DE` | `DE319482756` | Katrin Weber (`disposition@kinokraft-berlin.de`) | `ef_portal_de_kinokraft_2026` |
| **Atelier Lumiere Bruxelles SRL** | `BE` | `BE0748921634` | Lucas Peeters (`production@atelier-lumiere.be`) | `ef_portal_be_lumiere_2026` |

### Serialized Equipment Units

| Asset Tag | Serial Number | Equipment Name | Category | Daily Rate (EUR) | Zone |
|---|---|---|---|---:|---|
| `EF-OPT-001` | `ARRI-SP-88412` | ARRI Signature Prime 35mm T1.8 | `OPTICS` | `420.00` | `A1-OPTICS` |
| `EF-OPT-002` | `ZEISS-CP3-77219` | Zeiss Supreme Prime 85mm T1.5 | `OPTICS` | `380.00` | `A1-OPTICS` |
| `EF-LGT-001` | `SKYP-X21-4401` | ARRI SkyPanel X21 LED Softlight | `LIGHTING` | `310.00` | `B2-LIGHTING` |
| `EF-LGT-002` | `ASTERA-T8-9914` | Astera Titan Tube 8-Light Kit | `LIGHTING` | `240.00` | `B2-LIGHTING` |
| `EF-PWR-001` | `ECFLOW-PRO-5120` | EcoFlow Delta Pro 3.6kWh Stage Pack | `POWER` | `185.00` | `C1-POWER` |
| `EF-PWR-002` | `IND-DIST-63A08` | 3-Phase 63A CEE Touring Distro Rack | `POWER` | `145.00` | `C1-POWER` |
| `EF-MSR-001` | `LEICA-BLK-3609` | Leica BLK360 G2 LiDAR Scanner | `MEASUREMENT` | `520.00` | `D1-LAB` |
| `EF-RIG-001` | `RONIN-2P-3094` | DJI Ronin 2 Pro 3-Axis Stabilizer Rig | `RIGGING` | `290.00` | `E1-RIGGING` |

---

## REST API Overview (`/api/v1`)

| Method & Path | Scope | Description |
|---|---|---|
| `GET /api/v1/health` | System | Checks MySQL, Redis, Celery worker ping, and active AI parser mode |
| `GET /api/v1/customers` | Ops / Portal | Lists seeded EU studio accounts |
| `GET /api/v1/assets` | Ops / Portal | Lists equipment fleet with optional `availableFrom` / `availableTo` conflict evaluation |
| `POST /api/v1/assets/<id>/release-maintenance` | Ops | Releases an asset from `MAINTENANCE_HOLD` back to `READY` |
| `GET /api/v1/bookings` | Ops | Lists bookings with search/status filters and global operational KPI metrics |
| `POST /api/v1/bookings` | Ops | Creates a booking using `ORDER BY id ASC FOR UPDATE` asset locks and enqueues CRM/dispatch sync |
| `GET /api/v1/bookings/<id>` | Ops | Fetches booking detail, line items, triage requests, and integration sync audit logs |
| `POST /api/v1/bookings/<id>/transition` | Ops | Executes validated lifecycle transitions and post-return item inspection grading |
| `POST /api/v1/bookings/<id>/resync` | Ops | Re-enqueues CRM, dispatch, and invoice sync tasks (supports `X-EquipFlow-Sim-Failure: 503`) |
| `GET /api/v1/triage` | Ops | Lists AI exception triage requests and global pending count |
| `POST /api/v1/triage` | Ops | Submits a triage request and enqueues asynchronous AI/rule analysis |
| `POST /api/v1/triage/<id>/decide` | Ops | Approves (`APPROVE` with locked conflict re-check & total recalculation) or rejects (`REJECT`) a patch |
| `GET /api/v1/portal/overview` | Portal | Returns customer-scoped bookings and triage requests for `X-Portal-Token` |
| `POST /api/v1/portal/bookings` | Portal | Creates a customer-scoped booking bound server-side to the authenticated studio |
| `POST /api/v1/portal/triage` | Portal | Submits a customer-scoped change request with strict booking ownership enforcement |
| `POST /api/v1/integrations/mock/<system>` | Internal | Simulated upstream receivers (`hubspot`, `accounting`, `dispatch`) with 35–85ms latency & 503 test mode |

---

## Testing & Verification

### Backend Integration Suite (MySQL 8 `equipflow_test`)

Run the full backend test suite inside the running `api` container against the dedicated `equipflow_test` MySQL database:

```bash
docker compose exec -T api pytest -v
```

### Frontend Type-Check & Production Build

```bash
cd frontend
npx tsc --noEmit
npm run build
```
