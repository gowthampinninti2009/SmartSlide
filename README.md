# SmartFind — Campus & Institutional Lost-and-Found Platform

SmartFind is a full-stack lost-and-found recovery registry designed for **universities, campus custody desks, and institutional buildings**. It unites missing-data-aware multimodal matching with strict privacy masking and a mandatory human-in-the-loop verification workflow before physical item release.

---

## Chosen Vertical

**Campus & Institutional Lost-and-Found Operations**

Multi-building campuses handle high volumes of daily lost and found items—water bottles, backpacks, headphones, chargers, keys, textbooks, and campus IDs—distributed across decentralized desks (libraries, student unions, science complexes, recreation centers, and campus security). Traditional spreadsheets or public bulletin boards fail because:

1. **Incomplete reports**: Students who lose an item rarely have a photograph of it, while reception desks often log items quickly without exhaustive descriptions.
2. **Claim fishing**: Posting found-item photos and distinguishing details publicly lets bad actors claim property that is not theirs.
3. **Siloed custody**: Items recovered in one building may sit unclaimed while owners search only their last visited classroom.

SmartFind solves these issues specifically for institutional custody workflows with 3-tier RBAC (`USER`, `STAFF`, `ADMIN`), zone-aware desk hours, and an immutable audit log.

---

## Approach and Logic

### 1. Missing-Data-Aware Candidate Scoring
Instead of penalizing lost reports that lack an uploaded photograph, SmartFind scores candidate `(Lost, Found)` pairs across five base signals:

| Signal | Base Weight | Purpose |
| :--- | :---: | :--- |
| **Image Similarity** | `0.35` | Multimodal visual embedding cosine similarity (`gemini-embedding-2` / fallback histogram) |
| **Text Similarity** | `0.30` | Hybrid semantic embedding (`0.65`) + Jaccard/trigram lexical vector similarity (`0.35`) |
| **Category Match** | `0.15` | Same institutional item category gate |
| **Location Proximity** | `0.10` | Exact custody zone (`100`), sibling parent zone (`78`), haversine distance bands, or venue match |
| **Time Proximity** | `0.10` | Directional lost-to-found elapsed window scoring with 24h clock/reporting skew tolerance |

When a signal (such as `image`) is unavailable on either report, active weights are **dynamically renormalized** to sum to `1.0`:

```text
appliedWeight(s) = baseWeight(s) / sum(baseWeight(activeSignals))
```

Confidence tiers explicitly prevent text-only matches from claiming `HIGH` confidence (`HIGH` requires visual evidence plus score `>= 75`), keeping similarity scores strictly as **ranked leads** rather than proof of ownership.

### 2. Blind Ownership Verification & Zero Leakage
- **Found-Item Masking**: Public browse and match feeds withhold found-item photographs and `privateAttributes` from non-staff/non-owner callers (`imageMasked: true`, `custodyStatus: 'PROTECTED'`).
- **Blind Question Drafting**: When a claim is initiated, neutral verification questions are drafted from the found item's private cues (`gemini-4-hydrogen` with deterministic template fallback) without ever exposing `expectedAnswerRef` to claimants.
- **Staff Rubric Gate**: An advisory AI overlap summary assists desk staff by highlighting overlapping or discrepant evidence, while `Staff` or `Admin` must explicitly record a rating (`CONSISTENT`, `INCONCLUSIVE`, `INCONSISTENT`) and rationale before generating a one-time collection token.

### 3. Decoupled Lifecycle State Machines
Four independent state machines enforce valid transitions server-side:
- **Report**: `DRAFT` -> `SUBMITTED` -> `ACTIVE` -> `IN_RECOVERY` -> `CLOSED` (plus `WITHDRAWN`, `EXPIRED`, `DUPLICATE`)
- **Match**: `SUGGESTED` -> `STAFF_REVIEW` -> `VERIFICATION_OPEN` -> `CONFIRMED` / `DISMISSED` / `SUPERSEDED`
- **Claim**: `DRAFT` -> `SUBMITTED` -> `UNDER_REVIEW` <-> `MORE_INFO_REQUESTED` -> `APPROVED` / `REJECTED` / `WITHDRAWN`
- **Recovery**: `PENDING_SCHEDULE` -> `SCHEDULED` -> `COMPLETED` (plus `NO_SHOW` reschedule and `CANCELLED`)

---

## How the Solution Works

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        SMARTFIND ARCHITECTURE                              │
├────────────────────────────────────┬───────────────────────────────────────┤
│   React 19 + Vite SPA (Client)     │     Express + TypeScript API Server   │
│                                    │                                       │
│  • Public Landing & Lazy Routes    │  • Auth: Firebase ID Token + sf1 HMAC │
│  • In-memory auth session token    │  • TTL Cache + In-flight Dedup        │
│  • Accessible dialogs & landmarks  │  • Batched Matching (No N+1 queries)  │
│  • Manual vendor chunk splitting   │  • EXIF/GPS Stripper & Signed URLs    │
└──────────────────┬─────────────────┴───────────────────┬───────────────────┘
                   │                                     │
                   ▼                                     ▼
┌────────────────────────────────────┐ ┌─────────────────────────────────────┐
│       Google Gemini SDK            │ │      PostgreSQL + Drizzle ORM       │
│                                    │ │                                     │
│  • gemini-embedding-2 (Text/Img)   │ │  • 15 Normalized Relational Tables  │
│  • gemini-4-hydrogen (Blind Q&A    │ │  • 20+ Targeted B-Tree Indexes      │
│    & Staff Overlap Advisory)       │ │  • Immutable Audit & Workflow Logs  │
└────────────────────────────────────┘ └─────────────────────────────────────┘
```

1. **Intake & PII Sanitization**: Users submit lost or found reports with 2–5 private cues. Server-side validators strip whitespace, block sensitive PII patterns (credit card numbers, SSNs, PIN literals), and scrub EXIF/XMP/comment metadata chunks from uploaded JPEG, PNG, and WebP photos before saving to isolated local storage served via short-lived HMAC-signed URLs.
2. **Batched Candidate Matching**: Text and optional image embeddings are generated (`gemini-embedding-2` with deterministic TF-IDF/histogram fallback when offline). Candidate embeddings and active photos are batch-loaded via `inArray` queries to avoid N+1 database round-trips, scored, and stored idempotently.
3. **Blind Verification & Handover**: Claimants answer verification prompts; staff review claimant responses alongside hidden private references, issue an approval with a collection code, schedule desk pickup, and complete handover with ID verification logging.

---

## Key Evaluation Pillar Alignment

- **Efficiency**:
  - **PostgreSQL Indexing**: 20 targeted B-tree indexes across report status/type/dates, embeddings, active images, match scores, claims, verification lookups, notifications, and audit timestamps.
  - **N+1 Query Elimination**: Batched embedding and image loading during candidate matching.
  - **Server Caching & Compression**: In-memory TTL cache (`metadataCache`) with concurrent in-flight promise deduplication for campus categories and location zones, cache invalidation on admin mutations, `Cache-Control` headers, strong ETags, and gzip compression.
  - **Bundle Splitting**: Route-level `React.lazy` + `Suspense` splitting and Vite manual vendor chunking (`react-vendor`, `firebase-vendor`, `lucide-vendor`).
- **Security**: `scrypt` timing-safe password hashing, HMAC-signed `sf1.` session tokens stored strictly in memory on the client, short-lived signed image URLs, PII regex guardrails, magic-byte MIME validation, pure-TypeScript EXIF stripping, path-traversal protection, and RBAC middleware.
- **Accessibility**: Semantic `<main>` landmarks, keyboard skip-to-content link, `aria-current="page"` navigation cues, `role="dialog"` / `aria-modal="true"` with Escape dismissal on modals/drawers, and `aria-live="polite"` error/status regions.
- **Testing (90%+ Coverage)**: Comprehensive Vitest suite combining unit tests (matching engine, security/EXIF/PII utilities, state machines, cache, AI workflow helpers), in-process Supertest API integration tests, and React Testing Library component/page workflow tests with V8 coverage enforcement (`>= 90%`).

---

## Assumptions Made

1. **Single-Institution Campus Topology**: Location zones belong to one institutional campus hierarchy (`venueId` + optional `parentZoneId` and coordinates) where reception desks manage physical handover custody.
2. **Human Authority Over Release**: Automated similarity scores and AI overlap summaries are strictly advisory; no AI component can approve a claim or release physical property without a `STAFF` or `ADMIN` decision.
3. **First-Run Bootstrap Administration**: On a fresh deployment without a real administrator, the first non-synthetic registered account (email or Google Sign-In) is elevated to `ADMIN` so staff roles and custody zones can be configured immediately.
4. **Graceful AI Offline Fallback**: If `GEMINI_API_KEY` is absent or rate-limited, matching and question drafting fall back deterministically to TF-IDF/trigram vectors, byte histograms, and structured cue templates so core workflows stay operational.
5. **Private Image Storage Isolation**: Uploaded photographs reside outside public static web directories (`private_uploads/`) and require HMAC-signed time-limited tokens for authorized access.

---

## Getting Started & Verification

```bash
# Install dependencies
npm install

# Run full automated test suite (Unit + API Integration + UI Components)
npm test

# Run tests with V8 coverage verification (90%+ threshold)
npm run test:coverage

# Type-check and compile production build
npm run lint
npm run build

# Start development / production server (port 3000)
npm run dev
```

Required environment variables are documented in `.env.example` (never commit real secrets).
