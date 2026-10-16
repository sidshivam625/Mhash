# SIGNAL ingestion pipeline

Takes any incoming disaster information (spreadsheets, PDFs, feeds, series, text, audio), works out what it is, prepares and checks it, stores it as **reviewable evidence**, and (optionally) asks the team's frozen model how long each report still applies.

Full explanation, architecture and recommendations: **[docs/ingestion-pipeline.md](../docs/ingestion-pipeline.md)**.

## Run it (from the repository root, where `.env` is)

```bash
python -m venv pipeline/.venv && source pipeline/.venv/Scripts/activate      # Windows Git Bash; use bin/ on Linux/macOS
pip install -r pipeline/requirements.txt
export PYTHONPATH=pipeline

# 1. dry run: read, judge, validate, explain. Writes NOTHING to the database (the default).
python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples

# 2. store as unreviewed evidence (append-only rows; repeats are harmless)
python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples --commit

# 3. let Gemini help with ambiguous judging, column mapping and prose extraction (sends text to Vertex AI)
python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples --llm

# 4. add the model stage (heavy: pip install -r pipeline/requirements-model.txt, Chronos weights once)
python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples --model --model-pending
```

Reports land in `pipeline/out/`: `.md` for people, `.json` for programs, `.trace.json` (every stage of the run, drawn by the website's **Model pipeline** page) and, with `--pdf`, a PDF.

```bash
# the full demo run: every input type incl. a spoken note, real Gemini (measured fresh) and real Chronos-2, shown on the website
python -m signal_pipeline run --incident sim-flood-rich-s42 pipeline/samples --llm --fresh --model --model-pending --pdf --publish --label "My run"
```

`--publish` copies the trace (and PDF) into `frontend/public/pipeline-runs/` and lists it in `index.json`, so the page offers it. A dry run shows the model this run's own new readings without writing anything (`--no-preview` turns that off). Voice notes are transcribed by Gemini (`--llm`); regenerate the spoken sample with `pipeline/samples/make_voice_note.ps1`.

Useful flags: `--fresh` (ignore the Gemini cache), `--label`, `--pdf`, `--publish [DIR]`, `--no-preview`, `--source "who sent it"`, `--entity` / `--variable` (when a file does not say), `--received-at` (replay old inputs), `--model-at` (judge as known at a time), `--model-provider fixture` (tests only, not the model), `--out`, `--env`.

## Model package

Looked up in this order: `FEELFREE_MODEL_HOME` (the folder that contains `feelfree/`), `<repo>/model/01_model_code`, then the sibling `shaunak models/.../01_model_code`. The bundle is `03_checkpoint/bundle` beside it (or `FEELFREE_BUNDLE`). Download Chronos once with the package's `feelfree/tools/download_chronos.py`; the stage then runs offline.

## Tests

```bash
python -m pytest pipeline/tests -q
```

The integration tests build a throwaway Postgres database from the repository's migrations (needs Docker and `.env`) and drop it afterwards; they never touch your development database. They skip themselves when Docker or the model package is unavailable.

## Layout

| File | Job |
|---|---|
| `judge.py` | what is this input? (rules first, Gemini only if unsure) |
| `readers.py` | tables, series, PDFs, feeds, text, audio placeholders |
| `extraction.py`, `llm.py` | literal claim extraction (rules or Gemini) and the Gemini client (budget, cache) |
| `validate.py`, `vocabulary.py`, `synonyms.json` | registry checks; editable wordings |
| `store.py` | append-only evidence in Postgres (dry-run by default) |
| `model_stage.py`, `model_registry.json` | the model stage and which properties it judges |
| `stt.py` | speech to text with Gemini's native audio (like the KSP platform's AudioExtractor) |
| `trace.py`, `report_pdf.py` | the run trace the website draws, and the PDF report |
| `report.py`, `cli.py`, `run.py` | the readable report and the command |
| `samples/` | fictional sample inputs (regenerate with `make_samples.py`) |
