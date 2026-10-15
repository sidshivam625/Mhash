"""A small in-memory vocabulary so the readers, judge and validator can be tested without a database."""
from __future__ import annotations

import json
from pathlib import Path

from signal_pipeline.vocabulary import Entity, Unit, Variable, Vocabulary, norm, strip_parenthetical

SYN = json.loads((Path(__file__).parents[1] / 'signal_pipeline' / 'synonyms.json').read_text(encoding='utf-8'))


def make_vocab(time_zone: str = 'Asia/Kolkata') -> Vocabulary:
    entities = {k: Entity(k, n, t, i) for i, (k, n, t) in enumerate([
        ('road-r12', 'Road R12 (fictional)', 'road'), ('shelter-a', 'Shelter A (fictional)', 'shelter'),
        ('river-gauge-1', 'River gauge 1 (fictional)', 'station')], 1)}
    variables = {
        'accessibility': Variable('accessibility', 'Accessibility (roads)', 'categorical', None, ['open', 'restricted', 'blocked'], None, None, True),
        'capacity_remaining': Variable('capacity_remaining', 'Remaining capacity', 'numeric', 'count', [], 0, 1000000, True),
        'operational_status': Variable('operational_status', 'Operational status', 'categorical', None, ['open', 'closed', 'full_intake_paused'], None, None, True),
        'river_trend': Variable('river_trend', 'River trend', 'categorical', None, ['rising', 'steady', 'falling'], None, None, True),
        'gauge_height': Variable('gauge_height', 'River gauge height', 'numeric', 'm', [], None, None, True),
        'dart_residual': Variable('dart_residual', 'Published residual (retrospective)', 'numeric', 'm', [], None, None, False)}
    inventory = {('road-r12', 'accessibility'), ('shelter-a', 'capacity_remaining'), ('shelter-a', 'operational_status'),
                 ('river-gauge-1', 'river_trend'), ('river-gauge-1', 'gauge_height')}
    units = {'m': Unit('m', 'm', 'length', 1.0, 0.0), 'ft': Unit('ft', 'ft', 'length', 0.3048, 0.0), 'cm': Unit('cm', 'cm', 'length', 0.01, 0.0),
             'count': Unit('count', '#', 'count', 1.0, 0.0), 'percent': Unit('percent', '%', 'ratio', 0.01, 0.0)}
    v = Vocabulary('demo', 1, 'synthetic', time_zone, entities, variables, inventory, units)
    for e in entities.values():
        for alias in (e.name, strip_parenthetical(e.name), e.key):
            v.entity_index.setdefault(norm(alias), e.key)
    for var in variables.values():
        for w in (var.key, var.name, strip_parenthetical(var.name)):
            v.variable_index.setdefault(norm(w), var.key)
    for unit in units.values():
        for w in (unit.key, unit.symbol):
            v.unit_index.setdefault(norm(w) or unit.symbol.casefold(), unit.key)
    for unit_key, words in SYN['units'].items():
        if unit_key in units:
            for w in words:
                v.unit_index.setdefault(norm(w) or w.casefold(), unit_key)
                for variant in {w, w.lower(), w.upper(), w.capitalize()}:
                    v.unit_wordings[variant] = unit_key
    for var in variables.values():
        listed = SYN['variables'].get(var.key, {})
        v.terms[var.key] = sorted({strip_parenthetical(var.name), var.name, var.key.replace('_', ' '), *listed.get('terms', [])})
        if var.kind == 'categorical':
            table, written = {}, {}
            for a in var.allowed:
                table[norm(a)] = a
                written.setdefault(a.replace('_', ' '), a)
            for a, words in listed.get('states', {}).items():
                if a in var.allowed:
                    for w in words:
                        table.setdefault(norm(w), a)
                        written.setdefault(w, a)
            v.states[var.key], v.wordings[var.key] = table, written
    v.columns = {role: [norm(w) for w in words] for role, words in SYN['columns'].items()}
    return v
