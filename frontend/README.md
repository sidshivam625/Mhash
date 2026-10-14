# SIGNAL Frontend Workspace

This folder is the frontend work area for SIGNAL, a Disaster Information Trust System. The design is intentionally provisional: build a clean, usable, modular implementation that can be restyled later without rewriting its logic.

## Start here
1. Read `AGENTS.md`.
2. Read `docs/PRODUCT_CONTEXT.md`, `docs/ROLE_MATRIX.md`, and `docs/FRONTEND_ARCHITECTURE.md`.
3. Review `references/current-wireframe.html` and the PNG previews as visual references only.
4. Give Antigravity the prompt in `ANTIGRAVITY_START_PROMPT.md`.
5. Ask it to inspect the repository, propose a plan, and then implement in small checkpoints.

## Important scope decisions
- General users do not submit reports in the current version.
- First-hand responders inherit all analyst capabilities and have additional field workflows.
- The mockup's follow-incident toggle and other interactions may be simulated until a backend is connected. Do not claim that settings persist or notifications are sent unless verified.
- This folder is context and references, not a completed React application. Antigravity should inspect whether a frontend project already exists before scaffolding one.

## Proposed initial stack
If there is no existing frontend, use React, TypeScript, and Vite. Choose a small styling system (Tailwind or well-organised CSS modules) and a single icon library. Do not add a complex map, charting, state-management, or component dependency until a screen actually needs it.

## Local running
After the app is scaffolded, follow the generated `package.json` scripts. The usual Vite development command is `npm run dev`, but verify the actual scripts before relying on it.
