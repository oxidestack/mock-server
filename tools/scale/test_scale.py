import json
import os
import socket
import struct
import sys
import threading
import time
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import gate  # noqa: E402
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


MB = 2 ** 20


def side(peak_mb, steps, responsive="yes"):
    return {"peak": peak_mb * MB, "responsive": responsive,
            "steps": [{"name": n, "status": st, "seconds": t} for n, st, t in steps]}


def result(java, rs, agree=None, case="c"):
    return {"case": case, "java": java, "rs": rs, "agree": agree or ["yes"] * len(java["steps"])}


POLICY = {"defaults": {"time_ratio": 1.5, "time_gap_s": 0.2, "peak_ratio": 1.25, "peak_gap_mb": 48, "retries": 2},
          "groups": 2, "cases": {"c": {}, "d": {"time_ratio": 3}, "e": {}, "f": {}}, "exceptions": []}


def with_exceptions(*exc):
    return dict(POLICY, exceptions=list(exc))


class GateEvaluation(unittest.TestCase):
    def test_faster_and_lighter_passes(self):
        r = result(side(500, [("import", 200, 4.0)]), side(100, [("import", 200, 1.0)]))
        self.assertEqual(gate.evaluate(POLICY, r), [])

    def test_slower_beyond_the_ratio_and_the_gap_fails(self):
        r = result(side(100, [("import", 200, 2.0)]), side(100, [("import", 200, 3.5)]))
        self.assertEqual([(s, c) for s, c, _ in gate.evaluate(POLICY, r)], [("import", "time")])

    def test_runner_noise_inside_the_ratio_passes(self):
        r = result(side(100, [("import", 200, 2.0)]), side(100, [("import", 200, 2.9)]))  # 1.45x
        self.assertEqual(gate.evaluate(POLICY, r), [])

    def test_a_tiny_step_is_noise_whatever_its_ratio(self):
        r = result(side(100, [("get", 200, 0.02)]), side(100, [("get", 200, 0.15)]))  # 7.5x, 0.13 s
        self.assertEqual(gate.evaluate(POLICY, r), [])

    def test_heavier_beyond_the_ratio_and_the_gap_fails(self):
        r = result(side(400, [("import", 200, 1.0)]), side(600, [("import", 200, 1.0)]))
        self.assertEqual([(s, c) for s, c, _ in gate.evaluate(POLICY, r)], [("*", "peak")])

    def test_a_small_process_may_double(self):
        r = result(side(20, [("import", 200, 1.0)]), side(40, [("import", 200, 1.0)]))
        self.assertEqual(gate.evaluate(POLICY, r), [])

    def test_a_case_overrides_the_ratio(self):
        r = result(side(100, [("s", 200, 2.0)]), side(100, [("s", 200, 5.0)]), case="d")
        self.assertEqual(gate.evaluate(POLICY, r), [])

    def test_differing_answers_fail(self):
        r = result(side(100, [("retrieve", 200, 1.0)]), side(100, [("retrieve", 200, 1.0)]), ["812/1288 same"])
        self.assertEqual([(s, c) for s, c, _ in gate.evaluate(POLICY, r)], [("retrieve", "agree")])

    def test_a_difference_the_oracle_caused_by_dropping_log_events_is_not_ours(self):
        r = result(side(100, [("recorded", 200, 1.0)]), side(100, [("recorded", 200, 1.0)]),
                   ["225/3918 same (2514 vs 3918), java dropped log events (ring full)"])
        self.assertEqual(gate.evaluate(POLICY, r), [])

    def test_a_step_ours_did_not_answer_fails(self):
        r = result(side(100, [("import", 200, 1.0)]), side(100, [("import", "TIMEOUT", 300.0)]), ["status 200/TIMEOUT"])
        self.assertEqual([(s, c) for s, c, _ in gate.evaluate(POLICY, r)], [("import", "status")])

    def test_ours_dead_afterwards_fails(self):
        r = result(side(100, [("import", 200, 1.0)]), side(100, [("import", 200, 1.0)], "dead (OOM)"))
        self.assertEqual([(s, c) for s, c, _ in gate.evaluate(POLICY, r)], [("*", "responsive")])

    def test_a_side_that_did_not_run_fails(self):
        self.assertEqual(gate.evaluate(POLICY, result(side(1, [("s", 200, 1)]), None, ["-"]))[0][1], "status")

    def test_a_step_java_did_not_answer_has_no_time_to_compare(self):
        r = result(side(100, [("idle", "TIMEOUT", 300.0)]), side(100, [("idle", 200, 10.0)]), ["status TIMEOUT/200"])
        self.assertEqual([c for _, c, _ in gate.evaluate(POLICY, r)], ["agree"])  # and no `time`

    def test_a_listed_exception_allows_its_row_only(self):
        pol = with_exceptions({"case": "c", "step": "idle", "check": "agree", "reason": "java stalls"})
        r = result(side(100, [("idle", "TIMEOUT", 300.0), ("other", 200, 1.0)]),
                   side(100, [("idle", 200, 10.0), ("other", 200, 1.0)]), ["status TIMEOUT/200", "differs 1/2 B"])
        self.assertEqual([(s, c) for s, c, _ in gate.evaluate(pol, r)], [("other", "agree")])
        self.assertEqual(gate.known(pol, [r]), ["c/idle [agree] allowed: java stalls (answers differ: status "
                                                "TIMEOUT/200)"])

    def test_a_case_wide_exception_names_no_step(self):
        pol = with_exceptions({"case": "c", "check": "peak", "reason": "why"})
        r = result(side(400, [("s", 200, 1.0)]), side(900, [("s", 200, 1.0)]))
        self.assertEqual(gate.evaluate(pol, r), [])


class GatePolicy(unittest.TestCase):
    def test_groups_deal_the_cases_round_robin(self):
        self.assertEqual(gate.groups(POLICY), ["c,e", "d,f"])

    def test_the_committed_policy_names_known_cases_each_with_its_reason(self):
        pol = gate.load()
        for name, entry in pol["cases"].items():
            self.assertIn(name, scale.CASES)
            self.assertTrue(entry["why"], name)
        self.assertEqual(sorted(",".join(gate.groups(pol)).split(",")), sorted(pol["cases"]))

    def test_an_exception_needs_a_gate_case_and_a_reason(self):
        import tempfile
        for exc in ({"case": "nope", "check": "agree", "reason": "r"}, {"case": "c", "check": "agree", "reason": ""},
                    {"case": "c", "check": "speed", "reason": "r"}):
            with tempfile.NamedTemporaryFile("w", suffix=".json") as f:
                json.dump(dict(POLICY, exceptions=[exc]), f)
                f.flush()
                with self.assertRaises(ValueError):
                    gate.load(f.name)


class GateRetries(unittest.TestCase):
    slow = result(side(100, [("s", 200, 1.0)]), side(100, [("s", 200, 5.0)]))
    fine = result(side(100, [("s", 200, 1.0)]), side(100, [("s", 200, 0.5)]))

    def run_gate(self, attempts):
        queue, failed = list(attempts), []
        res = scale.gate_case(POLICY, queue.pop(0), lambda: queue.pop(0), failed)
        return res, failed, queue

    def test_a_slow_attempt_followed_by_a_good_one_passes(self):
        res, failed, left = self.run_gate([self.slow, self.fine])
        self.assertIs(res, self.fine)
        self.assertEqual(failed, [])
        self.assertEqual(left, [])

    def test_a_case_that_fails_every_attempt_fails_the_gate(self):
        res, failed, left = self.run_gate([self.slow] * 3)
        self.assertEqual(len(failed), 2)  # the header and the row
        self.assertIn("c/s [time]", failed[1])
        self.assertEqual(left, [])  # 1 + 2 retries, no more

    def test_a_passing_case_is_not_run_again(self):
        _, failed, left = self.run_gate([self.fine, self.slow])
        self.assertEqual((failed, len(left)), ([], 1))


if __name__ == "__main__":
    unittest.main()
