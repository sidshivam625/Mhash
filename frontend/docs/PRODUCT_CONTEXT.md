# Product context

## Product
SIGNAL is a Disaster Information Trust System. It helps users assess whether information about a changing incident is still useful, whether evidence is missing or contested, why an assessment changed, and what should be verified next. It is not intended to declare every report true/false automatically or replace official emergency instructions.

## Core problem
Different sources publish information at different times and for different locations and properties. An observation may have been correct when made and no longer be current. Reports may also be copied from one origin, describe different things, or genuinely contradict one another.

## Core concepts
- **Incident:** A named disaster event and its time/geographic context.
- **Entity/asset:** A thing or place being tracked (for example a road section, shelter, gauge, station or area).
- **Feature/property:** The aspect reported, measured or assessed (for example access status, capacity, water level or warning lifecycle).
- **Evidence/claim:** A source-backed assertion or measurement, retaining original meaning and timestamp provenance.
- **Assessment:** The system's current evaluation, including state, confidence/score if available, flags, reasons and supporting evidence IDs.
- **Source/origin:** The publisher/producer and the underlying originating observation. Several copies are not independent confirmations.
- **Verification task:** A request for a specific missing or fresh observation to reduce uncertainty.
- **Replay:** A historical scenario simulation that only reveals records once they would have been available to the system.

## UX principle
Every important status should answer: What is the claim? Where/when does it apply? Who supplied it? How old is the observation? Why is it current, ageing or contested? What would help verify it?

## Safety language
Prefer “Needs reconfirmation”, “Contested”, “Unknown”, “Evidence ageing”, and “Source update delayed” over definitive labels not backed by evidence. Separate hazard severity from information quality. Make official source links and applicability times visible.

## Prototype status
The HTML reference is an early visual/interaction mockup. Any sample values, map locations, counts, scores, task statuses and controls are demo content, not a live disaster feed. Follow-incident state, notifications, persistence, uploads and APIs need real implementation and tests before claiming they work end-to-end.
