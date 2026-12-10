'use strict';
// The smoke scenario through mockserver-client (npm): reset, create an expectation, send a matching request,
// verify it, clear it, reset. Any mismatch throws and the process exits 1.
const assert = require('assert');
const http = require('http');
const { mockServerClient } = require('mockserver-client');

const host = process.env.MS_HOST || 'localhost';
const port = Number(process.env.MS_PORT || 1080);

function get(path) {
  return new Promise((resolve, reject) => {
    http.get({ host, port, path }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

(async () => {
  const client = mockServerClient(host, port);
  await client.reset();
  await client.mockAnyResponse({
    httpRequest: { method: 'GET', path: '/smoke/node' },
    httpResponse: { statusCode: 200, body: 'world' },
  });
  const hit = await get('/smoke/node');
  assert.strictEqual(hit.status, 200);
  assert.strictEqual(hit.body, 'world');
  await client.verify({ method: 'GET', path: '/smoke/node' }, 1, 1);
  await client.clear({ path: '/smoke/node' });
  const gone = await get('/smoke/node');
  assert.ok(!(gone.status === 200 && gone.body === 'world'), `cleared expectation: ${gone.status}`);
  await client.reset();
  console.log('node client: ok');
})().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
