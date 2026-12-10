"""The scale gate: which cases of `scale.py` run in CI, and when a row of their results fails it.

`scale.py --gate` runs the cases `gate.json` lists against the oracle and our image and exits 1 when ours is slower
or heavier than the oracle beyond the policy's margins, or answers differently, on any row that is not a listed
exception. Ratios and not absolute times, because a runner's speed moves both sides together; a gap floor under each
ratio, because a step of a few milliseconds has a ratio of noise; and a failing case is run again (`retries`), because
the oracle's own times vary about 2x between runs: a case fails the gate only when every attempt fails.

The pure part lives here (policy, grouping, evaluation) so tests can drive it with hand-made results; the retry loop
is `scale.main`'s.
"""

import json
import os

POLICY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gate.json")
BAD = ("FAIL", "TIMEOUT", "ERROR")  # statuses of a step that did not answer
# What scale.with_losses appends to a disagreement on a case where the oracle dropped log events (its ring was full):
# its answers then rest on the entries its logging thread kept, and ours, which drops none, cannot agree with them.
JAVA_LOSS = "java dropped log events"
CHECKS = ("status", "agree", "time", "peak", "responsive")


def load(path=POLICY):
    with open(path) as f:
        pol = json.load(f)
    d = pol["defaults"]
    for key in ("time_ratio", "time_gap_s", "peak_ratio", "peak_gap_mb", "retries"):
        if key not in d:
            raise ValueError(f"gate policy: defaults.{key} missing")
    for e in pol.get("exceptions", []):
        if e["case"] not in pol["cases"]:
            raise ValueError(f"gate policy: exception for {e['case']}, which is not a gate case")
        if e["check"] not in CHECKS or not e.get("reason"):
            raise ValueError(f"gate policy: exception {e} needs a check of {CHECKS} and a reason")
    return pol


def limits(pol, case):
    """The margins of a case: the defaults, overridden by the case's own entry."""
    d = dict(pol["defaults"])
    d.update({k: v for k, v in pol["cases"].get(case, {}).items() if k in d})
    return d


def groups(pol):
    """The gate's cases dealt round-robin into `pol["groups"]` groups (each runs on its own runner), as the
    comma-separated lists scale.yml's matrix takes. Round-robin so the big imports at the head of the list do not
    share a runner."""
    n = max(1, min(pol["groups"], len(pol["cases"])))
    names = list(pol["cases"])
    return [",".join(names[i::n]) for i in range(n)]


def excepted(pol, case, step, check):
    """The reason a row's check is a known exception, or None. An exception names a step or `*` for the case."""
    for e in pol.get("exceptions", []):
        if e["case"] == case and e["check"] == check and e.get("step", "*") in ("*", step):
            return e["reason"]
    return None


def evaluate(pol, result):
    """The violations of one case's result (one entry of scale.py's results): a list of `(step, check, text)`."""
    case, j, s = result["case"], result["java"], result["rs"]
    lim = limits(pol, case)
    found = []

    def add(step, check, text):
        if not excepted(pol, case, step, check):
            found.append((step, check, text))

    if not j or not s:
        add("*", "status", "a side did not run")
        return found
    if s.get("responsive") != "yes":
        add("*", "responsive", f"ours is not responsive afterwards: {s.get('responsive')}")
    jp, sp = j.get("peak"), s.get("peak")
    if jp and sp and sp > lim["peak_ratio"] * jp and sp - jp > lim["peak_gap_mb"] * 1024 * 1024:
        add("*", "peak", f"peak {sp / 2**20:.0f} MiB against Java's {jp / 2**20:.0f} MiB ({sp / jp:.2f}x, "
                         f"limit {lim['peak_ratio']}x)")
    agree = result.get("agree") or []
    for i, js in enumerate(j["steps"]):
        ss = s["steps"][i] if i < len(s["steps"]) else None
        if ss is None:
            continue
        name = js["name"]
        if ss["status"] in BAD:
            add(name, "status", f"ours: {ss['status']}{' ' + ss['error'] if ss.get('error') else ''}")
            continue
        if i < len(agree) and agree[i] not in ("yes", "-") and JAVA_LOSS not in agree[i]:
            add(name, "agree", f"answers differ: {agree[i]}")
        jt, st = js.get("seconds"), ss.get("seconds")
        if js["status"] in BAD or jt is None or st is None:
            continue  # the oracle did not answer: no time to compare
        if st > lim["time_ratio"] * jt and st - jt > lim["time_gap_s"]:
            add(name, "time", f"{st:.2f} s against Java's {jt:.2f} s ({st / jt:.2f}x, limit {lim['time_ratio']}x)")
    return found


def report(pol, result, violations, attempt, attempts):
    """The lines a failing attempt prints."""
    lines = [f"gate: {result['case']} failed attempt {attempt} of {attempts}"]
    for step, check, text in violations:
        lines.append(f"  {result['case']}/{step} [{check}]: {text}")
    return lines


def known(pol, results):
    """The exceptions the results met: the rows whose check would have failed, for the run's summary."""
    out = []
    for r in results:
        if not (r["java"] and r["rs"]):
            continue
        bare = {"defaults": pol["defaults"], "cases": pol["cases"], "exceptions": []}
        for step, check, text in evaluate(bare, r):
            why = excepted(pol, r["case"], step, check)
            if why:
                out.append(f"{r['case']}/{step} [{check}] allowed: {why} ({text})")
    return out
