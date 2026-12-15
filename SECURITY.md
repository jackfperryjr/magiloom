# Security policy

## Reporting a vulnerability

Please report security problems privately, not in a public issue:

**[Report a vulnerability](https://github.com/jackfperryjr/magiloom/security/advisories/new)**. This uses GitHub's private reporting, so only the maintainer sees it.

Include what you found, how to reproduce it, and what an attacker could do with it. You'll get an acknowledgement within a few days. A fix ships as a normal release, and the advisory is published once users have it. Reporters are credited in the advisory unless they'd rather not be.

## Supported versions

Only the latest release gets fixes. The desktop app updates itself, and the web app (magiloom.com/app) always serves the current build.

## Scope

In scope:

- **Lantern desktop app:** Windows, macOS, Linux.
- **Lantern web app:** magiloom.com/app.
- **magiloom.com:** the site and its tools.
- **The Lantern server**, which has its own repository, [magiserver](https://github.com/jackfperryjr/magiserver). Report server issues there or here.

Out of scope:

- **DragonRealms and other Simutronics services.** Report those to Simutronics.
- **Lich and its scripts.** Report those to the Lich project.
- **Findings that need a compromised machine or a malicious local user**, beyond what Electron's own security model is meant to prevent.
- **Social engineering and denial-of-service testing** against the live server.

Please don't access other players' accounts or data while testing. A proof of concept against your own account is enough.

## What's in place

- **Dependency updates:**
  - Dependabot opens a pull request for every security advisory as soon as it's published, plus weekly version updates.
  - CI blocks a merge when a shipped dependency has a high or critical advisory.
- **Code and secret scanning:**
  - CodeQL scans the code on every pull request and weekly.
  - GitHub secret scanning, with push protection, keeps credentials out of the repository.
- **Desktop app hardening:**
  - Context isolation is on, Node integration is off in the page, and there's a narrow preload API.
  - Links found in game text open in the browser only for http(s) and mailto.
  - Electron fuses are flipped: no run-as-Node, no `--inspect`, and the app archive is integrity-checked on Windows and macOS.
