import json
import os
import sys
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


if __name__ == "__main__":
    unittest.main()
