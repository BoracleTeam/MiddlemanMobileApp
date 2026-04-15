#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const defaultEndpoint = '/processing/ingest/v1';
const baseUrl = (process.env.E2E_API_BASE_URL || process.env.EXPO_PUBLIC_API_BASE_URL || '').replace(/\/$/, '');
const endpoint = process.env.E2E_SYNC_ENDPOINT || process.env.EXPO_PUBLIC_SYNC_ENDPOINT || defaultEndpoint;
const accessToken = process.env.E2E_ACCESS_TOKEN || '';
const expiredAccessToken = process.env.E2E_EXPIRED_ACCESS_TOKEN || '';
const refreshedAccessToken = process.env.E2E_REFRESHED_ACCESS_TOKEN || '';

if (!baseUrl) {
  console.error('[E2E] Missing base URL. Set E2E_API_BASE_URL or EXPO_PUBLIC_API_BASE_URL.');
  process.exit(1);
}

if (!accessToken) {
  console.error('[E2E] Missing access token. Set E2E_ACCESS_TOKEN.');
  process.exit(1);
}

const endpointUrl = `${baseUrl}${endpoint}`;

function readJson(relativePath) {
  const fullPath = path.resolve(projectRoot, relativePath);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function postEnvelope({ token, envelope, idempotencyKey }) {
  const res = await fetch(endpointUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(envelope),
  });

  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }

  return { statusCode: res.status, body };
}

function withUniqueIds(envelope, suffix) {
  const next = clone(envelope);
  next.envelopeId = `${next.envelopeId.slice(0, 24)}${suffix.padStart(8, '0')}`;
  next.idempotencyKey = `${next.idempotencyKey}-${suffix}`;
  next.sentAt = new Date().toISOString();
  next.syncContext.syncedAt = next.sentAt;
  next.observations = next.observations.map((obs, index) => ({
    ...obs,
    observationId: `${obs.observationId.slice(0, 24)}${String(index + Number(suffix)).padStart(8, '0')}`,
  }));
  return next;
}

function buildTooManyEnvelope(base) {
  const nowIso = new Date().toISOString();
  const next = withUniqueIds(base, String(Date.now()).slice(-8));
  next.observations = Array.from({ length: 501 }).map((_, index) => ({
    ...next.observations[0],
    observationId: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    value: 80 + (index % 15),
    capturedAt: nowIso,
  }));
  return next;
}

function buildOversizeEnvelope(base) {
  const next = withUniqueIds(base, String(Date.now()).slice(-8));
  next.rawPayload = {
    sourceRawType: 'E2E_OVERSIZE',
    sourceRawVersion: '1',
    payload: {
      blob: 'X'.repeat(1_250_000),
    },
  };
  return next;
}

function testResult(name, pass, detail) {
  return { name, pass, detail };
}

function printSummary(results) {
  console.log('\n=== E2E Ingest V1 Summary ===');
  for (const result of results) {
    console.log(`- [${result.pass ? 'PASS' : 'FAIL'}] ${result.name}: ${result.detail}`);
  }

  const failed = results.filter((x) => !x.pass);
  if (failed.length > 0) {
    console.error(`\n[E2E] ${failed.length} case(s) failed.`);
    process.exit(1);
  }

  console.log('\n[E2E] All automated cases passed.');
}

(async () => {
  const validPayloadPath = 'testdata/ingest-v1/payloads/valid_ble_envelope.json';
  const invalidFutureTsPath = 'testdata/ingest-v1/payloads/invalid_future_timestamp_envelope.json';

  const baseValid = readJson(validPayloadPath);
  const invalidFuture = readJson(invalidFutureTsPath);
  const results = [];

  const validEnvelope = withUniqueIds(baseValid, String(Date.now()).slice(-8));

  const acceptedRes = await postEnvelope({
    token: accessToken,
    envelope: validEnvelope,
    idempotencyKey: validEnvelope.idempotencyKey,
  });
  const acceptedOk = acceptedRes.statusCode === 202 && ['ACCEPTED', 'PARTIAL'].includes(String(acceptedRes.body?.status || ''));
  results.push(testResult('202 ACCEPTED baseline', acceptedOk, `http=${acceptedRes.statusCode}, status=${acceptedRes.body?.status ?? 'n/a'}`));

  const replayRes = await postEnvelope({
    token: accessToken,
    envelope: validEnvelope,
    idempotencyKey: validEnvelope.idempotencyKey,
  });
  const replayOk = replayRes.statusCode === 202;
  results.push(testResult('202 replay with same idempotency key', replayOk, `http=${replayRes.statusCode}, status=${replayRes.body?.status ?? 'n/a'}`));

  const tooManyEnvelope = buildTooManyEnvelope(baseValid);
  const tooManyRes = await postEnvelope({
    token: accessToken,
    envelope: tooManyEnvelope,
    idempotencyKey: tooManyEnvelope.idempotencyKey,
  });
  const tooManyOk = tooManyRes.statusCode === 413;
  results.push(testResult('413 too many observations (>500)', tooManyOk, `http=${tooManyRes.statusCode}`));

  const oversizeEnvelope = buildOversizeEnvelope(baseValid);
  const oversizeRes = await postEnvelope({
    token: accessToken,
    envelope: oversizeEnvelope,
    idempotencyKey: oversizeEnvelope.idempotencyKey,
  });
  const oversizeOk = oversizeRes.statusCode === 413;
  results.push(testResult('413 oversized request body (>1MB)', oversizeOk, `http=${oversizeRes.statusCode}`));

  const invalidFutureEnvelope = withUniqueIds(invalidFuture, String(Date.now()).slice(-8));
  const invalidTsRes = await postEnvelope({
    token: accessToken,
    envelope: invalidFutureEnvelope,
    idempotencyKey: invalidFutureEnvelope.idempotencyKey,
  });
  const invalidTsOk = [400, 422].includes(invalidTsRes.statusCode);
  results.push(testResult('Reject invalid future timestamp', invalidTsOk, `http=${invalidTsRes.statusCode}`));

  if (expiredAccessToken && refreshedAccessToken) {
    const expiredRes = await postEnvelope({
      token: expiredAccessToken,
      envelope: withUniqueIds(baseValid, String(Date.now()).slice(-8)),
      idempotencyKey: `e2e-expired-${Date.now()}`,
    });
    const refreshedRes = await postEnvelope({
      token: refreshedAccessToken,
      envelope: withUniqueIds(baseValid, String(Date.now()).slice(-8)),
      idempotencyKey: `e2e-refreshed-${Date.now()}`,
    });

    const tokenFlowOk = expiredRes.statusCode === 401 && refreshedRes.statusCode === 202;
    results.push(
      testResult(
        'Token refresh simulation (expired then refreshed token)',
        tokenFlowOk,
        `expired_http=${expiredRes.statusCode}, refreshed_http=${refreshedRes.statusCode}`
      )
    );
  } else {
    results.push(
      testResult(
        'Token refresh simulation (expired then refreshed token)',
        true,
        'skipped (set E2E_EXPIRED_ACCESS_TOKEN and E2E_REFRESHED_ACCESS_TOKEN to enable)'
      )
    );
  }

  printSummary(results);
})();
