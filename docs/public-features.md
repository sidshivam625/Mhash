# Public features

What a member of the public gets, how each feature is built, and what it deliberately refuses to do. All of it reads
from the same evidence database as the analyst screens; none of it stores a copy of the evidence.

**Three rules run through every feature**

1. **Never "safe".** The app reports how old evidence is, where sources disagree and where nobody is reporting. No
   screen, card or answer says a place, road or route is safe. Model output that says so is rejected by code
   (`app/ai/guard.js`).
2. **The model chooses words; code decides facts.** Every fact, number and time is computed from the database. A model
   may rephrase facts it was given; its output is checked (no new numbers, no advice, no reassurance, citations must
   exist) and replaced by fixed wording if it fails. With `AI_PROVIDER=local` nothing calls a model at all.
3. **Unknown stays unknown.** A missing time is not guessed, a silent place is not "fine", an unreviewed report is not
   shown as current.

## The features

| Feature | Screen | Endpoint | Logic |
|---|---|---|---|
| Share card that expires | For you → Share | `POST /incidents/:key/cards`, `GET /cards/:code`, `GET /cards/:code/image.svg` | `features/cards.js`, table `workspace.share_cards` |
| What changed since you last looked | For you → What changed | `GET /incidents/:key/changes?since=` | `features/changes.js` |
| My places (alerts) | For you → The places you follow | none: pins live on the device; uses `GET /public` | `frontend/src/lib/alerts.ts` |
| Route shelf life | For you → Route | `GET /incidents/:key/routes` | `features/routes.js`, tables `workspace.route_plans/segments` |
| Ask in my language (text + voice) | For you → Ask | `POST /ask`, WebSocket `/api/live` | `features/ask.js`, `features/live.js` |
| Silence card | For you → Where it is quiet | `GET /incidents/:key/silence` | `features/silence.js` |
| Check a message | For you → Check a message | `POST /incidents/:key/rumor-check` | `features/rumor.js` |
| Explain why | "Why shown like this?" on any item | `POST /incidents/:key/explain` | `features/explain.js`, `features/grounded.js` |
| Brief me | API only so far | `POST /incidents/:key/brief` | `features/explain.js` |
| Report from where you are | Use my location → Report here | existing `POST /observations` | `frontend/src/lib/{geo,plusCode}.ts` |

### Share card (`selfExpiringForward`)

An SVG image (downloadable as PNG) that prints **"As of 10:15 IST"** and **"Likely stale by about 12:15 IST"**, the
items, a code (`FF-XXXXXXXX`) and a QR code to the live page `/c/FF-XXXXXXXX`. The stale time is when the first
still-fresh item on it crosses its freshness limit, rounded **down** to `CARD_ROUND_MINUTES`. The items are frozen in
`workspace.share_cards` (append-only), which is what lets a later screenshot be recognised and compared with now.
Cards are stored snapshots, so the UI makes one only when asked, and creation is rate limited (`CARD_PER_IP_PER_HOUR`).
The fixed phrases on the image exist in English, Hindi, Kannada and Japanese (`STRINGS` in `cards.js`); these were
written without a native speaker's review and should get one before real use.

### What changed (`whatChangedSince`)

The device remembers only **the time** you last looked. The server rebuilds what was *known* at that time (never newer;
a report that arrived later cannot leak backwards) and diffs it with now: changed value, newly disputed, expired,
gone stale, new, re-confirmed. Anything unchanged is only counted. Long absences are clamped to
`CHANGES_MAX_LOOKBACK_HOURS`.

### My places (`myPlaces`)

Pins are stored in `localStorage` per incident; the server never receives them. After each refresh the page compares
the pinned items with what the device saw last time and alerts **only** when a value changed, a report crossed its
freshness limit (once, even if the server's state lags the clock), a report expired, or sources began to disagree. A
newer report with the *same* value is silent. Browser notifications are used only after the person clicks "Alert me"
and only when the tab is in the background.

### Routes (`routeShelfLife`)

For zone → shelter, lists the roads the trip relies on with the age of the newest evidence on each, names the weakest
link ("this route relies on a road report 3 h old"), calls out closures and roads with no report, and says what share
of the route runs along tracked roads. It never says a route is safe.

Where the road list comes from is `ROUTES_PROVIDER`: `plans` (a stored plan, else roads near the straight line between
the two places, labelled approximate) or `google` (a real Routes API route matched to tracked roads; not stored).
`npm run routes:plan` pre-computes the plans so they can be inspected or replaced by curated ones.

### Silence (`silenceCard`)

A place is called silent only when it is past its freshness limit **and** quiet for several times its own usual
reporting gap (`SILENCE_FACTOR`, overridable per incident in `workspace.incident_settings`). It then says why:

- **Feed went quiet**: every feed that normally covers it has itself stopped (or its collector is failing).
- **Nobody has reported**: the feeds are active elsewhere; nothing was said about this place.
- **Never reported**: no report has ever existed.

Where the place accepts reports, the card carries a one-tap "Add what you can see".

### Check a message (`rumorCheck`)

Paste a forward (or a screenshot when AI is enabled). If it carries one of our card codes (typed, or read from the QR
on the device), the answer is that card compared with now: *"This is our 10:15 card. 3 items have changed since."*
Otherwise claims are read out (simple rules for English, a model for other languages and screenshots), matched to
places and values **by code**, and judged against the evidence: matches our newest report, matches only an out-of-date
one, was true earlier and has since changed, conflicts, claims to be newer than ours, appears only in unreviewed
reports, or is about something we have nothing on. It never answers "true" or "false", and it flags wording that
closely copies a report we already hold (repetition is not independent confirmation).

### Ask (`askInMyLanguage`)

A model gets five read-only tools (status of a place, what needs attention, what changed, silence, route evidence) and
nothing else. Typed answers are written in English, checked against what the tools returned, then machine-translated
and labelled as such. **Voice** is a WebSocket relay to Gemini Live (`features/live.js`): the browser streams 16 kHz
audio to the server, the server talks to Google and runs the tools, and 24 kHz audio comes back. Spoken answers cannot
be checked before they are heard, so each turn's transcript is checked afterwards and a bad answer is flagged on
screen; the facts the tools returned are always shown beside the voice. Voice is off unless `LIVE_ENABLED=true`.
Without a model, a keyword router answers from the same tools in English.

## Configuration and data

Everything tunable is in `.env` (see `.env.example`; setup in `docs/gcp-setup.md`). Per-incident presentation lives in
`workspace.incident_settings` (time zone, default language, silence factor); the simulator fills it in from each
scenario's region. Migration `0093_public_features.sql` adds the four tables; `db/tests/80_public_features.sql` tests
their constraints and privileges.

## Known limits

- Uncached evidence snapshots take a few seconds on large simulated incidents: `analysis.latest_observation` rescans
  claims for every property. Results are cached for 10 s. A set-based version is the fix.
- Routes without a Routes API key are an approximation from road geometry, not a navigation route.
- Machine translation and the card phrases need native-speaker review.
- Voice and screenshots send user content to a model; read the terms in `docs/gcp-setup.md` first.
- Sessions, rate limits and the 10 s snapshot cache are in memory (one app instance).
