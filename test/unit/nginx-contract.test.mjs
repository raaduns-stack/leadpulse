import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (name) => readFile(new URL(`../../deploy/nginx/${name}`, import.meta.url), 'utf8');

test('LeadPulse TLS template protects non-public API routes with auth_request', async () => {
  const config = await read('leadspulse.uk.conf.template');
  assert.match(config, /server_name leadspulse\.uk www\.leadspulse\.uk/);
  assert.match(config, /listen 443 ssl http2/);
  assert.match(config, /location \^~ \/api\//);
  assert.match(config, /auth_request \/_leadpulse_auth/);
  for (const endpoint of ['/api/auth/login', '/api/auth/logout', '/api/auth/session', '/api/setup', '/api/health', '/api/ready']) {
    assert.ok(config.includes(`location = ${endpoint}`), `missing public exception ${endpoint}`);
  }
});

test('Campaigns TLS template authenticates before proxying to loopback Listmonk', async () => {
  const config = await read('campaigns.leadspulse.uk.conf.template');
  assert.match(config, /server_name campaigns\.leadspulse\.uk/);
  assert.match(config, /listen 443 ssl http2/);
  assert.match(config, /auth_request \/_leadpulse_auth/);
  assert.match(config, /127\.0\.0\.1:9000/);
  assert.doesNotMatch(config, /listen\s+9000/);
});

test('shared auth subrequest forwards cookie and is internal-only', async () => {
  const config = await read('leadpulse-auth.conf.template');
  assert.match(config, /location = \/_leadpulse_auth\s*\{\s*internal;/);
  assert.match(config, /proxy_pass http:\/\/127\.0\.0\.1:3000\/api\/auth\/session/);
  assert.match(config, /proxy_set_header Cookie \$http_cookie/);
});
