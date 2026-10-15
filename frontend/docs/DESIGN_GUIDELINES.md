# Provisional design guidelines

The current visual style is a starting point and is explicitly not final. Preserve structure and semantics so the user can restyle later.

## Visual direction
- Calm, operational and evidence-focused; avoid flashy animation and sensational emergency colours.
- Deep navy/blue surfaces and restrained teal accent may be used as initial tokens, but should be editable in one token file.
- Use high-contrast text, clear hierarchy, ample whitespace, concise labels and predictable placement.
- Use red/amber/green only with semantic text and icons; never use colour as the only indicator. Unknown and neutral should not be forced into green/red.
- Keep hazard severity separate from evidence quality. Do not use one colour scale to communicate both.

## Tokens
Centralise at minimum: colour palette, body/heading font choices, type scale, spacing scale, border colour, radius, shadow, content width, sidebar width, z-index layers and status colours.

## Layout
- Desktop: persistent navigation, incident context in top bar, main content area, contextual evidence drawer/panel.
- Tablet: collapsible navigation and responsive grids/tables.
- Mobile: single-column cards, sticky/high-priority task actions where appropriate, no horizontal overflow, touch-friendly controls.
- Responder pages should be mobile-first; short forms, explicit time/location and robust validation.

## Maps and charts
- Never imply an illustrative graphic or mock geometry is a real map or live feed.
- Map controls need text labels/legend, selected feature detail and non-map alternative (list/table) for keyboard and accessibility.
- Charts require axis labels, units, time range, data-source/cutoff information and a textual summary.
- Show the evaluation time and data mode (“DEMO”, “REPLAY” or live status) wherever confusion is possible.

## Interaction language
- “Needs reconfirmation” means current validity is uncertain, not that the evidence is false.
- “Contested” means comparable evidence disagrees; show both claims and times.
- “Unknown” means insufficient evidence; it does not mean safe.
- “Following” is not a promise of notifications unless notifications are connected and tested.
- Any simulated action must show a demo label and not claim server persistence.
