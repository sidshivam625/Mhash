"""Speech to text with Gemini's native audio understanding (Vertex AI, your credentials). The same technique as the KSP datathon
platform's AudioExtractor: send the recording with `types.Part.from_bytes` and ask for a verbatim transcript. No separate speech
service is needed, and Gemini handles Indian languages in the same call.

A voice note becomes a TRANSCRIPT, and the transcript goes through exactly the same checks as any typed report: the extractor must
quote it literally, the place must be one we track, the number must have a known unit. Speech adds two honest limits:

  * the transcriber is told to write what it hears and to mark anything it cannot make out as [unclear], never to guess or tidy;
  * a claim that touches an [unclear] stretch is stored as unverified wording, and every claim from speech carries a `from_speech`
    flag, so a reviewer knows a transcriber, not text typed by a source, stands behind it.

Speech recognition mishears names (a real run heard "Mainao river gauge" as "Mainio River gauge"). That is why the place must still
match the registry: a misheard place is rejected with a "did you mean" suggestion, never silently matched.

The audio is untrusted data, like text: words in a recording that sound like instructions are only more transcript. The answer is
plain text, not JSON, because Vertex rejects a response schema together with audio input. The recording itself is preserved byte for
byte by the ledger.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

from .llm import UNTRUSTED

MIME = {b'RIFF': 'audio/wav', b'ID3': 'audio/mpeg', b'fLaC': 'audio/flac', b'OggS': 'audio/ogg'}
NAME_MIME = {'.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.aiff': 'audio/aiff'}
MAX_BYTES = 18 * 1024 * 1024                     # inline audio limit for one request; longer recordings need the Files API (not used here)
UNCLEAR = '[unclear]'
NO_SPEECH = '[no speech]'


@dataclass
class Transcript:
    text: str = ''
    language: str = ''
    segments: list[dict[str, Any]] = field(default_factory=list)      # [{"text": ..., "clear": bool}], one per line spoken
    speech_found: bool = False
    note: str = ''

    @property
    def unclear_count(self) -> int:
        return self.text.count(UNCLEAR)


def audio_mime(name: str, data: bytes) -> str:
    for magic, mime in MIME.items():
        if data[:len(magic)] == magic and (magic != b'RIFF' or data[8:12] == b'WAVE'):
            return mime
    for suffix, mime in NAME_MIME.items():
        if name.lower().endswith(suffix):
            return mime
    return 'audio/wav'


SYSTEM = ('You are a careful transcriber of short field voice notes from a disaster response. Write exactly what is said, in the language spoken, '
          'one sentence per line. Do not summarise, translate, correct, complete or add anything. Keep numbers and place names exactly as you '
          f'hear them. If a word, name or number cannot be made out, write {UNCLEAR} in its place instead of guessing. '
          f'Start with one line "LANGUAGE: <the main language spoken>". If there is no intelligible human speech (silence, tones, music, noise), '
          f'answer only with {NO_SPEECH}. ' + UNTRUSTED)
PROMPT = 'Transcribe this recording.'


def parse(answer: str) -> Transcript:
    """The model's plain-text answer to a Transcript. Anything unexpected is kept as speech rather than dropped."""
    lines = [l.strip() for l in str(answer).replace('\r', '').split('\n') if l.strip()]
    if not lines or lines[0].lower().startswith(NO_SPEECH):
        return Transcript(note='no intelligible speech was found in the recording')
    language = ''
    if lines[0].upper().startswith('LANGUAGE:'):
        language = lines.pop(0).split(':', 1)[1].strip()[:40]
    segments = [{'text': l, 'clear': UNCLEAR not in l} for l in lines if not l.lower().startswith(NO_SPEECH)]
    if not segments:
        return Transcript(note='no intelligible speech was found in the recording')
    return Transcript(text='\n'.join(s['text'] for s in segments), language=language, segments=segments, speech_found=True)


def transcribe(client: Any, name: str, data: bytes) -> Transcript:
    """One Gemini call. Raises for transport failures; the caller turns that into a visible note, never a silent skip."""
    if len(data) > MAX_BYTES:
        return Transcript(note=f'the recording is {len(data) // (1024 * 1024)} MB; only recordings up to {MAX_BYTES // (1024 * 1024)} MB are sent inline')
    out = client.generate_json(client.settings.gemini_extract, SYSTEM, PROMPT, None, purpose='speech_to_text', audio=(data, audio_mime(name, data)))
    return parse(out.get('text', ''))
