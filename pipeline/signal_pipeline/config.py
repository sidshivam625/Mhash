"""Where things are. Everything environment-specific lives here, so the same code runs locally and as a Cloud Run job.

Local:  database on 127.0.0.1 from .env (like the simulator and the engine), model package next to the repository.
Cloud:  the same variables, set on the job; the database reached through the Cloud SQL connector or the Auth Proxy.
"""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
PIPELINE = REPO / 'pipeline'


def load_env(path: Path | str = '.env') -> dict[str, str]:
    """`.env` lines first, real environment variables win. Missing file is fine (Cloud Run has no file)."""
    values: dict[str, str] = {}
    file = Path(path)
    if file.is_file():
        for line in file.read_text(encoding='utf-8-sig').splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                key, _, value = line.partition('=')
                values[key.strip()] = value.strip().strip('\'"')
    return {**values, **os.environ}


@dataclass(frozen=True)
class Settings:
    db_host: str
    db_port: int
    db_name: str
    db_user: str
    db_password: str
    data_dir: Path
    model_home: Path | None
    model_bundle: Path | None
    gemini_project: str
    gemini_location: str
    llm_budget: int             # most Gemini calls one run may make
    thinking_level: str         # LOW keeps the model's hidden thinking small; empty leaves the model default
    gemini_fast: str            # judging and column mapping: short prompts, cheap model
    gemini_extract: str         # reading prose into claims: the main model

    @classmethod
    def load(cls, env_path: Path | str = '.env') -> 'Settings':
        env = load_env(env_path)
        home = find_model_home(env)
        return cls(
            db_host=env.get('FT_DB_HOST', '127.0.0.1'), db_port=int(env.get('FT_DB_PORT', 55432)),
            db_name=env.get('SIM_DB') or env.get('FT_DB_NAME', 'fftrust'),
            db_user=env.get('FT_DB_OWNER', 'ft_owner'), db_password=env.get('FT_DB_PASSWORD', ''),
            data_dir=Path(env.get('APP_DATA_DIR', REPO / '.data')),
            model_home=home, model_bundle=find_bundle(env, home),
            gemini_project=env.get('GOOGLE_CLOUD_PROJECT', ''), gemini_location=env.get('GOOGLE_CLOUD_LOCATION', 'global'),
            # The pipeline's own setting wins, then the app's, so one .env configures both.
            gemini_fast=env.get('PIPELINE_GEMINI_FAST') or env.get('AI_MODEL_FAST') or 'gemini-3.5-flash-lite',
            gemini_extract=env.get('PIPELINE_GEMINI_EXTRACT') or env.get('AI_MODEL_EXTRACT') or env.get('AI_MODEL_MAIN') or 'gemini-3.8-flash',
            llm_budget=int(env.get('PIPELINE_LLM_MAX_CALLS', 60)), thinking_level=(env.get('AI_THINKING_LEVEL') or 'low').upper())


def find_model_home(env: dict[str, str]) -> Path | None:
    """The folder that contains the `feelfree` Python package (Shaunak's model code). Env var, then the repo, then a sibling."""
    candidates = [env.get('FEELFREE_MODEL_HOME'), REPO / 'model' / '01_model_code',
                  REPO.parent / 'shaunak models' / 'Model_Final' / 'FeelFree_Final_NoLFS_v1' / '01_model_code']
    for candidate in candidates:
        if candidate and (Path(candidate) / 'feelfree').is_dir():
            return Path(candidate)
    return None


def find_bundle(env: dict[str, str], home: Path | None) -> Path | None:
    candidates = [env.get('FEELFREE_BUNDLE'), (home.parent / '03_checkpoint' / 'bundle') if home else None]
    for candidate in candidates:
        if candidate and (Path(candidate) / 'manifest.json').is_file():
            return Path(candidate)
    return None


def use_model_package(settings: Settings) -> None:
    """Make `import feelfree` work. Raises a plain explanation if the package is not where we expect it."""
    if settings.model_home is None:
        raise RuntimeError('The model package was not found. Set FEELFREE_MODEL_HOME to the folder that contains "feelfree/" '
                           '(01_model_code in the handoff), or copy the handoff into <repo>/model/.')
    path = str(settings.model_home)
    if path not in sys.path:
        sys.path.insert(0, path)
