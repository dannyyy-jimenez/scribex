# Security policy

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub:
**[Report a vulnerability](https://github.com/dannyyy-jimenez/scribex/security/advisories/new)**
(Security tab → Report a vulnerability). Do not open a public issue.

Include what you found, how to reproduce it and what an attacker could do with it. You will get an
acknowledgement within 7 days and a fix or a plan within 30 days. Credit is given in the advisory unless
you ask otherwise.

## Scope

- The hosted MCP server and site at `scribex.dev`, including share links (`/d/…`), which are read-only
  capabilities: a way to read a diagram without its link, or to write with one, is in scope.
- The packages in this repository and the bundles the site serves (`scribex-web.js`, `scribex-react-*.tgz`).

Out of scope: denial of service by volume, findings that need a compromised device, and reports from
automated scanners without a demonstrated impact.

## Supported versions

Only the latest commit on `main`, which is what `scribex.dev` runs, receives fixes.
