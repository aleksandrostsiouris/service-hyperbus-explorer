<img src="build/icon.svg" alt="" width="96" />

# HyperBus Explorer

A modern, open-source desktop app for browsing and managing **Azure Service Bus**: queues, topics, subscriptions and their dead-letter queues. Built with Electron, React and TypeScript, styled after the Azure portal.

## Features

- Sign in with **Microsoft Entra ID** (no stored keys) or use a connection string (stored encrypted with your OS keychain)
- Browse namespaces, queues, topics and subscriptions with live message counts
- **Peek** active, dead-letter, deferred and scheduled messages with paging, filtering and sorting (virtualized, so thousands of rows stay smooth)
- Message viewer for JSON, XML, text and binary (hex/base64), with copy and _Clone to send_
- **Send** messages, with custom properties, copies and scheduled enqueue time
- **Receive** with an explicit mode: peek-lock (complete, abandon, defer, dead-letter, renew) or receive-and-delete (typed confirmation)
- **Dead-letter management**: resubmit, delete and purge with progress and cancel; a message is only removed after its copy was sent
- Activity console that logs every Service Bus operation (never message bodies or secrets)
- Dark and light themes, command palette (`Ctrl+K`), resizable panes, keyboard shortcuts

## Download

Get the latest Windows installer from the [Releases](../../releases) page and run it.

> The installer is not code-signed yet, so Windows SmartScreen may show "Windows protected your PC". Choose **More info → Run anyway**.

## Required Azure permissions

| To do this                      | You need                                              |
| ------------------------------- | ----------------------------------------------------- |
| List namespaces and entities    | `Reader` (or higher) on the namespace or subscription |
| Peek, receive, resubmit, delete | `Azure Service Bus Data Receiver`                     |
| Send                            | `Azure Service Bus Data Sender`                       |

If you can't list subscriptions, sign in and type the namespace name instead. A connection string with its own rights also works.

## Run from source

Requires [Bun](https://bun.sh) and Node 22+.

```bash
bun install
bun run dev          # Electron with hot reload
bun run build        # production build
bun run package      # Windows installer in ./release
bun run lint
bun run typecheck
bun run test         # unit tests (Vitest)
bun run test:e2e     # Playwright against the built app
```

### Local Service Bus emulator

A `docker-compose.yml` runs the official emulator for development:

```bash
cp .env.example .env     # set ACCEPT_EULA=Y after reading Microsoft's license terms
docker compose up -d
```

In the app, choose **Add connection → Connection string → Use the local emulator**. The emulator listens on port 5673 (AMQP) and 5300 (management). See `CLAUDE.md` for the emulator's quirks.

### Using your own Entra app registration

Sign-in uses the standard Azure developer client ID by default. To use your own, register a **public client** app (platform _Mobile and desktop_, redirect URI `http://localhost`) and start the app with `AZURE_CLIENT_ID` set to its application (client) ID.

## Project docs

- [`CLAUDE.md`](CLAUDE.md): architecture, conventions, feature status and the decision log
- [`design.md`](design.md): visual and interaction design

## Releasing

1. Open **Actions → Release → Run workflow** and choose `patch`, `minor` or `major`.
2. The workflow bumps `version` in `package.json`, runs the checks, builds the installer, pushes the version commit and attaches the installer to a draft GitHub Release.
3. Review the draft and click _Publish_. GitHub creates the `vX.Y.Z` tag at that point.

## License

[MIT](LICENSE)
