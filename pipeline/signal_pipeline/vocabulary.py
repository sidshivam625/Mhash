"""What the pipeline is allowed to talk about, read from the database so nothing is hardcoded.

For one incident: its places (and the aliases analysts already confirmed), its tracked properties (the inventory), the
variables and allowed values, the units and their conversions. The synonyms file only adds everyday wording on top.
"""
from __future__ import annotations

import difflib
import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

SYNONYMS = Path(__file__).with_name('synonyms.json')

_SMALL = {w: i for i, w in enumerate(('zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven',
                                      'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'))}


def norm(text: Any) -> str:
    """Case, accents and punctuation do not distinguish two spellings of the same name."""
    return re.sub(r'[\W_]+', ' ', str(text).casefold()).strip()


def strip_parenthetical(text: str) -> str:
    return re.sub(r'\s*\([^)]*\)', '', text).strip()


def parse_number(text: Any) -> float | None:
    """'1,234.5', '12 m', '−3', 'twelve'. Returns None for anything that is not plainly a number."""
    if isinstance(text, bool):
        return None
    if isinstance(text, (int, float)):
        return float(text) if text == text and abs(text) != float('inf') else None
    s = str(text).strip().replace('−', '-').replace(' ', ' ')
    if s.casefold() in _SMALL:
        return float(_SMALL[s.casefold()])
    match = re.fullmatch(r'([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*', s)
    if not match:
        return None
    return float(match.group(1).replace(',', ''))


@dataclass
class Variable:
    key: str
    name: str
    kind: str                       # numeric | categorical
    unit_key: str | None
    allowed: list[str]
    vmin: float | None
    vmax: float | None
    causal_ok: bool


@dataclass
class Unit:
    key: str
    symbol: str
    dimension: str
    factor: float
    offset: float


@dataclass
class Entity:
    key: str
    name: str
    type: str
    entity_id: int


@dataclass
class Vocabulary:
    incident_key: str
    incident_id: int
    data_mode: str
    time_zone: str
    entities: dict[str, Entity]
    variables: dict[str, Variable]
    inventory: set[tuple[str, str]]
    units: dict[str, Unit]
    entity_index: dict[str, str] = field(default_factory=dict)       # normalised alias -> entity_key
    variable_index: dict[str, str] = field(default_factory=dict)     # normalised name -> variable_key
    unit_index: dict[str, str] = field(default_factory=dict)         # normalised unit text -> unit_key
    terms: dict[str, list[str]] = field(default_factory=dict)        # variable_key -> words that signal it in prose
    states: dict[str, dict[str, str]] = field(default_factory=dict)  # variable_key -> {normalised wording: allowed value}
    wordings: dict[str, dict[str, str]] = field(default_factory=dict)  # variable_key -> {wording as people write it: allowed value}
    unit_wordings: dict[str, str] = field(default_factory=dict)      # unit text as written (several casings) -> unit_key
    columns: dict[str, list[str]] = field(default_factory=dict)      # column role -> header wordings

    @property
    def tracked(self) -> list[Variable]:
        keys = {v for _, v in self.inventory}
        return [self.variables[k] for k in sorted(keys) if k in self.variables]

    # ---- lookups ---------------------------------------------------------------------------------------------------
    def resolve_entity(self, text: str) -> tuple[str | None, list[str]]:
        """(entity_key, []) on an exact normalised match; (None, nearest names) otherwise. Never guesses a match."""
        for candidate in (norm(text), norm(strip_parenthetical(text))):
            if candidate in self.entity_index:
                return self.entity_index[candidate], []
        close = difflib.get_close_matches(norm(text), list(self.entity_index), n=3, cutoff=0.72)
        return None, [self.entities[self.entity_index[c]].name for c in dict.fromkeys(close)]

    def resolve_variable(self, text: str) -> str | None:
        text = norm(text)
        if text in self.variable_index:
            return self.variable_index[text]
        # "gauge_height_m" / "gauge height (m)": try without a trailing unit word
        head, _, tail = text.rpartition(' ')
        if head and tail in self.unit_index and head in self.variable_index:
            return self.variable_index[head]
        return None

    def resolve_unit(self, text: str | None) -> str | None:
        return None if text is None else self.unit_index.get(norm(text)) or self.unit_index.get(str(text).strip().casefold())

    def resolve_state(self, variable_key: str, text: Any) -> str | None:
        return self.states.get(variable_key, {}).get(norm(text))

    def to_canonical(self, value: float, unit_key: str | None, variable_key: str) -> tuple[float | None, list[str]]:
        """Convert with the database's own factors. (None, [reason]) when the units cannot be reconciled."""
        target = self.variables[variable_key].unit_key
        if unit_key is None or target is None or unit_key == target:
            return value, ([] if unit_key else ['unit_assumed_canonical'])
        source, goal = self.units.get(unit_key), self.units.get(target)
        if source is None or goal is None or source.dimension != goal.dimension:
            return None, [f'unit_mismatch:{unit_key}->{target}']
        return ((value * source.factor + source.offset) - goal.offset) / goal.factor, [f'unit_converted:{unit_key}->{target}']

    # ---- what the text extractor needs, in the shape the model package expects --------------------------------------
    def entity_aliases(self) -> dict[str, list[str]]:
        out: dict[str, list[str]] = {}
        for alias, key in self.entity_index.items():
            out.setdefault(key, []).append(alias)
        # keep the real names too: the extractor matches quotes literally, case-insensitively
        for key, entity in self.entities.items():
            out.setdefault(key, []).extend([entity.name, strip_parenthetical(entity.name)])
        return {k: sorted(set(a for a in v if a)) for k, v in out.items()}

    def property_terms(self, variable_keys: list[str]) -> dict[str, list[str]]:
        return {k: self.terms[k] for k in variable_keys if self.terms.get(k)}

    def state_aliases(self, variable_key: str) -> dict[str, str]:
        """Wordings exactly as they appear in prose, because the extractor matches quotes literally."""
        return dict(self.wordings.get(variable_key, {}))

    def unit_aliases(self) -> dict[str, str]:
        return dict(self.unit_wordings)

    def zone(self) -> ZoneInfo:
        try:
            return ZoneInfo(self.time_zone)
        except Exception:
            return ZoneInfo('UTC')


def load(conn, incident_key: str, synonyms_path: Path = SYNONYMS) -> Vocabulary:
    """Read the vocabulary of one incident. `conn` is any psycopg2 connection that can read core/ref/analysis."""
    syn = json.loads(Path(synonyms_path).read_text(encoding='utf-8'))
    with conn.cursor() as cur:
        cur.execute('SELECT incident_id, data_mode FROM core.incidents WHERE incident_key = %s', (incident_key,))
        row = cur.fetchone()
        if row is None:
            raise ValueError(f'No incident "{incident_key}".')
        incident_id, data_mode = row
        cur.execute('SELECT time_zone FROM workspace.incident_settings WHERE incident_id = %s', (incident_id,))
        zone = (cur.fetchone() or ('UTC',))[0]

        cur.execute('''SELECT e.entity_id, e.entity_key, e.name, e.entity_type FROM core.entities e
                       JOIN core.entity_incidents ei USING (entity_id) WHERE ei.incident_id = %s''', (incident_id,))
        entities = {k: Entity(k, n, t, i) for i, k, n, t in cur.fetchall()}
        by_id = {e.entity_id: e.key for e in entities.values()}

        cur.execute('''SELECT v.variable_key, v.display_name, v.value_kind, v.canonical_unit, v.allowed_values, v.valid_min,
                              v.valid_max, v.causal_policy FROM ref.variables v''')
        variables = {k: Variable(k, n, 'categorical' if kind == 'categorical' else 'numeric', u, list(a or []), lo, hi, cp == 'causal_ok')
                     for k, n, kind, u, a, lo, hi, cp in cur.fetchall()}

        cur.execute('''SELECT e.entity_key, m.variable_key FROM analysis.coverage_inventories i
                       JOIN analysis.inventory_members m USING (inventory_id) JOIN core.entities e USING (entity_id)
                       WHERE i.incident_id = %s''', (incident_id,))
        inventory = {(e, v) for e, v in cur.fetchall()}

        cur.execute('SELECT unit_key, symbol, dimension, to_base_factor, to_base_offset FROM ref.units')
        units = {k: Unit(k, s, d, float(f), float(o)) for k, s, d, f, o in cur.fetchall()}

        cur.execute('''SELECT entity_id, alias FROM core.entity_aliases WHERE status = 'confirmed' AND entity_id = ANY(%s)''',
                    (list(by_id),))
        confirmed = [(by_id[i], a) for i, a in cur.fetchall()]

    vocab = Vocabulary(incident_key, incident_id, data_mode, zone, entities, variables, inventory, units)

    for entity in entities.values():
        for alias in (entity.name, strip_parenthetical(entity.name), entity.key):
            if alias:
                vocab.entity_index.setdefault(norm(alias), entity.key)
    for key, alias in confirmed:
        vocab.entity_index[norm(alias)] = key

    for var in variables.values():
        for wording in (var.key, var.name, strip_parenthetical(var.name)):
            vocab.variable_index.setdefault(norm(wording), var.key)

    for unit in units.values():
        for wording in (unit.key, unit.symbol):
            vocab.unit_index.setdefault(norm(wording) or unit.symbol.casefold(), unit.key)
            vocab.unit_index.setdefault(unit.symbol.casefold(), unit.key)
    for unit_key, wordings in syn.get('units', {}).items():
        if unit_key in units:
            for wording in wordings:
                vocab.unit_index.setdefault(norm(wording) or wording.casefold(), unit_key)
                vocab.unit_index.setdefault(wording.casefold(), unit_key)

    for var in variables.values():
        listed = syn.get('variables', {}).get(var.key, {})
        vocab.terms[var.key] = sorted({strip_parenthetical(var.name), var.name, var.key.replace('_', ' '), *listed.get('terms', [])})
        if var.kind == 'categorical':
            table: dict[str, str] = {}
            written: dict[str, str] = {}
            for allowed in var.allowed:
                table[norm(allowed)] = allowed
                written.setdefault(allowed.replace('_', ' '), allowed)
            for allowed, wordings in listed.get('states', {}).items():
                if allowed in var.allowed:               # the database decides what is allowed; the file only adds wording
                    for wording in wordings:
                        table.setdefault(norm(wording), allowed)
                        written.setdefault(wording, allowed)
            vocab.states[var.key] = table
            vocab.wordings[var.key] = written

    for wording, unit_key in list(vocab.unit_index.items()):
        for variant in {wording, wording.upper(), wording.capitalize()}:
            vocab.unit_wordings[variant] = unit_key
    for unit_key, wordings in syn.get('units', {}).items():
        if unit_key in units:
            for wording in wordings:
                for variant in {wording, wording.lower(), wording.upper(), wording.capitalize()}:
                    vocab.unit_wordings[variant] = unit_key

    vocab.columns = {role: [norm(w) for w in words] for role, words in syn.get('columns', {}).items()}
    return vocab
