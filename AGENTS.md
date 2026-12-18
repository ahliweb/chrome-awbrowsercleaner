# AGENTS.md — AW Browser Cleaner

Instructions for AI coding agents working in this repository. Humans: see [CONTRIBUTING.md](CONTRIBUTING.md); the rules are the same.

## What this is

A Chrome MV3 extension that deletes site data for **exact origins** (`scheme://host:port`). Because it deletes data, a mistake can log people out of everything. Correctness and scope come before features.

## Principles

1. Every deletion targets an explicit list of exact origins. Never global, never wildcard, never "everything except".
2. Only `cleanup-core.js` (`executePlan` after the Scope Guard `validatePlan`) may call `chrome.browsingData.*` or `chrome.cookies.remove`. ESLint enforces it.
3. Exact Cookie Mode is the default. Domain-wide cookies need a red confirmation and never run from shortcuts, the context menu or Test Mode.
4. Everything is local. No network calls, no analytics, no remote code.
5. Cookie values and storage contents are never read into the UI, reports, history, logs or messages.
6. Least privilege. No permanent host access.

## Module map

| File | Role |
| --- | --- |
| `origin-utils.js` | `normalizeTarget`, `validateOrigin` (pure) |
| `cleanup-core.js` | `DATA_TYPES`, `createPlan`, `validatePlan` (Scope Guard), `confirmationLevel`, `describePlan`, `executePlan` (single gate) |
| `cookie-engine.js` | Exact Cookie Mode classification and redaction (pure) |
| `presets.js` | Built-in and custom presets, import/export (pure) |
| `report.js` | Snapshot diff, evidence report, file names, history entry, `assertNoSensitiveValues` (pure) |
| `page-probes.js` | Self-contained functions for `chrome.scripting.executeScript` (no closures, no imports) |
| `settings.js` | `chrome.storage` adapter, all keys prefixed `aw.` |
| `chrome-helpers.js` | Tab and cookie-store helpers shared by popup and worker |
| `background.js` | Service worker: shortcuts, context menu, badge, Test Mode (`onMessageExternal`) |
| `popup.html/js`, `popup-result.js`, `popup-unsupported.js` | Popup screens; stable DOM hooks in `docs/architecture.md` |
| `options.html/js/css` | Options page: presets, per-origin permissions, Test Mode, history, shortcuts |
| `i18n.js`, `_locales/{en,id}` | Localization; EN and ID must stay in parity |
| `scripts/` | Version, permission, package, validate and Web Store tools |
| `tests/unit`, `tests/e2e`, `tests/automation` | Bun tests; E2E and automation need `AW_CHROME_PATH` |
| `docs/` | Architecture, permission matrix, threat model, data dictionary, QA playbook, automation |

## Commands to run before committing

```bash
bun install
bun run lint
bun run check:version
bun run check:permissions
bun run test:unit
```

Also run `AW_CHROME_PATH=/path/to/chromium bun run test:e2e` when you touch cleanup, cookies, the worker, the manifest or `docs/automation.md` snippets, and `bun run build:package && bun run validate:package` when you add or rename a runtime file. Do not skip failing tests; fix the cause.

## Files that must stay in sync

| When you change | Also update |
| --- | --- |
| `manifest.json` permissions, optional hosts or `externally_connectable` | `docs/PERMISSION_MATRIX.md` (marked table), `PRIVACY.md`, public policy, Store listing; run `check:permissions` |
| Version | `manifest.json`, `package.json`, `VERSION`, `CHANGELOG.md`; run `check:version` |
| A runtime file added or renamed | `scripts/package-files.js` |
| A user-visible string | `_locales/en/messages.json` **and** `_locales/id/messages.json` (same keys, same placeholders) |
| A storage key, plan, report, preset or Test Mode shape | `docs/data-dictionary.md`, and `PRIVACY.md` for stored data |
| A data type | `DATA_TYPES`, both locales, `page-probes.js`, `report.js`, popup checkbox, E2E seed and `readState`, `docs/architecture.md`, `docs/automation.md` mapping |
| Popup DOM ids or screens | `docs/architecture.md` ("Popup DOM contract"), `docs/qa-playbook.md` and `docs/qa-playbook.id.md`, E2E tests |
| A snippet in `docs/automation.md` | The marked block in `tests/automation/cdp-example.test.js` (unit test compares them) |
| Security-relevant behavior | `docs/threat-model.md`, `SECURITY.md` |

## Never do

- Do not use `innerHTML`, `outerHTML` or `insertAdjacentHTML`. Use `createElement` and `textContent`.
- Do not add an install-time permission that shows a warning, `host_permissions`, `<all_urls>`, `tabs` or `downloads`. Per-origin access stays optional and requested from a user click.
- Do not add `excludeOrigins`, a wildcard origin, an empty origin list, or any property whose name contains `exclude`.
- Do not call `chrome.browsingData` or `chrome.cookies.remove` outside `cleanup-core.js`, and do not turn off the ESLint rule elsewhere.
- Do not put cookie values, storage contents, full URLs or page paths into output, storage, logs, test fixtures or error messages. Origins only.
- Do not add a data type that cannot be limited to an origin (history, downloads, passwords, form data).
- Do not add network requests, analytics, CDN assets or remotely hosted code.
- Do not let a shortcut, context menu or Test Mode run a `danger` plan (domain-wide or shared cookies).
- Do not read the Test Mode target from the message payload; it is `sender.origin` only.
- Do not claim in docs a capability the code does not have; read the code first.
- Do not change release workflows, SHA-pinned actions or the protected environment without a maintainer asking for it. Pin new actions to a full commit SHA.

## Style

- ES modules, 4-space indentation, single quotes, JSDoc on exported functions, English identifiers and comments.
- Commit messages: Conventional Commits with issue numbers, for example `feat(#35, #39): ...`. See [CONTRIBUTING.md](CONTRIBUTING.md).
- Markdown: ATX headings with blank lines around them, lists surrounded by blank lines, tables with `| --- |` separators, URLs in `<angle brackets>` or links.

## Bahasa Kode (Inggris AS)

> Standar lintas-portofolio internal pemilik (DL-165, EKS-27; penegakan DL-185).

- **EKS-27 Bahasa kode Inggris AS (DL-165).** Kode, skrip, komentar, dan teks lain di dalam kode (identifier, log, pesan galat teknis, keluaran CLI, nama uji, nama job CI) yang baru ditulis atau diubah WAJIB berbahasa Inggris ejaan Amerika Serikat, **walaupun perintah memakai bahasa lain**. Cakupannya mencakup juga nama berkas dan skrip, subperintah dan flag CLI, nama variabel lingkungan dan berkas state, serta kata kerja protokol; meniru gaya skrip lama berbahasa Indonesia bukan pengecualian. Agent menjawab dan melapor dalam bahasa prompt pengguna. Teks pengguna akhir produk mengikuti i18n produk, dan dokumen di luar kode, pesan commit, PR, serta issue tidak diatur butir ini. Identifier lama TIDAK BOLEH diganti nama di PR yang tujuannya lain, dan kontrak publik (skema basis data, API, event, variabel lingkungan, flag CLI) hanya diganti lewat migrasi kompatibel dan ADR/DL repo ini. Bila repo ini punya aturan bahasa kode lokal yang bertentangan, agent berhenti dan melapor.
