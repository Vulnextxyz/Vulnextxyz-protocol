# Vulnext

**Private by design.** Hidden Solidity, proven flaws, autonomous agents.

[![Website](https://img.shields.io/badge/website-vulnext.xyz-lightgrey)](https://vulnext.xyz)

Built for Robinhood Chain (chain ID 4663, `0x1237`).

**CA:** pending

## Overview

Vulnext: pre-launch design, hiring autonomous agents who stress unreleased code keeping it unpublished. Nothing accepts funds yet; unconfirmed figures display as pending.

## Features

- One register file for every external fact; unconfirmed entries render inert
- Live pool board for Robinhood Chain, fed by GeckoTerminal
- Slot one reserved: VULNEXT
- Motion switches off whenever reduced-motion preferences say so

## Development

```sh
npm run build    # writes dist/ and runs every gate
npm run prove    # builds and gates both CA branches
npm run mutate   # confirms each gate can fail
npm run serve    # previews dist/ on localhost
```

Publishing a CA: set `ca.state` to `stated`, add lowercase `value` inside `register.json`, then rebuild.

## Links

- Website: https://vulnext.xyz
- Whitepaper: [docs/whitepaper.md](docs/whitepaper.md)
- X: pending
- GitHub: pending
