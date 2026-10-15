"""Prose to claims, using the model package's own extraction contract and checks.

An extractor (offline rules or Gemini) PROPOSES claims as literal quotes. The package's `normalize_candidate` then decides
whether each proposal is acceptable: the quote must appear exactly once in the source, the place, number, unit and time
must be literally inside the quote, units must be explicitly known, and negations, questions and uncertainty can only ever
become unverified. Nothing the model proposes is trusted for entity IDs, clocks or source reliability. Rejected proposals are
returned with their reason, because "we saw it and could not use it" is information.
"""
from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .config import use_model_package
from .items import Observation, Rejection
from .vocabulary import Vocabulary, norm

# Plain words for the package's rejection codes, so a report reader does not need to know the code.
EXPLAIN = {
    'unresolved_or_ambiguous_entity': 'the place is not one this incident tracks (or matches more than one)',
    'entity_not_in_span': 'the place name is not inside the quoted sentence',
    'missing_or_ambiguous_quote': 'the quote is not in the document exactly once',
    'unregistered_property': 'this is not a property tracked for the incident',
    'property_not_lexically_supported': 'the quote does not use a word for that property',
    'value_not_in_span': 'the value is not inside the quoted sentence',
    'unsupported_number_expression': 'the number is written in a form we will not guess at',
    'unit_not_explicitly_supported': 'no recognised unit is written next to the number',
    'unmapped_state': 'the wording does not match any allowed state',
    'unsupported_state': 'that state is not allowed for this property',
    'time_not_in_span': 'the time is not inside the quoted sentence',
    'claim_schema_mismatch': 'the proposal was malformed',
    'invalid_quote': 'the quote was empty or too long',
}


@dataclass
class ExtractionResult:
    observations: list[Observation] = field(default_factory=list)
    rejections: list[Rejection] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    classification: dict[str, Any] = field(default_factory=dict)
    llm_calls: int = 0


def build_registry_and_policy(vocab: Vocabulary):
    from feelfree.contracts import Property
    from feelfree.text_pipeline import ExtractionPolicy
    registry, terms, states = {}, {}, {}
    for var in vocab.tracked:
        if not var.causal_ok or not vocab.terms.get(var.key):
            continue
        if var.kind == 'numeric':
            registry[var.key] = Property(var.key, 'numeric', var.unit_key or 'count')
        elif var.allowed:
            registry[var.key] = Property(var.key, 'categorical', 'state', states=tuple(var.allowed))
            states[var.key] = vocab.state_aliases(var.key)
        else:
            continue
        terms[var.key] = vocab.terms[var.key]
    if not registry:
        raise ValueError('The incident tracks no properties that text can be read for.')
    policy = ExtractionPolicy(entity_aliases=vocab.entity_aliases(), property_terms=terms, state_aliases=states,
                              unit_aliases=vocab.unit_aliases(), scopes={})
    return registry, policy


def cue_terms(key: str, registry: dict, policy) -> list[str]:
    """The words offered to the extractor as cues for a numeric property: those that are not part of a place name.

    A rules extractor reads the number after the FIRST cue it finds, so for "Mainao river gauge river level is 6.9 m" the word
    "gauge" inside the place name would hide the real cue "river level". The package's grounding check still uses the full
    list, so this only helps the proposer; it cannot make a claim pass that should not.
    """
    terms = policy.property_terms.get(key, [])
    if registry[key].kind != 'numeric':
        return terms
    names = ' | '.join(norm(a) for aliases in policy.entity_aliases.values() for a in aliases)
    kept = [t for t in terms if not re.search(rf'(?<!\w){re.escape(norm(t))}(?!\w)', names)]
    return kept or terms


def extract_claims(document: str, vocab: Vocabulary, extractor: Any | None, settings: Any) -> ExtractionResult:
    use_model_package(settings)
    from feelfree.local_extraction import LocalExtractor
    from feelfree.text_pipeline import PROMPT, chunks, normalize_candidate, response_schema, validate_response

    result = ExtractionResult()
    registry, policy = build_registry_and_policy(vocab)
    extractor = extractor or LocalExtractor()
    calls_before = getattr(extractor, 'calls', 0)
    result.notes.append(f'extractor: {extractor.model} ({"rules" if extractor.model.startswith("local") else "LLM"}); '
                        f'{len(registry)} tracked propert{"y" if len(registry) == 1 else "ies"} can be read from text')
    seen, proposed = set(), 0
    for start, end, chunk in chunks(document, policy):
        request = {'instruction': PROMPT, 'document': chunk, 'schema': response_schema(),
                   'properties': {k: {'kind': v.kind, 'unit': v.unit, 'states': list(v.states), 'terms': cue_terms(k, registry, policy)}
                                  for k, v in registry.items()},
                   'entity_aliases': policy.entity_aliases, 'unit_aliases': policy.unit_aliases, 'state_aliases': policy.state_aliases,
                   'source_header_context': {'rule': 'none', 'clock': None, 'scope': 'only_asserted_current_snapshot_with_no_other_explicit_time'}}
        body = validate_response(extractor.extract(request)['output'])
        classification = body['classification']
        if classification.get('category') != 'unknown' and not result.classification:
            result.classification = {**classification, 'status': 'category from the extractor: a label, not a verified fact'}
        for candidate in body['claims']:
            proposed += 1
            try:
                n = normalize_candidate(candidate, document, policy, registry)
                if not start <= n['start'] < n['end'] <= end:
                    raise ValueError('missing_or_ambiguous_quote')
            except (ValueError, TypeError, KeyError) as error:
                code = str(error)[:80]
                quote = str(candidate.get('quote', ''))[:300] if isinstance(candidate, dict) else ''
                entity_text = str(candidate.get('entity_text', '')) if isinstance(candidate, dict) else ''
                suggestions = vocab.resolve_entity(entity_text)[1] if code == 'unresolved_or_ambiguous_entity' and entity_text else []
                result.rejections.append(Rejection(code, quote, EXPLAIN.get(code, 'the proposal failed a check'), suggestions))
                continue
            identity = (n['entity'], n['property'], n['start'], n['end'])
            if identity in seen:
                continue
            seen.add(identity)
            native = n['native']
            observed, basis = None, 'unknown'
            if native.precision == 'exact' and native.value:
                observed = datetime.fromisoformat(str(native.value).replace('Z', '+00:00'))
                if observed.tzinfo is None:
                    observed = observed.replace(tzinfo=timezone.utc)
                observed, basis = observed.astimezone(timezone.utc), 'exact'
            var = vocab.variables[n['property']]
            assertion = 'observation' if n['assertion'] == 'observation' else ('forecast' if n['assertion'] == 'forecast' else 'unverified')
            warnings = [w for w in n['warnings'] if w not in ('llm_extraction_not_truth_verification', 'mechanical_grounding_not_semantic_entailment')]
            if n['interpretation'] != 'asserted':
                warnings.append(f'wording_is_{n["interpretation"]}')
            result.observations.append(Observation(
                entity_text=str(candidate.get('entity_text', '')), variable_key=n['property'], value=n['value'], unit_key=var.unit_key if var.kind == 'numeric' else None,
                observed_at=observed, time_basis=basis, passage=document[n['start']:n['end']], assertion=assertion, warnings=warnings,
                origin={'chars': [n['start'], n['end']]}, entity_key=n['entity']))
    result.llm_calls = getattr(extractor, 'calls', 0) - calls_before
    result.notes.append(f'{proposed} claim(s) proposed, {len(result.observations)} accepted by the checks, {len(result.rejections)} rejected')
    return result
