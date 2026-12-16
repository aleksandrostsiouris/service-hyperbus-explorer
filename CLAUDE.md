# CLAUDE.md

## Working agreements

- **All architecture decisions are recorded in this file.** When a decision changes the stack, process boundaries, data flow, dependencies or conventions, update the relevant section here and add a line to the Decision log at the bottom (date, decision, why).
- **Package manager and runtime tooling: `bun`** (`bun install`, `bun run <script>`, `bunx <pkg>`). Do not use pnpm/npm/yarn. Electron itself still runs on its bundled Node; bun is only the package manager and script runner.
- **Frontend design lives in [design.md](design.md)** (layout, tokens, components, interaction patterns). Architecture stays here; visual/UX design stays there.

## Project overview

**HyperBus Explorer** is a modern, open-source desktop app for browsing and managing Azure Service Bus, a more modern take on the community "Service Bus Explorer" (paolosalvatori/servicebusexplorer). Target platform is Windows first; macOS/Linux should work where possible.

Core goals:

- Browse namespaces, queues, topics, subscriptions and their dead-letter queues
- Peek, send, receive, complete, abandon, defer, dead-letter and resubmit messages
- Handle thousands of messages smoothly (virtualized tables, paged peeks)
- Sign in with Microsoft Entra ID (no stored SAS keys by default); connection strings optional
- Clean, dark/light themed UI with keyboard-first workflows

## Tech stack

- **Shell:** Electron (latest stable) with `electron-vite` (main / preload / renderer)
- **UI:** React 18+, TypeScript (strict), Vite
- **Styling:** Tailwind CSS + shadcn/ui (Radix primitives), lucide-react icons
- **Tables:** TanStack Table v8 + TanStack Virtual for virtualized rows
- **Data fetching/cache:** TanStack Query
- **Graph:** React Flow (`@xyflow/react`), lazy loaded, for the topology view
- **State:** Zustand for UI state (selected entity, tabs, theme); no Redux
- **Azure:** `@azure/service-bus` (data plane), `@azure/arm-servicebus` (namespace discovery), `@azure/arm-resources-subscriptions` (subscription listing), `@azure/msal-node` (Entra sign-in; tokens cached encrypted with Electron `safeStorage`)
- **Forms/validation:** react-hook-form + zod
- **Message viewer:** CodeMirror 6 (lazy loaded, read-only) for JSON/XML/text; hex/base64 view for binary. Chosen over Monaco: far smaller, no web workers, CSP-friendly
- **Topology Designer:** pure model, validation and exporters in `src/shared/topology/`; `yaml` for AsyncAPI output; `@cfworker/json-schema` for schema checks (no eval, unlike ajv, so it works under the CSP)
- **C# export:** `@asyncapi/modelina` (runtime dependency, loaded on demand in main) generates classes from the AsyncAPI document into a folder the user picks
- **Testing:** Vitest + React Testing Library (happy-dom); Playwright for Electron e2e (`bun run test:e2e` builds first)
- **Packaging:** electron-builder (NSIS installer for Windows), winget manifest later
- **Tooling:** bun, ESLint (typescript-eslint, flat config), Prettier, Husky + lint-staged (pre-commit). TypeScript is pinned to 5.9 because typescript-eslint does not support 7.x yet

## Architecture

Strict process separation. **All Azure SDK calls happen in the main process (or a utility process), never in the renderer.**

```
src/
  main/            # Electron main process: window, IPC handlers, Azure services
    azure/         # Service Bus + ARM + auth wrappers
    ipc/           # IPC channel registration (one file per domain)
    store/         # Persisted settings/connections (electron-store)
  preload/         # contextBridge API exposed to renderer (typed)
  renderer/        # React app
    components/    # shadcn/ui components in components/ui, app components beside it
    features/      # namespaces, queues, messages, send, deadletter, settings
    hooks/
    lib/
    stores/        # Zustand stores
  shared/          # Types and IPC contracts shared by main/preload/renderer
```

Rules:

- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` for the renderer.
- The renderer talks only through the typed `window.api` exposed by preload. Define every IPC channel's request/response types once in `src/shared/ipc.ts`.
- Validate IPC inputs in the main process with zod.
- Never send SDK objects over IPC. Map to plain serializable DTOs (message bodies as base64 or string plus a content-type hint, dates as ISO strings, `Long`/`bigint` sequence numbers as strings).
- Set a strict Content-Security-Policy. No remote code, no `eval` outside Monaco's worker setup.

## Azure Service Bus notes

- Use `DefaultAzureCredential` or `InteractiveBrowserCredential` with token cache persistence. Support multiple tenants/accounts.
- Peek with `receiver.peekMessages(n, { fromSequenceNumber })` and page by last sequence number. Never load a whole queue.
- Dead-letter queue: use `receiveMode` + `subQueueType: "deadLetter"` (or the `$deadletterqueue` path).
- **Receive modes are destructive.** `receiveAndDelete` removes messages and `peekLock` holds a lock. Always make the mode explicit in the UI and confirm destructive actions.
- Resubmit from DLQ = receive (peekLock) -> send a clone to the original entity -> complete the DLQ message. Do this per message, with error handling so failures never lose messages.
- Sessions, deferred messages and scheduled messages are separate flows. Don't assume `peek` returns them the same way.
- Large messages and slow networks: set explicit timeouts, support cancellation with `AbortSignal`, and show progress.
- Required RBAC: `Azure Service Bus Data Receiver` / `Data Sender` for data operations; `Reader` (or higher) on the namespace for management discovery. Surface a clear error when the role is missing.
- Always close senders, receivers and clients when entities change or tabs close.

## Receive sessions, bulk operations and activity (main process)

- **Receive sessions** (`azure/receive-sessions.ts`): a peek-lock receive keeps the receiver and the locked messages in main, keyed by a session id. The renderer settles by sequence number (`receive:settle`). Closing the view, switching entity/tab/connection, a 10-minute cap or app quit abandons every unsettled lock, so nothing is silently lost. Receive-and-delete returns the messages and holds nothing.
- **Bulk operations** (`messages:settle`: resubmit, delete, purge): per message, complete only after the clone was sent; non-targeted messages are held then abandoned. Progress events (`op:progress`, throttled to ~10/s) and cancellation (`ops:cancel` → `AbortSignal`) are keyed by an operation id.
- **Activity bus** (`main/activity.ts`): every IPC call and settle step logs a line (level, category, text, duration) that is buffered (1000) and pushed to the renderer (`activity:event`). Lines contain names, counts and sequence numbers only.
- **Entra auth** (`azure/auth.ts`): MSAL `PublicClientApplication` with a `safeStorage`-encrypted cache file; `getCredential()` returns a silent `TokenCredential` that throws `AuthenticationRequiredError` instead of opening a browser. Set `AZURE_CLIENT_ID` to use your own app registration (redirect `http://localhost`, public client).

## UI / performance guidelines

- Every list of messages or entities uses **TanStack Table + TanStack Virtual**. Never render more than the visible window.
- Page peeks in batches (default 100, configurable). Show "Load more" or infinite scroll, not a spinner for everything.
- Keep stable row keys (`sequenceNumber` or `messageId`) and memoize column definitions.
- Do client-side filter/sort on the loaded page only, and label it clearly. Server-side search isn't available in Service Bus.
- Message body viewer: lazy load Monaco, truncate or lazy render large bodies, detect JSON/XML/text/binary and offer a hex/base64 view for binary.
- Use shadcn/ui components. Add new ones via `bunx --bun shadcn@latest add <component>`; don't hand-roll equivalents.
- Support dark/light/system theme via CSS variables. Include a command palette (cmdk) and keyboard shortcuts.
- Never block the renderer: long operations go through the main process with progress events.

## Local development (Service Bus emulator)

```bash
cp .env.example .env     # set ACCEPT_EULA=Y after reading the Microsoft license terms
docker compose up -d     # emulator (AMQP localhost:5673) + SQL Edge; first start takes ~1 minute
docker compose down
```

- Connection string: `Endpoint=sb://localhost:5673;SharedAccessKeyName=RootManageSharedAccessKey;SharedAccessKey=SAS_KEY_VALUE;UseDevelopmentEmulator=true;` (the app has a one-click preset). Management HTTP port is 5300.
- AMQP is mapped to **5673** because 5672 is commonly taken by RabbitMQ. Override with `SB_AMQP_PORT` / `SB_MGMT_PORT` in `.env`.
- Entities are defined in `emulator/Config.json`. The emulator caps `DefaultMessageTimeToLive` at 1 hour.
- Emulator quirks the app works around: `listQueues` and queue runtime properties are not SDK-compatible (queues come from the raw `/$Resources/Queues` feed, counts from bounded peeks); peek keeps a **server-side cursor per entity**, so every peek passes an explicit `fromSequenceNumber`; scheduled messages are not returned by peek.

## Conventions

- TypeScript strict; no `any` (use `unknown` + narrowing). Prefer type-only imports.
- Functional React components and hooks. Colocate feature code under `renderer/features/<name>`.
- File naming: `kebab-case.ts(x)`; components exported in PascalCase.
- Errors from Azure are mapped to a typed `AppError` (code, message, retryable) in the main process before crossing IPC.
- Never log or persist secrets, tokens, connection strings or message bodies. Store saved connection strings encrypted via Electron `safeStorage`.
- Small, focused commits. Conventional Commits (`feat:`, `fix:`, `chore:`).

## Commands

```bash
bun install
bun run dev         # electron-vite dev with HMR
bun run build       # production build
bun run package     # electron-builder installer (Windows NSIS)
bun run lint
bun run typecheck
bun run test        # vitest (use `bun run test`, not bare `bun test`, which is bun's own runner)
bun run test:e2e    # playwright (electron)
```

## Setup checklist (initial scaffold)

1. `bun create @quick-start/electron` (React + TypeScript template), then enable strict TS.
2. Add Tailwind, then `bunx --bun shadcn@latest init`.
3. Install: `@tanstack/react-table @tanstack/react-virtual @tanstack/react-query zustand zod react-hook-form cmdk`.
4. Install Azure SDKs in main: `@azure/service-bus @azure/arm-servicebus @azure/identity @azure/arm-subscriptions`.
5. Create `src/shared/ipc.ts` with typed channels, then the preload `window.api` bridge.
6. Build in this order: auth -> namespace/entity tree -> peek table (virtualized) -> message detail viewer -> send -> dead-letter resubmit -> settings/themes.

## Feature breakdown

Status key (updated 2026-12-01): ✅ done · 🟡 UI mocked (look and feel only, fake data) · ⬜ not started.

### F1. Authentication and connections

- F1.1 Microsoft Entra interactive sign-in (system browser, MSAL loopback), encrypted token cache, multiple accounts ✅ (implemented and type/unit-checked; **not verified live**, needs a real Entra sign-in)
- F1.2 Subscription and namespace discovery via ARM, plus manual namespace entry when listing is not permitted ✅ (not verified live)
- F1.3 Connection-string connections, encrypted with `safeStorage` ✅
- F1.4 Missing-RBAC detection with a clear role message (data roles vs Reader) ✅ (error mapping unit-tested)

### F2. Entity explorer

- F2.1 Tree: namespace → queues / topics → subscriptions ✅
- F2.2 Active / dead-letter / scheduled counts as badges ✅ (scheduled count only on real namespaces; deferred has no count API)
- F2.3 Tree filter and "go to entity" (fuzzy, command palette) ✅
- F2.4 Entity properties dialog (TTL, lock duration, max delivery, sessions, forwarding, subscription rules) ✅
- F2.6 Topology graph: topics → subscriptions, auto-forwarding and subscription filters ✅ (forwarding not verified live; publishers/consumers from role assignments ⬜)
- F2.7 Topology Designer (top-bar Explorer / Designer switch): drag-and-drop publishers (topics), subscribers (subscriptions) and messages with example-generated schemas; validation; Save/Load; AsyncAPI 3.0 and Bicep export. Design only, never changes a namespace ✅ (Bicep builds; not deployed)
- F5.4 Send pane templates, completion and schema validation from the designed messages (matched by topic name; subject = message name) ✅
- F2.5 Create / edit / delete queue, topic, subscription, rules ⬜ (post-MVP)

### F3. Message browsing

- F3.1 Virtualized message table (TanStack Table + Virtual), stable row keys ✅
- F3.2 Paged peek by sequence number, "Load more", configurable page size ✅
- F3.3 Sub-queue switcher: Active / Dead-letter / Deferred / Scheduled ✅ (the emulator never returns scheduled messages)
- F3.4 Client-side filter/sort on loaded page, labeled as such ✅
- F3.5 Column visibility, density toggle ✅
- F3.6 Multi-select ✅

### F4. Message detail

- F4.1 Body viewer with JSON/XML/text/binary detection (CodeMirror, hex/base64 for binary) ✅
- F4.2 System and application properties panels ✅
- F4.3 Lazy-loaded viewer, truncation of large bodies ✅
- F4.4 Copy actions (body, ids, whole message as JSON), "Clone to send" ✅

### F5. Send

- F5.1 Body + content-type, system properties, custom properties ✅
- F5.2 Scheduled enqueue time ✅
- F5.3 Send N copies, clone from existing message ✅

### F6. Receive and settle (destructive: always explicit mode)

- F6.1 Receive (peek-lock) with explicit mode picker and lock countdown banner ✅
- F6.2 Complete / abandon / defer / dead-letter (with reason), renew locks, receive deferred by sequence number ✅
- F6.3 Receive-and-delete behind a typed-name confirmation, never default ✅
- F6.4 Session-enabled entities ⬜ (post-MVP)

### F7. Dead-letter management

- F7.1 DLQ view with reason/description ✅
- F7.2 Multi-select resubmit (receive → send clone → complete), progress, cancel, per-message failure reporting ✅ (no automatic retry-failures button yet)
- F7.3 Purge with typed-name confirmation, progress and cancel ✅

### F8. Shell and UX

- F8.1 Resizable three-pane layout (persisted) ✅
- F8.2 Tabs per open entity ✅
- F8.3 Dark / light / system theme (persisted) ✅
- F8.4 Command palette (shadcn Command / cmdk) and keyboard shortcuts ✅
- F8.5 Toasts (sonner), progress dialogs, activity console ✅
- F8.6 Settings (theme, density, page size, transparency, console) ✅
- F8.7 Activity console: live log of every Service Bus operation with timings and levels (never bodies or secrets), Ctrl+` ✅

### MVP phases

1. **Phase 0 (done): look and feel.** Visual language in design.md.
2. **Phase 1 (done, Entra unverified):** real data via connection strings and the emulator; Entra sign-in and ARM discovery implemented.
3. **Phase 2 (done):** peek paging, viewer, properties, columns/density.
4. **Phase 3 (done):** send, receive and settle, dead-letter resubmit/delete/purge with progress and cancel.
5. **Phase 4 (done):** settings, resizable panes, console, tests, lint, packaging.

**Next up:** live-verify Entra against a real namespace, sessions (F6.4), entity create/edit (F2.5), retry-failed button after bulk operations, signed installer + icon, winget manifest.

Out of scope for MVP: Relay, Notification Hubs, Event Hubs, Service Bus for Windows Server.

## Don'ts

- Don't call Azure SDKs from the renderer.
- Don't enable `nodeIntegration` or disable `contextIsolation`.
- Don't use `receiveAndDelete` as a default.
- Don't render unbounded lists without virtualization.
- Don't add heavy dependencies without checking bundle size impact.
- Don't use pnpm/npm/yarn; use bun.
- Don't make an architecture decision without recording it in this file.

## Decision log

| Date       | Decision                                                                                                                                                                                                                                                                                                                       | Why                                                                                                                                |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-01 | Use `bun` as package manager/script runner instead of pnpm                                                                                                                                                                                                                                                                     | Faster installs, single tool; Electron still runs on Node                                                                          |
| 2026-12-01 | Architecture decisions live in CLAUDE.md; frontend design lives in design.md                                                                                                                                                                                                                                                   | Single source of truth per concern                                                                                                 |
| 2026-12-01 | Phase 0 builds the UI against mock data first (no Azure calls)                                                                                                                                                                                                                                                                 | Validate look and feel before investing in features                                                                                |
| 2026-12-01 | Tailwind CSS v4 (CSS-first config, `@tailwindcss/vite`)                                                                                                                                                                                                                                                                        | Current stable; tokens as CSS variables map directly to design.md                                                                  |
| 2026-12-01 | Visual language: liquid glass, `corner-shape: squircle`, Azure portal palette (see design.md)                                                                                                                                                                                                                                  | Product identity chosen by owner                                                                                                   |
| 2026-12-01 | Phase 0 uses small hand-written glass primitives (`renderer/components/ui/glass.tsx`); shadcn/ui is introduced in Phase 1                                                                                                                                                                                                      | Look-and-feel spike first; shadcn components will be restyled with the same glass/squircle tokens                                  |
| 2026-12-01 | TanStack Table pinned to v8 (`^8`); bun `trustedDependencies` includes `electron` and `esbuild`                                                                                                                                                                                                                                | v9 is current on npm but the stack targets v8; bun skips postinstall scripts unless trusted (Electron needs its binary download)   |
| 2026-12-01 | `window.api` surface starts minimal (`platform`, `setTheme`); IPC inputs validated with zod in main                                                                                                                                                                                                                            | Matches typed-IPC rule; mock data lives in renderer only until Phase 1                                                             |
| 2026-12-01 | Solid Azure portal backgrounds (no gradient); liquid glass only on controls and floating layers                                                                                                                                                                                                                                | Owner feedback after first look-and-feel review                                                                                    |
| 2026-12-01 | UI follows the Azure portal Service Bus Explorer blade (dark top bar, command bar, pivots, flat grid); no yellow; small radii                                                                                                                                                                                                  | Owner feedback: must feel portal-native, not generic                                                                               |
| 2026-12-01 | Rounder squircle radii (controls 10px, dialogs 24px)                                                                                                                                                                                                                                                                           | Owner found the 4-6px radii too boxy                                                                                               |
| 2026-12-01 | Modals use solid surface color; 4px backdrop blur behind open dialogs                                                                                                                                                                                                                                                          | Owner preference                                                                                                                   |
| 2026-12-01 | UI SDK (ui-sdk.dev) not adopted for now                                                                                                                                                                                                                                                                                        | Beta, agent-composition focused, overlaps shadcn/Radix/cmdk; Tailwind v4 and Electron support unverified; revisit after Phase 1    |
| 2026-12-01 | Packaging with electron-builder (`bun run package`: unpacked dir + NSIS installer into `release/`); renderer deps in devDependencies since Vite bundles them, only `zod` is a runtime dependency                                                                                                                               | Smaller installer; unsigned for now (`signAndEditExecutable: false`)                                                               |
| 2026-12-01 | Local Service Bus emulator via docker-compose (AMQP host port 5673, mgmt 5300), config in emulator/Config.json                                                                                                                                                                                                                 | Develop and test without a cloud namespace; 5672 clashes with RabbitMQ                                                             |
| 2026-12-01 | Preload is built as CommonJS (`index.cjs`)                                                                                                                                                                                                                                                                                     | Sandboxed preload scripts cannot be ES modules; ESM left `window.api` undefined                                                    |
| 2026-12-01 | IPC: one typed channel table in `shared/ipc.ts` with zod schemas, uniform `Result<T>` responses, `AppError` mapping in main                                                                                                                                                                                                    | Matches typed-IPC rule; renderer never sees SDK objects or secrets                                                                 |
| 2026-12-01 | Connection strings stored in userData `connections.json`, encrypted with `safeStorage`; decrypted only in main                                                                                                                                                                                                                 | Never persist secrets in plain text                                                                                                |
| 2026-12-01 | Every peek passes an explicit `fromSequenceNumber` and pages advance only past returned messages                                                                                                                                                                                                                               | Emulator peek cursor is shared server-side; prevents skipped messages                                                              |
| 2026-12-01 | Resubmit/delete/purge hold non-targeted locks and abandon them at the end; complete only after the clone was sent                                                                                                                                                                                                              | Failures never lose messages; no abandon/re-receive loops                                                                          |
| 2026-12-01 | Receive-mode UI removed until F6 is implemented                                                                                                                                                                                                                                                                                | A mode toggle with no behavior was misleading                                                                                      |
| 2026-12-02 | Adopted shadcn/ui (config in components.json, aliases `@renderer/*`); `glass.tsx` and `modal.tsx` are thin adapters over shadcn Button/Badge/Dialog/AlertDialog; `[class*="rounded"]` gets `corner-shape: squircle` globally                                                                                                   | Resolves the Phase 0 deviation; Radix focus/aria behaviour with the Azure look                                                     |
| 2026-12-02 | Message viewer is CodeMirror 6, not Monaco                                                                                                                                                                                                                                                                                     | Much smaller bundle, no workers, works under the strict CSP                                                                        |
| 2026-12-02 | Entra auth uses `@azure/msal-node` with a `safeStorage`-encrypted cache instead of `@azure/identity` + `identity-cache-persistence`                                                                                                                                                                                            | The persistence plugin needs the native `keytar` module, which breaks in Electron without a rebuild; MSAL + safeStorage is pure JS |
| 2026-12-02 | Subscription listing uses `@azure/arm-resources-subscriptions`                                                                                                                                                                                                                                                                 | `@azure/arm-subscriptions` v6 has no subscription list operation                                                                   |
| 2026-12-02 | Peek-lock receive sessions live in main; renderer settles by sequence number; unsettled locks are released on exit                                                                                                                                                                                                             | Explicit, safe receive mode without leaking SDK objects over IPC                                                                   |
| 2026-12-02 | Bulk operations carry an operation id for throttled progress events and AbortSignal cancellation                                                                                                                                                                                                                               | Progress and cancel required by the Service Bus guidelines                                                                         |
| 2026-12-02 | Activity console fed by a main-process bus; entries never contain bodies or secrets                                                                                                                                                                                                                                            | Operational visibility without breaking the no-secrets rule                                                                        |
| 2026-12-02 | TypeScript pinned to ~5.9                                                                                                                                                                                                                                                                                                      | typescript-eslint does not support TypeScript 7 yet                                                                                |
| 2026-12-02 | Tests: Vitest (happy-dom; jsdom needs a newer Node) and Playwright Electron e2e; Husky pre-commit runs lint-staged                                                                                                                                                                                                             | Matches the planned tooling                                                                                                        |
| 2026-12-02 | Resizable panes use react-resizable-panels (via shadcn `resizable`) with layout persisted in localStorage                                                                                                                                                                                                                      | F8.1                                                                                                                               |
| 2026-12-02 | Product name is **HyperBus Explorer** (window title, installer, exe, docs); npm package name stays `bus-explorer` so existing saved connections keep their profile folder                                                                                                                                                      | Owner choice; avoids orphaning local data                                                                                          |
| 2026-12-02 | Theme is light/dark only; global border-color reset to `--border` (Tailwind v4 currentColor default); entity tabs are underline-style; tree split into Queues/Topics; skeletons for loads and spinners for pending actions are mandatory UI conventions                                                                        | Owner feedback on visual polish                                                                                                    |
| 2026-12-02 | Detail pane defaults to closed and opens when a message row is clicked; no auto-selection of the first message                                                                                                                                                                                                                 | Owner decision: an open pane with nothing selected has no purpose                                                                  |
| 2026-12-02 | Motion is limited to transform/opacity at 100-200ms, never on virtualized rows, and is switchable (Settings → Animations, OS reduced-motion); the resizable group no longer remounts when the detail pane toggles                                                                                                              | Smooth feel without hurting performance; removes a scroll/selection reset                                                          |
| 2026-12-02 | Peek receivers are cached per entity/sub-queue for 30s idle (`azure/receiver-cache.ts`), results no longer wait for a link detach, failed peeks retry once on a fresh receiver; pages are prefetched (tree hover, Dead-letter pivot hover, dead-letter page after the active page loads); emulator count peeks run in parallel | Dead-letter loading was dominated by link attach/detach round trips                                                                |
| 2026-12-02 | Distribution: tag `vX.Y.Z` triggers `.github/workflows/release.yml` (Windows runner, NSIS installer, draft GitHub Release); `ci.yml` runs typecheck, lint and unit tests on PRs; installer name has no spaces (`HyperBus-Explorer-Setup-<version>.exe`); MIT license                                                           | Owner wants users to download the exe from GitHub                                                                                  |
| 2026-12-11 | Topology view uses React Flow, lazy loaded; `entities:topology` returns links and filters only (counts come from the entity list). Layout is our own layered pass                                                                                                                                                              | Show how entities are wired. Service Bus does not track publishers or consumers, so none are drawn                                 |
| 2026-12-16 | Topology Designer is a top-level view with its own JSON model (positions stored apart), autosaved in localStorage; files are read and written only through native dialogs in main (`file:save`, `design:open`)                                                                                                                 | Design-time tool that works without a connection; renderer never picks paths                                                       |
| 2026-12-16 | A message's name is its subject. The send pane takes templates and schemas from the designed topology                                                                                                                                                                                                                          | Keeps the model as specified and gives payload intellisense                                                                        |
| 2026-12-16 | Bicep export asks for the Bicep CLI to be installed (`tools:bicep`); the first rule of a subscription deploys as `$Default`                                                                                                                                                                                                    | Owner choice; replaces Azure's match-everything default rule                                                                       |
| 2026-12-16 | Designer uses pub/sub words: Publisher = topic, Subscriber = subscription, rules = "Events (Rules)". The separate publisher app and consumer field are gone                                                                                                                                                                    | Owner choice                                                                                                                       |
| 2026-12-16 | C# export uses AsyncAPI Modelina in the main process: plain classes with `JsonPropertyName`, staged in a temp folder, overwrite confirmed                                                                                                                                                                                      | Owner chose Modelina as AsyncAPI's official generator                                                                              |
