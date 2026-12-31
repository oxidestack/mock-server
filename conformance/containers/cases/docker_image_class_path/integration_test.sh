#!/usr/bin/env bash
# Counterpart case of our own: a class-path resource found by MockServer's image is found by ours. Both images start,
# one after the other, with a jar and a plain file in /libs, and the case compares what each answers for a FILE body,
# a templateFile, a specUrlOrPayload and an initializationJsonPath naming the jar's resources, for the resources of
# MockServer's own jar, and for the names neither finds (the plain file, a leading slash).
# The repository root (for oracle.env) comes from MOCK_SERVER_REPO (run.sh); our image is the tag under test.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null && pwd)"
source "${SCRIPT_DIR}/../logging.sh"

printMessage "Start: \"${SCRIPT_DIR/\//}\""

OURS="${PARITY_IMAGE:-mockserver/mockserver:integration_testing}"
ORACLE="$(. "${MOCK_SERVER_REPO}/oracle.env" && echo "${ORACLE_IMAGE}")"
NAME_BASE="class-path-$(printf '%s' "${MOCK_SERVER_REPO}${TEST_CASE}" | cksum | cut -d' ' -f1)"
LIBS="${SCRIPT_DIR}/libs"

function cleanup() {
  docker rm -f -v "${NAME_BASE}-ours" "${NAME_BASE}-oracle" >/dev/null 2>&1 || true
  rm -rf "${LIBS:?}"
}

function make_libs() {
  mkdir -p "${LIBS}"
  echo plain >"${LIBS}/plain.txt"
  python3 -I - "${LIBS}/resources.jar" <<'PY'
import sys, zipfile
spec = 'openapi: 3.0.0\ninfo: {title: t, version: "1"}\npaths:\n  /spec-path:\n    get:\n      responses:\n        "200": {description: ok}\n'
with zipfile.ZipFile(sys.argv[1], 'w') as jar:
    jar.writestr('parity/body.txt', 'from-libs-jar')
    jar.writestr('parity/template.vm', '{"statusCode": 200, "body": "from-libs-template"}')
    jar.writestr('parity/spec.yaml', spec)
    jar.writestr('parity/init.json', '[{"httpRequest":{"path":"/from-init"},"httpResponse":{"body":"init-from-libs"}}]')
    # MockServer's own jar comes first on the class path
    jar.writestr('org/mockserver/authentication/jwk.json', 'shadowed')
PY
  chmod -R a+rX "${LIBS}"
}

# put <base url> <expectation>: the status of the registration
function put() {
  curl -s -o /dev/null -w 'put %{http_code}\n' -X PUT "$1/mockserver/expectation" -d "$2"
}

# get <url>: status and body
function get() {
  curl -s -w ' [%{http_code}]\n' "$1"
}

# answers <image> <name>
function answers() {
  local image="$1" name="$2" base file i=0
  docker rm -f -v "${name}" >/dev/null 2>&1 || true
  docker create --name "${name}" --memory 1g -p 127.0.0.1::1080 -e MOCKSERVER_INITIALIZATION_JSON_PATH=parity/init.json "${image}" >/dev/null
  # copied, not mounted: the daemon need not see this directory
  docker cp "${LIBS}/." "${name}:/libs"
  docker start "${name}" >/dev/null
  base="http://$(docker port "${name}" 1080/tcp | head -1)"
  for _ in $(seq 1 60); do
    if curl -s -f -o /dev/null -X PUT "${base}/mockserver/status"; then break; fi
    sleep 1
  done
  for file in parity/body.txt /parity/body.txt plain.txt \
    org/mockserver/authentication/jwk.json \
    org/mockserver/model/schema/delay.json \
    org/mockserver/openapi/mock-server-openapi-embedded-model.yaml \
    org/mockserver/socket/CertificateAuthorityCertificate.pem \
    org/mockserver/socket/CertificateAuthorityPrivateKey.pem \
    org/mockserver/socket/PKCS8CertificateAuthorityPrivateKey.pem; do
    i=$((i + 1))
    echo "${file}"
    put "${base}" "{\"httpRequest\":{\"path\":\"/file${i}\"},\"httpResponse\":{\"body\":{\"type\":\"FILE\",\"filePath\":\"${file}\",\"contentType\":\"text/plain\"}}}"
    get "${base}/file${i}"
  done
  put "${base}" '{"httpRequest":{"path":"/template"},"httpResponseTemplate":{"templateType":"VELOCITY","templateFile":"parity/template.vm"}}'
  get "${base}/template"
  put "${base}" '{"httpRequest":{"specUrlOrPayload":"parity/spec.yaml"},"httpResponse":{"body":"spec-ok"}}'
  get "${base}/spec-path"
  get "${base}/from-init"
  docker rm -f -v "${name}" >/dev/null
}

function integration_test() {
  trap cleanup EXIT
  make_libs

  TEST_EXIT_CODE=0
  local expected actual found
  expected="$(answers "${ORACLE}" "${NAME_BASE}-oracle")"
  actual="$(answers "${OURS}" "${NAME_BASE}-ours")"
  if [[ "${expected}" != "${actual}" ]]; then
    printFailureMessage "our image answers differently from MockServer's image"
    diff <(echo "${expected}") <(echo "${actual}") || true
    TEST_EXIT_CODE=1
  fi
  # both servers failing alike would compare equal
  for found in 'from-libs-jar [200]' 'from-libs-template [200]' 'spec-ok [200]' 'init-from-libs [200]' 'BEGIN CERTIFICATE'; do
    if [[ "${expected}" != *"${found}"* ]]; then
      printFailureMessage "MockServer's image did not answer ${found}: ${expected}"
      TEST_EXIT_CODE=1
    fi
  done
  logTestResult "${TEST_EXIT_CODE}" "${TEST_CASE}"
  return ${TEST_EXIT_CODE}
}

integration_test
