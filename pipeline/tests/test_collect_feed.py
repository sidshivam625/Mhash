"""Registered feed boundary: only configured HTTPS bytes enter the evidence pipeline."""
from __future__ import annotations

import io
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1]))
from signal_pipeline.collect_feed import Feed, FeedError, fetch_bytes, validate_destination  # noqa: E402


def feed(**changes):
    values = dict(dataset_id=1, dataset_key='test-feed', title='Test feed', source_url='https://reports.example.org/feed.xml',
                  allowed_schemes=['https'], allowed_hosts=['reports.example.org'], max_payload_bytes=10,
                  timeout_seconds=5, min_interval_seconds=30, quota_per_day=100, adapter_key='http_auto')
    values.update(changes)
    return Feed(**values)


class Response(io.BytesIO):
    def getcode(self):
        return 200


class Opener:
    def __init__(self, data):
        self.data = data
        self.request = None

    def open(self, request, timeout):
        self.request = request
        assert timeout == 5
        return Response(self.data)


class CollectorTests(unittest.TestCase):
    def test_registered_https_feed_fetch_is_bounded(self):
        opener = Opener(b'<rss/>')
        self.assertEqual(fetch_bytes(feed(), opener), b'<rss/>')
        self.assertEqual(opener.request.full_url, 'https://reports.example.org/feed.xml')
        with self.assertRaisesRegex(FeedError, 'byte limit') as error:
            fetch_bytes(feed(), Opener(b'01234567890'))
        self.assertEqual(error.exception.outcome, 'size_exceeded')

    def test_unregistered_destinations_never_open(self):
        urls = ('http://reports.example.org/feed.xml', 'https://elsewhere.example.org/feed.xml',
                'https://reports.example.org:8443/feed.xml', 'https://user:pass@reports.example.org/feed.xml',
                'https://reports.example.org/feed.xml#private')
        for url in urls:
            with self.subTest(url=url), self.assertRaises(FeedError) as error:
                validate_destination(feed(source_url=url))
            self.assertEqual(error.exception.outcome, 'blocked_destination')

    def test_only_the_registered_adapter_is_accepted(self):
        with self.assertRaises(FeedError) as error:
            validate_destination(feed(adapter_key='noop'))
        self.assertEqual(error.exception.outcome, 'skipped')


if __name__ == '__main__':
    unittest.main()
