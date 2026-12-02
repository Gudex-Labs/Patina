# Patina 0.1.0 — Windows x64 release candidate

The build uses the exact Electron distribution installed by the existing lockfile. No new npm dependencies. It assembles an uncompressed application directory, not an installer or ASAR. `dist/win-unpacked/Patina.exe` is the entry point; the app directory contains only runtime code, image decoders, approved legal terms, Patina LICENSE, NOTICE and ASSET-LICENSE.txt, third-party notices and required assets (including the local ambientCG pack). The app package name remains `gudex-patina` to preserve its user-data directory. The exe's icon and version metadata are updated using the local Windows resource API. This changes the binary and does not provide Authenticode.

Follow `docs/STAGE18-COMPILER-PUBLISH.md`. Do not distribute the synthetic test fixture, publish a draft legal document, include signing keys, or sign before checking the exact Compiler output. The actual Compiler CLI is in the Gudex Labs checkout; it is not in the provided SDK snapshot. No production configuration or keys are modified.

For the final readiness checklist, see `docs/STAGE18-FINAL-BUILD.md`. Run `npm run release:preflight` for a read-only local report before invoking Compiler. Owner approvals and a current release key are still required.
