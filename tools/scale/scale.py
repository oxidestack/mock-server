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
    def __init__(self, name, method, path, body=None, content_type="application/json", measured=True, run=None,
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


CASES = collections.OrderedDict()


CASE_ENV = {}


def case(name, steps, note="", env=None):
    CASES[name] = (steps, note)
    CASE_ENV[name] = env or {}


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
    # The Makefile's ORACLE_JVM_OPTIONS.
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
    name, port = start_container(side, case_name)
    try:
        wait_ready(port, name)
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
            a = call(port, step.method, step.path, body, step.content_type, remaining)
            after = engine_stats(sock, name)
            cpu = (after[0] - before[0]) / 1e9 if before and after else None
            out["steps"].append({"name": step.name, "status": a.status, "seconds": a.seconds, "cpu": cpu,
                                 "bytes": len(a.body), "error": a.error, "_body": a.body,
                                 "request_bytes": len(body) if body else 0})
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
        if ARGS.keep_answers:
            d = os.path.join(ARGS.dir, "answers", case_name)
            os.makedirs(d, exist_ok=True)
            for s in out["steps"]:
                if s.get("_body"):
                    with open(os.path.join(d, f"{side}-{s['name']}.body"), "wb") as f:
                        f.write(s["_body"])
    finally:
        remove(name)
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


def compare(mode, a, b):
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
    return "yes" if canon(na) == canon(nb) else f"differs {len(ba)}/{len(bb)} B"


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


def ratio(a, b):
    if a is None or b is None or not b:
        return "-"
    return f"{a / b:.2f}x"


def print_table(results):
    rows = [("case/step", "java (status time cpu peak)", "rs (status time cpu peak)", "time rs/j", "peak rs/j",
             "agree", "responsive j/rs")]
    for r in results:
        j, s = r["java"], r["rs"]
        names = [st["name"] for st in (j or s)["steps"]]
        for i, n in enumerate(names):
            js = j["steps"][i] if j and i < len(j["steps"]) else None
            rs = s["steps"][i] if s and i < len(s["steps"]) else None
            tr = ratio(rs and rs.get("seconds"), js and js.get("seconds")) if js and rs else "-"
            pr = ratio(s and s["peak"], j and j["peak"]) if i == 0 and j and s else ""
            resp = f"{j['responsive'] if j else '-'}/{s['responsive'] if s else '-'}" if i == len(names) - 1 else ""
            rows.append((f"{r['case']}/{n}", fmt_side(js, j["peak"] if j and i == 0 else None),
                         fmt_side(rs, s["peak"] if s and i == 0 else None), tr, pr, r["agree"][i], resp))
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
                         "steps": [{"name": s.name, "status": "FAIL"} for s in steps if s.measured]}
        for st in res[side]["steps"]:
            log(f"  {side} {st['name']}: {st['status']} {st.get('seconds') or 0:.2f}s "
                f"cpu {st.get('cpu') or 0:.2f}s {st.get('bytes', 0)} B{' ' + st['error'] if st.get('error') else ''}")
        log(f"  {side} peak {fmt_bytes(res[side]['peak'])} responsive {res[side]['responsive']}")
    measured = [s for s in steps if s.measured]
    res["agree"] = []
    for i, s in enumerate(measured):
        if res["java"] and res["rs"]:
            res["agree"].append(compare(s.compare, res["java"]["steps"][i], res["rs"]["steps"][i]))
        else:
            res["agree"].append("-")
    for s in steps:
        s._body = None
    for side in ("java", "rs"):
        if res[side]:
            for st in res[side]["steps"]:
                st.pop("_body", None)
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
    ARGS = p.parse_args()
    ARGS.sides = ["java", "rs"] if ARGS.side == "both" else [ARGS.side]

    if ARGS.list:
        for n, (_, note) in CASES.items():
            print(f"{n:32} {note}")
        return 0
    if ARGS.fetch:
        for n, (_, _, lic) in INPUTS.items():
            input_bytes(n)
            print(f"ok {n} ({lic})")
        return 0

    wanted = ARGS.cases or ["all"]
    names = []
    for w in wanted:
        hits = list(CASES) if w == "all" else [c for c in CASES if c == w or (w.endswith("-") and c.startswith(w))]
        if not hits:
            raise SystemExit(f"unknown case {w}; --list shows them")
        names += [h for h in hits if h not in names]

    sock = docker_socket()
    signal.signal(signal.SIGTERM, lambda *_: (_ for _ in ()).throw(KeyboardInterrupt()))
    results = []
    try:
        for n in names:
            try:
                results.append(run_case(n, sock))
            except RuntimeError as e:
                log(f"case {n} failed: {e}")
            if ARGS.json:
                with open(ARGS.json, "w") as f:
                    json.dump(results, f, indent=1, default=str)
    except KeyboardInterrupt:
        log("interrupted")
    finally:
        cleanup()
    print_table(results)
    return 0


ARGS = None

if __name__ == "__main__":
    sys.exit(main())
