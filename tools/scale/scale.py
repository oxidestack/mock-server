#!/usr/bin/env python3
"""Run control-plane operations at real-project sizes against our server and the Java oracle.

Each case runs on both servers under the same conditions: a fresh arm64 container per server and case, the same
`--memory` and `--cpus` limits, a random local port. Per measured step it reports the answer's status and time, the
container's CPU time (the Docker Engine API's `cpu_stats`, read before and after the step), the peak memory during
the case (the Engine API's memory usage minus inactive file pages, as `docker stats` shows it, sampled every 100 ms),
whether the server still answers `PUT /mockserver/status` within 2 s afterwards, and whether the two answers agree
once ids and timestamps are masked. Every container it starts is removed, on success, failure, timeout or Ctrl-C.

Inputs are public documents fetched at pinned URLs into the inputs cache and checked against their sha256, or
synthetic documents generated here deterministically. See README.md.

Standard library only.
"""

import argparse
import collections
import http.client
import json
import os
import re
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
import hashlib
import shutil
import base64
import struct
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gate  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
DEFAULT_DIR = os.path.join(os.path.expanduser("~"), ".heavy", "mock-server-scale")
DEFAULT_IMAGE = "quay.io/oxidestack/mock-server:9.2.0"
PREFIX = "mock-server-scale"

# ---------------------------------------------------------------------------------------------------------------
# Inputs: public documents at pinned URLs.

INPUTS = {
    "github-rest.json": (
        "https://raw.githubusercontent.com/github/rest-api-description/1a0299db2bb18ac99a6321d1211d9da8664a9dba/"
        "descriptions/api.github.com/api.github.com.json",
        "6eb826da17b3cdafa6612c46ef8195a44288b731b755b52031191cc6f23dd171",
        "MIT, github/rest-api-description",
    ),
    "stripe-spec3.json": (
        "https://raw.githubusercontent.com/stripe/openapi/7108a1c8738101546267b690f1c039be2f56f382/openapi/spec3.json",
        "7cff4cc46d0654101a36a3302f7544640f5f73e4f3cad6f264f0e23c19fa1776",
        "MIT, stripe/openapi",
    ),
    "k8s-swagger.json": (
        "https://raw.githubusercontent.com/kubernetes/kubernetes/v1.31.0/api/openapi-spec/swagger.json",
        "ac357350d9d00ee233ea9a172d7c868201ff405332fec8ffe0fda25dee3e41b4",
        "Apache-2.0, kubernetes/kubernetes",
    ),
    "k8s-core-v1-openapi3.json": (
        "https://raw.githubusercontent.com/kubernetes/kubernetes/v1.31.0/api/openapi-spec/v3/api__v1_openapi.json",
        "9774af2f5f5cdfbeb2557e5e1ec491341025f993639fbef912e2c7cbd97b21a2",
        "Apache-2.0, kubernetes/kubernetes",
    ),
    "github-graphql.graphql": (
        "https://raw.githubusercontent.com/octokit/graphql-schema/35101cbbe5e9d8aaf38d8436a0d2db11c8e93c9e/"
        "schema.graphql",
        "50f341397d0141b476032a7d33f932a20f51cb65bdd3524e0f5b775a9d5b2bc7",
        "MIT, octokit/graphql-schema",
    ),
    "github-graphql-introspection.json": (
        "https://raw.githubusercontent.com/octokit/graphql-schema/35101cbbe5e9d8aaf38d8436a0d2db11c8e93c9e/schema.json",
        "25941e322e3d93010a6aca5676a1e25cf93d1599a96c5dee923faa786be17379",
        "MIT, octokit/graphql-schema",
    ),
    "asyncapi-slack-rtm.yml": (
        "https://raw.githubusercontent.com/asyncapi/spec/v2.6.0/examples/slack-rtm.yml",
        "9150e823e7d8be7d6190f07fbc2905ff23bdf87c1c7977faa24ef0c569ec8fba",
        "Apache-2.0, asyncapi/spec",
    ),
}

_input_cache = {}


def input_bytes(name):
    """The cached input, fetched and checked against its sha256 the first time."""
    if name in _input_cache:
        return _input_cache[name]
    url, sha, _ = INPUTS[name]
    path = os.path.join(ARGS.dir, "inputs", name)
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        log(f"fetching {url}")
        with urllib.request.urlopen(url, timeout=120) as r:
            data = r.read()
        tmp = path + ".part"
        with open(tmp, "wb") as f:
            f.write(data)
        os.replace(tmp, path)
    with open(path, "rb") as f:
        data = f.read()
    got = hashlib.sha256(data).hexdigest()
    if got != sha:
        raise SystemExit(f"{path}: sha256 {got}, expected {sha}; delete it to fetch again")
    _input_cache[name] = data
    return data


# ---------------------------------------------------------------------------------------------------------------
# Synthetic inputs, deterministic.

WORDS = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet", "kilo", "lima"]


def synth_openapi(n_ops):
    """An OpenAPI 3.0 document with n_ops operations, about 1 KB each (a typical service's density)."""
    paths, schemas = {}, {
        "Address": {"type": "object", "required": ["street", "city"], "properties": {
            "street": {"type": "string", "example": "1 Main St"}, "city": {"type": "string"},
            "zip": {"type": "string", "pattern": "^[0-9]{5}$"}, "country": {"type": "string", "enum": ["US", "DE", "KZ"]}}},
        "Error": {"type": "object", "required": ["code"], "properties": {
            "code": {"type": "integer", "format": "int32"}, "message": {"type": "string"}}},
    }
    i, made = 0, 0
    while made < n_ops:
        r = f"resource{i}"
        schema = f"Resource{i}"
        schemas[schema] = {"type": "object", "required": ["id", "name"], "properties": {
            "id": {"type": "string", "format": "uuid"},
            "name": {"type": "string", "minLength": 1, "maxLength": 64, "example": WORDS[i % len(WORDS)]},
            "count": {"type": "integer", "format": "int64", "minimum": 0},
            "price": {"type": "number", "format": "double"},
            "active": {"type": "boolean"},
            "created": {"type": "string", "format": "date-time"},
            "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
            "address": {"$ref": "#/components/schemas/Address"},
            "kind": {"type": "string", "enum": WORDS[:4]}}}
        ref = {"$ref": f"#/components/schemas/{schema}"}
        err = {"description": "error", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/Error"}}}}
        coll, item = {}, {}
        ops = [
            (coll, "get", {"operationId": f"list{schema}", "tags": [r], "parameters": [
                {"name": "limit", "in": "query", "schema": {"type": "integer", "maximum": 100}},
                {"name": "X-Request-Id", "in": "header", "schema": {"type": "string", "format": "uuid"}}],
                "responses": {"200": {"description": "ok", "content": {"application/json": {
                    "schema": {"type": "array", "items": ref}}}}, "default": err}}),
            (coll, "post", {"operationId": f"create{schema}", "tags": [r],
                "requestBody": {"required": True, "content": {"application/json": {"schema": ref}}},
                "responses": {"201": {"description": "created", "content": {"application/json": {"schema": ref}}},
                              "400": err}}),
            (item, "get", {"operationId": f"get{schema}", "tags": [r],
                "parameters": [{"name": "id", "in": "path", "required": True, "schema": {"type": "string"}}],
                "responses": {"200": {"description": "ok", "content": {"application/json": {"schema": ref}}},
                              "404": err}}),
            (item, "delete", {"operationId": f"delete{schema}", "tags": [r],
                "parameters": [{"name": "id", "in": "path", "required": True, "schema": {"type": "string"}}],
                "responses": {"204": {"description": "deleted"}, "404": err}}),
        ]
        for target, method, op in ops:
            if made == n_ops:
                break
            target[method] = op
            made += 1
        if coll:
            paths[f"/{r}"] = coll
        if item:
            paths[f"/{r}/{{id}}"] = item
        i += 1
    return {"openapi": "3.0.3", "info": {"title": f"Synthetic {n_ops}", "version": "1.0.0"},
            "servers": [{"url": "https://api.example.com/v1"}], "paths": paths, "components": {"schemas": schemas}}


def operation_ids(spec):
    return [op["operationId"] for p in spec["paths"].values() for m, op in p.items()
            if isinstance(op, dict) and "operationId" in op]


def synth_asyncapi(n):
    channels, schemas = {}, {}
    for i in range(n):
        schemas[f"Event{i}"] = {"type": "object", "required": ["id"], "properties": {
            "id": {"type": "integer", "minimum": 1}, "name": {"type": "string"},
            "at": {"type": "string", "format": "date-time"}, "tags": {"type": "array", "items": {"type": "string"}}}}
        direction = "publish" if i % 2 == 0 else "subscribe"
        channels[f"events/{WORDS[i % len(WORDS)]}/{i}"] = {direction: {"operationId": f"on{i}", "message": {
            "name": f"Event{i}", "contentType": "application/json",
            "payload": {"$ref": f"#/components/schemas/Event{i}"},
            "examples": [{"payload": {"id": i + 1, "name": WORDS[i % len(WORDS)]}}]}}}
    return {"asyncapi": "2.6.0", "info": {"title": f"Synthetic {n}", "version": "1.0.0"},
            "channels": channels, "components": {"schemas": schemas}}


def synth_har(n):
    entries = []
    for i in range(n):
        method = ["GET", "POST", "PUT", "DELETE"][i % 4]
        body = json.dumps({"id": i, "name": WORDS[i % len(WORDS)], "items": list(range(i % 20)), "note": "x" * 200})
        req = {"method": method, "url": f"https://api.example.com/v1/resource{i % 97}/{i}?page={i % 7}&q={WORDS[i % 12]}",
               "httpVersion": "HTTP/1.1",
               "headers": [{"name": "Accept", "value": "application/json"}, {"name": "User-Agent", "value": "scale/1"},
                           {"name": "X-Request-Id", "value": f"req-{i}"}, {"name": "Accept-Language", "value": "en"},
                           {"name": "Cookie", "value": f"sid={i}"}],
               "queryString": [{"name": "page", "value": str(i % 7)}, {"name": "q", "value": WORDS[i % 12]}],
               "cookies": [], "headersSize": -1, "bodySize": -1}
        if method in ("POST", "PUT"):
            req["postData"] = {"mimeType": "application/json", "text": body}
        resp = {"status": [200, 201, 404, 500][i % 4], "statusText": "", "httpVersion": "HTTP/1.1",
                "headers": [{"name": "Content-Type", "value": "application/json"}, {"name": "X-Trace", "value": f"t{i}"},
                            {"name": "Cache-Control", "value": "no-cache"}],
                "cookies": [], "content": {"size": len(body), "mimeType": "application/json", "text": body},
                "redirectURL": "", "headersSize": -1, "bodySize": len(body)}
        entries.append({"startedDateTime": "2026-01-01T00:00:00.000Z", "time": 12, "request": req, "response": resp,
                        "cache": {}, "timings": {"send": 1, "wait": 10, "receive": 1}})
    return {"log": {"version": "1.2", "creator": {"name": "scale", "version": "1"}, "entries": entries}}


def synth_postman(n):
    folders = []
    for f in range(0, n, 50):
        items = []
        for i in range(f, min(n, f + 50)):
            method = ["GET", "POST", "PUT", "DELETE"][i % 4]
            req = {"method": method, "header": [{"key": "Accept", "value": "application/json"},
                                                {"key": "X-Request-Id", "value": f"req-{i}"}],
                   "url": {"raw": f"https://api.example.com/v1/resource{i % 97}/{i}?page=1",
                           "protocol": "https", "host": ["api", "example", "com"],
                           "path": ["v1", f"resource{i % 97}", str(i)], "query": [{"key": "page", "value": "1"}]}}
            if method in ("POST", "PUT"):
                req["body"] = {"mode": "raw", "raw": json.dumps({"id": i, "name": WORDS[i % 12]}),
                               "options": {"raw": {"language": "json"}}}
            items.append({"name": f"request {i}", "request": req, "response": [
                {"name": "ok", "code": 200, "status": "OK", "header": [{"key": "Content-Type", "value": "application/json"}],
                 "body": json.dumps({"id": i, "name": WORDS[i % 12], "note": "x" * 100})}]})
        folders.append({"name": f"folder {f // 50}", "item": items})
    return {"info": {"name": f"Synthetic {n}",
                     "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"}, "item": folders}


def synth_pact(n):
    interactions = []
    for i in range(n):
        interactions.append({
            "description": f"interaction {i}", "providerStates": [{"name": f"state {i % 10}"}],
            "request": {"method": ["GET", "POST"][i % 2], "path": f"/resource{i % 97}/{i}",
                        "query": {"page": [str(i % 5)]}, "headers": {"Accept": "application/json"},
                        **({"body": {"id": i, "name": WORDS[i % 12]}} if i % 2 else {})},
            "response": {"status": 200, "headers": {"Content-Type": "application/json"},
                         "body": {"id": i, "name": WORDS[i % 12], "items": list(range(i % 10))}}})
    return {"consumer": {"name": "web"}, "provider": {"name": "api"}, "interactions": interactions,
            "metadata": {"pactSpecification": {"version": "3.0.0"}}}


def synth_wiremock(n):
    mappings = []
    for i in range(n):
        mappings.append({"name": f"m{i}", "priority": 1 + i % 5, "request": {
            "method": ["GET", "POST"][i % 2], "urlPath": f"/api/resource{i % 97}/{i}",
            "queryParameters": {"page": {"equalTo": str(i % 5)}},
            "headers": {"Accept": {"contains": "json"}}},
            "response": {"status": 200, "headers": {"Content-Type": "application/json"},
                         "jsonBody": {"id": i, "name": WORDS[i % 12]}}})
    return {"mappings": mappings}


def synth_mountebank(n):
    stubs = []
    for i in range(n):
        stubs.append({"predicates": [{"equals": {"method": ["GET", "POST"][i % 2], "path": f"/resource{i % 97}/{i}"}},
                                     {"equals": {"query": {"page": str(i % 5)}}}],
                      "responses": [{"is": {"statusCode": 200, "headers": {"Content-Type": "application/json"},
                                            "body": {"id": i, "name": WORDS[i % 12]}}}]})
    return {"imposters": [{"port": 4545, "protocol": "http", "name": "scale", "stubs": stubs}]}


def synth_mockoon(n):
    routes = []
    for i in range(n):
        routes.append({"uuid": f"route-{i}", "type": "http", "method": ["get", "post"][i % 2],
                       "endpoint": f"resource{i % 97}/{i}", "responses": [{
                           "uuid": f"resp-{i}", "statusCode": 200, "label": "ok",
                           "headers": [{"key": "Content-Type", "value": "application/json"}],
                           "body": json.dumps({"id": i, "name": WORDS[i % 12]}), "latency": 0, "default": True,
                           "rules": [], "rulesOperator": "OR"}]})
    return {"uuid": "env-scale", "lastMigration": 33, "name": "Scale", "port": 3000, "routes": routes}


def synth_recording(n):
    lines = []
    for i in range(n):
        lines.append(json.dumps({"httpRequest": {"method": ["GET", "POST"][i % 2], "path": f"/api/resource{i % 97}/{i}",
                                                 "headers": {"Host": ["api.example.com"], "Accept": ["application/json"]},
                                                 "queryStringParameters": {"page": [str(i % 5)]}},
                                 "httpResponse": {"statusCode": 200, "headers": {"Content-Type": ["application/json"]},
                                                  "body": {"type": "JSON", "json": {"id": i, "name": WORDS[i % 12]}}}},
                                separators=(",", ":")))
    return ("\n".join(lines) + "\n").encode()


def synth_wsdl(n):
    tns = "http://example.com/scale"
    elements, messages, port_ops, binding_ops = [], [], [], []
    for i in range(n):
        op = f"Operation{i}"
        fields = "".join(f'<xsd:element name="{w}{i}" type="xsd:{t}" minOccurs="0"/>'
                         for w, t in zip(WORDS[:6], ["string", "int", "boolean", "dateTime", "decimal", "string"]))
        elements.append(f'<xsd:element name="{op}Request"><xsd:complexType><xsd:sequence>{fields}'
                        f'</xsd:sequence></xsd:complexType></xsd:element>'
                        f'<xsd:element name="{op}Response"><xsd:complexType><xsd:sequence>{fields}'
                        f'</xsd:sequence></xsd:complexType></xsd:element>')
        messages.append(f'<wsdl:message name="{op}Input"><wsdl:part name="parameters" element="tns:{op}Request"/></wsdl:message>'
                        f'<wsdl:message name="{op}Output"><wsdl:part name="parameters" element="tns:{op}Response"/></wsdl:message>')
        port_ops.append(f'<wsdl:operation name="{op}"><wsdl:input message="tns:{op}Input"/>'
                        f'<wsdl:output message="tns:{op}Output"/></wsdl:operation>')
        binding_ops.append(f'<wsdl:operation name="{op}"><soap:operation soapAction="{tns}/{op}"/>'
                           f'<wsdl:input><soap:body use="literal"/></wsdl:input>'
                           f'<wsdl:output><soap:body use="literal"/></wsdl:output></wsdl:operation>')
    return (f'<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<wsdl:definitions xmlns:wsdl="http://schemas.xmlsoap.org/wsdl/" '
            f'xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/" xmlns:xsd="http://www.w3.org/2001/XMLSchema" '
            f'xmlns:tns="{tns}" targetNamespace="{tns}" name="Scale">'
            f'<wsdl:types><xsd:schema targetNamespace="{tns}" elementFormDefault="qualified">{"".join(elements)}'
            f'</xsd:schema></wsdl:types>{"".join(messages)}'
            f'<wsdl:portType name="ScalePort">{"".join(port_ops)}</wsdl:portType>'
            f'<wsdl:binding name="ScaleBinding" type="tns:ScalePort">'
            f'<soap:binding style="document" transport="http://schemas.xmlsoap.org/soap/http"/>{"".join(binding_ops)}'
            f'</wsdl:binding><wsdl:service name="ScaleService"><wsdl:port name="ScalePort" binding="tns:ScaleBinding">'
            f'<soap:address location="http://localhost:1080/scale"/></wsdl:port></wsdl:service>'
            f'</wsdl:definitions>').encode()


# Protobuf wire encoding, enough for a FileDescriptorSet.
def _varint(v):
    out = bytearray()
    while True:
        b = v & 0x7F
        v >>= 7
        if v:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _ld(field, payload):
    if isinstance(payload, str):
        payload = payload.encode()
    return _varint(field << 3 | 2) + _varint(len(payload)) + payload


def _vi(field, value):
    return _varint(field << 3) + _varint(value)


def synth_descriptor_set(services, methods):
    """One proto3 file with `services` services of `methods` methods each, a request and response message per method."""
    pkg = "scale.v1"
    out = bytearray()
    out += _ld(1, "scale/v1/scale.proto") + _ld(2, pkg)

    def field(name, number, ftype, label=1, type_name=None):
        f = _ld(1, name) + _vi(3, number) + _vi(4, label) + _vi(5, ftype) + _ld(10, name)
        if type_name:
            f += _ld(6, type_name)
        return _ld(2, f)

    out += _ld(4, _ld(1, "Item") + field("id", 1, 9) + field("count", 2, 3) + field("tags", 3, 9, label=3))
    for s in range(services):
        svc = _ld(1, f"Service{s}")
        for m in range(methods):
            base = f"S{s}M{m}"
            out += _ld(4, _ld(1, f"{base}Request") + field("id", 1, 9) + field("limit", 2, 5) +
                       field("filter", 3, 9, label=3) + field("item", 4, 11, type_name=f".{pkg}.Item"))
            out += _ld(4, _ld(1, f"{base}Response") + field("items", 1, 11, label=3, type_name=f".{pkg}.Item") +
                       field("next", 2, 9) + field("total", 3, 3))
            meth = _ld(1, f"Method{m}") + _ld(2, f".{pkg}.{base}Request") + _ld(3, f".{pkg}.{base}Response")
            if m % 4 == 1:
                meth += _vi(6, 1)  # server streaming
            elif m % 4 == 2:
                meth += _vi(5, 1)  # client streaming
            svc += _ld(2, meth)
        out += _ld(6, svc)
    out += _ld(12, "proto3")
    return _ld(1, bytes(out))


# ---------------------------------------------------------------------------------------------------------------
# Cases. A case is a list of steps; each measured step is timed, its CPU taken, its answer compared.
# A step's body is a zero-argument callable returning bytes, called once and cached across the two servers.

def jbytes(obj):
    return json.dumps(obj, separators=(",", ":")).encode()


class Step:
    """One request, or with `run` a callable: unmeasured `run(port)` (setup), measured `run(port, timeout)` returning
    an Answer (a load run, a WebSocket session, several requests timed as one)."""

    def __init__(self, name, method="", path="", body=None, content_type="application/json", measured=True, run=None,
                 compare="json"):
        self.name, self.method, self.path, self.content_type = name, method, path, content_type
        self.body_fn, self.measured, self.run, self.compare = body, measured, run, compare
        self._body = None

    def body(self):
        if self._body is None and self.body_fn is not None:
            self._body = self.body_fn()
        return self._body


def retrieve_step():
    return Step("retrieve", "PUT", "/mockserver/retrieve?type=active_expectations&format=json", compare="json")


def spec_text(name):
    return lambda: input_bytes(name).decode()


def synth_text(n):
    cache = {}

    def f():
        if "t" not in cache:
            cache["t"] = json.dumps(synth_openapi(n), separators=(",", ":"))
        return cache["t"]
    return f


def openapi_case(spec):
    return [Step("import", "PUT", "/mockserver/openapi", lambda: jbytes({"specUrlOrPayload": spec()})),
            retrieve_step()]


def openapi_yaml_case(spec):
    # JSON is YAML: the same document under a YAML content type takes the YAML-to-JSON conversion path.
    return [Step("import", "PUT", "/mockserver/openapi", lambda: jbytes({"specUrlOrPayload": spec()}),
                 content_type="application/yaml"), retrieve_step()]


def specurl_per_operation_case(n):
    """One expectation per operation, each naming the whole spec in specUrlOrPayload (what generated clients send)."""
    def body():
        text = synth_text(n)()
        ids = operation_ids(json.loads(text))
        return jbytes([{"httpRequest": {"specUrlOrPayload": text, "operationId": op},
                        "httpResponse": {"statusCode": 200, "body": op}} for op in ids])
    return [Step("expectations", "PUT", "/mockserver/expectation", body), retrieve_step()]


def specurl_whole_case(spec, probe_path):
    return [Step("expectation", "PUT", "/mockserver/expectation",
                 lambda: jbytes([{"httpRequest": {"specUrlOrPayload": spec()},
                                  "httpResponse": {"statusCode": 200, "body": "matched"}}])),
            Step("match", "GET", probe_path, compare="status"),
            Step("miss", "GET", "/no/such/path/at/all", compare="status")]


def load_scenario_case(spec):
    return [Step("generate", "PUT", "/mockserver/loadScenario/generateFromOpenAPI",
                 lambda: jbytes({"name": "scale", "specUrlOrPayload": spec()})),
            Step("list", "GET", "/mockserver/loadScenario", compare="json")]


def import_case(fmt, gen):
    return [Step("import", "PUT", f"/mockserver/import?format={fmt}", lambda: jbytes(gen())), retrieve_step()]


def seed_requests(n):
    def run(port):
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)
        for i in range(n):
            conn.request("GET", f"/api/resource{i % 97}/{i}?page={i % 5}",
                         headers={"Host": "localhost:1080", "Accept": "application/json"})
            conn.getresponse().read()
        conn.close()
    return run


# ---------------------------------------------------------------------------------------------------------------
# The data plane and the dashboard: load runs (h2load), WebSocket sessions, setup helpers.
# A load step's answer body is the count of answers per status class, so the two servers' answers are compared; its
# `info` carries the rate and, for dashboard sessions, the frames received.

def setup(name, fn):
    return Step(name, measured=False, run=fn)


def put(port, path, body, content_type="application/json", timeout=300):
    a = call(port, "PUT", path, body if isinstance(body, (bytes, type(None))) else jbytes(body), content_type, timeout)
    if a.status not in (200, 201, 202):
        raise RuntimeError(f"setup PUT {path}: {a.status} {a.body[:300]!r} {a.error or ''}")
    return a


def seed_expectations(gen, n, batch=500):
    """PUT n expectations, gen(i) each, in batches (setup, not measured)."""
    def run(port):
        for lo in range(0, n, batch):
            put(port, "/mockserver/expectation", [gen(i) for i in range(lo, min(n, lo + batch))])
    return run


def mocked(i):
    return {"httpRequest": {"method": "GET", "path": f"/api/resource{i}", "headers": {"Accept": ["application/json"]}},
            "httpResponse": {"statusCode": 200, "headers": {"Content-Type": ["application/json"]},
                             "body": json.dumps({"id": i, "name": WORDS[i % 12], "tags": WORDS[:i % 5]})}}


H2LOAD_LINE = re.compile(r"requests: (\d+) total, (\d+) started, (\d+) done, (\d+) succeeded, (\d+) failed, (\d+) errored, "
                         r"(\d+) timeout")
H2LOAD_CODES = re.compile(r"status codes: (\d+) 2xx, (\d+) 3xx, (\d+) 4xx, (\d+) 5xx")
H2LOAD_RATE = re.compile(r"finished in ([\d.]+)(m?s), ([\d.]+) req/s")


def h2load(port, path="/", n=20000, c=32, method=None, body=None, headers=(), proto="h1", uris=None, timeout=300,
           exact=True):
    """One h2load run against 127.0.0.1:port: `proto` h1 (cleartext HTTP/1.1), h1tls or h2tls (ALPN). Returns an
    Answer: status 200 when every request was answered, the status-class counts as the body (`exact` False: only
    whether each class occurred, for answers drawn at random), the rate as info."""
    scheme = "https" if proto.endswith("tls") else "http"
    args = ["h2load", "-n", str(n), "-c", str(c), "-T", "60", "-N", "60"]
    if proto in ("h1", "h1tls"):
        args += ["--h1"]
    args += ["-H", ":authority: localhost:1080", "-H", "accept: application/json"]
    for h in headers:
        args += ["-H", h]
    if method:
        args += ["-H", f":method: {method}"]
    tmp = []
    if body is not None:
        f = tempfile.NamedTemporaryFile(delete=False)
        f.write(body if isinstance(body, bytes) else body.encode())
        f.close()
        tmp.append(f.name)
        args += ["-d", f.name]
    if uris:
        f = tempfile.NamedTemporaryFile("w", delete=False)
        f.write("".join(f"{scheme}://127.0.0.1:{port}{u}\n" for u in uris))
        f.close()
        tmp.append(f.name)
        args += ["-i", f.name]
    else:
        args += [f"{scheme}://127.0.0.1:{port}{path}"]
    t0 = time.monotonic()
    try:
        r = subprocess.run(args, capture_output=True, text=True, timeout=max(5, timeout))
    except subprocess.TimeoutExpired:
        return Answer("TIMEOUT", time.monotonic() - t0, error="h2load timeout")
    finally:
        for t in tmp:
            os.unlink(t)
    secs = time.monotonic() - t0
    m, codes, rate = H2LOAD_LINE.search(r.stdout), H2LOAD_CODES.search(r.stdout), H2LOAD_RATE.search(r.stdout)
    if not m or not codes:
        return Answer("ERROR", secs, error=f"h2load: {(r.stdout + r.stderr)[-300:]}")
    done, failed, errored, tout = int(m.group(3)), int(m.group(5)), int(m.group(6)), int(m.group(7))
    classes = dict(zip(("2xx", "3xx", "4xx", "5xx"), map(int, codes.groups())))
    if not exact:
        classes = {k: v > 0 for k, v in classes.items()}
    a = Answer(200 if done == n and not errored and not tout else "INCOMPLETE", secs,
               jbytes({**classes, "errored": errored, "timeout": tout}))
    if rate:
        wall = float(rate.group(1)) / (1000 if rate.group(2) == "ms" else 1)
        a.seconds = wall
        a.info = {"req/s": round(float(rate.group(3))), "done": done, "failed": failed}
    return a


def load_step(name, path="/", **kw):
    return Step(name, run=lambda port, timeout: h2load(port, path, timeout=timeout, **kw))


class Ws:
    """A minimal RFC 6455 client for the dashboard's push channel: the handshake, masked text frames out, frames in
    (fragmented messages reassembled, pings answered) on a reader thread that counts messages and their sizes."""

    def __init__(self, port, path="/_mockserver_ui_websocket", timeout=60):
        self.sock = socket.create_connection(("127.0.0.1", port), timeout=timeout)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET {path} HTTP/1.1\r\nHost: localhost:1080\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                           f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        head = b""
        while b"\r\n\r\n" not in head:
            chunk = self.sock.recv(4096)
            if not chunk:
                raise OSError("closed during the handshake")
            head += chunk
        head, self.buf = head.split(b"\r\n\r\n", 1)
        if not head.startswith(b"HTTP/1.1 101"):
            raise OSError(f"handshake refused: {head.splitlines()[0]!r}")
        self.messages, self.sizes, self.times, self.first = 0, [], [], None
        self.lock, self.closed, self.last = threading.Lock(), False, None
        self.stall, self.deadline, self.error = timeout, None, None
        self.t0 = time.monotonic()
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def _recv(self):
        """One read that cannot outlast the stall limit (no bytes for `stall` s) or the hard `deadline`."""
        limit = self.stall
        if self.deadline is not None:
            limit = min(limit, self.deadline - time.monotonic())
            if limit <= 0:
                raise socket.timeout("deadline")
        self.sock.settimeout(limit)
        chunk = self.sock.recv(1 << 20)
        if not chunk:
            raise OSError("closed")
        return chunk

    def _need(self, n):
        buf = self.buf if isinstance(self.buf, bytearray) else bytearray(self.buf)
        self.buf = buf
        while len(buf) < n:
            buf += self._recv()
        out = bytes(buf[:n])
        del buf[:n]
        return out

    def _frame(self, opcode, payload):
        mask = os.urandom(4)
        n = len(payload)
        head = bytes([0x80 | opcode])
        head += bytes([0x80 | n]) if n < 126 else (bytes([0x80 | 126]) + struct.pack("!H", n) if n < 65536 else
                                                   bytes([0x80 | 127]) + struct.pack("!Q", n))
        self.sock.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

    def send(self, text):
        self._frame(1, text.encode())

    def _read(self):
        msg = bytearray()
        try:
            while True:
                b0, b1 = self._need(2)
                n = b1 & 0x7F
                if n == 126:
                    n = struct.unpack("!H", self._need(2))[0]
                elif n == 127:
                    n = struct.unpack("!Q", self._need(8))[0]
                payload = self._need(n)
                op = b0 & 0x0F
                if op == 9:
                    self._frame(10, payload)
                    continue
                if op == 8:
                    break
                if op in (0, 1, 2):
                    msg += payload
                    if b0 & 0x80:
                        now = time.monotonic()
                        with self.lock:
                            self.messages += 1
                            self.sizes.append(len(msg))
                            self.times.append(now)
                            if self.first is None:
                                self.first = now - self.t0
                            self.last = bytes(msg)
                        msg = bytearray()
        except (OSError, ValueError) as e:
            self.error = str(e) or type(e).__name__
        self.closed = True

    def wait_messages(self, count, timeout):
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline and not self.closed:
            with self.lock:
                if self.messages >= count:
                    return True
            time.sleep(0.01)
        return self.messages >= count

    def close(self):
        try:
            self.sock.shutdown(socket.SHUT_RDWR)  # wakes a reader blocked in recv
        except OSError:
            pass
        try:
            self.sock.close()
        except OSError:
            pass


def frame_shape(raw):
    """A dashboard frame as the two servers can be compared on it: each top-level list's length, or the error."""
    try:
        v = json.loads(raw)
    except ValueError:
        return {"unreadable": len(raw)}
    if not isinstance(v, dict):
        return {"type": type(v).__name__}
    return {k: len(x) for k, x in v.items() if isinstance(x, list)} | ({"error": True} if "error" in v else {})


def dash_first_frame(port, timeout):
    """Open one dashboard, send the UI's `{}` filter, time the first frame."""
    t0 = time.monotonic()
    try:
        ws = Ws(port, timeout=timeout)
        ws.send("{}")
        ok = ws.wait_messages(1, timeout)
    except OSError as e:
        return Answer("ERROR", time.monotonic() - t0, error=str(e))
    secs = time.monotonic() - t0
    try:
        if not ok:
            return Answer("TIMEOUT", secs, error="no frame")
        a = Answer(200, ws.first, jbytes(frame_shape(ws.last)))
        a.info = {"frame bytes": ws.sizes[0]}
        return a
    finally:
        ws.close()


def dash_session(dashboards, seconds=10.0, load=None):
    """Open `dashboards` dashboards and hold them `seconds` (idle), or for a load run `load(port, timeout)` against the
    data plane; the step's CPU is the server's over that window. Info: frames pushed per dashboard and their sizes."""
    def run(port, timeout):
        socks = []
        t0 = time.monotonic()
        try:
            for _ in range(dashboards):
                ws = Ws(port, timeout=timeout)
                ws.send("{}")
                socks.append(ws)
            hard = t0 + timeout  # one budget for all the dashboards, not one each
            for ws in socks:
                ws.deadline = hard + seconds + 5
            stalled = sum(not ws.wait_messages(1, max(0.0, hard - time.monotonic())) for ws in socks)
            if stalled:
                return Answer("TIMEOUT", time.monotonic() - t0,
                              error=f"{stalled} of {dashboards} dashboards got no first frame in {timeout:g}s")
            base = [ws.messages for ws in socks]
            t1 = time.monotonic()
            if load:
                a = load(port, timeout - (t1 - t0))
            else:
                time.sleep(seconds)
                a = Answer(200, seconds, b"{}")
            window = time.monotonic() - t1
            pushed = [ws.messages - b for ws, b in zip(socks, base)]
            sizes = [s for ws in socks for s in ws.sizes]
            a.info = {**(getattr(a, "info", None) or {}), "dashboards": dashboards,
                      "frames/s/dash": round(sum(pushed) / max(1, len(socks)) / window, 2) if socks else 0,
                      "max frame": max(sizes) if sizes else 0, "closed": sum(ws.closed for ws in socks)}
            return a
        except OSError as e:
            return Answer("ERROR", time.monotonic() - t0, error=str(e))
        finally:
            for ws in socks:
                ws.close()
    return run


def timed_calls(calls):
    """Several requests timed as one step: calls(port) yields (method, path, body, content type); the answer is the
    last, the status the first non-2xx."""
    def run(port, timeout):
        t0 = time.monotonic()
        last = None
        for method, path, body, ct in calls(port):
            last = call(port, method, path, body, ct, max(1, timeout - (time.monotonic() - t0)))
            if not isinstance(last.status, int) or last.status >= 300:
                last.seconds = time.monotonic() - t0
                return last
        last.seconds = time.monotonic() - t0
        return last
    return run


def mcp_calls(*requests):
    """An MCP session over streamable HTTP: initialize, then each JSON-RPC request in turn, timed together."""
    def run(port, timeout):
        t0 = time.monotonic()
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=max(1, timeout))
        hdr = {"Host": "localhost:1080", "Content-Type": "application/json", "Accept": "application/json, text/event-stream"}
        try:
            conn.request("POST", "/mockserver/mcp", jbytes({"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {
                "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "scale", "version": "1"}}}), hdr)
            r = conn.getresponse()
            r.read()
            sid = r.getheader("Mcp-Session-Id")
            if sid:
                hdr["Mcp-Session-Id"] = sid
            conn.request("POST", "/mockserver/mcp", jbytes({"jsonrpc": "2.0", "method": "notifications/initialized"}), hdr)
            conn.getresponse().read()
            sizes, data, status = [], b"", None
            for i, req in enumerate(requests):
                conn.request("POST", "/mockserver/mcp", jbytes({"jsonrpc": "2.0", "id": i + 2, **req}), hdr)
                r = conn.getresponse()
                data = r.read()
                status = r.status
                sizes.append(len(data))
            a = Answer(status, time.monotonic() - t0, b"")
            a.info = {"answer bytes": sizes}
            return a
        except (OSError, http.client.HTTPException) as e:
            return Answer("ERROR", time.monotonic() - t0, error=f"{type(e).__name__}: {e}")
        finally:
            conn.close()
    return run


def until_load_finished(name, limit=90):
    """Poll a load scenario until it leaves RUNNING, then answer its report."""
    def run(port, timeout):
        t0 = time.monotonic()
        while time.monotonic() - t0 < min(limit, timeout):
            a = call(port, "GET", f"/mockserver/loadScenario/{name}", None, "application/json", 5)
            try:
                st = json.loads(a.body).get("state")
            except (ValueError, AttributeError):
                st = None
            if st not in ("RUNNING", "STARTING", "LOADED", None):
                break
            time.sleep(0.25)
        rep = call(port, "GET", f"/mockserver/loadScenario/{name}/report", None, "application/json", 10)
        a = Answer(rep.status, time.monotonic() - t0, b"")
        try:
            r = json.loads(rep.body)
            a.info = {"state": r.get("state"), "counts": r.get("counts"), "latency": r.get("latencyMillis")}
        except ValueError:
            a.info = {"report": rep.body[:200].decode("utf-8", "replace")}
        return a
    return run


CASES = collections.OrderedDict()


CASE_ENV = {}


CASE_MOUNTS = {}
CASE_STARTUP = set()


def case(name, steps, note="", env=None, mounts=None, startup=False):
    """`mounts`: {container dir: {file name: callable returning bytes}}, a fresh writable host directory per server;
    `startup`: report the time from `docker run` to the first answered status as the first step."""
    CASES[name] = (steps, note)
    CASE_ENV[name] = env or {}
    CASE_MOUNTS[name] = mounts or {}
    if startup:
        CASE_STARTUP.add(name)


# Both servers refuse a request body over maxRequestBodySize (default 10 MiB) with 413; cases whose body is larger
# raise it on both, as a user importing such a document has to.
BIG_BODY = {"MOCKSERVER_MAX_REQUEST_BODY_SIZE": str(1 << 30)}

for n in (10, 50, 350, 2000):
    case(f"openapi-synth-{n}", openapi_case(synth_text(n)), f"PUT /openapi, synthetic, {n} operations")
case("openapi-synth-350-yaml", openapi_yaml_case(synth_text(350)), "PUT /openapi under application/yaml")
case("openapi-k8s-core-v1", openapi_case(spec_text("k8s-core-v1-openapi3.json")), "Kubernetes core/v1, 245 ops, 1.8 MB")
case("openapi-k8s-swagger2", openapi_case(spec_text("k8s-swagger.json")), "Kubernetes swagger 2.0, 944 ops, 3.3 MB")
case("openapi-stripe", openapi_case(spec_text("stripe-spec3.json")), "Stripe, 612 ops, 8.3 MB")
case("openapi-github", openapi_case(spec_text("github-rest.json")), "GitHub REST, 1288 ops, 14.5 MB", env=BIG_BODY)
case("specurl-per-op-synth-350", specurl_per_operation_case(350), "350 expectations, each with the whole spec",
     env=BIG_BODY)
case("specurl-whole-stripe", specurl_whole_case(spec_text("stripe-spec3.json"), "/v1/customers/cus_123"),
     "one spec-matcher expectation over Stripe, then a match and a miss")
case("specurl-whole-github", specurl_whole_case(spec_text("github-rest.json"), "/repos/octo/hello/issues/1"),
     "one spec-matcher expectation over GitHub, then a match and a miss", env=BIG_BODY)
# The generators refuse more than loadGenerationMaxSteps (default 50) steps; the cap is lifted on both servers so
# they do the whole generation. The default-cap variant measures the refusal path.
NO_STEP_CAP = {"MOCKSERVER_LOAD_GENERATION_MAX_STEPS": "100000"}
case("loadscenario-synth-350", load_scenario_case(synth_text(350)), "load scenario from OpenAPI, 350 ops",
     env=NO_STEP_CAP)
case("loadscenario-github", load_scenario_case(spec_text("github-rest.json")), "load scenario from GitHub REST",
     env={**NO_STEP_CAP, **BIG_BODY})
case("asyncapi-slack-rtm", [Step("load", "PUT", "/mockserver/asyncapi", lambda: input_bytes("asyncapi-slack-rtm.yml"),
                                 content_type="application/yaml"),
                            Step("get", "GET", "/mockserver/asyncapi")], "AsyncAPI 2.6 Slack RTM example (YAML)")
case("asyncapi-synth-500", [Step("load", "PUT", "/mockserver/asyncapi", lambda: jbytes(synth_asyncapi(500))),
                            Step("get", "GET", "/mockserver/asyncapi")], "AsyncAPI, 500 channels")
case("asyncapi-http-synth-500", [Step("http", "PUT", "/mockserver/asyncapi/http", lambda: jbytes(synth_asyncapi(500))),
                                 retrieve_step()], "AsyncAPI to HTTP expectations, 500 channels")
case("grpc-synth-100x10", [Step("descriptors", "PUT", "/mockserver/grpc/descriptors",
                                lambda: synth_descriptor_set(100, 10), content_type="application/octet-stream"),
                           Step("services", "PUT", "/mockserver/grpc/services")],
     "descriptor set, 100 services x 10 methods")
case("har-synth-5000", import_case("har", lambda: synth_har(5000)), "HAR, 5000 entries")
case("postman-synth-2000", import_case("postman", lambda: synth_postman(2000)), "Postman 2.1, 2000 requests")
case("pact-synth-2000", import_case("pact", lambda: synth_pact(2000)), "Pact v3, 2000 interactions")
case("pact-import-synth-2000", [Step("import", "PUT", "/mockserver/pact/import", lambda: jbytes(synth_pact(2000))),
                                retrieve_step()], "PUT /pact/import, 2000 interactions")
case("wiremock-synth-2000", import_case("wiremock", lambda: synth_wiremock(2000)), "WireMock, 2000 mappings")
case("mountebank-synth-2000", import_case("mountebank", lambda: synth_mountebank(2000)), "Mountebank, 2000 stubs")
case("mockoon-synth-2000", import_case("mockoon", lambda: synth_mockoon(2000)), "Mockoon, 2000 routes")
case("recording-synth-5000", [Step("import", "PUT", "/mockserver/import?format=recording",
                                   lambda: synth_recording(5000), content_type="application/x-ndjson"),
                              Step("promote", "PUT", "/mockserver/recordings/promote"), retrieve_step()],
     "recording NDJSON, 5000 lines, then promote")
case("wsdl-synth-500", [Step("wsdl", "PUT", "/mockserver/wsdl", lambda: synth_wsdl(500), content_type="application/xml"),
                        retrieve_step()], "WSDL 1.1, 500 operations")
case("graphql-github-sdl", [Step("graphql", "PUT", "/mockserver/graphql", lambda: input_bytes("github-graphql.graphql"),
                                 content_type="text/plain"), retrieve_step()], "GitHub GraphQL SDL, 1.5 MB")
case("graphql-github-introspection", [Step("graphql", "PUT", "/mockserver/graphql",
                                           lambda: input_bytes("github-graphql-introspection.json")),
                                      retrieve_step()], "GitHub GraphQL introspection result, 5.8 MB")
case("loadscenario-recording-2000", [Step("seed", "GET", "", measured=False, run=seed_requests(2000)),
                                     Step("generate", "PUT", "/mockserver/loadScenario/generateFromRecording",
                                          lambda: jbytes({"name": "rec"})),
                                     Step("list", "GET", "/mockserver/loadScenario")],
     "load scenario from 2000 recorded requests", env=NO_STEP_CAP)


# The data plane at load (h2load), the features a request runs through, and the control-plane paths whose cost grows
# with the server's state. Bulk expectations, a long log and large bodies as such are the cases above and their own.

STATIC = {"httpRequest": {"method": "GET", "path": "/static"},
          "httpResponse": {"statusCode": 200, "headers": {"Content-Type": ["application/json"]},
                           "body": json.dumps({"ok": True, "items": list(range(20))})}}
SELF = {"host": "127.0.0.1", "port": 1080, "scheme": "HTTP"}


def expectations(*exps):
    return setup("expectations", lambda port: put(port, "/mockserver/expectation", list(exps)))


for proto in ("h1", "h1tls", "h2tls"):
    case(f"dp-static-{proto}", [expectations(STATIC), load_step("load", "/static", proto=proto)],
         f"data plane: one expectation, 20000 GETs over {proto}, 32 connections")
case("dp-forward", [expectations(STATIC, {"httpRequest": {"path": "/fwd"}, "httpOverrideForwardedRequest": {
    "requestOverride": {"path": "/static", "headers": {"Host": ["127.0.0.1:1080"]}, "socketAddress": SELF}}}),
    load_step("load", "/fwd", n=10000)], "forwarding: 10000 requests forwarded to a mocked path on the server itself")
case("dp-forward-record-5000", [expectations(STATIC, {"httpRequest": {"path": "/fwd"}, "httpOverrideForwardedRequest": {
    "requestOverride": {"path": "/static", "headers": {"Host": ["127.0.0.1:1080"]}, "socketAddress": SELF}}}),
    Step("forward", run=lambda port, timeout: h2load(port, n=5000, c=8, uris=[f"/fwd?i={i}" for i in range(5000)],
                                                       timeout=timeout)),
    Step("recorded", "PUT", "/mockserver/retrieve?type=recorded_expectations&format=json"),
    Step("promote", "PUT", "/mockserver/recordings/promote")],
    "recording: 5000 distinct forwarded requests, then the recorded expectations and their promotion")
VELOCITY = ('{"statusCode": 200, "headers": {"Content-Type": ["application/json"]}, "body": "{\\"path\\": \\"$!request.path\\", '
            '\\"method\\": \\"$!request.method\\", \\"n\\": [#foreach($i in [1..20])$i#if($foreach.hasNext),#end#end]}"}')
MUSTACHE = ('{"statusCode": 200, "headers": {"Content-Type": ["application/json"]}, "body": "{\\"path\\": \\"{{ request.path }}\\", '
            '\\"method\\": \\"{{ request.method }}\\", \\"id\\": \\"{{ uuid }}\\"}"}')
# JAVASCRIPT is not measured: the oracle image has no JavaScript engine, so both servers answer every such request
# with a failure (measured: 10000 of 10000 failed on each side).
for kind, tpl in (("VELOCITY", VELOCITY), ("MUSTACHE", MUSTACHE)):
    case(f"dp-template-{kind.lower()}", [expectations({"httpRequest": {"path": "/tpl"},
                                                      "httpResponseTemplate": {"templateType": kind, "template": tpl}}),
                                        load_step("load", "/tpl", n=10000)],
         f"response template, {kind}, 10000 requests")
case("dp-chaos", [expectations({**STATIC, "chaos": {"errorStatus": 503, "errorProbability": 0.3}}),
                  load_step("load", "/static", exact=False)], "chaos: 30% 503s, 20000 requests")
case("dp-ratelimit", [expectations({**STATIC, "rateLimit": {"algorithm": "token_bucket", "burst": 2000,
                                                            "refillPerSecond": 1000}}),
                      load_step("load", "/static", exact=False)], "rate limit: token bucket, 20000 requests")
case("dp-ratelimit-named-5000", [setup("expectations", seed_expectations(
    lambda i: {**mocked(i), "rateLimit": {"name": f"tenant-{i}", "algorithm": "fixed_window", "limit": 1000,
                                          "windowMillis": 60000}}, 5000)),
    Step("load", run=lambda port, timeout: h2load(port, n=20000, uris=[f"/api/resource{i}" for i in range(5000)],
                                                  timeout=timeout))],
    "rate limit: 5000 named fixed windows, 20000 requests across them")
case("dp-crud-5000", [setup("crud", lambda port: put(port, "/mockserver/crud", {"basePath": "/orders"})),
                      load_step("create", "/orders", n=5000, c=8, body=b'{"item": "42", "qty": 1, "note": "scale"}',
                                headers=("content-type: application/json",)),
                      Step("list", "GET", "/orders"),
                      Step("get", "GET", "/orders/2500")],
     "CRUD data store: 5000 POSTs, then the whole collection and one item")
case("dp-oidc-token", [setup("oidc", lambda port: put(port, "/mockserver/oidc", {
    "clientId": "shop-web", "audience": "orders-api", "subject": "ada", "scopes": ["openid", "orders:read"]})),
    load_step("token", "/token", n=2000, c=8, body=b"grant_type=client_credentials&scope=orders:read",
              headers=("content-type: application/x-www-form-urlencoded",)),
    load_step("discovery", "/.well-known/openid-configuration", n=5000, c=8)],
    "identity provider: 2000 client-credentials tokens, 5000 discovery reads")
case("dp-load-injection", [expectations(STATIC),
                           setup("scenario", lambda port: put(port, "/mockserver/loadScenario", {
                               "name": "scale", "profile": {"stages": [{"type": "VU", "vus": 50, "durationMillis": 10000}]},
                               "steps": [{"request": {"method": "GET", "path": "/static",
                                                      "headers": {"Host": ["localhost:1080"]}}}]})),
                           Step("start", "PUT", "/mockserver/loadScenario/start", lambda: jbytes({"name": "scale"}),
                                compare="status"),
                           Step("run", run=until_load_finished("scale"), compare="status")],
     "load injection: 50 virtual users for 10 s against the server's own mocked path",
     env={**NO_STEP_CAP, "MOCKSERVER_LOAD_GENERATION_ENABLED": "true"})


def persist_puts(port):
    for lo in range(0, 2000, 10):
        yield "PUT", "/mockserver/expectation", jbytes([mocked(i) for i in range(lo, lo + 10)]), "application/json"


case("persist-2000", [Step("puts", run=timed_calls(persist_puts), compare="status"), retrieve_step()],
     "persistence on: 200 PUTs of 10 expectations each, the file rewritten as they come",
     env={"MOCKSERVER_PERSIST_EXPECTATIONS": "true", "MOCKSERVER_PERSISTED_EXPECTATIONS_PATH": "/mocks/persisted.json"},
     mounts={"/mocks": {}})
case("init-5000", [retrieve_step()], "initialization file with 5000 expectations: start-up time, then retrieve",
     env={"MOCKSERVER_INITIALIZATION_JSON_PATH": "/mocks/init.json"},
     mounts={"/mocks": {"init.json": lambda: jbytes([mocked(i) for i in range(5000)])}}, startup=True)
case("mcp-5000", [setup("expectations", seed_expectations(mocked, 5000)),
                  Step("tools", run=mcp_calls({"method": "tools/list"}), compare="status"),
                  Step("expectations", run=mcp_calls({"method": "resources/read", "params": {"uri": "mockserver://expectations"}}),
                       compare="status"),
                  Step("list", run=mcp_calls({"method": "tools/call", "params": {"name": "list_expectations", "arguments": {}}}),
                       compare="status")],
     "MCP over 5000 expectations: tools/list, the expectations resource, list_expectations")
case("metrics-2000", [setup("expectations", seed_expectations(mocked, 2000)),
                      Step("load", run=lambda port, timeout: h2load(port, n=20000, uris=[f"/api/resource{i}" for i in range(2000)],
                                                                    timeout=timeout)),
                      Step("scrape", "GET", "/mockserver/metrics", compare="status")],
     "metrics on: 2000 expectations, 20000 requests across them, then a scrape", env={"MOCKSERVER_METRICS_ENABLED": "true"})
case("pact-export-2000", [setup("import", lambda port: put(port, "/mockserver/import?format=pact", jbytes(synth_pact(2000)))),
                          Step("export", "PUT", "/mockserver/pact?consumer=web&provider=api")],
     "Pact export of 2000 expectations")
case("lint-5000", [setup("expectations", seed_expectations(mocked, 5000)), Step("lint", "PUT", "/mockserver/lint")],
     "lint over 5000 active expectations")
case("debug-mismatch-5000", [setup("expectations", seed_expectations(mocked, 5000)),
                             Step("debug", "PUT", "/mockserver/debugMismatch",
                                  lambda: jbytes({"method": "GET", "path": "/api/resourceX"}))],
     "debugMismatch of one request against 5000 expectations")
case("explain-unmatched-2000", [setup("expectations", seed_expectations(mocked, 2000)),
                                setup("unmatched", seed_requests(1000)),
                                Step("explain", "PUT", "/mockserver/explainUnmatched", lambda: jbytes({"limit": 100}))],
     "explainUnmatched: 1000 unmatched requests, 2000 expectations")


def seed_spec_traffic(n):
    def run(port):
        put(port, "/mockserver/expectation", [{"httpRequest": {"path": "/resource.*"}, "httpResponse": {
            "statusCode": 200, "headers": {"Content-Type": ["application/json"]},
            "body": json.dumps({"id": "0b7c9ea4-cf1b-4ac7-a7a1-6b1a4b8d9a10", "name": "alpha"})}}])
        # one connection: each server logs the requests in the order sent, and the report lists them in log order
        h2load(port, n=n, c=1, uris=[f"/resource{i % 87}/{i}" for i in range(n)])
    return run


case("traffic-validate-2000", [setup("traffic", seed_spec_traffic(2000)),
                               Step("validate", "PUT", "/mockserver/trafficValidate",
                                    lambda: jbytes({"spec": synth_text(350)()}))],
     "traffic validation: 2000 recorded exchanges against a 350-operation spec")

case("contract-test-350", [setup("openapi", lambda port: put(port, "/mockserver/openapi",
                                                            jbytes({"specUrlOrPayload": synth_text(350)()}))),
                           Step("contract", "PUT", "/mockserver/contractTest",
                                lambda: jbytes({"spec": synth_text(350)(), "baseUrl": "http://127.0.0.1:1080"}))],
     "contract test of a 350-operation spec against the server itself, mocking that spec")

# The dashboard's push channel under a large state: the first frame, the server's CPU with dashboards open and idle,
# and a load run with none, one and five open.


def mocked_load(n=20000, spread=5000):
    return lambda port, timeout: h2load(port, n=n, uris=[f"/api/resource{i % spread}" for i in range(n)], timeout=timeout)


def dash_steps(spread):
    return [Step("first", run=dash_first_frame),
            Step("idle-1", run=dash_session(1)), Step("idle-5", run=dash_session(5)),
            Step("load-0", run=dash_session(0, load=mocked_load(spread=spread))),
            Step("load-1", run=dash_session(1, load=mocked_load(spread=spread))),
            Step("load-5", run=dash_session(5, load=mocked_load(spread=spread)))]


case("dash-empty", [expectations(mocked(0))] + dash_steps(1), "dashboard: one expectation, empty log")
case("dash-5000", [setup("expectations", seed_expectations(mocked, 5000)),
                   setup("log", lambda port: mocked_load()(port, 300))] + dash_steps(5000),
     "dashboard: 5000 expectations, 20000 requests logged")
case("dash-openapi-350", [setup("openapi", lambda port: put(port, "/mockserver/openapi",
                                                            jbytes({"specUrlOrPayload": synth_text(350)()}))),
                          Step("first", run=dash_first_frame), Step("idle-5", run=dash_session(5))],
     "dashboard after a 350-operation OpenAPI import (about 350 KB)")



# ---------------------------------------------------------------------------------------------------------------
# Many calls timed as one step: expectations by the ten thousand, a long request log.

def _decoded(data):
    try:
        return json.loads(data)
    except ValueError:
        return data.decode("utf-8", "replace")


def many(requests, keep=True):
    """A measured step of many calls in order on one keep-alive connection. `requests()` gives (method, path, body,
    content_type) tuples, built once and shared by the two servers. The step's status counts the answers by status
    (`201x10000`), its time is the whole sequence's; with `keep`, its body lists every answer's status and body for
    the comparison."""
    cache = {}

    def run(port, timeout):
        if "r" not in cache:
            cache["r"] = list(requests())
        t0 = time.monotonic()
        deadline = t0 + timeout
        conn, counts, answers = None, collections.Counter(), []
        try:
            for method, path, body, ctype in cache["r"]:
                left = deadline - time.monotonic()
                if left <= 0:
                    return Answer("TIMEOUT", time.monotonic() - t0, error="timeout")
                if conn is None:
                    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=max(0.5, left))
                headers = {"Host": "localhost:1080", "Accept": "application/json"}
                if body is not None:
                    headers["Content-Type"] = ctype
                elif method in ("PUT", "POST"):
                    headers["Content-Length"] = "0"
                try:
                    conn.request(method, path, body=body, headers=headers)
                    r = conn.getresponse()
                    data = r.read()
                except socket.timeout:
                    return Answer("TIMEOUT", time.monotonic() - t0, error="timeout")
                except (OSError, http.client.HTTPException) as e:
                    return Answer("ERROR", time.monotonic() - t0, error=f"{type(e).__name__}: {e}")
                if r.will_close:
                    conn.close()
                    conn = None
                counts[r.status] += 1
                if keep:
                    answers.append([r.status, _decoded(data)])
        finally:
            if conn is not None:
                conn.close()
        status = ",".join(f"{s}x{n}" for s, n in sorted(counts.items()))
        return Answer(status, time.monotonic() - t0, jbytes(answers) if keep else b"")
    return run


def synth_expectation(i, priority=None, times=None, ttl=None):
    """A typical REST expectation: method, path, query parameter and header matchers, a JSON response of about
    300 bytes; its id `exp-<i>` so it can be updated by id."""
    e = {"id": f"exp-{i}",
         "httpRequest": {"method": ["GET", "POST", "PUT", "DELETE"][i % 4], "path": f"/api/r{i % 100}/item{i}",
                         "queryStringParameters": {"page": [str(i % 5)]},
                         "headers": {"Accept": ["application/json"]}},
         "httpResponse": {"statusCode": 200, "headers": {"Content-Type": ["application/json"]},
                          "body": {"id": i, "name": WORDS[i % 12], "tags": WORDS[:i % 5], "price": i * 0.25,
                                   "note": "n" * 160}}}
    if priority is not None:
        e["priority"] = priority
    if times is not None:
        e["times"] = times
    if ttl is not None:
        e["timeToLive"] = ttl
    return e


def expectation_probe(i):
    """The request expectation `i` matches."""
    return ["GET", "POST", "PUT", "DELETE"][i % 4], f"/api/r{i % 100}/item{i}?page={i % 5}", None, None


def matching_probes(n, name="match"):
    """500 requests to the expectations created last (each scans all the others first at equal priority), 300
    spread over all of them, 200 that match none."""
    def gen():
        out = [expectation_probe(i) for i in range(n - 1, max(-1, n - 501), -1)]
        out += [expectation_probe(i) for i in range(0, n, max(1, n // 300))][:300]
        out += [("GET", f"/api/r{i % 100}/missing{i}?page=0", None, None) for i in range(200)]
        return out
    return Step(name, run=many(gen))


def expectations_array(n, **kw):
    return lambda: jbytes([synth_expectation(i, **kw) for i in range(n)])


def update_by_id_step(n):
    def body():
        out = []
        for i in range(0, n, max(1, n // 1000)):
            e = synth_expectation(i)
            e["httpResponse"]["body"]["name"] = "updated"
            out.append(e)
        return jbytes(out)
    return Step("update-by-id", "PUT", "/mockserver/expectation", body)


def expectation_lifecycle_steps(n):
    """Matching with all n active, retrieve, update a thousand by id, clear by two filters, retrieve, reset."""
    return [matching_probes(n), retrieve_step(), update_by_id_step(n),
            Step("clear-by-method", "PUT", "/mockserver/clear?type=expectations", lambda: jbytes({"method": "DELETE"})),
            Step("clear-by-path", "PUT", "/mockserver/clear?type=expectations",
                 lambda: jbytes({"path": "/api/r7/item7"})),
            Step("retrieve-after", "PUT", "/mockserver/retrieve?type=active_expectations&format=json"),
            Step("reset", "PUT", "/mockserver/reset", compare="status")]


# maxExpectations defaults to at most 15000 on both servers; the tens-of-thousands cases lift it as a user with that
# many has to. The default-cap case measures the eviction instead.
MANY_EXPECTATIONS = {"MOCKSERVER_MAX_EXPECTATIONS": "100000"}
for n in (20000, 50000):
    case(f"expectations-one-call-{n}",
         [Step("create", "PUT", "/mockserver/expectation", expectations_array(n))] + expectation_lifecycle_steps(n),
         f"{n} expectations in one PUT, then match, retrieve, update by id, clear by filter, reset",
         env={**MANY_EXPECTATIONS, **BIG_BODY})
case("expectations-many-calls-10000",
     [Step("create", run=many(lambda: [("PUT", "/mockserver/expectation", jbytes(synth_expectation(i)),
                                        "application/json") for i in range(10000)]))]
     + expectation_lifecycle_steps(10000),
     "10000 expectations one PUT each, then match, retrieve, update by id, clear by filter, reset",
     env=MANY_EXPECTATIONS)
case("expectations-batches-200x100",
     [Step("create", run=many(lambda: [("PUT", "/mockserver/expectation",
                                        jbytes([synth_expectation(i) for i in range(b * 100, b * 100 + 100)]),
                                        "application/json") for b in range(200)], keep=False)),
      matching_probes(20000), retrieve_step()],
     "20000 expectations in 200 PUTs of 100, then match and retrieve", env=MANY_EXPECTATIONS)
case("expectations-default-cap-20000",
     [Step("create", "PUT", "/mockserver/expectation", expectations_array(20000)), retrieve_step(),
      matching_probes(20000)],
     "20000 expectations in one PUT under the default maxExpectations (eviction)", env=BIG_BODY)
case("expectations-priority-times-ttl-20000",
     [Step("create", "PUT", "/mockserver/expectation",
           lambda: jbytes([synth_expectation(i, priority=i % 10, times={"remainingTimes": 1 + i % 2, "unlimited": False},
                                             ttl={"timeUnit": "HOURS", "timeToLive": 1, "unlimited": False})
                           for i in range(20000)])),
      matching_probes(20000), matching_probes(20000, "match-again"), retrieve_step(),
      Step("clear-by-path", "PUT", "/mockserver/clear?type=expectations", lambda: jbytes({"path": "/api/r7/item7"})),
      Step("reset", "PUT", "/mockserver/reset", compare="status")],
     "20000 expectations with priorities, remainingTimes 1-2 and timeToLive; matching twice uses them up",
     env={**MANY_EXPECTATIONS, **BIG_BODY})


def log_traffic(n):
    """n requests in order: even ones GET (matched by the catch-all expectation), odd ones POST with a 1 KB JSON
    body (matched by none)."""
    def gen():
        out = []
        for i in range(n):
            if i % 2 == 0:
                out.append(("GET", f"/api/r{i % 100}/item{i}?page={i % 5}", None, None))
            else:
                out.append(("POST", f"/api/r{i % 100}/item{i}", jbytes({"id": i, "name": WORDS[i % 12],
                                                                         "items": list(range(i % 20)),
                                                                         "note": "p" * 900}), "application/json"))
        return out
    return gen


def log_steps(n):
    def seq(idx):
        return lambda: jbytes({"httpRequests": [{"method": "GET" if i % 2 == 0 else "POST",
                                                 "path": f"/api/r{i % 100}/item{i}"} for i in idx]})
    per_r8 = len(range(8, n, 100))
    retrieve = "/mockserver/retrieve?type="
    return [
        Step("expectation", "PUT", "/mockserver/expectation",
             lambda: jbytes({"httpRequest": {"method": "GET", "path": "/api/.*"},
                             "httpResponse": {"statusCode": 200, "body": "ok"}})),
        Step("record", run=many(log_traffic(n), keep=False)),
        Step("requests-json", "PUT", retrieve + "requests&format=json"),
        Step("requests-log-entries", "PUT", retrieve + "requests&format=log_entries"),
        Step("requests-java", "PUT", retrieve + "requests&format=java"),
        Step("request-responses", "PUT", retrieve + "request_responses&format=json"),
        Step("logs", "PUT", retrieve + "logs"),
        Step("requests-filtered", "PUT", retrieve + "requests&format=json", lambda: jbytes({"path": "/api/r8/.*"})),
        Step("verify-hit", "PUT", "/mockserver/verify",
             lambda: jbytes({"httpRequest": {"path": f"/api/r{(n - 2) % 100}/item{n - 2}"}, "times": {"atLeast": 1}})),
        Step("verify-count", "PUT", "/mockserver/verify",
             lambda: jbytes({"httpRequest": {"method": "GET", "path": "/api/r8/.*"},
                             "times": {"atLeast": per_r8, "atMost": per_r8}})),
        Step("verify-miss", "PUT", "/mockserver/verify",
             lambda: jbytes({"httpRequest": {"path": "/never/sent"}, "times": {"atLeast": 1}})),
        Step("sequence-first", "PUT", "/mockserver/verifySequence", seq([0, 1, 2])),
        Step("sequence-last", "PUT", "/mockserver/verifySequence", seq([n - 3, n - 2, n - 1])),
        Step("sequence-miss", "PUT", "/mockserver/verifySequence", seq([n - 1, n - 2])),
        Step("clear-log-by-path", "PUT", "/mockserver/clear?type=log", lambda: jbytes({"path": "/api/r8/.*"})),
        Step("requests-after-clear", "PUT", retrieve + "requests&format=json", lambda: jbytes({"path": "/api/r8/.*"})),
        Step("reset", "PUT", "/mockserver/reset", compare="status"),
    ]


case("log-30000", log_steps(30000), "30000 requests logged (default maxLogEntries), then every retrieve format, "
     "verify, verifySequence, clear by filter, reset")
case("log-100000", log_steps(100000), "100000 requests logged, past the default maxLogEntries (250000 entries)")
case("log-evict-20000", log_steps(60000), "60000 requests logged under maxLogEntries 20000 (eviction)",
     env={"MOCKSERVER_MAX_LOG_ENTRIES": "20000"})


# ---------------------------------------------------------------------------------------------------------------
# Multi-megabyte bodies against body matchers, templates and OpenAPI validation.

def big_items(n, broken=False):
    """n records of about 220 bytes each; `broken` changes only the last one (id, price type), so a matcher has to
    read to the end to tell."""
    items = []
    for i in range(n):
        items.append({"id": i, "sku": f"SKU-{i:08d}", "name": f"{WORDS[i % 12]} {WORDS[(i * 7) % 12]}",
                      "price": round(i * 0.37 % 1000, 2), "active": i % 3 != 0, "tags": WORDS[i % 5:i % 5 + 3],
                      "address": {"street": f"{i} Main St", "city": WORDS[i % 12].title(), "zip": f"{i % 100000:05d}",
                                  "country": ["US", "DE", "KZ"][i % 3]}})
    if broken:
        items[-1]["id"] = -1
        items[-1]["price"] = "free"
    return items


BIG_N = 20000  # about 4 MB of JSON, 5.5 MB of XML


def big_json(broken=False, version="1"):
    return {"meta": {"version": version, "count": BIG_N, "source": "scale"}, "items": big_items(BIG_N, broken)}


def _cached(fn):
    """fn's value, computed on the first call."""
    cache = {}

    def get():
        if "v" not in cache:
            cache["v"] = fn()
        return cache["v"]
    return get


def big_json_bytes(**kw):
    return _cached(lambda: jbytes(big_json(**kw)))


def big_xml(broken=False):
    parts = ['<?xml version="1.0" encoding="UTF-8"?><catalog version="1">']
    for it in big_items(BIG_N, broken):
        a = it["address"]
        parts.append(f'<item id="{it["id"]}"><sku>{it["sku"]}</sku><name>{it["name"]}</name>'
                     f'<price>{it["price"]}</price><active>{str(it["active"]).lower()}</active>'
                     f'<tags>{"".join(f"<tag>{t}</tag>" for t in it["tags"])}</tags>'
                     f'<address><street>{a["street"]}</street><city>{a["city"]}</city><zip>{a["zip"]}</zip>'
                     f'<country>{a["country"]}</country></address></item>')
    parts.append("</catalog>")
    return "".join(parts)


ITEM_SCHEMA = {"type": "object", "required": ["id", "sku", "name", "price", "active"], "properties": {
    "id": {"type": "integer", "minimum": 0}, "sku": {"type": "string", "pattern": "^SKU-[0-9]{8}$"},
    "name": {"type": "string", "minLength": 1, "maxLength": 64}, "price": {"type": "number", "minimum": 0},
    "active": {"type": "boolean"}, "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
    "address": {"type": "object", "required": ["street", "city"], "properties": {
        "street": {"type": "string"}, "city": {"type": "string"}, "zip": {"type": "string", "pattern": "^[0-9]{5}$"},
        "country": {"type": "string", "enum": ["US", "DE", "KZ"]}}}}}
DOC_SCHEMA = {"type": "object", "required": ["meta", "items"], "properties": {
    "meta": {"type": "object", "required": ["version"], "properties": {"version": {"type": "string"},
                                                                       "count": {"type": "integer"}}},
    "items": {"type": "array", "items": ITEM_SCHEMA}}}

XML_SCHEMA = ('<?xml version="1.0" encoding="UTF-8"?><xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">'
              '<xs:element name="catalog"><xs:complexType><xs:sequence>'
              '<xs:element name="item" maxOccurs="unbounded"><xs:complexType><xs:sequence>'
              '<xs:element name="sku" type="xs:string"/><xs:element name="name" type="xs:string"/>'
              '<xs:element name="price" type="xs:decimal"/><xs:element name="active" type="xs:boolean"/>'
              '<xs:element name="tags"><xs:complexType><xs:sequence>'
              '<xs:element name="tag" type="xs:string" minOccurs="0" maxOccurs="unbounded"/></xs:sequence>'
              '</xs:complexType></xs:element>'
              '<xs:element name="address"><xs:complexType><xs:sequence>'
              '<xs:element name="street" type="xs:string"/><xs:element name="city" type="xs:string"/>'
              '<xs:element name="zip" type="xs:string"/><xs:element name="country" type="xs:string"/>'
              '</xs:sequence></xs:complexType></xs:element>'
              '</xs:sequence><xs:attribute name="id" type="xs:nonNegativeInteger" use="required"/>'
              '</xs:complexType></xs:element></xs:sequence>'
              '<xs:attribute name="version" type="xs:string"/></xs:complexType></xs:element></xs:schema>')


def body_matcher_case(matcher, hit, miss, ctype="application/json"):
    """An expectation with one body matcher; a multi-megabyte request it matches, one it does not (logged with
    the reason), then the request log holding both retrieved."""
    return [Step("expectation", "PUT", "/mockserver/expectation",
                 lambda: jbytes({"httpRequest": {"method": "POST", "path": "/big", "body": matcher()},
                                 "httpResponse": {"statusCode": 200, "body": "matched"}})),
            Step("match", "POST", "/big", hit, content_type=ctype),
            Step("miss", "POST", "/big", miss, content_type=ctype, compare="status"),
            Step("requests", "PUT", "/mockserver/retrieve?type=requests&format=json")]




BIG_XML = _cached(lambda: big_xml().encode())
BIG_XML_BROKEN = _cached(lambda: big_xml(broken=True).encode())

case("body-json-partial-5mb",
     body_matcher_case(lambda: {"type": "JSON", "json": {"meta": {"version": "1"}}, "matchType": "ONLY_MATCHING_FIELDS"},
                       big_json_bytes(), big_json_bytes(version="2")),
     "JSON matcher ONLY_MATCHING_FIELDS (a small subset) against a 4 MB body", env=BIG_BODY)
case("body-json-strict-5mb",
     body_matcher_case(lambda: {"type": "JSON", "json": big_json(), "matchType": "STRICT"},
                       big_json_bytes(), big_json_bytes(broken=True)),
     "JSON matcher STRICT with the whole 4 MB document", env=BIG_BODY)
case("body-json-schema-5mb",
     body_matcher_case(lambda: {"type": "JSON_SCHEMA", "jsonSchema": DOC_SCHEMA},
                       big_json_bytes(), big_json_bytes(broken=True)),
     "JSON Schema matcher against a 4 MB body, 20000 items", env=BIG_BODY)
case("body-jsonpath-5mb",
     body_matcher_case(lambda: {"type": "JSON_PATH", "jsonPath": f"$.items[?(@.id == {BIG_N - 1})]"},
                       big_json_bytes(), big_json_bytes(broken=True)),
     "JSONPath filter over a 4 MB body", env=BIG_BODY)
case("body-string-exact-5mb",
     body_matcher_case(lambda: {"type": "STRING", "string": big_json_bytes()().decode()},
                       big_json_bytes(), big_json_bytes(broken=True), ctype="text/plain"),
     "exact string matcher with the whole 4 MB text", env=BIG_BODY)
case("body-xpath-5mb",
     body_matcher_case(lambda: {"type": "XPATH", "xpath": f"/catalog/item[@id='{BIG_N - 1}']/name"},
                       BIG_XML, BIG_XML_BROKEN, ctype="application/xml"),
     "XPath over a 5.5 MB XML body", env=BIG_BODY)
case("body-xml-exact-5mb",
     body_matcher_case(lambda: {"type": "XML", "xml": BIG_XML().decode()}, BIG_XML, BIG_XML_BROKEN,
                       ctype="application/xml"),
     "XML matcher with the whole 5.5 MB document", env=BIG_BODY)
case("body-xml-schema-5mb",
     body_matcher_case(lambda: {"type": "XML_SCHEMA", "xmlSchema": XML_SCHEMA}, BIG_XML, BIG_XML_BROKEN,
                       ctype="application/xml"),
     "XML Schema matcher against a 5.5 MB body", env=BIG_BODY)


def template_case(kind, template):
    return [Step("expectation", "PUT", "/mockserver/expectation",
                 lambda: jbytes({"httpRequest": {"method": "POST", "path": "/tpl"},
                                 "httpResponseTemplate": {"templateType": kind, "template": template}})),
            Step("render", "POST", "/tpl", big_json_bytes()),
            Step("render-again", "POST", "/tpl", big_json_bytes())]


case("template-velocity-json-5mb",
     template_case("VELOCITY", '#set($j = $json.parse($request.body)){"statusCode": 200, "body": '
                               '"$j.items.size() $j.items[19999].sku $j.meta.version"}'),
     "Velocity template parsing a 4 MB request body", env=BIG_BODY)
case("template-velocity-echo-5mb",
     template_case("VELOCITY", '{"statusCode": 200, "body": "$request.body.length()"}'),
     "Velocity template reading a 4 MB request body", env=BIG_BODY)
case("template-mustache-jsonpath-5mb",
     template_case("MUSTACHE", '{"statusCode": 200, "body": "{{#jsonPath}}$.items[19999].sku{{/jsonPath}}'
                               '{{jsonPathResult}}"}'),
     "Mustache template with a JSONPath over a 4 MB request body", env=BIG_BODY)


def bulk_spec():
    """synth_openapi(2000)'s 1 MB of operations and schemas, plus /bulk whose request and response bodies are the
    multi-megabyte document."""
    spec = synth_openapi(2000)
    spec.pop("servers")
    spec["components"]["schemas"]["Item"] = ITEM_SCHEMA
    spec["components"]["schemas"]["Doc"] = {**DOC_SCHEMA, "properties": {
        **DOC_SCHEMA["properties"], "items": {"type": "array", "items": {"$ref": "#/components/schemas/Item"}}}}
    doc = {"application/json": {"schema": {"$ref": "#/components/schemas/Doc"}}}
    spec["paths"]["/bulk"] = {
        "post": {"operationId": "bulkCreate", "requestBody": {"required": True, "content": doc},
                 "responses": {"201": {"description": "created"}}},
        "get": {"operationId": "bulkList", "responses": {"200": {"description": "ok", "content": doc}}}}
    return json.dumps(spec, separators=(",", ":"))


BULK_SPEC = _cached(bulk_spec)

case("openapi-validate-request-5mb",
     [Step("expectation", "PUT", "/mockserver/expectation",
           lambda: jbytes({"httpRequest": {"specUrlOrPayload": BULK_SPEC(), "operationId": "bulkCreate"},
                           "httpResponse": {"statusCode": 201, "body": "created"}})),
      Step("match", "POST", "/bulk", big_json_bytes()),
      Step("miss", "POST", "/bulk", big_json_bytes(broken=True), compare="status"),
      Step("requests", "PUT", "/mockserver/retrieve?type=requests&format=json")],
     "an OpenAPI operation matcher (1 MB spec) against 4 MB request bodies", env=BIG_BODY)
case("openapi-validate-response-5mb",
     [Step("expectation", "PUT", "/mockserver/expectation",
           lambda: jbytes({"httpRequest": {"specUrlOrPayload": BULK_SPEC(), "operationId": "bulkList"},
                           "httpResponse": {"statusCode": 200, "headers": {"Content-Type": ["application/json"]},
                                            "body": big_json()}})),
      Step("respond", "GET", "/bulk"),
      Step("respond-again", "GET", "/bulk"),
      Step("logs", "PUT", "/mockserver/retrieve?type=logs", compare="status")],
     "openAPIResponseValidation of a 4 MB mock response against a 1 MB spec",
     env={**BIG_BODY, "MOCKSERVER_OPENAPI_RESPONSE_VALIDATION": "true"})


# ---------------------------------------------------------------------------------------------------------------
# Docker.

def log(msg):
    print(f"[scale] {msg}", file=sys.stderr, flush=True)


def docker(*args, check=True, timeout=120):
    r = subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError(f"docker {' '.join(args[:3])}: {r.stderr.strip()}")
    return r.stdout.strip()


def docker_socket():
    host = os.environ.get("DOCKER_HOST") or docker("context", "inspect", "--format", "{{.Endpoints.docker.Host}}")
    if not host.startswith("unix://"):
        raise SystemExit(f"Docker host {host}: only a unix socket is supported (the Engine API is read for stats)")
    return host[len("unix://"):]


class UnixConnection(http.client.HTTPConnection):
    def __init__(self, path, timeout=10):
        super().__init__("localhost", timeout=timeout)
        self.unix_path = path

    def connect(self):
        s = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        s.settimeout(self.timeout)
        s.connect(self.unix_path)
        self.sock = s


def engine_stats(sock, name):
    """CPU nanoseconds and working-set bytes of a container, from the Engine API (works for any image)."""
    c = UnixConnection(sock)
    try:
        c.request("GET", f"/containers/{name}/stats?stream=false&one-shot=true")
        r = c.getresponse()
        data = r.read()
        if r.status != 200:
            return None
        s = json.loads(data)
    except (OSError, ValueError, http.client.HTTPException):
        return None
    finally:
        c.close()
    mem = s.get("memory_stats") or {}
    usage = mem.get("usage")
    if usage is None:
        return None
    inactive = (mem.get("stats") or {}).get("inactive_file", 0)
    cpu = ((s.get("cpu_stats") or {}).get("cpu_usage") or {}).get("total_usage", 0)
    return cpu, max(0, usage - inactive)


class Sampler(threading.Thread):
    def __init__(self, sock, name, interval=0.1):
        super().__init__(daemon=True)
        self.sock, self.name_, self.interval = sock, name, interval
        self.peak, self.stop_ = 0, threading.Event()

    def run(self):
        while not self.stop_.is_set():
            st = engine_stats(self.sock, self.name_)
            if st:
                self.peak = max(self.peak, st[1])
            self.stop_.wait(self.interval)

    def finish(self):
        self.stop_.set()
        self.join(5)
        return self.peak


STARTED = set()


def remove(name):
    docker("rm", "-f", "-v", name, check=False)
    STARTED.discard(name)


def start_container(side, case_name):
    name = f"{PREFIX}-{side}-{case_name}"
    remove(name)
    args = ["run", "-d", "--name", name, f"--memory={ARGS.memory}", f"--memory-swap={ARGS.memory}",
            f"--cpus={ARGS.cpus}", "--platform=linux/arm64", "-p", "127.0.0.1::1080"]
    for k, v in CASE_ENV.get(case_name, {}).items():
        args += ["-e", f"{k}={v}"]
    for target, files in CASE_MOUNTS.get(case_name, {}).items():
        host = os.path.join(ARGS.dir, "mounts", f"{side}-{case_name}", target.strip("/").replace("/", "_"))
        shutil.rmtree(host, ignore_errors=True)
        os.makedirs(host)
        os.chmod(host, 0o777)
        for fname, gen in files.items():
            fp = os.path.join(host, fname)
            with open(fp, "wb") as f:
                f.write(gen())
            os.chmod(fp, 0o666)
        args += ["-v", f"{host}:{target}"]
    if side == "java":
        env = read_oracle_env()
        if ARGS.java_options != "image":
            args += ["-e", f"JDK_JAVA_OPTIONS={ARGS.java_options or default_java_options(env)}"]
        args += [env["ORACLE_IMAGE"]]
    else:
        args += [ARGS.image]
    STARTED.add(name)
    docker(*args)
    port = int(docker("port", name, "1080/tcp").splitlines()[0].rsplit(":", 1)[1])
    return name, port


def read_oracle_env():
    env = {}
    with open(os.path.join(REPO, "oracle.env")) as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k] = v
    return env


def default_java_options(env):
    # The Makefile's ORACLE_JVM_OPTIONS without -XX:-OmitStackTraceInFastThrow, which only recording needs.
    return f"-XX:ActiveProcessorCount={env['ORACLE_ACTIVE_PROCESSORS']} -Xmx{env['ORACLE_MAX_HEAP_BYTES']}"


def container_state(name):
    try:
        s = json.loads(docker("inspect", "--format", "{{json .State}}", name, check=False) or "{}")
    except ValueError:
        return {}
    return s


# ---------------------------------------------------------------------------------------------------------------
# HTTP against the servers.

class Answer:
    def __init__(self, status=None, seconds=None, body=b"", error=None):
        self.status, self.seconds, self.body, self.error = status, seconds, body, error


def call(port, method, path, body, content_type, timeout):
    t0 = time.monotonic()
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=max(0.5, timeout))
    try:
        # The container's own address: a Host naming the published port reads as a request to proxy (502).
        headers = {"Host": "localhost:1080"}
        if body is not None:
            headers["Content-Type"] = content_type
        if body is None and method == "PUT":
            headers["Content-Length"] = "0"
        conn.request(method, path, body=body, headers=headers)
        r = conn.getresponse()
        data = r.read()
        return Answer(r.status, time.monotonic() - t0, data)
    except socket.timeout:
        return Answer("TIMEOUT", time.monotonic() - t0, error="timeout")
    except (OSError, http.client.HTTPException) as e:
        return Answer("ERROR", time.monotonic() - t0, error=f"{type(e).__name__}: {e}")
    finally:
        conn.close()


def wait_ready(port, name, limit=180):
    deadline = time.monotonic() + limit
    while time.monotonic() < deadline:
        a = call(port, "PUT", "/mockserver/status", None, "application/json", 2)
        if a.status == 200:
            return True
        st = container_state(name)
        if st and not st.get("Running"):
            raise RuntimeError(f"{name} exited during start: {docker('logs', '--tail', '20', name, check=False)}")
        time.sleep(0.25)
    raise RuntimeError(f"{name} not ready in {limit}s")


def run_side(side, case_name, steps, sock):
    out = {"side": side, "steps": [], "responsive": None, "oom": False, "peak": None}
    t_start = time.monotonic()
    name, port = start_container(side, case_name)
    try:
        wait_ready(port, name, limit=max(180, ARGS.timeout))
        ready = time.monotonic() - t_start
        if case_name in CASE_STARTUP:
            st = engine_stats(sock, name)
            out["steps"].append({"name": "startup", "status": 200, "seconds": ready, "cpu": st[0] / 1e9 if st else None,
                                 "bytes": 0, "error": None, "_body": b""})
        time.sleep(0.5)
        idle = engine_stats(sock, name)
        out["idle_mem"] = idle[1] if idle else None
        sampler = Sampler(sock, name)
        sampler.start()
        deadline = time.monotonic() + ARGS.timeout
        timed_out = False
        for step in steps:
            if not step.measured:
                step.run(port)
                continue
            if timed_out:
                out["steps"].append({"name": step.name, "status": "SKIP"})
                continue
            body = step.body()
            before = engine_stats(sock, name)
            remaining = deadline - time.monotonic()
            if step.run is not None:
                a = step.run(port, remaining)
            else:
                a = call(port, step.method, step.path, body, step.content_type, remaining)
            after = engine_stats(sock, name)
            cpu = (after[0] - before[0]) / 1e9 if before and after else None
            out["steps"].append({"name": step.name, "status": a.status, "seconds": a.seconds, "cpu": cpu,
                                 "bytes": len(a.body), "error": a.error, "_body": a.body,
                                 "request_bytes": len(body) if body else 0, "info": getattr(a, "info", None)})
            if a.status in ("TIMEOUT", "ERROR"):
                timed_out = True
        out["peak"] = sampler.finish()
        st = container_state(name)
        out["oom"] = bool(st.get("OOMKilled"))
        if st.get("Running"):
            a = call(port, "PUT", "/mockserver/status", None, "application/json", 2)
            out["responsive"] = "yes" if a.status == 200 else f"no ({a.status})"
        else:
            out["responsive"] = "dead (OOM)" if out["oom"] else f"dead (exit {st.get('ExitCode')})"
        if side == "java":
            out["log_losses"] = container_log_losses(name)
        if ARGS.keep_answers:
            d = os.path.join(ARGS.dir, "answers", case_name)
            os.makedirs(d, exist_ok=True)
            for s in out["steps"]:
                if s.get("_body"):
                    with open(os.path.join(d, f"{side}-{s['name']}.body"), "wb") as f:
                        f.write(s["_body"])
    finally:
        remove(name)
        shutil.rmtree(os.path.join(ARGS.dir, "mounts", f"{side}-{case_name}"), ignore_errors=True)
    return out


# ---------------------------------------------------------------------------------------------------------------
# Comparison.

UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
STAMP = re.compile(r"\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?")
ADDR = re.compile(r"\b(?:\d{1,3}(?:\.\d{1,3}){3}|localhost):\d+")
DROP = {"id", "epochTime", "timestamp", "created", "updated", "correlationId", "logCorrelationId", "startedAt"}


def normalise(v):
    if isinstance(v, dict):
        return {k: normalise(x) for k, x in v.items() if k not in DROP}
    if isinstance(v, list):
        return [normalise(x) for x in v]
    if isinstance(v, str):
        return ADDR.sub("<addr>", STAMP.sub("<ts>", UUID.sub("<uuid>", v)))
    return v


def canon(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"))


# The oracle's event log takes entries through a fixed ring drained by one logging thread; when they arrive faster
# than it records them, or their bodies exceed the in-flight byte cap, it drops them and warns once per cause. A
# dropped request is missing from retrieve and verify, so the answers that follow depend on thread timing. Our log
# records synchronously and drops none.
LOG_LOSS_WARNINGS = (("Log event ring buffer full", "ring full"),
                     ("Log event in-flight byte budget reached", "in-flight bytes"))


def log_losses(lines):
    """The causes of dropped log events the oracle's log lines warn about, in the order first seen."""
    found = []
    for line in lines:
        for marker, cause in LOG_LOSS_WARNINGS:
            if marker in line and cause not in found:
                found.append(cause)
    return found


def container_log_losses(name):
    """`log_losses` over a container's whole output, streamed (an oracle at INFO writes hundreds of MB)."""
    with subprocess.Popen(["docker", "logs", name], stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          text=True, errors="replace") as p:
        return log_losses(p.stdout)


def with_losses(agree, losses):
    """A disagreement on a case where the oracle dropped log events says so: its answers then rest on the entries
    its logging thread happened to keep."""
    if not losses or agree in ("yes", "-"):
        return agree
    return f"{agree}, java dropped log events ({', '.join(losses)})"


DIGITS = re.compile(r"\d+")


def blur_requests(v):
    """An `explainUnmatched` answer with the identity of its requests blurred (every number in it), so that two
    answers agree when they explain the same number of requests, each against the same expectations, whichever
    requests the logs happened to keep."""
    if isinstance(v, dict):
        return {k: blur_requests(x) for k, x in v.items()}
    if isinstance(v, list):
        return [blur_requests(x) for x in v]
    if isinstance(v, str):
        return DIGITS.sub("#", v)
    return v


def compare(mode, a, b, losses=()):
    if a["status"] != b["status"]:
        return f"status {a['status']}/{b['status']}"
    if mode == "status" or a["status"] in ("TIMEOUT", "ERROR", "SKIP", "FAIL"):
        return "yes"
    ba, bb = a.get("_body") or b"", b.get("_body") or b""
    try:
        ja, jb = json.loads(ba), json.loads(bb)
    except ValueError:
        ta, tb = (ADDR.sub("", STAMP.sub("", UUID.sub("", x.decode("utf-8", "replace")))) for x in (ba, bb))
        return "yes" if ta == tb else f"text {len(ba)}/{len(bb)} B"
    na, nb = normalise(ja), normalise(jb)
    if isinstance(na, list) and isinstance(nb, list):
        ca, cb = collections.Counter(map(canon, na)), collections.Counter(map(canon, nb))
        if ca == cb:
            return "yes"
        common = sum((ca & cb).values())
        return f"{common}/{max(len(na), len(nb))} same ({len(na)} vs {len(nb)})"
    if canon(na) == canon(nb):
        return "yes"
    # Which requests `explainUnmatched` explains are the newest the log kept: after dropped log events, not the
    # requests ours kept.
    if losses and isinstance(na, dict) and isinstance(nb, dict) and "unmatchedRequests" in na \
            and canon(blur_requests(na)) == canon(blur_requests(nb)):
        return "yes"
    return f"differs {len(ba)}/{len(bb)} B"


# ---------------------------------------------------------------------------------------------------------------
# Report.

def fmt_bytes(n):
    if n is None:
        return "-"
    for unit in ("B", "K", "M", "G"):
        if n < 1024 or unit == "G":
            return f"{n:.0f}{unit}" if unit in ("B", "K") else f"{n:.1f}{unit}"
        n /= 1024


def fmt_side(step, peak):
    if step is None:
        return "-"
    st = step["status"]
    if st in ("SKIP", "FAIL"):
        return st
    t = f"{step['seconds']:.2f}s" if step.get("seconds") is not None else "-"
    cpu = f"{step['cpu']:.2f}s" if step.get("cpu") is not None else "-"
    return f"{st} {t} cpu {cpu} pk {fmt_bytes(peak)}"


def fmt_info(step):
    info = (step or {}).get("info") or {}
    return " ".join(f"{k}={v}" for k, v in info.items()) or "-"


def ratio(a, b):
    if a is None or b is None or not b:
        return "-"
    return f"{a / b:.2f}x"


def print_table(results):
    rows = [("case/step", "java (status time cpu peak)", "rs (status time cpu peak)", "time rs/j", "peak rs/j",
             "agree", "responsive j/rs", "info j || rs")]
    for r in results:
        j, s = r["java"], r["rs"]
        names = [st["name"] for st in (j or s)["steps"]]
        for i, n in enumerate(names):
            js = j["steps"][i] if j and i < len(j["steps"]) else None
            rs = s["steps"][i] if s and i < len(s["steps"]) else None
            tr = ratio(rs and rs.get("seconds"), js and js.get("seconds")) if js and rs else "-"
            pr = ratio(s and s["peak"], j and j["peak"]) if i == 0 and j and s else ""
            resp = f"{j['responsive'] if j else '-'}/{s['responsive'] if s else '-'}" if i == len(names) - 1 else ""
            info = " || ".join(fmt_info(x) for x in (js, rs)) if (js and js.get("info")) or (rs and rs.get("info")) else ""
            rows.append((f"{r['case']}/{n}", fmt_side(js, j["peak"] if j and i == 0 else None),
                         fmt_side(rs, s["peak"] if s and i == 0 else None), tr, pr, r["agree"][i], resp, info))
    widths = [max(len(str(row[c])) for row in rows) for c in range(len(rows[0]))]
    for k, row in enumerate(rows):
        print(" | ".join(str(v).ljust(w) for v, w in zip(row, widths)).rstrip())
        if k == 0:
            print("-+-".join("-" * w for w in widths))
    print("\npeak = the case's peak working set (all its steps), shown on the first step's row")


def run_case(case_name, sock):
    steps, note = CASES[case_name]
    log(f"case {case_name}: {note}")
    res = {"case": case_name, "note": note, "java": None, "rs": None}
    for side in ARGS.sides:
        try:
            res[side] = run_side(side, case_name, steps, sock)
        except RuntimeError as e:
            log(f"  {side} failed: {e}")
            res[side] = {"side": side, "peak": None, "responsive": "start failed", "oom": False, "error": str(e),
                         "steps": [{"name": s.name, "status": "FAIL"} for s in
                                   ([Step("startup")] if case_name in CASE_STARTUP else []) + [s for s in steps if s.measured]]}
        for st in res[side]["steps"]:
            info = f" {json.dumps(st['info'])}" if st.get("info") else ""
            log(f"  {side} {st['name']}: {st['status']} {st.get('seconds') or 0:.2f}s "
                f"cpu {st.get('cpu') or 0:.2f}s {st.get('bytes', 0)} B{' ' + st['error'] if st.get('error') else ''}{info}")
        log(f"  {side} peak {fmt_bytes(res[side]['peak'])} responsive {res[side]['responsive']}")
        if res[side].get("log_losses"):
            log(f"  {side} dropped log events: {', '.join(res[side]['log_losses'])}")
    measured = ([Step("startup", compare="status")] if case_name in CASE_STARTUP else []) + [s for s in steps if s.measured]
    res["agree"] = []
    for i, s in enumerate(measured):
        if res["java"] and res["rs"]:
            res["agree"].append(with_losses(compare(s.compare, res["java"]["steps"][i], res["rs"]["steps"][i],
                                    res["java"].get("log_losses")),
                                            res["java"].get("log_losses")))
        else:
            res["agree"].append("-")
    for s in steps:
        s._body = None
    for side in ("java", "rs"):
        if res[side]:
            for st in res[side]["steps"]:
                st.pop("_body", None)
    return res


def gate_case(policy, res, again, failed):
    """A case's result under the gate: run again while it violates the policy, up to `retries` more times (the
    oracle's own times vary about 2x between runs, so one slow attempt proves nothing); the result of the first
    attempt that passes, or of the last. A case that still violates is added to `failed`, one line per violation."""
    attempts = 1 + policy["defaults"]["retries"]
    for attempt in range(1, attempts + 1):
        found = gate.evaluate(policy, res)
        if not found:
            return res
        lines = gate.report(policy, res, found, attempt, attempts)
        log("\n".join(lines))
        if attempt < attempts:
            res = again()
    failed.extend(lines)
    return res


def cleanup(*_):
    for name in list(STARTED):
        remove(name)


def main():
    global ARGS
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("cases", nargs="*", help="case names or glob-like prefixes (`openapi-`); none or `all`: every case")
    p.add_argument("--list", action="store_true", help="list the cases and exit")
    p.add_argument("--fetch", action="store_true", help="fetch and check every public input, then exit")
    p.add_argument("--image", default=os.environ.get("SCALE_IMAGE", DEFAULT_IMAGE), help="our image")
    p.add_argument("--memory", default="4g", help="container memory limit, both servers (default 4g)")
    p.add_argument("--cpus", default="4", help="container CPU limit, both servers (default 4)")
    p.add_argument("--timeout", type=float, default=300, help="per-case limit on the measured steps, s (default 300)")
    p.add_argument("--java-options", default=None, help="JDK_JAVA_OPTIONS for the oracle (default: the Makefile's, a 14 GiB heap ceiling and 6 processors; "
                        "`image`: none, the image's own MaxRAMPercentage of the container limit)")
    p.add_argument("--side", choices=["both", "java", "rs"], default="both")
    p.add_argument("--dir", default=os.environ.get("SCALE_DIR", DEFAULT_DIR), help="inputs cache, answers, results")
    p.add_argument("--keep-answers", action="store_true", help="write each answer body under DIR/answers/")
    p.add_argument("--json", default=None, help="write the results as JSON to this file")
    p.add_argument("--gate", action="store_true",
                   help="the CI gate: run the cases the policy (--gate-policy) lists, or those named, run a failing "
                        "case again up to the policy's `retries` times, and exit 1 when a case still fails: ours "
                        "slower or heavier than the oracle beyond the margins, a step that does not answer, answers "
                        "that differ (see gate.py; listed exceptions allowed)")
    p.add_argument("--gate-policy", default=gate.POLICY, help="the gate's policy file (default tools/scale/gate.json)")
    p.add_argument("--gate-groups", action="store_true",
                   help="print the gate's cases as a JSON list of comma-separated groups, one per runner, and exit")
    p.add_argument("--openapi-file", default=None,
                   help="add the case `openapi-file`: this file, a PUT /mockserver/openapi body, imported as the "
                        "dashboard does (`includeLoadProblems=true`), then retrieved; for a spec that cannot be "
                        "committed")
    ARGS = p.parse_args()
    ARGS.sides = ["java", "rs"] if ARGS.side == "both" else [ARGS.side]
    if ARGS.openapi_file:
        path = ARGS.openapi_file
        case("openapi-file", [Step("import", "PUT", "/mockserver/openapi?includeLoadProblems=true",
                                   lambda: open(path, "rb").read()), retrieve_step()],
             f"PUT /openapi with {os.path.basename(path)}", env=BIG_BODY)

    if ARGS.gate_groups:
        print(json.dumps(gate.groups(gate.load(ARGS.gate_policy))))
        return 0
    if ARGS.list:
        for n, (_, note) in CASES.items():
            print(f"{n:32} {note}")
        return 0
    if ARGS.fetch:
        for n, (_, _, lic) in INPUTS.items():
            input_bytes(n)
            print(f"ok {n} ({lic})")
        return 0

    policy = gate.load(ARGS.gate_policy) if ARGS.gate else None
    wanted = ARGS.cases or (list(policy["cases"]) if policy else ["all"])
    names = []
    for w in wanted:
        hits = list(CASES) if w == "all" else [c for c in CASES if c == w or (w.endswith("-") and c.startswith(w))]
        if not hits:
            raise SystemExit(f"unknown case {w}; --list shows them")
        names += [h for h in hits if h not in names]

    sock = docker_socket()
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    results, failed = [], []
    try:
        for n in names:
            try:
                res = run_case(n, sock)
                if policy:
                    res = gate_case(policy, res, lambda n=n: run_case(n, sock), failed)
                results.append(res)
            except RuntimeError as e:
                log(f"case {n} failed: {e}")
                if policy:
                    failed.append(f"gate: {n} did not run: {e}")
            if ARGS.json:
                with open(ARGS.json, "w") as f:
                    json.dump(results, f, indent=1, default=str)
    except KeyboardInterrupt:
        log("interrupted")
    finally:
        cleanup()
    print_table(results)
    if policy:
        for line in gate.known(policy, results):
            print(line)
        print("\n".join(failed) if failed else f"gate: passed ({len(results)} cases)")
    return 1 if failed else 0


ARGS = None

if __name__ == "__main__":
    sys.exit(main())
