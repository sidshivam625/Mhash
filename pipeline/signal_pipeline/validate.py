"""Validation: the last gate before anything is stored. It resolves names and normalises values using the database's own
rules, and moves anything that fails into the outcome's rejections with a reason a person can act on.

What passes is not "true". It is well-formed, about a place and property the incident actually tracks, in the right unit, at a
time that is not in the future. Whether to believe it is the review queue's job, and every pipeline claim waits there.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta

from .items import ItemOutcome, Observation, Rejection
from .vocabulary import Vocabulary, parse_number

FUTURE_SLACK = timedelta(minutes=2)
EMBEDDED_UNIT = re.compile(r'^\s*([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([^\d\s].*?)\s*$')


def _number_and_unit(raw, vocab: Vocabulary) -> tuple[float | None, str | None]:
    number = parse_number(raw)
    if number is not None:
        return number, None
    match = EMBEDDED_UNIT.match(str(raw))
    if match:
        unit = vocab.resolve_unit(match.group(2))
        if unit:
            return float(match.group(1).replace(',', '')), unit
    return None, None


def validate(outcome: ItemOutcome, vocab: Vocabulary, now: datetime) -> ItemOutcome:
    kept: list[Observation] = []
    seen: set[tuple] = set()
    received = outcome.item.received_at
    for obs in outcome.observations:
        excerpt = (obs.passage or f'{obs.entity_text} {obs.variable_key} {obs.value}')[:300]

        def reject(reason: str, detail: str, suggestions: list[str] | None = None) -> None:
            outcome.rejections.append(Rejection(reason, excerpt, detail, suggestions or []))

        if obs.entity_key is None:
            key, suggestions = vocab.resolve_entity(obs.entity_text)
            if key is None:
                reject('unknown_place', f'"{obs.entity_text}" is not a place in this incident', suggestions)
                continue
            obs.entity_key = key
        variable = vocab.variables.get(obs.variable_key)
        if variable is None or not variable.causal_ok:
            reject('property_not_accepted', f'"{obs.variable_key}" cannot receive new evidence')
            continue
        if (obs.entity_key, obs.variable_key) not in vocab.inventory:
            reject('not_tracked', f'{vocab.entities[obs.entity_key].name} is not tracked for "{variable.name}" in this incident')
            continue

        if variable.kind == 'categorical':
            state = vocab.resolve_state(variable.key, obs.value)
            if state is None:
                reject('state_not_recognised', f'"{obs.value}" is not one of: {", ".join(variable.allowed)}')
                continue
            obs.value, obs.unit_key = state, None
        else:
            number, embedded = _number_and_unit(obs.value, vocab)
            if number is None:
                reject('value_not_a_number', f'"{obs.value}" is not a plain number')
                continue
            unit = obs.unit_key or embedded
            value, notes = vocab.to_canonical(number, unit, variable.key)
            if value is None:
                reject('unit_mismatch', notes[0])
                continue
            if (variable.vmin is not None and value < variable.vmin) or (variable.vmax is not None and value > variable.vmax):
                reject('value_out_of_range', f'{value:g} is outside {variable.vmin}..{variable.vmax} for "{variable.name}"')
                continue
            obs.value, obs.unit_key = value, variable.unit_key
            obs.warnings.extend(w for w in notes if w not in obs.warnings)

        if obs.observed_at is not None:
            if obs.observed_at > now + FUTURE_SLACK:
                reject('time_in_future', f'observed at {obs.observed_at.isoformat()}, which is after now')
                continue
            if obs.observed_at > received + FUTURE_SLACK:
                reject('observed_after_receipt', 'the observation time is later than the time we received it')
                continue

        # the same claim, twice in one file, is one claim
        identity = (obs.entity_key, obs.variable_key, obs.scope_key, obs.observed_at, str(obs.value), obs.assertion)
        if identity in seen:
            continue
        seen.add(identity)
        kept.append(obs)
    outcome.observations = kept
    return outcome
