# design.md — HyperBus Explorer frontend design

Visual and UX design for the renderer. Architecture decisions (process model, IPC, stack) live in [CLAUDE.md](CLAUDE.md); anything here that implies an architecture change must be recorded there too.

Status: **draft v0** — starting point, to be refined as screens are built.

## 1. Design principles

1. **Dense, calm, keyboard-first.** This is a power tool for people triaging queues. Favor information density over whitespace; every action reachable from the keyboard and the command palette.
2. **Destructive actions are never ambiguous.** Receive mode, purge and resubmit always state what they will do and to how many messages, and require confirmation.
3. **Never render more than is visible.** All lists virtualized; peeks paged.
4. **Honest about limits.** Client-side filtering applies to the loaded page only, and the UI says so.
5. **Native-feeling.** Respects system theme, window controls and font; no marketing-style chrome.

## 2. Layout

Three-pane desktop shell, resizable and collapsible:

```
┌──────────────────────────────────────────────────────────────────┐
│ Title bar: namespace switcher · account · command palette (Ctrl+K)│
├────────────┬─────────────────────────────────────┬───────────────┤
│ Entity tree│ Tab strip (one tab per open entity) │ Message detail│
│            ├─────────────────────────────────────┤  (collapsible)│
│ Namespace  │ Toolbar: mode · filter · refresh ·  │  Properties   │
│  Queues    │          Send · Resubmit · Purge    │  Headers      │
│  Topics    ├─────────────────────────────────────┤  Body viewer  │
│   Subs     │ Virtualized message table           │               │
│  DLQ badges│ (load more at bottom)               │               │
├────────────┴─────────────────────────────────────┴───────────────┤
│ Status bar: connection · auth · loaded N · last refreshed         │
└──────────────────────────────────────────────────────────────────┘
```

- **Entity tree (left, ~260px):** namespaces → queues / topics → subscriptions. Each entity row shows active and dead-letter counts as small badges (DLQ badge in warning color when > 0). Lazy-loaded children; type-to-filter at top.
- **Main (center):** tabbed. Each tab is an entity + sub-queue (Active / Dead-letter / Deferred / Scheduled) shown as a segmented control in the toolbar.
- **Detail (right, ~380px):** selected message. Resizable, collapsible with `Ctrl+\`. May dock to bottom for wide bodies.

## 3. Design tokens

Implemented as CSS variables so dark/light/system theming is a `dark` class toggle on `<html>`.

### 3.1 Azure portal palette

Taken from the Azure portal / Fluent neutral ramp.

| Token                    | Light                            | Dark      | Use                               |
| ------------------------ | -------------------------------- | --------- | --------------------------------- |
| `--azure-blue` (primary) | `#0078D4`                        | `#2899F5` | Primary actions, selection, focus |
| `--azure-blue-hover`     | `#106EBE`                        | `#479EF5` | Hover                             |
| `--azure-navy`           | `#002050`                        | `#002050` | Deep accents, wallpaper gradient  |
| `--bg`                   | `#FAF9F8`                        | `#1B1A19` | Window background (solid)         |
| `--surface`              | `#FFFFFF`                        | `#252423` | Pane surfaces (solid)             |
| `--text`                 | `#323130`                        | `#F3F2F1` | Primary text                      |
| `--text-muted`           | `#605E5C`                        | `#A19F9D` | Secondary text                    |
| `--success`              | `#107C10`                        | `#6BB700` | Connected, completed              |
| `--warning`              | `#C19C00` (badge fill `#FFB900`) | `#FFB900` | DLQ badges, receive-mode banner   |
| `--danger`               | `#D13438`                        | `#F1707B` | Purge, delete, errors             |

### 3.2 Liquid glass

**The background is a solid Azure portal color, no gradient** (light `#FAF9F8`, dark `#1B1A19`). Panes are flat solid surfaces (light `#FFFFFF`, dark `#252423`) with a 1px hairline. Liquid glass is reserved for interactive controls (buttons, tabs, segmented controls, chips, search) and floating layers (dialogs, command palette).

- **Material:** `background: rgb(--glass-tint / 55–70%)`, `backdrop-filter: blur(24px) saturate(180%)`.
- **Edge light:** 1px inner highlight (`inset 0 1px 0 rgb(255 255 255 / 0.5)` light, `/ 0.12` dark) plus a 1px hairline border at ~35% white/black.
- **Depth:** soft layered shadow (`0 8px 32px rgb(0 32 80 / 0.12)`); elevated surfaces (menus, dialogs, palette) get stronger blur and shadow.
- **Specular sheen:** a faint diagonal gradient overlay on panes and buttons.
- **Hierarchy:** window chrome and sidebar = thin glass; content table = more opaque for legibility (data density wins over effect); dialogs = thick glass.
- **Fallback:** if `backdrop-filter` is unsupported or the user enables "Reduce transparency" (setting + `prefers-reduced-transparency`), surfaces become solid `--bg-base` tints.
- **Performance:** never put `backdrop-filter` on table rows or per-row elements; only on a handful of large panes.

### 3.3 Squircle corners

All rounded surfaces use Apple-style continuous corners:

```css
.squircle {
  border-radius: var(--r);
  corner-shape: squircle;
}
```

- `corner-shape: squircle` needs Chromium 139+ (current Electron ships it). Plain `border-radius` is the graceful fallback, so no JS is needed.
- Squircle radii read smaller than circular ones, so use slightly larger values: **controls 10px, inputs/badges 8px, cards/panes 20px, dialogs 28px, window-level panes 24px**. Pills use `9999px`.
- Applied via a Tailwind utility (`squircle`) and baked into the shadcn components' radius tokens; never mix circular and squircle corners on the same screen.

### 3.4 Type, spacing, icons, motion

- **Type:** `Segoe UI Variable` (Azure portal's Segoe UI family) with system fallback, 13px base, 12px table cells. Monospace (`Cascadia Code`) for IDs, sequence numbers, bodies.
- **Spacing:** 4px grid. Table row height 28px (compact) / 36px (comfortable).
- **Icons:** lucide-react, 16px, 1.75 stroke.
- **Motion:** 150–200ms ease-out; panels and dialogs fade+scale from 0.98; respect `prefers-reduced-motion`.

## 4. Components (shadcn/ui first)

Add via `bunx --bun shadcn@latest add <component>`; do not hand-roll equivalents.

| Need                    | Component                                                                      |
| ----------------------- | ------------------------------------------------------------------------------ |
| Entity tree             | `collapsible` + custom virtualized tree rows                                   |
| Message table           | TanStack Table + TanStack Virtual, shadcn `table` styling                      |
| Tabs                    | `tabs` (closable variant)                                                      |
| Panes                   | `resizable`                                                                    |
| Dialogs / confirmations | `dialog`, `alert-dialog`                                                       |
| Command palette         | `command` (cmdk)                                                               |
| Forms (send message)    | `form`, `input`, `select`, `textarea`, `calendar`/`popover` for scheduled time |
| Feedback                | `sonner` toasts, `progress`, `skeleton`, `badge`                               |
| Menus                   | `context-menu`, `dropdown-menu`                                                |
| Tooltips                | `tooltip` (with shortcut hints)                                                |

## 5. Key screens and flows

### 5.1 Sign-in and namespace discovery

- First run: centered card, **Sign in with Microsoft** (primary) and **Use connection string** (secondary link).
- After sign-in: subscription → namespace picker with search; multi-account/tenant switcher in title bar.
- Missing-RBAC errors show an inline banner naming the required role (`Azure Service Bus Data Receiver` etc.), not a generic failure.

### 5.2 Message table

- Columns (default): sequence number, message ID, subject/label, enqueued time, delivery count, size, state. Column visibility and order persisted.
- Stable row key = `sequenceNumber`. Multi-select with checkboxes, Shift/Ctrl-click, `Ctrl+A` (loaded rows only).
- Toolbar: **Peek** (default, non-destructive) vs **Receive** mode toggle. Receive mode switches the toolbar to a warning tint with a persistent banner: "Receive (peek-lock) — messages are locked until completed or abandoned."
- Page size selector (default 100); infinite scroll with explicit "Load more" fallback and a count: "Showing 300 loaded · filter applies to loaded messages only".
- Filter box searches the loaded page only and is labeled as such.

### 5.3 Message detail

- Tabs: **Body**, **Properties** (system), **Application properties**, **Raw**.
- Body viewer: lazy-loaded Monaco (read-only); auto-detect JSON/XML/text; binary falls back to hex/base64 toggle. Large bodies truncated with "Show full body" action.
- Copy buttons for message ID, correlation ID, body.

### 5.4 Send message

- Dialog (or tab) with: body editor + content-type, system properties (message ID, subject, correlation ID, session ID, TTL), custom properties key/value grid, **scheduled enqueue time**, and "send N copies". Validation via react-hook-form + zod.
- Can be prefilled from a selected message ("Clone to send").

### 5.5 Dead-letter handling

- Dead-letter shown as a sub-queue of the entity with dead-letter reason and description as default extra columns.
- **Resubmit** (multi-select): confirmation dialog states target entity and count; runs per message with a progress dialog (success / failed counts, cancellable via AbortSignal); failures listed and retryable. Failed messages are never lost.
- **Purge:** destructive `alert-dialog`; user must type the entity name to confirm when purging all.

## 6. Keyboard shortcuts (initial)

| Shortcut            | Action                           |
| ------------------- | -------------------------------- |
| `Ctrl+K`            | Command palette                  |
| `Ctrl+P`            | Go to entity (fuzzy)             |
| `Ctrl+T` / `Ctrl+W` | New / close tab                  |
| `F5` / `Ctrl+R`     | Refresh current view             |
| `Ctrl+N`            | Send message to current entity   |
| `Ctrl+\`            | Toggle detail pane               |
| `J` / `K` or arrows | Move row selection               |
| `Enter`             | Open selected message in detail  |
| `Ctrl+Shift+R`      | Resubmit selected (DLQ)          |
| `Delete`            | Delete/purge selected (confirms) |

## 7. States and feedback

- **Empty:** entity with no messages shows a neutral illustration-free empty state with a Send action.
- **Loading:** skeleton rows for first load; subtle top progress bar for refresh; never a full-screen spinner once data is shown.
- **Errors:** typed `AppError` rendered as inline banner with message and a Retry button when `retryable`; toasts only for transient confirmations.
- **Long operations:** progress dialog with cancel; status bar shows background activity.

## 8. Accessibility

- Radix primitives provide focus management; keep visible focus rings (2px `--primary`).
- Color is never the only signal (icons/text accompany DLQ and warning states). Target WCAG AA contrast in both themes.
- Table is a proper `grid` with `aria-rowcount` and roving tabindex despite virtualization.

## 9. Open questions

- Docked vs. floating message detail default on narrow windows.
- Whether the entity tree should also support a flat "favorites" section.
- Session-enabled entities: how to surface session list and per-session peeks.
- Monaco vs. CodeMirror 6 final choice (bundle size check required; record in CLAUDE.md when decided).

## 10. Portal-native direction (revision 2)

Feedback: no yellows, and the app must feel like a section of the Azure portal (Service Bus Explorer blade), not a generic AI-styled app.

- **Layout:** dark global top bar (portal-style, dark in both themes) with search; left entity pane; blade content with entity tabs, breadcrumb, icon + title "name | Service Bus Explorer", a flat command bar (Send messages, Peek from start, Receive messages, Resubmit, Delete, Refresh), underline pivots (Active messages / Dead-letter / Deferred / Scheduled), a plain data grid and a details blade on the right. Panes are edge-to-edge with hairline dividers, no floating cards.
- **No yellow anywhere.** Dead-letter counts and errors use the portal red; info states (receive mode) use the Fluent info bar (light blue).
- **Restraint:** small squircle radii (4-6px controls, 14px dialogs), sentence-case labels (no uppercase tracking), no sheen overlays or heavy shadows. Liquid glass stays on controls (command bar active state, buttons) and floating layers only.
- **Radii (revision 3, rounder):** controls 10px, tree rows 10px, badges/kbd 8px, message bars and inputs 10px, dialogs and palette 24px, all squircle. Tabs and tree selection are inset with rounded ends.
- **Modals (revision 4):** dialogs and the command palette use the same solid surface as panes (no gradient, no glass); when open, the page behind gets a 4px backdrop blur with a 30% black scrim.

## 11. Console, receive mode, settings (revision 5)

- **Activity console:** docked panel at the bottom, toggled with Ctrl+` or the status-bar "Activity" button. Monospace lines: time, level (info/success/warning/error), category, message, duration. Level filters, Clear, drag handle to resize (96–560px), auto-scroll while at the bottom. Never shows message bodies or secrets.
- **Receive mode:** the "Receive messages" dialog makes the mode explicit: Peek-lock (default, recommended) or Receive-and-delete (destructive, requires typing the entity name). During a peek-lock session the command bar switches to Complete / Abandon / Defer / Dead-letter / Renew locks / Release and exit, with an info bar showing a live lock countdown. Receive-and-delete shows a red bar stating the messages were removed.
- **Progress:** destructive bulk actions show a progress bar with processed/failed counts and a "Cancel operation" button inside the confirmation dialog.
- **Panes:** the entity tree, main area and detail pane are resizable (drag the divider); sizes persist. The detail pane renders bodies with a lazy CodeMirror viewer (line numbers, folding), hex/base64 for binary, copy buttons and Clone to send.
- **Settings (Ctrl+,):** theme, table density, page size, reduce transparency, console. The table has a Columns menu.
- **Toasts** are sonner toasts at the bottom right.

## 12. Polish pass (revision 6)

- **Theme:** exactly two values, light and dark (no system). The first launch starts from the OS preference, after that it is the user's explicit choice.
- **Borders:** every border uses the theme border color (`--border`); Tailwind v4 defaults to currentColor, which showed white/black rings on modals.
- **Entity tabs:** flat text tabs with a 2px azure underline on the active one, no boxed button.
- **Tree:** separate collapsible **Queues** and **Topics** sections with counts.
- **Loading vs pending:** every load shows skeletons (tree, messages, header, properties, discovery, viewer, palette, first paint); every pending action shows a spinner (buttons via a `loading` prop, command-bar icons spin while they run).
- **Reduce transparency:** removes all glass: controls become flat solid chips with a hairline, the dialog backdrop loses its blur.
- **Detail pane:** closed by default (nothing is selected yet, so there is nothing to show). Clicking a message row selects it and opens the pane; it can be closed again with Ctrl+\ or the header button.

## 13. Motion (revision 7)

Principles: animate only `transform` and `opacity` (compositor-only), 100-200ms, never on virtualized rows, never on layout properties. All motion is disabled by the OS reduced-motion setting or by **Settings → Animations** (adds a `no-motion` class to `<html>`).

- **Detail pane:** fades and slides in from the right when it opens.
- **Entity switch:** the content cross-fades (150ms); the detail panel content fades when the selected message changes.
- **Underlines:** the active tab and pivot underline grows from the left; the selected tree row's accent bar grows vertically.
- **Tree sections** fade and slide down slightly when expanded.
- **Activity console** slides up; message bars slide down; dialogs, menus and toasts use their shadcn/Radix enter animations.
- **Buttons** scale to 97% while pressed; command-bar buttons transition color and transform only.
- Toggling the detail pane no longer remounts the message table (one resizable group with conditional panels), so scroll position, filter and selection survive.

## 14. Perceived speed (revision 8)

Message pages are prefetched so tabs open from cache: hovering a queue/subscription in the tree warms its active page, hovering a pivot warms that sub-queue, and a loaded active page quietly loads the dead-letter page when dead letters exist. Cached pages show instantly and refresh in the background (15s freshness), so skeletons appear only on a true first load.

## Topology view

Opened from "Topology graph" above the entity tree. Left-to-right layers, entity cards with counts, danger border when there are dead letters. Solid grey: topic to subscription. Dashed blue: forwarding. Dashed red: dead-letter forwarding. Clicking a queue or subscription opens it. A selector narrows to one queue or topic and what it connects to.

Live arrivals: while the graph is open, counts are polled every 3s. Entities whose counts rose get a blue tint, a pulsing ring and "+N new" for 5s (subscription edges thicken too). Back (mouse button or Alt+Left) returns to the graph from any entity view. Subscriptions are indented 28px in the tree.

Send pane: "Send message" in the graph header (or Ctrl+N) opens a right-hand pane with a queue/topic picker and the same form as the send dialog. It stays open after sending, and the graph refits when its width changes.

## Topology Designer

- Header switch: Explorer | Designer.
- Title, then the same flat command bar as the message view (New, Load, Save, Undo, Redo, Auto-layout, Validate, Export), over three columns: palette (Add: Publisher, Subscriber, Message; then the message list), canvas, properties (320px).
- Nodes match the topology graph cards; red border for errors, info icon for warnings. Connection dots are visible because nodes can be wired here.
- Every drag has an alternative: palette items are buttons, connections have drop-downs in properties, arrow keys move a selected node, Del / Ctrl+Z / Ctrl+Y / Ctrl+S.
- Export previews are read-only code with Copy and Download.

## Signal orb

- An 18px purple `SignalOrb` (React Bits, WebGL) sits inside the Designer tab. Decorative; it uses the `thinking` state so the movement is visible, and freezes when Settings → Animations is off or the OS asks for reduced motion.
- Designer colour code (icon / 10% background): Publisher `Send` blue-500, Subscriber `Inbox` emerald-500, messages `Mail` amber-400. Nodes carry the tint over an opaque card; the canvas uses the subtle `--bg`. This is the one exception to the no-yellow rule, by owner choice.
- Placeholders (`{uuid}`, `{string}`, `{int}`, `{number}`, `{boolean}`, `{date}`, `{datetime}`, `{email}`, `{null}`) may be written in example payloads and send bodies, with completion. They type the generated schema and become real values when sent.
- Date and time are picked with `DateTimePicker` (shadcn Calendar in a popover, 24-hour shadcn selects); never the native `datetime-local` control.
- The accent colour is the Designer's purple (#744BB8 light, #AA8BD8 dark); the CSS variable is still called `--azure`. Publisher blue, subscriber teal and message amber stay as data colours in the Designer.
- Boolean options are `Switch`es, not checkboxes (the grid's row selection keeps checkboxes). Choosing among messages uses `ToggleGroup`. Durations are picked with segmented fields (`DurationField`) and stored as ISO 8601.
- A message names the payload field that carries its session ID; it is required when a subscriber that receives it requires sessions (new subscribers do by default).
