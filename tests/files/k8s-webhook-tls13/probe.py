#!/usr/bin/env python3
"""Records tests/files/k8s-webhook-tls13/second_hello.txt and key_shares.txt from the mockserver-webhook image (the oracle:
ORACLE_WEBHOOK_IMAGE of oracle.env) serving a DSA pair, with hand-made TLS 1.3 ClientHellos:

    probe.py <port> > tests/files/k8s-webhook-tls13/second_hello.txt
    probe.py <port> key_shares > tests/files/k8s-webhook-tls13/key_shares.txt

One line per case: `<kind> <dimensions> => <outcome>`. `first` cases send one ClientHello; `second` cases send a first
ClientHello that gets a HelloRetryRequest (no key share, session id 0x11 * 32, random 0x22 * 32, suite 0x1302), then a
ChangeCipherSpec and the second ClientHello the dimensions describe. The outcome is the alert's description, or `flight`
with the ServerHello's suite and session id and the record lengths. tests/upstream/k8s_webhook_dsa.rs builds the same
ClientHellos (`MatrixHello`) and compares.

Dimensions: ck cookie (none, echo of the HelloRetryRequest's, other, empty, raw1: extension data of one byte, trunc:
a length prefix past the data), sh key shares (usable: x25519, other: x448, empty list, absent extension, unknown: group
99, both: group 99 then x25519), sc signature scheme (ok: rsa_pss_rsae_sha256, bad: rsa_pkcs1_sha256), su suite (same:
1302, other: 1301, none: 1304), gr supported_groups (29, empty, 99), rn random (same, other), sd session id (same, other, empty).

A key_shares.txt line is `<name> <flags> <extension> => <records>`: the `key_share` extension's data in hex, a run of n
equal bytes written `xx*n`, pieces joined by `+`; flags are `-` or a comma-separated list of second (sent after a
HelloRetryRequest), scheme (rsa_pkcs1_sha256), suite (none in common), cookie (9 bytes), cookie-cut, cookie-empty and
groups-empty; the records are those the server sends, an alert as `alert<description>`, another one as its length.
"""
import socket, struct, sys, time

port = int(sys.argv[1])


def ext(k, d): return struct.pack(">HH", k, len(d)) + d
def sized(b): return struct.pack(">H", len(b)) + b
def lst(items): return b"".join(struct.pack(">H", i) for i in items)


SHARES = {
    "usable": [(29, b"\x01" * 32)],
    "other": [(30, b"\x01" * 56)],
    "empty": [],
    "absent": None,
    "unknown": [(99, b"a")],
    "both": [(99, b"a"), (29, b"\x01" * 32)],
}
GROUPS = {"29": [29], "empty": [], "99": [99]}
SUITES = {"same": 0x1302, "other": 0x1301, "none": 0x1304}
SCHEMES = {"ok": 0x0804, "bad": 0x0401}
SIDS = {"same": b"\x11" * 32, "other": b"\x44" * 32, "empty": b""}
RANDOMS = {"same": 0x22, "other": 0x33}


def hello(d, issued):
    e = ext(0x2B, bytes([2, 3, 4])) + ext(0x0A, sized(lst(GROUPS[d["gr"]]))) + ext(0x0D, sized(lst([SCHEMES[d["sc"]]])))
    shares = SHARES[d["sh"]]
    if shares is not None:
        e += ext(0x33, sized(b"".join(struct.pack(">H", g) + sized(s) for g, s in shares)))
    ck = d["ck"]
    if ck == "echo": e += ext(0x2C, sized(issued))
    elif ck == "other": e += ext(0x2C, sized(b"\x00" * 99))
    elif ck == "empty": e += ext(0x2C, sized(b""))
    elif ck == "raw1": e += ext(0x2C, b"\x00")
    elif ck == "trunc": e += ext(0x2C, b"\x00\x05abc")
    sid = SIDS[d["sd"]]
    b = b"\x03\x03" + bytes([RANDOMS[d["rn"]]]) * 32 + bytes([len(sid)]) + sid + sized(lst([SUITES[d["su"]]])) + bytes([1, 0]) + sized(e)
    m = bytes([1]) + len(b).to_bytes(3, "big") + b
    return b"\x16\x03\x01" + struct.pack(">H", len(m)) + m


def read_all(s, seconds=4, idle=1):
    # an idle second ends the read: a HelloRetryRequest leaves the server waiting for the second ClientHello
    s.settimeout(idle)
    got, t = b"", time.time()
    try:
        while time.time() - t < seconds:
            c = s.recv(4096)
            if not c: break
            got += c
    except Exception:
        pass
    return got


def outcome(got):
    recs, r = [], got
    while len(r) >= 5:
        n = struct.unpack(">H", r[3:5])[0]
        recs.append((r[0], n, r[5:5 + n]))
        r = r[5 + n:]
    if recs and recs[-1][0] == 21 and recs[-1][1] == 2 and recs[0][0] == 21:
        return f"alert {recs[-1][2][1]}"
    if recs and recs[0][0] == 22:
        b = recs[0][2][4:]
        sl = b[34]
        tail = ",".join(str(n) for _, n, _ in recs)
        if b[2:34] == bytes.fromhex("cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c"):
            return f"retry {tail}"
        return f"flight suite={b[35 + sl:37 + sl].hex()} sid={b[35:35 + sl].hex()[:2]}/{sl} {tail}"
    return "other " + ",".join(f"{k}/{n}" for k, n, _ in recs)


def first_hello_cases():
    for ck in ["none", "other", "empty", "raw1", "trunc"]:
        for sh in SHARES:
            for sc in SCHEMES:
                for su in ["same", "none"]:
                    for gr in GROUPS:
                        yield dict(ck=ck, sh=sh, sc=sc, su=su, gr=gr, rn="same", sd="same")


def second_hello_cases():
    for ck in ["none", "echo", "other", "empty", "raw1", "trunc"]:
        for sh in SHARES:
            for sc in SCHEMES:
                for su in SUITES:
                    for gr in GROUPS:
                        yield dict(ck=ck, sh=sh, sc=sc, su=su, gr=gr, rn="same", sd="same")
    for ck in ["none", "echo", "other"]:
        for sh in ["usable", "empty", "absent"]:
            for su in ["same", "other"]:
                for rn, sd in [("other", "same"), ("same", "other"), ("same", "empty"), ("other", "other")]:
                    yield dict(ck=ck, sh=sh, sc="ok", su=su, gr="29", rn=rn, sd=sd)


FIRST = dict(ck="none", sh="empty", sc="ok", su="same", gr="29", rn="same", sd="same")


def run(kind, d):
    s = socket.create_connection(("127.0.0.1", port))
    s.settimeout(4)
    if kind == "first":
        s.sendall(hello(d, b""))
        return outcome(read_all(s))
    s.sendall(hello(FIRST, b""))
    first = b""
    while len(first) < 5 + 193 + 6:
        c = s.recv(4096)
        if not c: break
        first += c
    body = first[9:]
    at = 2 + 32 + 1 + body[34] + 2 + 1
    rest, end = at + 2, at + 2 + struct.unpack(">H", body[at:at + 2])[0]
    issued = b""
    while rest < end:
        k, n = struct.unpack(">HH", body[rest:rest + 4])
        if k == 0x2C: issued = body[rest + 6:rest + 4 + n]
        rest += 4 + n
    s.sendall(b"\x14\x03\x03\x00\x01\x01" + hello(d, issued))
    got = read_all(s)
    s.close()
    return outcome(got)


# ---- key_shares.txt: how the key shares are read ----

P25519 = 2**255 - 19
P448 = 2**448 - 2**224 - 1


def le(value, size): return value.to_bytes(size, "little")
def entry(group, share): return struct.pack(">H", group) + sized(share)
def shares_of(*entries): return sized(b"".join(entries))


def share_cases():
    '''(name, flags, extension data)'''
    p, q = P25519, P448
    numbers = [("p", p, 32), ("p-1", p - 1, 32), ("p+1", p + 1, 32), ("p+2", p + 2, 32), ("2p", 2 * p, 32), ("2p+1", 2 * p + 1, 32),
               ("2^255", 2**255, 32), ("3p-33", 3 * p, 33), ("p+2^256-33", p + 2**256, 33), ("multiple-1000", p * (2**7000 + 5), 1000),
               ("one-1", 1, 1), ("one-40", 1, 40), ("zero-40", 0, 40), ("nine-1", 9, 1)]
    for name, value, size in numbers:
        yield f"x25519-{name}", "-", shares_of(entry(29, le(value, size)))
    numbers = [("p", q, 56), ("p-1", q - 1, 56), ("p+1", q + 1, 56), ("p+2", q + 2, 56), ("2p-57", 2 * q, 57), ("3p-57", 3 * q, 57),
               ("p+2^448-57", q + 2**448, 57), ("multiple-200", q * (2**1000 + 5), 200), ("one-1", 1, 1), ("zero-60", 0, 60), ("five-1", 5, 1)]
    for name, value, size in numbers:
        yield f"x448-{name}", "-", shares_of(entry(30, le(value, size)))
    # the x25519 half of a hybrid share, after an ML-KEM-768 key of zeros (which decodes)
    ek = bytes(1184)
    for name, value in [("zero", 0), ("one", 1), ("p-1", P25519 - 1), ("p", p), ("p+2", p + 2), ("2p", 2 * p), ("2p+1", 2 * p + 1), ("2^255", 2**255), ("nine", 9)]:
        yield f"hybrid-{name}", "-", shares_of(entry(0x11EC, ek + le(value, 32)))
    for size in [100, 1184, 1185, 1215, 1216, 1217, 1300]:
        yield f"hybrid-length-{size}", "-", shares_of(entry(0x11EC, (ek + b"\x09" * 200)[:size]))
    yield "hybrid-bad-key", "-", shares_of(entry(0x11EC, b"\xff" * 1152 + bytes(32) + le(9, 32)))
    good, low = entry(29, le(9, 32)), entry(0x11EC, bytes(1216))
    # a NIST curve's point by its length (off the curve here: the alert follows the ServerHello when it is read at all)
    for group, size in [(23, 65), (24, 97), (25, 133)]:
        for extra in [-1, 0, 1, 2]:
            yield f"point-{group}-{size + extra}", "-", shares_of(entry(group, (b"\x04" + b"\x01" * size * 2)[:size + extra]))
        yield f"point-{group}-compressed-second", "-", shares_of(good, entry(group, b"\x02" + b"\x01" * (size // 2)))
    compressed = entry(23, b"\x02" + b"\x01" * 32)
    off = entry(23, b"\x04" + b"\x01" * 64)
    unknown_empty, hybrid_short = entry(99, b""), entry(0x11EC, b"\x01" * 100)
    ffdhe_one, zero = entry(256, b"\x01"), entry(29, bytes(32))
    for name, entries in [
        ("unknown-empty-second", [good, unknown_empty]), ("unknown-empty-first", [unknown_empty, good]),
        ("x25519-empty-second", [good, entry(29, b"")]), ("x448-empty-second", [good, entry(30, b"")]),
        ("compressed-first", [compressed, good]), ("point-1-second", [good, entry(23, b"\x04\x01")]),
        ("off-second", [good, off]), ("off-first", [off, good]), ("hybrid-short-second", [good, hybrid_short]),
        ("hybrid-short-first", [hybrid_short, good]), ("hybrid-low-second", [good, low]), ("hybrid-low-first", [low, good]),
        ("ffdhe-one-second", [good, ffdhe_one]), ("ffdhe-one-first", [ffdhe_one, good]), ("zero-first", [zero, good]),
        ("zero-second", [good, zero]), ("good-twice", [good, good]), ("unknown-second", [good, entry(99, b"abc")]),
        ("unknown-then-compressed", [entry(99, b"a"), compressed]),
    ]:
        yield name, "-", shares_of(*entries)
    g = good
    structure = {
        "list-length-short": struct.pack(">H", len(g) - 1) + g, "list-length-long": struct.pack(">H", len(g) + 1) + g,
        "list-trailing-byte": sized(g) + b"\x00", "list-trailing-entry": sized(g) + g, "entry-cut-in-group": sized(g + b"\x00"),
        "entry-cut-in-length": sized(g + b"\x00\x1d\x00"), "entry-cut-in-share": sized(g + b"\x00\x1d\x00\x05ab"),
        "extension-empty": b"", "extension-one-byte": b"\x00", "list-empty-trailing": b"\x00\x00\x00",
    }
    for name, data in structure.items():
        yield name, "-", data
    # which alert wins, on a first and a second ClientHello
    defects = {"empty": shares_of(good, unknown_empty), "compressed": shares_of(good, compressed), "cut": structure["entry-cut-in-share"],
               "length": structure["list-trailing-byte"], "off": shares_of(off, good)}
    for name, data in defects.items():
        for flag in ["scheme", "cookie", "cookie-cut", "cookie-empty", "suite", "groups-empty"]:
            yield f"order-{name}-{flag}", flag, data
        for flag in ["-", "scheme", "cookie", "cookie-cut", "cookie-empty", "suite", "groups-empty"]:
            yield f"order-{name}-second-{'echo' if flag == '-' else flag}", "second" if flag == "-" else f"second,{flag}", data
    yield "hybrid-low-scheme", "scheme", shares_of(low)
    yield "hybrid-low-suite", "suite", shares_of(low)


def share_hello(flags, data, issued):
    cookie = {"cookie": sized(b"x" * 9), "cookie-cut": b"\x00\x05a", "cookie-empty": sized(b"")}
    extensions = ext(0x2B, bytes([2, 3, 4])) + ext(0x0A, sized(lst([] if "groups-empty" in flags else [29, 30, 23, 24, 25, 0x11EC, 256])))
    extensions += ext(0x0D, sized(lst([0x0401 if "scheme" in flags else 0x0804]))) + ext(0x33, data)
    chosen = next((cookie[f] for f in flags if f in cookie), None)
    # a second ClientHello with no other cookie echoes the one the retry issued
    if chosen is None and issued: chosen = sized(issued)
    if chosen is not None: extensions += ext(0x2C, chosen)
    suite = 0x1304 if "suite" in flags else 0x1302
    body = b"\x03\x03" + b"\x22" * 32 + bytes([32]) + b"\x11" * 32 + sized(lst([suite])) + bytes([1, 0]) + sized(extensions)
    message = bytes([1]) + len(body).to_bytes(3, "big") + body
    return b"\x16\x03\x01" + struct.pack(">H", len(message)) + message


def records(got):
    out = []
    while len(got) >= 5:
        n = struct.unpack(">H", got[3:5])[0]
        out.append(f"alert{got[6]}" if got[0] == 21 else str(n))
        got = got[5 + n:]
    return ",".join(out)


def packed(data):
    '''hex, a run of 16 or more equal bytes as xx*n'''
    pieces, plain, at = [], b"", 0
    while at < len(data):
        end = at
        while end < len(data) and data[end] == data[at]: end += 1
        if end - at >= 16:
            if plain: pieces.append(plain.hex())
            pieces.append(f"{data[at]:02x}*{end - at}")
            plain = b""
        else:
            plain += data[at:end]
        at = end
    if plain: pieces.append(plain.hex())
    return "+".join(pieces) or "-"


def run_share(flags, data):
    s = socket.create_connection(("127.0.0.1", port))
    s.settimeout(30)
    issued = b""
    if "second" in flags:
        s.sendall(share_hello([], shares_of(), b""))
        first = b""
        while len(first) < 5 + 193 + 6:
            c = s.recv(4096)
            if not c: break
            first += c
        body = first[9:]
        at = 2 + 32 + 1 + body[34] + 2 + 1
        rest, end = at + 2, at + 2 + struct.unpack(">H", body[at:at + 2])[0]
        while rest < end:
            k, n = struct.unpack(">HH", body[rest:rest + 4])
            if k == 0x2C: issued = body[rest + 6:rest + 4 + n]
            rest += 4 + n
        s.sendall(b"\x14\x03\x03\x00\x01\x01")
    s.sendall(share_hello(flags, data, issued))
    # every case here ends with the server closing; a loaded machine's JVM can stay silent for seconds first
    got = read_all(s, seconds=60, idle=30)
    s.close()
    return records(got)


if sys.argv[2:] == ["key_shares"]:
    for name, flags, data in share_cases():
        print(f"{name} {flags} {packed(data)} => {run_share(flags.split(','), data)}", flush=True)
    sys.exit(0)

for kind, cases in [("first", first_hello_cases()), ("second", second_hello_cases())]:
    for d in cases:
        name = " ".join(f"{k}={v}" for k, v in d.items())
        print(f"{kind} {name} => {run(kind, d)}", flush=True)
