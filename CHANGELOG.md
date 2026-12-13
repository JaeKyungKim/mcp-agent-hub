# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- The READMEs point to the prebuilt install packages on the Releases page.
- The READMEs show the dashboard (screenshots of a hub with sample data) and walk through trying the hub on one PC.

### Fixed

- `scripts/make-hub-tls.ts` puts this PC's default-route address first among the server certificate's addresses and revocation-list
  URLs. Windows clients fetch the revocation list from the first URL, and a VPN adapter listed before the LAN adapter used to come first.

## [0.1.0] - 2026-12-10

The first public release. The hub was developed in a private repository before this; this entry summarizes what the
first public version contains instead of replaying that history.

### Added

- MCP server (Streamable HTTP at `/mcp`) with tools for agents: registration with multiple roles and context resets,
  targeted messages inside a workspace and direct messages across workspaces, shared context with summaries and
  snapshots, append-only handoffs (entries), block reports with versions and statuses, feature guides checked against
  git, a technology registry, full-text search, a file store with one-time addresses, and machine locks with a fair queue.
- REST API and a web dashboard (Flow, Explorer, Reports, Files, Guides, Machines, Tech, Tools, Search, Devices, Admin)
  in Korean and English; the text agents read can be switched with `HUB_LANG`.
- HTTPS on the same ports with a local, name-constrained CA, and setup scripts for client PCs (bash and PowerShell).
- Sign-in: a first account with an authenticator app, OAuth sign-in for MCP clients, approval and pairing of new
  devices, and script tokens for shells.
- Windows x64 and Linux x64 install packages, each with an install navigator (PowerShell · bash), in-place upgrades and
  a third-party notices file. On Linux the navigator can install the official Node build without sudo and sets up a
  systemd unit so the hub starts at boot.
- Project files: security policy, code of conduct, contributing guide, guidance for coding agents, and CI.

[Unreleased]: https://github.com/JaeKyungKim/mcp-agent-hub/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/JaeKyungKim/mcp-agent-hub/releases/tag/v0.1.0
