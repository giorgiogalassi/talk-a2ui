# Implementation Plan — A2UI Demo (AngularDay 2026)

**This is the living build-tracking doc** for the demo project (client +
agent) behind the AngularDay talk "Your AI Should Not Generate HTML." It
covers project structure, build scope, the practical build order for both
agent and client, known technical risks, open items, and the decisions
changelog. For audience-facing "why" answers and anticipated Q&A, see
**`QA.md`** in this same folder — the two docs cross-reference rather than
duplicate.

Last updated: 2026-10-31 (phase 3 live model; `@a2ui/agent` 0.0.1 → 0.0.2; Mermaid diagrams added).

**The abstract is fixed** (Giorgio, 2026-10-23): it is published and accepted,
so the demo must deliver what it promises, not the other way round. In
particular "capability negotiation, Zod catalog schemas, server-side policy
enforcement, client-side validation" all have to be visible in the demo.

## At a glance

### Build roadmap

Each phase is one frame in `demo/FLOW.md`, which draws the running system. This graph shows only
the order and what each phase adds.

```mermaid
flowchart LR
  P1["1 · Render without an agent<br/>hardcoded v0.9 message"]
  P2["2 · Full chain, stub mode<br/>browser → POST /api/agent → A2A → agent"]
  P3["3 · Live model<br/>Gemini via GEMINI_API_KEY"]
  P4["4 · Zod catalog + ticket domain<br/>packages/catalog"]
  P5["5 · Server-side policy<br/>applyPolicy"]
  P6["6 · Client-side validation<br/>VALIDATION_FAILED"]
  P7["7 · Transport swap<br/>browser sees only A2UI"]
  D["Deck + QA.md<br/>reconciled with the real demo"]
  R(["Rehearsal<br/>~6 Nov"])
  T(["AngularDay<br/>Fri 20 Nov"])

  P1 --> P2 --> P3 --> P4 --> P5 --> P6 --> P7 --> D --> R --> T

  classDef done fill:#ffffff,stroke:#5f6368,color:#202124
  classDef next fill:#e8f0fe,stroke:#1a73e8,stroke-width:2px,color:#0b3d91
  classDef todo fill:none,stroke:#9aa0a6,stroke-dasharray:4 3,color:#5f6368
  class P1,P2,P3,P4,P5,P6,P7 done
  class D next
  class R,T todo
```

### Decisions and what they replaced

Left: the July plan. Right: what the demo does now, and why. Details in the changelog at the end.

```mermaid
flowchart LR
  subgraph JUL["July plan (2026-07-24)"]
    direction TB
    J1["Agent on Genkit<br/>+ Firestore"]
    J2["A2A v1.0<br/>@a2a-js/sdk@next, alpha"]
    J3["A2A client in the browser<br/>bridge ported from Lit"]
    J4["Zod 4 → z.toJSONSchema()<br/>+ own .safeParse() step"]
  end
  subgraph NOW["Current (2026-10-21 → 23)"]
    direction TB
    N1["Official A2UI Node sample<br/>@google/genai + @a2ui/agent 0.0.2"]
    N2["A2A v0.3<br/>@a2a-js/sdk 0.3.13, both sides"]
    N3["A2A client on the SSR server<br/>server.ts, POST /api/agent + SSE"]
    N4["Zod 3 ComponentApi → Catalog.toJson()<br/>agent's own validate + retry"]
  end
  KEEP["Kept from July<br/>A2UI v0.9 · Cloud Run · monorepo<br/>policy server side · self-correction loop"]

  J1 -->|"sample brings validation, retry,<br/>negotiation, stub mode (10-22)"| N1
  J2 -->|"same as the official samples;<br/>v1.0 SDK still alpha (10-22)"| N2
  J3 -->|"official Angular sample<br/>does it server side (10-21/22)"| N3
  J4 -->|"A2UI components are already<br/>Zod 3 ComponentApis (10-23)"| N4
  NOW ~~~ KEEP
```

---

## Known technical risk: A2A protocol version

The A2UI-in-A2A `DataPart` shape differs by A2A protocol version — under
**A2A v1.0**, `data` is a **list** of A2UI messages; under earlier versions
(v0.3 and before), `data` is a **single JSON object**. A2UI's own current docs
(the Actions page's "A2A Encoding" example, fetched 2026-07-24) already show
the list-shaped example as the current standard — meaning current A2UI
(v0.9.1-era) is documented assuming A2A v1.0. **Recommendation: target v1.0
explicitly** to match what current A2UI docs actually show, rather than
defaulting to whatever the stable tag installs. Still do a cheap empirical
spike first (build order step 2 below) — stand up a minimal `AgentExecutor`
+ `AgentCard`, send one message, inspect the literal JSON — since this SDK
version can lag its own docs. Fallback if it's too rough close to the
deadline: hand-wrap the array yourself even on the stable release; A2UI only
cares about the JSON shape on the wire, not which SDK version produced it.

**Correction (2026-07-24, session 5): "alpha," not "beta," and it's not
fully backward-compatible yet.** Checked the actual [`@a2a-js/sdk`
README](https://github.com/a2aproject/a2a-js#compatibility) directly: the
default stable release implements A2A **v0.3** (latest: `v0.3.13`). The
v1.0-targeting release is an **alpha** (`npm install @a2a-js/sdk@next`,
developed on the `epic/1.0_breaking_changes` branch) — one stage earlier than
"beta." Backward compatibility with v0.3 for that alpha is tracked as **still
open**, [issue #452](https://github.com/a2aproject/a2a-js/issues/452) — so
the v1.0 alpha may not gracefully interop with v0.3 clients/agents yet. This
raises the stakes on the empirical spike (build order step 2): confirm not
just the `DataPart` shape, but whether the alpha is stable enough to build a
whole demo on this close to the deadline, or whether hand-wrapping the array
on the stable v0.3 release is the safer bet in practice.

---

## Project structure (decided 2026-07-24, session 3)

**Monorepo, for both the demo and (by default) production**, for related but
distinct reasons:

- **Demo:** a light one — npm/pnpm workspaces, no Nx/Turborepo (no benefit
  from build-caching or affected-project detection at two-apps-plus-a-package
  scale). Structure: `packages/catalog` (Zod definitions + generated JSON
  Schema), `apps/agent` (Genkit + A2A server), `apps/client` (Angular). A
  VS Code multi-root `.code-workspace` on top is a nice editor convenience,
  not the actual value — the shared package is what matters.
- **Production:** same structure remains the right default, because catalog
  drift between client and agent is a real bug class, and a monorepo makes
  "both sides build against the same file" structural rather than a
  discipline. The fork point to watch for is **organizational, not
  technical**: if client and agent are ever owned by different teams with
  independent release cadences, publish the catalog as a versioned package
  instead of a workspace reference, and lean on the protocol's own catalog
  versioning (major/minor via `catalogId`, graceful degradation) — that
  machinery exists specifically for the decoupled-repo case.

---

## Server agent build scope (confirmed 2026-07-24 against current protocol docs)

Ordered checklist, scoped tightly to what the section 6 demo beats actually
require — see the demo's 7 stages in `slides.md`. Each item below maps to one
or more of those stages.

**In scope:**

1. **Catalog** — one JSON Schema file for the ticket dashboard (e.g.
   `TicketList`, `PriorityBadge`, `AssigneeChip`, `Button`), shared verbatim
   with the client, known at build time on both sides (not runtime-fetched).
   Source of truth is Zod (`packages/catalog`), JSON Schema is generated via
   Zod v4's native `z.toJSONSchema()` — **not** `zod-to-json-schema`, which is
   broken against Zod v4 (confirmed 2026-07-24, session 4: the external
   package, last built for Zod v3, silently returns an incomplete schema —
   just `{"$schema": "..."}`, no `properties` or `required` — which tells
   Gemini to ignore structured-output constraints entirely and return
   arbitrary field names instead of respecting the catalog; this is a
   documented, reported gotcha, not a hypothetical). For the Gemini call
   itself, current `@google/genai` SDK usage is
   `config.responseJsonSchema = z.toJSONSchema(schema)` paired with
   `config.responseMimeType = 'application/json'`.

   **Superseded 2026-10-23** for the Zod version and the conversion: see
   "Zod catalog and policy on top of `@a2ui/agent`" below. A2UI's own
   `@a2ui/web_core` is built on **Zod 3** (`^3.25.76`) and generates the
   catalog JSON itself (`Catalog.toJson()`), so neither Zod 4 nor
   `z.toJSONSchema()` is used.

   **Precise capability-negotiation mechanism** (confirmed 2026-07-24 against
   current docs): the catalog's wire artifact is a plain JSON Schema file
   (`{catalogId, components, functions?, theme?}`); the `catalogId` is a
   stable identifier, **not fetched at runtime** — both agent and client must
   already have the matching schema file at build/deploy time. In practice:
   the client sends `a2uiClientCapabilities.supportedCatalogIds` (an array of
   catalog URIs) in the metadata of every A2A message; the agent picks one it
   recognizes when it calls `createSurface`. For our one-catalog demo this is
   close to trivial — no real multi-catalog negotiation logic needed.

   **Decision (2026-07-24, session 3): Zod is our source, JSON Schema is
   generated.** CopilotKit's `@copilotkit/a2ui-renderer` (a different
   transport — AG-UI, not A2A — so not directly usable here) confirms
   Zod-as-catalog-source is a legitimate, already-used pattern in the
   ecosystem. We're doing the equivalent for our stack: define catalog
   components in Zod (TS type safety, reusable for typing the Angular catalog
   components' props, keeps the "Kneel Before Zod" narrative intact), then
   convert to the JSON Schema artifact the protocol expects. Zod lives in
   code; JSON Schema is a generated build output, not hand-written.

   **Gemini constrained-decoding gotcha, confirmed 2026-07-24 (session 5):**
   Gemini's constrained decoding doesn't support the full JSON Schema
   vocabulary — complex unions are often problematic, and validation keywords
   like `pattern`, `minLength`, `maxLength`, `minItems`, `maxItems` are
   silently ignored or rejected. If the catalog's Zod schemas use
   `z.string().regex()`, `.min()`/`.max()`, etc. (reasonable things to want on
   a `PriorityBadge` enum or similar), those constraints won't reach Gemini as
   generation constraints — they'll still work for our own post-generation
   `.safeParse()` validation (step 6 below), but budget for Gemini producing
   output that's *shape-valid* yet occasionally violates a refinement Gemini
   never saw. Two options: keep refinements loose in the schema passed to
   Gemini and rely on the retry loop to catch violations, or maintain a
   stripped-down "generation schema" separate from the stricter "validation
   schema" — decide this during step 5's iteration, not before.

2. **Capability read** — read `a2uiClientCapabilities.supportedCatalogIds`
   from incoming A2A message metadata; confirm our one catalog ID is in it.
   No real negotiation logic needed for a single-catalog demo.
3. **Mock data tool** — one Genkit tool returning a small hardcoded ticket
   array. Not a real ticketing system integration.
4. **Prompt assembly + structured generation** — the real engineering work.
   Confirmed again (2026-07-24, session 3, two independent searches): no
   TypeScript equivalent of Python's `a2ui-agent-sdk` / `A2uiSchemaManager`
   exists — it's PyPI-only, wired for ADK. CopilotKit's parallel tool
   (`@copilotkit/a2ui-renderer`) doesn't help either — different transport
   (AG-UI, not A2A). So this is fully hand-built: role description, the
   generated catalog schema (or a trimmed subset), and worked example message
   sequences, assembled into Genkit's system prompt. Budget real iteration
   time — this is a feature, not a config step.
5. **Agent-side pre-send validation** — validate generated JSON against the
   catalog schema (`ajv`, or Zod's own `.safeParse` against the source
   schemas directly, skipping the JSON Schema round-trip for this specific
   check) before transmitting — official "phase one" of the spec's two-phase
   validation model. **Decision: build a minimal self-correcting retry, not
   just talk about it** — on failure, call `generate()` again with the error
   appended as corrective context, capped at one retry. Cheap with Genkit,
   and gives a real demonstrable moment instead of a claimed one. Same retry
   code path is reused for item 9.
6. **Policy enforcement** — one pure function,
   `applyPolicy(messages, policy) → messages`, run after generation and
   validation, before transport send. One hardcoded `Policy` object for the
   demo (e.g. `{ forbiddenDataPaths: ['/tickets/*/internal_notes'],
   disabledActions: ['delete_ticket'] }`). Walks `updateDataModel` messages
   and drops matching paths; walks `updateComponents` messages and strips (or
   disables) any component whose `action.event.name` matches a disabled
   action. No LLM involved, deterministic, logs what it stripped (feeds the
   Observability argument). This function is the code behind the deck's demo
   step 3. Not a real RBAC system.
7. **A2A server wiring** — Express + `AgentExecutor`, messages published as a
   `DataPart` tagged `mimeType: application/a2ui+json`. Plus a
   `.well-known/agent-card.json`: the RFC 8615 standard discovery path (same
   family as `.well-known/openid-configuration`) — any A2A client can `GET`
   it to learn the agent's name, description, and capabilities/extensions
   (optionally including a `supportedCatalogIds` hint) with zero prior
   config. One static JSON file served by the Express app; lives inside
   `apps/agent`, not its own package — it's part of that one service's
   public surface, not shared with the client.
8. **Deliberately-broken-node beat** — script this, don't rely on the model
   misbehaving on cue. On a specific trigger, skip pre-send validation once
   on purpose so the client's rejection is guaranteed to fire live.
   *Built 2026-11-12 differently:* `STUB_CLIENT_INVALID=true` skips no validation. It writes
   `priority: "critical"` into the data model, which the agent's checks pass (they validate
   components, and the badge binds `{path}`) and only the renderer, resolving the binding, rejects
   (`demo/README.md`, step 6).
9. **Receiving `VALIDATION_FAILED`** — confirmed real and precisely specified:
   `{"version": "v0.9", "error": {"code": "VALIDATION_FAILED", "surfaceId",
   "path", "message"}}`. **Same decision as item 5**: build the minimal
   self-correcting retry (reuse the same retry function), not just log and
   narrate it. Full autonomous multi-turn self-correction beyond one retry
   remains a stretch goal, not required.
10. **Follow-up `updateDataModel` push** — script a deterministic second
    message a few seconds after initial render, rather than depending on an
    unprompted second model turn. Three reasons, not just demo caution:
    (a) *technical* — LLMs don't spontaneously emit output; something
    external must trigger this turn regardless of what we choose;
    (b) *architectural* — a single-field update is a data mutation, not a
    composition decision, so constructing `{surfaceId, path, value}`
    programmatically is simpler and more correct than routing a non-decision
    through an LLM call; (c) *demo-practical* — this beat's entire point is
    a precisely-timed moment (the DevTools profiler showing one component
    re-evaluating), and tying that timing to model latency variance risks
    the one visual proof point the beat exists to deliver.

## Practical build order — agent (2026-07-24, session 4)

The scope list above answers *what*; this answers *what order, and how you
know each step actually works* — sequenced so the highest-risk item is
resolved first, and every step has its own test checkpoint rather than
discovering problems only at the end.

1. **Repo skeleton.** `packages/catalog`, `apps/agent`, `apps/client` as
   npm/pnpm workspaces. Install in `apps/agent`: `genkit`,
   `@genkit-ai/googleai`, `zod@^4`, `express`, `@a2a-js/sdk` (pinned to the
   version chosen in step 2, not "latest"). `.env` with a Gemini API key from
   AI Studio — Vertex AI is a production concern, not needed locally.
   *Done when:* clean install in a fresh clone.
   **Links:** [npm workspaces](https://docs.npmjs.com/cli/using-npm/workspaces) ·
   [Genkit — Get started](https://genkit.dev/docs/get-started/) ·
   [Zod v4 release notes](https://zod.dev/v4) ·
   [`@a2a-js/sdk` README](https://github.com/a2aproject/a2a-js) ·
   [Get a Gemini API key (AI Studio)](https://aistudio.google.com/apikey)
2. **A2A empirical spike — before anything depends on it.** Smallest possible
   `AgentExecutor` + `AgentCard`, no Genkit, no catalog, a hardcoded response.
   Send one message via `ClientFactory`, inspect the literal `DataPart.data`
   shape. *Done when:* you've seen the real wire shape yourself, resolving
   the top risk item before building anything on top of an assumption.
   **Links:** [`@a2a-js/sdk` README — Quickstart](https://github.com/a2aproject/a2a-js#quickstart)
   (has a complete, runnable `AgentExecutor` + `ClientFactory` example to copy
   almost verbatim) ·
   [A2A v1.0 alpha releases](https://github.com/a2aproject/a2a-js/releases?q=%22v1.0.0-alpha%22&expanded=true) ·
   [backward-compat tracking issue #452](https://github.com/a2aproject/a2a-js/issues/452) ·
   [A2A protocol spec](https://a2a-protocol.org/latest/specification/) ·
   [A2UI Actions — A2A Encoding](https://a2ui.org/concepts/actions/#a2a-encoding)
   (the `DataPart` shape to check for)
3. **Catalog package.** Zod schemas for the four components, converted with
   `z.toJSONSchema()`, assembled into `{catalogId, components}`. *Done when:*
   a quick script prints a schema with real `properties`/`required` fields —
   confirms you're not hitting the `zod-to-json-schema`-style failure mode.
   **Links:** [Zod — JSON Schema conversion](https://zod.dev/json-schema) ·
   [A2UI — Catalogs concept](https://a2ui.org/concepts/catalogs/) ·
   [A2UI — Defining Your Own Catalog](https://a2ui.org/guides/defining-your-own-catalog/) ·
   [example catalog (Rizzcharts)](https://github.com/a2ui-project/a2ui/blob/main/samples/community/agent/adk/rizzcharts/catalog_schemas/0.9/rizzcharts_catalog_definition.json)
   for shape reference
4. **Mock data.** Small hardcoded ticket array (include `internal_notes` on
   some rows), wrapped as one Genkit tool. *Done when:* calling it directly
   returns the array.
   **Links:** [Genkit — Tool calling](https://genkit.dev/docs/tool-calling/)
5. **Prompt assembly + structured generation — test in isolation from A2A
   entirely.** System prompt (role description + embedded catalog schema +
   2–3 worked examples), a Zod schema for "array of A2UI messages" passed to
   Gemini via `config.responseJsonSchema` + `responseMimeType`, a Genkit flow
   tying it together. Run the exact demo prompt repeatedly in the Genkit
   Developer UI — LLM output varies run to run. *Done when:* five consecutive
   runs all produce structurally valid, catalog-conformant output with no
   manual fixing. Mind the constrained-decoding limitations noted above.
   **Links:** [Genkit — Defining AI workflows (flows)](https://genkit.dev/docs/js/flows/) ·
   [Genkit by Example — Structured Output](https://examples.genkit.dev/structured-output) ·
   [Genkit — Google Generative AI plugin](https://genkit.dev/docs/js/integrations/google-genai/) ·
   [Zod v4 & Gemini structured output fix](https://www.buildwithmatija.com/blog/zod-v4-gemini-fix-structured-output-z-tojsonschema)
   (the `z.toJSONSchema` + `responseJsonSchema` wiring, concretely) ·
   [Gemini — Structured output docs](https://ai.google.dev/gemini-api/docs/structured-output) ·
   [A2UI — Agent Development guide](https://a2ui.org/guides/agent-development/)
   (Python-only, but the prompt-shape reasoning transfers) ·
   [A2UI — Message Reference](https://a2ui.org/reference/messages/)
   (exact shape of every message type to constrain the Zod schema against)
6. **Pre-send validation + minimal self-correction.** `.safeParse()` against
   the Zod message schema directly (no `ajv`, no JSON-Schema round-trip
   needed — you already have the Zod source). One retry on failure, corrective
   context appended; scripted safe fallback on second failure. *Done when:*
   deliberately corrupting the schema triggers the retry and it recovers.
   **Links:** [Zod — `.safeParse()`](https://zod.dev/basics#parsing-data) ·
   [A2UI — Catalogs: A2UI Schema Validation & Fallback](https://a2ui.org/concepts/catalogs/#a2ui-schema-validation-fallback)
   (the official "two-phase validation" this step implements)
7. **Policy enforcement.** `applyPolicy(messages, policy)` with the one
   hardcoded policy. *Done when:* a unit test with `internal_notes` and a
   `delete` action confirms both are stripped/disabled.
   **Links:** none needed — plain deterministic TypeScript, no external API.
8. **Wire into the real A2A server.** Connect steps 3–7 into the
   `AgentExecutor` from step 2: read `supportedCatalogIds`, run the flow,
   publish as a tagged `DataPart`, add the real `.well-known/agent-card.json`.
   *Done when:* the demo prompt through `ClientFactory` end-to-end returns a
   policy-filtered, validated message sequence — no client involved yet.
   **Links:** [`@a2a-js/sdk` README — Server: Hello World Agent](https://github.com/a2aproject/a2a-js#server-hello-world-agent)
   (shows `agentCardHandler` serving `.well-known/agent-card.json`
   automatically via the Express integration — you don't hand-write the
   route) · [A2UI — Catalog Negotiation](https://a2ui.org/concepts/catalogs/#a2ui-catalog-negotiation)
9. **Scripted failure beat + `VALIDATION_FAILED` receiver.** Add the trigger
   that deliberately skips validation once. Since there's no real client yet,
   write a small test script that sends a `VALIDATION_FAILED` error back at
   the agent and confirm it's received, logged, and triggers the same retry
   path from step 6 (per this session's decision — a real loop, not a log
   line).
   **Links:** [A2UI — Renderer-to-Agent Error Reporting](https://a2ui.org/concepts/actions/#renderer-to-agent-error-reporting)
   (the exact `VALIDATION_FAILED` payload shape to construct in the test script)
10. **Scripted `updateDataModel` push.** Deterministic follow-up message,
    constructed directly, no LLM call. *Done when:* triggering it sends a
    second well-formed message on its own.
    **Links:** [A2UI — Message Reference: `updateDataModel`](https://a2ui.org/reference/messages/#datamodelupdate-v08-updatedatamodel-v09)
11. **Full local dry run.** Standalone agent, driven through the exact
    section-6 demo script with a test harness (not the real Angular client) —
    prompt → capabilities → generation → policy → validation → scripted
    failure → scripted push. This is "ready to be tested" in the sense that
    matters: everything the client will eventually talk to is already proven
    correct on its own, so a later client-side problem can't hide an
    agent-side one.
    **Links:** none needed — this is your own test harness, exercising
    everything built in steps 1–10.

---

## Client (Angular) practical build order (2026-07-24, session 5)

Same structure as the agent's build order: risk-ordered, one test checkpoint
per step. This assumes the agent from steps 1–11 above is already running
locally and independently testable — the client's job is to talk to it, not
to re-prove it works.

1. **Angular app scaffold.** `ng new` (Angular **v21** — `@a2ui/angular`
   requires it), inside `apps/client` of the monorepo. Install
   `@a2ui/angular @a2ui/web_core`.
   *Done when:* the default Angular app runs.
   **Links:** [Angular CLI — `ng new`](https://angular.dev/tools/cli/setup-local) ·
   [A2UI — Client Setup guide](https://a2ui.org/guides/client-setup/) ·
   [A2UI — Renderers reference](https://a2ui.org/reference/renderers/)
2. **Angular catalog API empirical check — mirrors the agent's A2A spike,
   same reasoning.** Current docs show **two different-looking APIs** across
   two pages, and it's not yet confirmed how they fit together in the actual
   installed package: `A2UI_RENDERER_CONFIG` / `A2uiRendererService` /
   `BasicCatalog` (providers-based bootstrap) on one page, versus `Catalog` /
   `DynamicComponent` / `inputBinding` (component-authoring primitives, plain
   `@Input()` properties — not signals, contradicting the deck's
   `BasicCatalogComponent<T>` / computed-signal claims) on another. Before
   designing real catalog components, wire the absolute minimum — BasicCatalog
   only, a static hardcoded A2UI JSON payload, no agent involved — to see how
   these two pieces actually compose.
   *Done when:* a hardcoded payload renders through `BasicCatalog`, and you
   can point to exactly where `Catalog`/`DynamicComponent` fits relative to
   `A2UI_RENDERER_CONFIG`.
   **Links:** [A2UI — Client Setup: Angular setup example](https://a2ui.org/guides/client-setup/#angular) ·
   [A2UI — Catalogs: Implementing Renderers](https://a2ui.org/concepts/catalogs/#implementing-renderers)
   (the `Catalog`/`DynamicComponent`/`inputBinding` example) ·
   [working Angular catalog example (orchestrator sample)](https://github.com/a2ui-project/a2ui/blob/main/samples/community/client/angular/projects/orchestrator/src/a2ui-catalog/catalog.ts) ·
   [`@a2ui/angular` renderer source](https://github.com/a2ui-project/a2ui/tree/main/renderers/angular)
   (note: the deck's citations point at the old `google/A2UI` path — the repo
   moved to `a2ui-project/a2ui`; use this path instead)
3. **Custom catalog components.** Author `TicketList`, `PriorityBadge`,
   `AssigneeChip`, `Button` Angular components consuming the shared
   `packages/catalog` Zod definitions for prop typing, registered per
   whatever base class/pattern step 2 confirms.
   *Done when:* all four render correctly against hand-written test payloads
   (no agent yet).
   **Links:** [A2UI — Authoring Custom Components](https://a2ui.org/guides/authoring-components/) ·
   [A2UI — Defining Your Own Catalog](https://a2ui.org/guides/defining-your-own-catalog/) ·
   [A2UI — Component Gallery](https://a2ui.org/reference/components/)
   (the Basic Catalog's own components, as a model for shape/conventions)
4. **A2A client wiring — in the server, not the browser (revised
   2026-10-21).** The official Angular sample
   (`samples/client/angular/projects/restaurant`, present since at least
   2026-08-12) puts the A2A client in the SSR Express server (`src/server.ts`):
   `A2AClient.fromCardUrl('<agent>/.well-known/agent-card.json')` with an
   `X-A2A-Extensions: https://a2ui.org/a2a-extension/a2ui/v0.9` header, exposed
   to the browser as a plain `POST /api/agent` that answers with SSE. The browser
   never speaks A2A. **Decided for the demo too (Giorgio, 2026-10-22)**: agent credentials and
   policy enforcement stay server-side, and the agent URL is never exposed.
   This supersedes the July assumption that the browser itself calls
   `ClientFactory().createFromUrl(...)`. Still include
   `a2uiClientCapabilities.supportedCatalogIds` in the outgoing A2A message
   metadata (the sample sends `a2uiClientCapabilities` on every message).
   *Done when:* `POST /api/agent` with a text query reaches the locally-running
   agent and streams a response back.
   **Links:** [Angular sample `server.ts`](https://github.com/a2ui-project/a2ui/blob/main/samples/client/angular/projects/restaurant/src/server.ts) ·
   [A2UI — Catalogs: Catalog Negotiation, Step 2](https://a2ui.org/concepts/catalogs/#step-2-client-advertises-its-support-catalogs-required)
5. **Bridge the stream into `@a2ui/angular`'s renderer — adapt, don't port
   (revised 2026-10-21).** An official Angular bridge now exists:
   `src/app/client.ts` in the same sample, an `@Injectable` `Client` that
   POSTs to `/a2a` (the sample's route; the demo's is `/api/agent`), parses the SSE `data:` lines, unwraps each part's `data`
   (array or single object, so it covers both the A2A v1.0 and v0.3
   `DataPart` shapes) and calls `A2uiRendererService.processMessages(...)`
   from `@a2ui/angular/v0_9`. `app.ts` renders with `SurfaceComponent`.
   Adapt this; the Lit `shell/client.ts` is no longer the only reference.
   *Done when:* a message streamed from the real agent (step 8 of the agent
   list) renders in the browser.
   **Links:** [Angular sample `client.ts`](https://github.com/a2ui-project/a2ui/blob/main/samples/client/angular/projects/restaurant/src/app/client.ts) ·
   [Angular sample `app.ts`](https://github.com/a2ui-project/a2ui/blob/main/samples/client/angular/projects/restaurant/src/app/app.ts) ·
   [A2UI — Transports: A2A Protocol](https://a2ui.org/concepts/transports/#a2a-protocol)
6. **Wire the `actionHandler`.** Configure `A2UI_RENDERER_CONFIG`'s
   `actionHandler` to take dispatched `action`/`event` payloads and send them
   back to the agent via the step 4 client. (2026-10-21: the Angular sample
   does this as `Client.handleAction(userAction)` → `POST /a2a` (the sample's route) with
   `{event}` → `processMessages` on the reply. Per the Actions docs, input
   changes stay in the local data model; "the data model is only sent to the
   agent when an event occurs", and `functionCall` actions never reach the
   agent.)
   *Done when:* clicking a scripted test button in a hardcoded payload
   produces a logged action on the agent side.
   **Links:** [A2UI — Actions: User Interaction Flow](https://a2ui.org/concepts/actions/#user-interaction-flow) ·
   [A2UI — Actions: Agent Processing](https://a2ui.org/concepts/actions/#agent-processing)
7. **Zoneless + OnPush.** Bootstrap the app — check whether this needs any
   explicit config at all first (see correction below), then confirm catalog
   components are `OnPush` (or rely on the v21 default).
   **Correction (2026-07-24, session 5):** `provideZonelessChangeDetection()`
   is **stable** as of Angular v20.2 (no longer "experimental" — the deck's
   section 5c speaker notes say "experimental as of Angular 19/20," which is
   now out of date) and is the **default** for new apps as of **v21** — the
   exact version `@a2ui/angular` requires. A fresh `ng new` scaffold on v21
   is zoneless out of the box; you likely don't need to call anything
   explicitly. Flag this for the deck reconciliation list.
   **Links:** [Angular — Zoneless guide](https://angular.dev/guide/zoneless) ·
   [`provideZonelessChangeDetection` API reference](https://angular.dev/api/core/provideZonelessChangeDetection) ·
   [Angular DevTools (for the profiler demo beat)](https://angular.dev/tools/devtools)
8. **`VALIDATION_FAILED` reporting — confirm the automatic-vs-manual
   question.** *Answered 2026-11-12 from the installed code: manual.* `@a2ui/web_core` 0.14.0
   throws `A2uiValidationError` from `processMessages` and sends nothing; app code catches it and
   POSTs the error (`demo/README.md`, step 6). Unclear from docs read so far whether `@a2ui/web_core`
   automatically emits the client-to-server `error` message over the wired
   transport on a schema validation failure, or whether app code must catch a
   validation event and send it manually. Resolve this empirically alongside
   step 5's bridging work.
   *Done when:* deliberately feeding the renderer an invalid payload (from
   the agent's scripted step 9) results in a `VALIDATION_FAILED` message
   actually reaching the agent, one way or another.
   **Links:** [A2UI — Actions: Renderer-to-Agent Error Reporting](https://a2ui.org/concepts/actions/#renderer-to-agent-error-reporting) ·
   [A2UI — Catalogs: Client-to-Server Error Reporting](https://a2ui.org/concepts/catalogs/#client-to-server-error-reporting)
9. **Full local dry run against the standalone agent.** Point the client at
   the agent's local URL, drive the exact demo prompt in a real browser,
   confirm the walking skeleton renders, then progressively exercise the
   real catalog, actions, and the two scripted beats (broken node, data
   push) end to end.
   **Links:** none needed — integration testing against what's already built.

---

**Explicitly out of scope — Q&A talking points, not build items:**
multi-agent orchestration and the `A2uiSubagentMap` surface-ownership routing
(orchestrator-only concern, relevant to the Future section as a mention, not
this single-agent demo); Data Model Sync / verbal submission
(`sendDataModel: true` — nice stretch goal, not required for a scripted
button-click demo); catalog versioning/migration/graceful-degradation across
catalog versions (one fixed catalog, no migration story needed); and
everything already covered under `QA.md`'s "Why Cloud Run in production"
(Vertex AI IAM, Firestore sessions, Cloud Run deployment, Genkit Monitoring)
— those answer what production looks like, not what the demo needs. Running
locally during the talk is enough unless reliability concerns argue for
deploying it — that's a logistics call, to be made separately, not an
architecture one.

---

## Zod catalog and policy on top of `@a2ui/agent` (decided 2026-10-23)

**Decision (Giorgio):** the switch to the official Node agent sample on
2026-10-22 keeps both the Zod catalog and server-side policy. The abstract
promises them. Checked against the installed packages
(`@a2ui/web_core@0.14.0`, `@a2ui/agent@0.0.1`) on 2026-10-23. `InMemoryCatalogProvider`
is still exported by 0.0.2 (checked 2026-10-31); the policy hook points changed, see below.

**Zod catalog: use A2UI's own mechanism, not our own converter.**
- In `@a2ui/web_core`, every component is a `ComponentApi` whose `schema` is a
  Zod schema (`@a2ui/web_core/catalog`, `types.d.ts`). The basic catalog is
  written this way. So "Zod is built into A2UI" (deck section 4) holds
  literally.
- It is **Zod 3** (`zod@^3.25.76`, also the peer of `@a2ui/angular`). Use the
  same version in `packages/catalog`; `z.infer` from a Zod 4 schema would not
  type-check against `ComponentApi`.
- `packages/catalog`: one `ComponentApi` per component (`TicketList`,
  `PriorityBadge`, `AssigneeChip`, plus the basic `Button`), assembled with
  `new Catalog(id, 'v0.9', components)`. `catalog.toJson()` produces the
  spec-compliant catalog JSON Schema document; that replaces both
  `z.toJSONSchema()` and `zod-to-json-schema`.
- **Agent:** register the Zod `Catalog` object itself with `A2uiGenerator` /
  `CatalogConfig` (**decided 2026-11-06, Giorgio**, option B). The first plan was
  to load the `toJson()` document with `InMemoryCatalogProvider(doc, 'v0.9',
  catalogId)`; it loads cleanly, but rebuilding Zod from JSON Schema loosens an
  action's `context` back to `Record<unknown>`, so `{ticketId: {}}` passes the
  agent and fails the renderer: incident 2 again (incident 3,
  `catalogs.test.ts`). The model still reads the generated document, because
  the prompt generator writes `catalog.toJson()` into the prompt. The generator's prompt and the
  processor's validation then both come from the Zod source, so
  `@a2ui/agent`'s built-in validate-and-retry (`agent.ts`, `MAX_ATTEMPTS = 2`)
  is validating against our Zod catalog. No separate `.safeParse()` step.
- **Client:** the Angular catalog components implement the same
  `ComponentApi` objects (`InferredComponentApiSchemaType<Api>` for props),
  and the custom catalog id goes into `supportedCatalogIds`. That is the
  capability negotiation step, already read by `pick-a2ui.ts`.
- ~~**Check while building:** whether `Catalog.toJson()` output loads cleanly
  into `InMemoryCatalogProvider`.~~ It does, but loading it loosens the
  schema (above), so the agent doesn't use it.
- The Gemini constrained-decoding gotcha above no longer applies the same
  way: the sample prompts with the catalog and validates afterwards, it does
  not pass a `responseJsonSchema`.

One Zod source feeds three consumers: the model's prompt, the agent's validation, and the Angular
components' input types. Capability negotiation picks which catalog a turn uses.

```mermaid
flowchart LR
  subgraph PK["packages/catalog · Zod 3"]
    direction TB
    API["ComponentApi per component<br/>TicketList · PriorityBadge<br/>AssigneeChip · Button"]
    CAT["new Catalog(id, 'v0.9', components)"]
    JSON["catalog.toJson()<br/>catalog JSON Schema document"]
    API --> CAT --> JSON
  end
  subgraph AG["apps/agent"]
    direction TB
    PROV["Zod Catalog object<br/>(not the reloaded document: incident 3)"]
    GEN["A2uiGenerator<br/>catalog goes into the prompt"]
    VAL["validate + 1 retry<br/>MAX_ATTEMPTS = 2"]
    PICK["pick-a2ui.ts<br/>reads supportedCatalogIds"]
    PROV --> GEN
    PROV --> VAL
  end
  subgraph CL["apps/client"]
    direction TB
    CMP["Angular catalog components<br/>InferredComponentApiSchemaType#60;Api#62;"]
    CAPS["a2uiClientCapabilities<br/>supportedCatalogIds: [ticket catalog id]"]
  end

  CAT --> PROV
  JSON -.->|"written into the prompt"| GEN
  API -->|"same objects"| CMP
  CAPS -->|"sent with every message"| PICK
  PICK -->|"chooses catalog"| GEN
```

**Policy: same `applyPolicy(messages, policy)` as item 6, new hook points.**
- *Revised 2026-10-31 for `@a2ui/agent` 0.0.2, which removed `streamText()` and `validate()`.*
  It runs on A2UI messages **before** `toA2aParts` in `answer()` in `apps/agent/src/turn/agent.ts`,
  in two places: the streaming path's `send()` (each `stream.feed(chunk)` and `stream.close()`
  result) and the non-streaming path (the `processor.parseResponse(fullText)` result).
- Both are needed. In Direct JSON mode the stream publishes each message as it grows, before
  the reply has closed, so a policy applied only at the end would let a forbidden field reach
  the browser mid-stream. That makes `applyPolicy` a per-message, stateless function, which it
  already is.
- Policy object unchanged: `forbiddenDataPaths: ['/tickets/*/internal_notes']`,
  `disabledActions: ['delete_ticket']`. Log every strip (observability slide).
  *Built 2026-11-06 with `'/ticket/internal_notes'` added:* the detail view keeps its ticket at
  `/ticket`, which the pattern above does not cover (`demo/README.md`, incident 5).
- Keep it in its own file (`src/policy/policy.ts`) with a unit test, so the deck can
  show it whole and the diff against the upstream sample stays small.

One turn, with the policy hooks and the client-side validation (Direct JSON mode, `@a2ui/agent`
0.0.2). `applyPolicy` is built (2026-11-06), the retry loop is (`generateUi` → `answer()` in
`agent.ts`), and so is the `VALIDATION_FAILED` path (2026-11-12, `src/turn/client-retry.ts`).

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser (renderer)
  participant S as SSR server (A2A client)
  participant E as Agent: generateUi / answer
  participant M as Gemini
  participant P as applyPolicy (policy.ts)

  B->>S: POST /api/agent (query or { version: 'v0.9', action })
  S->>E: A2A message/stream + supportedCatalogIds
  loop attempt 1..2 (MAX_ATTEMPTS)
    E->>M: prompt with catalog
    M-->>E: streamed chunks
    Note over E,P: send(): stream.feed(chunk), checked per message
    E->>P: each A2UI message, re-sent whole as it grows
    P-->>E: forbidden paths stripped, disabled actions removed
    E-->>S: toA2aParts → published as they arrive
    S-->>B: SSE
    Note over E,P: send(): stream.close() checks the end of the reply
    E->>P: last messages
    alt valid, with A2UI
      E-->>S: final status (input-required / completed)
    else invalid or no A2UI
      E->>E: retryQuery(error), new processor
    end
  end
  opt both attempts fail
    E-->>S: text-only fallback
  end
  opt renderer rejects part of the reply (client step 8, built 2026-11-12)
    B->>S: POST /api/agent { error: VALIDATION_FAILED }
    S->>E: data part { version: 'v0.9', error }, a new turn
    E->>E: retryQuery(error) once per turn, else text fallback
  end
```

**What the demo then shows, against the abstract's pipeline line:**
capability negotiation (`supportedCatalogIds` → `pick-a2ui.ts`) · Zod catalog
schemas (`packages/catalog` → `Catalog.toJson()` → agent) · server-side policy
(`applyPolicy` in the agent) · client-side validation (`@a2ui/web_core` in
the renderer, `VALIDATION_FAILED` back to the agent, client step 8).

---

## Open / to revisit as the demo project gets built

- [ ] **Upstream report for incident 2** (next session, Giorgio 2026-10-31):
      draft an issue for `a2ui-project/a2ui`: the Node sample loads the basic
      catalog from JSON, and the JSON → Zod conversion types an action's
      `context` values as `unknown`, so agent-side validation is looser than
      the renderer's and a streamed `{}` binding reaches the browser. Before
      drafting: check their `main` and open issues, and pinpoint which
      conversion step loses the type. Repro: the 4-case table in
      `demo/README.md` → "Incidents". Public, under Giorgio's account: draft
      for review, never post without his OK.
- [ ] Reconcile `slides.md` sections 4–5 code samples against the real
      `@a2ui/angular` public API (`A2uiRendererService` / `A2UI_RENDERER_CONFIG`
      / `BasicCatalog`), which differs from the internal-path names currently
      cited (`SurfaceComponent`, `MessageProcessor`, `ComponentHostComponent`,
      `BasicCatalogComponent<T>`). Separate task from this doc, but blocks
      calling the deck's code slides "verified."
- [ ] Update the deck's message examples for v0.9 → v0.9.1 deltas
      (`createSurface` replacing `beginRendering`, flatter component format,
      plain JSON data values instead of typed adjacency lists) once the
      agent/client scaffolding actually exists and those deltas are confirmed
      against real payloads.
- [ ] Confirm whether `@a2ui/angular`'s "Defining Your Own Catalog" story for
      Angular specifically is still "coming soon" in the docs, or has landed,
      before designing the custom catalog (TicketList, PriorityBadge,
      AssigneeChip) for real.
- [ ] Location within the monorepo is decided (see "Project structure" above);
      the exact repo root path in the workspace is still open as of
      2026-07-24 ("second brain" / merge-everything consideration).
- [ ] **Do the empirical A2A version spike**: stand up a minimal
      `AgentExecutor` + `AgentCard` with `@a2a-js/sdk@next` (the v1.0 **alpha**,
      not beta — see correction above), send one message, confirm
      `DataPart.data` is actually list-shaped in practice (not just in docs),
      and sanity-check the alpha is stable enough to build on given issue
      #452 is still open. Still the single highest-priority open item.
- [x] ~~Once the agent is scaffolded, re-verify the A2A ↔ A2UI bridging code
      against whatever the Angular sample (or the ported Lit bridge) actually
      requires.~~ **2026-10-21:** an official Angular bridge exists (client
      build order steps 4–5). Remaining check: it targets the v0.9 extension
      URI and `@a2ui/angular/v0_9`; confirm it works unchanged against a
      v0.9.1 agent.
- [x] **Decide where the A2A client lives.** **Decided 2026-10-22 (Giorgio):
      server side**, as in the official sample. The browser talks only to the
      app's own `POST /api/agent` + SSE; the SSR server is the A2A client.
- [ ] **Update the deck's pipeline diagram (section 4)** for the server-side
      A2A client: browser → own API → server (A2A client) → agent.
- [ ] **Update the deck's section 5c speaker notes** (2026-07-24, session 5):
      currently says `provideExperimentalZonelessChangeDetection` "is still
      experimental as of Angular 19/20." Confirmed out of date — the API is
      stable since v20.2 and is the *default* for new apps as of v21, the
      exact version `@a2ui/angular` requires. Fold into the existing deck
      reconciliation item above rather than treating separately.
- [ ] **Resolve the Angular catalog API ambiguity** — partly answered
      2026-10-21: the official Angular sample imports `A2uiRendererService`
      and `SurfaceComponent` from `@a2ui/angular/v0_9` and types from
      `@a2ui/web_core/v0_9`. That's the surface the deck's code slides should
      cite. Still open (client build order step 2): does `Catalog`/`DynamicComponent`/`inputBinding` sit underneath
      `A2UI_RENDERER_CONFIG`/`BasicCatalog`, or are these describing different
      package versions? Needs the empirical check before designing the real
      custom catalog components.
- [x] ~~**Resolve whether `@a2ui/web_core` auto-reports `VALIDATION_FAILED`**
      or whether app code must catch and send it manually (client build order
      step 8).~~ **2026-11-12: manual.** In 0.14.0, `processMessages` validates an
      `updateComponents` before applying it and throws `A2uiValidationError`
      (nothing applied); `@a2ui/angular` 0.13.0 passes it through. `VALIDATION_FAILED`
      exists only in the generated schema (`v0_9/schema/client-to-server.js`); the
      processor's one outbound channel, `outboundListener`, carries function calls.
      Values a binding resolves to are not checked at all. The demo catches, reports
      and checks bound values itself (`demo/README.md`, step 6).
- [ ] **By 13 Nov 2026: re-check the Angular sample's A2A client.** The
      demo's `server.ts` uses `A2AClient.fromCardUrl`, deprecated in
      `@a2a-js/sdk` 0.3.x in favour of `ClientFactory`, because the official
      sample does the same (checked 2026-10-22, a2ui `main`,
      `samples/client/angular/projects/restaurant/src/server.ts` lines 26 and
      231, `@a2a-js/sdk ^0.3.13`). Re-fetch that file by **13 November 2026**,
      a week before the talk (AngularDay, 20 November 2026, Verona):
      if it has moved to `ClientFactory` (or to the v1.0 SDK), follow it with
      `new ClientFactory().createFromUrl(...)` and carry the
      `X-A2A-Extensions` header over (today a custom `fetchImpl`; the SDK has
      `withA2AExtensions` via `ServiceParameters`), re-run the stub flow, and
      update `QA.md`'s "isn't that deprecated?" answer. If it has not moved,
      leave the demo as is.
- [x] **`packages/catalog` on Zod 3 + `Catalog.toJson()`** (decided
      2026-10-23, section above). *Done when:* the agent loads the generated
      document, the Angular catalog uses the same `ComponentApi` objects, and
      a deliberately wrong prop fails `@a2ui/agent` validation and triggers
      the retry.
      **Done 2026-11-06** (stub mode; `demo/README.md` step 4). One deviation:
      the agent registers the Zod `Catalog` itself (the prompt still carries
      its `toJson()` document) instead of reloading the document with
      `InMemoryCatalogProvider`, which loads cleanly but loosens an action's
      `context` back to `Record<unknown>` (incident 3). Live model not yet
      re-run on the ticket domain.
- [x] **`applyPolicy` in `agent.ts` on both the streamed and the validated
      path** (section above). *Done when:* a unit test strips
      `internal_notes` and a `delete_ticket` button, and in the browser the
      field never appears, not even mid-stream.
      **Done 2026-11-06** (stub mode; `demo/README.md` step 5): `src/policy/policy.ts`
      + `policy.test.ts`, executor tests on both paths incl. a growing streamed
      message, `STUB_LEAKY=true` checked in a headless browser (0
      `internal_notes` / `delete_ticket` in the SSE). Deviation: the policy also
      forbids `/ticket/internal_notes` (incident 5). Live model not yet run.
- [x] **Transport swap: make `server.ts` the only file that knows A2A
      (added 2026-10-23).** Talk + article beat: A2UI is transport-agnostic
      (the spec lists A2A, AG-UI, SSE, WebSockets; CopilotKit runs A2UI over
      AG-UI), so switching transport should touch one adapter, never the
      catalog, the components or the renderer. Today the A2A shape leaks into
      the browser: `apps/client/src/app/agent/agent-client.ts` filters
      `parts` / `kind: 'data'` and reads `contextId`. Move the unwrapping into
      `server.ts` so the browser's SSE carries plain A2UI messages
      (`createSurface` / `updateComponents` / `updateDataModel`) plus an
      opaque session id, and actions go up as plain `{ version, action }`.
      *Done when:* `agent-client.ts` has no A2A types or field names, and the
      stub flow still runs end to end.
      **Done 2026-11-10:** `server.ts` flattens the A2A data parts into
      `{ messages, sessionId }`; the browser's `contextId` became `sessionId`
      (the server maps it to A2A's `contextId`). Checked: `ng build`, client
      tests, and a stub run (`STUB_LEAKY=true`) over `POST /api/agent`: 14 SSE events
      per turn, all `messages`, none with `parts`. The stretch (second adapter)
      is not done; the slide shows the one-file diff.
      **Stretch, only if the critical path is done by ~6 Nov:** a second
      adapter behind the same `POST /api/agent` contract (an AG-UI one, or a plain
      SSE agent) switched by env var, to show live that only the adapter
      changes. Otherwise show the one-file diff on a slide.
      **Honesty caveat for the slide:** the UI layer doesn't care about the
      transport, the architecture does. A2A was picked partly for sub-agent
      delegation later (`QA.md`, "Why A2A protocol as transport"); AG-UI is an
      agent ↔ app protocol and would give that up.

**Resolved this session (2026-07-24):** capability negotiation mechanism
(`a2uiClientCapabilities.supportedCatalogIds`) and the `VALIDATION_FAILED`
error message are both confirmed real and precisely specified in the current
docs — not something to invent. The catalog's wire artifact is plain JSON
Schema (known at build/deploy time, not fetched at runtime) but our source of
truth is Zod, generated to JSON Schema via Zod v4's native `z.toJSONSchema()`
(not the external, Zod-v4-incompatible `zod-to-json-schema` package). Project
structure is a monorepo (npm/pnpm workspaces) for both demo and production.
The A2A version risk is resolved into a recommendation (target v1.0
explicitly via the `@next` alpha tag, pending the empirical spike above, with
issue #452 as a known unresolved gap). Both the pre-send-validation retry and
the `VALIDATION_FAILED` response now build a minimal, real self-correction
loop rather than being talking points only. Full practical build orders,
linked to primary sources at every step, now exist for both the agent and
the Angular client.

---

## Changelog

- **2026-07-24** — Initial version. Captures the transport (A2A), protocol
  version (v0.9.1), and production hosting (Cloud Run, not Agent Runtime)
  decisions from the project-planning conversation, plus the four Q&A bullets
  already living in `slides.md`'s closing speaker notes.
- **2026-07-24 (session 2)** — Verified message reference, catalogs, and
  actions docs directly against a2ui.org. Corrected the catalog framing (plain
  JSON Schema, known at build time, not a Zod-derived runtime negotiation).
  Confirmed `a2uiClientCapabilities`/`supportedCatalogIds` and
  `VALIDATION_FAILED` are both real, precisely specified mechanisms. Flagged
  the A2A v0.3-vs-v1.0 `DataPart` shape risk as the top open item. Added the
  full scoped server-agent build checklist (in-scope vs explicitly
  out-of-scope), mapped to the demo's 7 stages in `slides.md`.
- **2026-07-24 (session 3)** — Decided monorepo structure (npm/pnpm
  workspaces) for both demo and production, with the fork point being
  organizational (separate teams) not technical. Decided Zod as catalog
  source-of-truth, generated to JSON Schema via `zod-to-json-schema` —
  reconciles the "plain JSON Schema" correction from session 2 with keeping
  Zod in the actual workflow, backed by CopilotKit's `@copilotkit/a2ui-renderer`
  as ecosystem precedent (different transport, same pattern). Re-confirmed no
  TypeScript equivalent of `A2uiSchemaManager` exists. Resolved the A2A
  version risk into a recommendation: target v1.0 explicitly, pending an
  empirical spike. Upgraded the self-correction loop (items 5 and 9) from
  "stretch goal, mention only" to "build a minimal real version." Expanded
  policy enforcement (item 6) into concrete function shape. Explained
  `.well-known/agent-card.json` (item 7). Documented the three-part reasoning
  for scripting the data-model push instead of relying on the model (item 10).
- **2026-07-24 (session 4)** — Corrected the catalog conversion mechanism:
  Zod v4's native `z.toJSONSchema()`, not the external `zod-to-json-schema`
  package, which is confirmed broken against Zod v4 (silently returns an
  incomplete schema, causing Gemini to ignore structured-output constraints).
  Added the Gemini config detail (`responseJsonSchema` + `responseMimeType`).
  Added the full practical, risk-ordered build sequence with a test
  checkpoint per step, front-loading the A2A empirical spike as step 2.
- **2026-07-24 (session 5)** — Added a primary-source link to every step of
  the agent build order. Corrected `@a2a-js/sdk` terminology against its
  actual README: stable release targets A2A v0.3, the v1.0-targeting release
  is an **alpha** (`@next` tag, not "beta"), and v0.3 back-compat is tracked
  as unresolved in issue #452 — raises the stakes on the build order's step 2
  spike. Corrected client-side naming from `A2AClient` to `ClientFactory`.
  Noted the Express integration serves `.well-known/agent-card.json`
  automatically (`agentCardHandler`) — not something to hand-write. Added a
  Gemini constrained-decoding gotcha (unions, `pattern`/`min`/`maxLength` not
  supported) relevant to catalog schema design. Added the full Angular client
  practical build order (9 steps, linked), including a dedicated empirical
  check for two seemingly-conflicting `@a2ui/angular` API shapes seen across
  different current docs pages, and a correction that Angular's zoneless API
  is stable since v20.2 and default in v21 (contradicts the deck's "still
  experimental" speaker note — flagged for the existing deck reconciliation
  item, not treated separately).
- **2026-07-24 (session 5, later)** — Split the combined `QA.md` into this
  file (`IMPLEMENTATION-PLAN.md`, build scope/order/risk/changelog) and a
  trimmed `QA.md` (audience-facing Q&A and high-level architecture rationale
  only), so talk-prep and build-tracking don't compete for space in one
  document. No content was dropped — the version-risk mechanics, catalog
  mechanism detail, and Gemini constrained-decoding gotcha moved here from
  `QA.md`'s Q&A sections since they're build detail, not stage-ready answers.
- **2026-10-21** — Found the official Angular sample
  (`samples/client/angular/projects/restaurant`) that the July sessions
  didn't have. Client build order steps 4–5 rewritten: the A2A client
  moves to the SSR server (`server.ts`, `POST /api/agent` + SSE to the browser),
  and the bridge is adapted from the sample's `client.ts` instead of ported
  from Lit. Step 6 annotated with the sample's `handleAction` and the
  Actions docs' local-data-model rule. New open item: decide where the A2A
  client lives. Catalog API ambiguity partly resolved (`@a2ui/angular/v0_9`
  exports used by the sample).
- **2026-10-22** — Decided: the A2A client lives server side (SSR server
  proxy, as in the official Angular sample). Deck section 4 diagram update
  added as an open item.
- **2026-10-22 (later)** — Demo started on branch `demo`, folder `demo/` (npm workspace). Decided
  (Giorgio): **agent = the official A2UI Node sample pattern** (`@google/genai` + `@a2ui/agent`,
  which brings validation, retry-with-error, capability negotiation and a stub mode), replacing
  the July Genkit plan — `QA.md`'s Genkit/Firestore answers need rewriting, Cloud Run still holds;
  **`@a2a-js/sdk` 0.3.13 (A2A v0.3)** on both sides, like the official samples, replacing "target
  v1.0"; Gemini via API key. Angular **22.2.3** with an npm override (`@a2ui/angular@0.13.0` peers
  Angular 21). `@a2ui/agent` pinned to 0.0.1 (its `main` broke the API on 2026-10-21). Steps 1–2
  done and checked in a browser: hardcoded render, then the full chain in stub mode. Found: UI
  actions must reach the agent as `{ version: 'v0.9', action }`. Details in `demo/README.md`.
- **2026-10-22 (evening)** — Verified `A2AClient` is `@deprecated` in
  `@a2a-js/sdk` 0.3.14 (use `ClientFactory`). The official Angular sample
  still uses `A2AClient.fromCardUrl`, so the demo keeps it to stay identical
  to the reference. Added a pre-talk open item to re-check the sample and
  follow it if it moves, plus a `QA.md` answer for the question.
- **2026-10-23** — Added the transport-swap beat (open items): the browser
  should see only A2UI, with `server.ts` as the single A2A adapter. Found that
  `agent-client.ts` currently parses A2A `parts`, so the claim isn't true of
  the demo yet. Second live transport is a stretch goal, not critical path.
- **2026-10-23 (later)** — Decided (Giorgio): keep the Zod catalog and
  server-side policy on top of `@a2ui/agent`; the published abstract is
  fixed, so the demo has to show them. Found: `@a2ui/web_core` defines
  components as Zod 3 `ComponentApi`s and generates catalog JSON with
  `Catalog.toJson()`, so the July Zod 4 / `z.toJSONSchema()` plan is
  superseded. Policy hooks into `agent.ts` before `toA2aParts`, on both the
  streamed and the validated path. New section "Zod catalog and policy on top
  of `@a2ui/agent`" and two open items.
- **2026-10-31** — Phase 3 (live model) started: Gemini via `GEMINI_API_KEY`
  in `apps/agent/.env`, model `gemini-3.6-flash`. **`@a2ui/agent` upgraded
  0.0.1 → 0.0.2** (Giorgio): 0.0.1's streaming parser dropped `path` from
  streamed `updateDataModel` messages and then suppressed the complete one, so
  the live list rendered empty. 0.0.2 (released 2026-10-24) rewrote the parser;
  `src/turn/agent.ts` replaced with the sample's file at the release commit
  `409ded29cc`. Knock-on: every reply now re-sends `createSurface`, so the
  client clears surfaces before every request, as the official Angular sample
  does. Policy hook points revised (`streamText()`/`validate()` no longer
  exist; now `answer()`'s `send()` and the `parseResponse` path). Found a
  second issue (open): mid-stream, a data binding cut before its `"path"`
  is published as `{}` and fails the renderer's Zod validation. Not a parser
  bug: the parser holds what the agent's state rejects, but the agent's
  JSON-loaded catalog types an action's `context` as `Record<unknown>`, while
  the renderer's hand-written Zod accepts only literals, `{path}` or a
  function call. Argues for step 4's single Zod source on both sides. Both
  incidents written up in `demo/README.md` → "Incidents". Mermaid diagrams
  added: build roadmap, decisions and what they replaced (top of this file),
  catalog flow and one-turn sequence (Zod catalog and policy section).
- **2026-10-31 (later)** — Phase 3 done: live flow checked end to end in a
  browser (list → form → submit → confirmation), stub re-checked. Incident 2
  fixed (Giorgio): the agent serves v0.9 with `@a2ui/web_core`'s Zod
  `basicCatalog`, the renderer's own, instead of the JSON file, so agent and
  renderer validate with one schema. Same catalog document, so the prompt is
  unchanged. Phase 3 frame added to `demo/FLOW.md`. Not yet reported upstream.
- **2026-11-06** — Phase 4 done (stub mode): `packages/catalog` (`@demo/catalog`,
  Zod 3.25.76) defines `TicketList`, `PriorityBadge`, `AssigneeChip` as
  `ComponentApi`s plus six reused basic APIs, `new Catalog(id, 'v0.9', …)`;
  agent serves it (Zod object, not the reloaded document: incident 3), ticket
  domain replaces restaurants (`get_tickets`, `internal_notes` in the data for
  phase 5); Angular components typed with `CatalogComponent<typeof XApi>`;
  `supportedCatalogIds` carries only the ticket id. Wrong prop → validation
  error → retry proven by node:test tests; a streamed retry broke the client
  ("Surface … already exists", incident 4), fixed in `agent-client.ts`. Phase 4
  frame in `demo/FLOW.md`; roadmap `next` moved to P5.
- **2026-11-06 (latency, first live run on tickets):** 15-20 s before the first UI,
  ~50 s once. Cause: two sequential model calls per request (tool decision, then UI),
  default thinking on both, and a Gemini 503 logged as a validation failure. Fixes:
  thinking `MINIMAL` by default (`GEMINI_THINKING_LEVEL`), `open_ticket` prefetches the
  ticket so it skips the tool-decision call, an "Agent is working…" state in the client,
  and model errors logged apart from A2UI validation. Measurements in `demo/README.md` →
  "Latency".
- **2026-11-06 (later)** — Phase 5 done (stub mode): `applyPolicy` in `src/policy/policy.ts`, hooked into
  `answer()` on the streamed (`feed`/`close`) and the `parseResponse` path; strips forbidden data
  paths, removes components with a disabled action or a forbidden binding and mends the tree.
  Detail example gains a *Delete ticket* (`delete_ticket`) button for the policy to remove;
  `STUB_LEAKY=true` leaks the notes in small chunks. Found: the plan's path pattern missed the
  detail view's `/ticket` (added), and a stateless filter cannot hide a child id streamed before
  its component (incident 5). Phase 5 frame in `demo/FLOW.md`; roadmap `next` moved to P6.
- **2026-11-12** — Phase 6 done (stub mode): the renderer reports `VALIDATION_FAILED` and the
  agent redoes the turn once. web_core does not auto-report (open item resolved: manual).
  `AgentClient` applies messages one at a time, replaces a component web_core rejects with a
  placeholder `Text`, and POSTs `{ error }`; `PriorityBadge` checks its bound value against the
  catalog's Zod; `server.ts` forwards a data part `{ version, error }`; the executor retries with
  `retryQuery(error)`, one client-triggered retry per turn, then text. Trigger: `STUB_CLIENT_INVALID`
  (a data-model value only the renderer can check), instead of the planned skip of the agent's
  validation. Found: re-created surfaces kept their old drawing (incident 6, fixed in `app.ts`).
  Roadmap: P6 and P7 (transport swap, 2026-11-10) done, `next` moved to the deck.
- **2026-11-16** — The browser's route renamed from `POST /a2a` to `POST /api/agent` (client
  `agent-client.ts`, `server.ts`, docs, slide 16). What the browser sends there is the app's own
  JSON + SSE contract, not A2A; the old name contradicted "the browser never speaks A2A" on stage
  and in the article. The agent's own A2A endpoint (`/a2a/json-rpc`) is unchanged.
- **2026-11-16** — Stage safety after a review of the whole demo: a Gemini turn that doesn't
  finish drops its chat (a half-recorded tool call broke every later turn), each model call has a
  30 s timeout (`GEMINI_CALL_TIMEOUT_MS`) and a turn at most 3 tool rounds; the policy also checks
  text (`forbiddenText`: the tickets' notes, matched per sentence) in text parts, literal strings
  and data model values, since the model is given the notes; the browser runs one turn at a time
  (surfaces inert while loading, 150 s reply timeout) and gets fixed error messages, details stay
  in the server log; the agent exits if its port is taken and logs the capabilities it received
  (stage 1). `RestaurantExecutor` is `TicketExecutor` (#17).
- **2026-11-16** — Simpler, and clearer about what is Google's: the agent writes Direct JSON only
  (the sample's Express format and `A2UI_FORMAT` removed) and serves only v0.9 (`pickA2ui` reads
  that one entry); web_core's own schemas replace hand-written checks (`A2uiClientErrorSchema` in
  the client's `server.ts` and the agent's `a2a.ts`, `A2uiVersionCapabilitiesSchema` in
  `pickA2ui`). Every file adapted from the A2UI samples carries an `Original:` link to the
  upstream file, and the data-flow page labels each code link: adapted from Google's sample,
  library, or the demo's own.
- **2026-11-16** — Folders a reader can follow. Agent `src/`: `turn/` (executor, A2A in/out,
  negotiation, query, client retry), `model/` (Gemini + stub, prompt, tool), `catalog/`, `policy/`,
  `demo/` (stage switches); data files in `apps/agent/data/`. File names stay the sample's, so each
  can be compared with its original. Client `app/`: `agent/` (agent-client, validation issues),
  `demo/` (presenter panel); `app.ts`, `app.config.ts` and `catalog/` unchanged (the deck links
  them). Map in `demo/README.md` → "Find your way". Paths in docs and the data-flow map updated;
  no public link pointed at a moved file.
- **2026-11-20** — Fix: the live model was getting no system prompt, no `get_tickets` tool and no
  thinking level. `@google/genai`'s `chat.sendMessageStream` uses a per-message `config` *instead
  of* the chat's (`params.config ?? this.config`), and the 2026-11-16 timeout passed
  `config: {abortSignal}` per call. Gemini answered as a generic assistant, never called the tool,
  and took ~16 s to its first token, past the 10 s stage timeout. `GeminiBackend` now sends the full
  chat config with every call (`model.ts`), with a regression test. Measured after the fix: tool
  call ~2 s, list turn ~6–8 s; a list turn can still pass 10 s, and the free-tier key hit `429`
  quota after a few turns in a row.
