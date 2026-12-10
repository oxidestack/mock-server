import json
import os
import socket
import struct
import sys
import threading
import time
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import scale  # noqa: E402

RING_FULL = ("2026-12-05 14:11:02 9.2.0 WARNING Log event ring buffer full — dropping log events because they "
             "arrive faster than the single logging thread can record them.")
IN_FLIGHT = ("2026-12-05 14:11:02 9.2.0 WARNING Log event in-flight byte budget reached (95000000 bytes, the larger "
             "of maxEventLogSizeInBytes and a heap-derived cap)")


class LogLosses(unittest.TestCase):
    def test_the_oracle_warnings_name_each_loss(self):
        lines = ["2026-12-05 14:11:01 9.2.0 INFO received request:", RING_FULL, IN_FLIGHT, RING_FULL]
        self.assertEqual(scale.log_losses(lines), ["ring full", "in-flight bytes"])

    def test_a_log_without_them_lost_nothing(self):
        self.assertEqual(scale.log_losses(["2026-12-05 14:11:01 9.2.0 INFO received request:"]), [])


class Agreement(unittest.TestCase):
    def test_a_disagreement_names_what_java_lost(self):
        self.assertEqual(scale.with_losses("status 406/202", ["ring full"]),
                         "status 406/202, java dropped log events (ring full)")

    def test_an_agreement_or_no_loss_is_unchanged(self):
        self.assertEqual(scale.with_losses("yes", ["ring full"]), "yes")
        self.assertEqual(scale.with_losses("-", ["ring full"]), "-")
        self.assertEqual(scale.with_losses("status 406/202", []), "status 406/202")


class ExplainUnmatchedAfterLosses(unittest.TestCase):
    @staticmethod
    def answer(paths):
        return json.dumps({"unmatchedRequestCount": len(paths), "unmatchedRequests": [
            {"method": "GET", "path": p, "timestamp": "2026-12-09 10:00:00.001",
             "closestExpectations": [{"differences": {"path": f"{p} does not match /api/x"}}]} for p in paths]}).encode()

    def test_other_requests_kept_by_a_lossy_log_agree(self):
        a = {"status": 200, "_body": self.answer(["/api/resource1/10", "/api/resource2/11"])}
        b = {"status": 200, "_body": self.answer(["/api/resource1/10", "/api/resource3/12"])}
        self.assertEqual(scale.compare("body", a, b, ["ring full"]), "yes")

    def test_without_a_loss_or_with_another_count_they_differ(self):
        a = {"status": 200, "_body": self.answer(["/api/resource1/10", "/api/resource2/11"])}
        b = {"status": 200, "_body": self.answer(["/api/resource1/10", "/api/resource3/12"])}
        self.assertTrue(scale.compare("body", a, b).startswith("differs"))
        c = {"status": 200, "_body": self.answer(["/api/resource1/10"])}
        self.assertTrue(scale.compare("body", a, c, ["ring full"]).startswith("differs"))


class StallingDashboard:
    """A fake dashboard server: completes the handshake, then sends the head of a frame and goes silent."""

    def __init__(self, whole_frames=0):
        self.srv = socket.create_server(("127.0.0.1", 0))
        self.port = self.srv.getsockname()[1]
        self.whole, self.conns = whole_frames, []
        threading.Thread(target=self._accept, daemon=True).start()

    def _accept(self):
        while True:
            try:
                c, _ = self.srv.accept()
            except OSError:
                return
            self.conns.append(c)
            threading.Thread(target=self._serve, args=(c,), daemon=True).start()

    def _serve(self, c):
        try:
            c.recv(4096)
            c.sendall(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n")
            for _ in range(self.whole):
                c.sendall(b"\x81\x02{}")
            c.sendall(b"\x81\x7f" + struct.pack("!Q", 89_000_000) + b"{" * 1000)  # the rest never comes
        except OSError:
            pass

    def close(self):
        self.srv.close()
        for c in self.conns:
            c.close()


class StalledServer(unittest.TestCase):
    def setUp(self):
        self.fake = StallingDashboard()
        self.addCleanup(self.fake.close)

    def test_a_first_frame_that_stops_mid_frame_times_out(self):
        t0 = time.monotonic()
        a = scale.dash_first_frame(self.fake.port, 1.0)
        self.assertEqual(a.status, "TIMEOUT")
        self.assertLess(time.monotonic() - t0, 3)

    def test_five_stalled_dashboards_share_one_budget(self):
        t0 = time.monotonic()
        a = scale.dash_session(5)(self.fake.port, 1.0)
        self.assertEqual(a.status, "TIMEOUT")
        self.assertIn("5 of 5", a.error)
        self.assertLess(time.monotonic() - t0, 3)  # not 5 x 1 s

    def test_a_whole_frame_still_counts_before_a_later_stall(self):
        fake = StallingDashboard(whole_frames=1)
        self.addCleanup(fake.close)
        a = scale.dash_first_frame(fake.port, 2.0)
        self.assertEqual(a.status, 200)

    def test_a_reader_stalled_mid_frame_ends_by_itself(self):
        ws = scale.Ws(self.fake.port, timeout=0.5)
        self.addCleanup(ws.close)
        ws.send("{}")
        ws.reader.join(3)
        self.assertFalse(ws.reader.is_alive())
        self.assertTrue(ws.closed)
        self.assertIn("timed out", ws.error)


if __name__ == "__main__":
    unittest.main()
