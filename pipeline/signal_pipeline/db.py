"""Database access. Connect once as the owner (like the simulator and engine), then do every write as the narrow database role
that is meant to do it, so the database itself refuses anything outside that role's grants.

    ft_admin      register sources: organisations, datasets, alias candidates
    ft_collector  write evidence: raw objects, records, claims
    ft_engine     write judgements: assessments, predictions, comparisons
"""
from __future__ import annotations

from contextlib import contextmanager

import psycopg2

from .config import Settings

ROLES = {'ft_admin', 'ft_collector', 'ft_engine', 'ft_analyst'}


def connect(settings: Settings):
    return psycopg2.connect(host=settings.db_host, port=settings.db_port, dbname=settings.db_name,
                            user=settings.db_user, password=settings.db_password, connect_timeout=8)


@contextmanager
def as_role(conn, role: str):
    """Run a block as a narrow role inside the current transaction (SET LOCAL ROLE ... RESET ROLE)."""
    if role not in ROLES:
        raise ValueError(f'unknown database role {role}')
    with conn.cursor() as cur:
        cur.execute(f'SET LOCAL ROLE {role}')
    try:
        yield
    except BaseException:
        raise                                   # the transaction is aborted; the caller rolls back, and the real error must not be masked
    else:
        with conn.cursor() as cur:
            cur.execute('RESET ROLE')


def server_now(conn):
    with conn.cursor() as cur:
        cur.execute('SELECT ops.server_now()')
        return cur.fetchone()[0]
