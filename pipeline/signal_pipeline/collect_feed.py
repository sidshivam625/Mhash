"""One bounded fetch from a registered source into the existing evidence pipeline.

Run this command from a scheduler for the cadence registered in the database. It
does not invent observation times: a successful fetch can still be stale data.
"""
from __future__ import annotations

import socket
import urllib.error
import urllib.request
from dataclasses import dataclass
from datetime import datetime
from pathlib import PurePosixPath
from urllib.parse import urlsplit

from .config import Settings
from .items import RawItem, utcnow


class FeedError(Exception):
    def __init__(self, outcome: str, message: str, status: int | None = None):
        super().__init__(message)
        self.outcome = outcome
        self.status = status


@dataclass(frozen=True)
class Feed:
    dataset_id: int
    dataset_key: str
    title: str
    source_url: str
    allowed_schemes: list[str]
    allowed_hosts: list[str]
    max_payload_bytes: int
    timeout_seconds: int
    min_interval_seconds: int
    quota_per_day: int | None
    adapter_key: str


MAX_FETCH_BYTES = 12 * 1024 * 1024


def validate_destination(feed: Feed) -> None:
    if not isinstance(feed.source_url, str):
        raise FeedError('blocked_destination', 'The configured feed has no URL.')
    url = urlsplit(feed.source_url)
    try:
        port = url.port
    except ValueError as error:
        raise FeedError('blocked_destination', 'The configured feed URL has an invalid port.') from error
    if (url.scheme not in feed.allowed_schemes or url.scheme != 'https'
            or not url.hostname or url.hostname.casefold() not in {h.casefold() for h in feed.allowed_hosts}
            or url.username or url.password or url.fragment or port not in (None, 443)):
        raise FeedError('blocked_destination', 'The configured feed URL is outside its HTTPS destination allowlist.')
    if feed.adapter_key != 'http_auto':
        raise FeedError('skipped', 'This collector supports the http_auto adapter only.')


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):  # noqa: D401
        raise FeedError('blocked_destination', 'The feed redirected to a different destination.', code)


def fetch_bytes(feed: Feed, opener=None) -> bytes:
    validate_destination(feed)
    limit = min(feed.max_payload_bytes, MAX_FETCH_BYTES)
    opener = opener or urllib.request.build_opener(NoRedirect())
    request = urllib.request.Request(feed.source_url, headers={'User-Agent': 'FeelFree-feed-collector/1.0', 'Accept': '*/*'}, method='GET')
    try:
        with opener.open(request, timeout=feed.timeout_seconds) as response:
            status = response.getcode()
            if status != 200:
                raise FeedError('http_error', f'The feed returned HTTP {status}.', status)
            content = response.read(limit + 1)
            if len(content) > limit:
                raise FeedError('size_exceeded', 'The feed exceeded its configured byte limit.', status)
            return content
    except urllib.error.HTTPError as error:
        raise FeedError('rate_limited' if error.code == 429 else 'http_error', f'The feed returned HTTP {error.code}.', error.code) from error
    except (socket.timeout, TimeoutError) as error:
        raise FeedError('timeout', 'The feed timed out.') from error
    except urllib.error.URLError as error:
        raise FeedError('http_error', 'The feed could not be reached.') from error


def load_feed(conn, incident_key: str, dataset_key: str) -> Feed:
    with conn.cursor() as cur:
        cur.execute('''SELECT d.dataset_id,d.dataset_key,d.title,d.source_url,c.allowed_schemes,c.allowed_hosts,
                              c.max_payload_bytes,c.timeout_seconds,c.min_interval_seconds,c.quota_per_day,c.adapter_key
                       FROM core.datasets d JOIN raw.collector_configs c USING(dataset_id)
                       JOIN workspace.incident_feeds f ON f.dataset_id=d.dataset_id
                       JOIN core.incidents i ON i.incident_key=%s
                       WHERE d.dataset_key=%s AND f.incident_id=i.incident_id AND d.active AND c.enabled AND d.data_mode=i.data_mode
                         AND d.update_mode IN ('scheduled','event_driven')''', (incident_key, dataset_key))
        row = cur.fetchone()
    if not row:
        raise FeedError('skipped', 'No enabled registered feed matches this incident and dataset.')
    return Feed(*row)


def check_cadence(conn, feed: Feed) -> None:
    with conn.cursor() as cur:
        cur.execute('''SELECT max(attempt_started_at),count(*) FILTER
                           (WHERE attempt_started_at >= date_trunc('day',ops.server_now()))
                       FROM raw.collection_events WHERE dataset_id=%s''', (feed.dataset_id,))
        last, today = cur.fetchone()
        cur.execute('SELECT ops.server_now()')
        now = cur.fetchone()[0]
    if last and (now - last).total_seconds() < feed.min_interval_seconds:
        raise FeedError('skipped', 'The feed is within its configured minimum interval.')
    if feed.quota_per_day is not None and today >= feed.quota_per_day:
        raise FeedError('skipped', 'The feed reached its configured daily quota.')


def record_failure(conn, feed: Feed, started_at: datetime, error: FeedError) -> None:
    from .db import as_role
    with conn.cursor() as cur:
        with as_role(conn, 'ft_collector'):
            cur.execute('''INSERT INTO raw.collection_events(dataset_id,attempt_started_at,attempt_finished_at,outcome,http_status,
                             error_class,error_detail,adapter_version)
                           VALUES (%s,%s,ops.server_now(),%s,%s,%s,%s,'http-auto-v1')''',
                        (feed.dataset_id, started_at, error.outcome, error.status, type(error).__name__, str(error)[:1000]))
    conn.commit()


def collect_once(settings: Settings, incident_key: str, dataset_key: str, *, llm=None, extractor=None, with_model=False,
                 opener=None):
    """Fetch once; scheduled callers invoke again later. Failed fetches update source health."""
    from .db import connect
    from .run import run
    conn = connect(settings)
    try:
        feed = load_feed(conn, incident_key, dataset_key)
        check_cadence(conn, feed)
        with conn.cursor() as cur:
            cur.execute('SELECT ops.server_now()')
            started = cur.fetchone()[0]
        try:
            data = fetch_bytes(feed, opener)
        except FeedError as error:
            record_failure(conn, feed, started, error)
            raise
        name = PurePosixPath(urlsplit(feed.source_url).path).name or f'{feed.dataset_key}.feed'
        item = RawItem(name, data, feed.title, utcnow(), {'registered_dataset_key': feed.dataset_key, 'source_url': feed.source_url})
        return run(settings, incident_key, [item], commit=True, conn=conn, llm=llm, extractor=extractor,
                   with_model=with_model, model_options={'focus_run': True})
    finally:
        conn.close()
