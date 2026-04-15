# E2E Ingest V1 Checklist

This checklist validates BLE ingest contract behavior against `/processing/ingest/v1`.

## 1. Prerequisites

- Backend and gateway are running and reachable.
- A valid user access token is available.
- Project env has API base URL configured.

Required env variables:

- `E2E_API_BASE_URL` (fallback: `EXPO_PUBLIC_API_BASE_URL`)
- `E2E_ACCESS_TOKEN`

Optional for auth flow simulation:

- `E2E_EXPIRED_ACCESS_TOKEN`
- `E2E_REFRESHED_ACCESS_TOKEN`

## 2. Automated cases

Run:

```bash
node ./scripts/e2e-ingest-v1-checklist.mjs
```

Expected automated results:

1. `202 ACCEPTED baseline`
2. `202 replay with same idempotency key`
3. `413 too many observations (>500)`
4. `413 oversized request body (>1MB)`
5. `Reject invalid future timestamp` (400 or 422)
6. `Token refresh simulation` (optional, only if both optional env vars are provided)

## 3. Manual mobile token-refresh verification

The script above can only simulate auth behavior at HTTP level.
To validate mobile refresh flow end-to-end:

1. Sign in on mobile app.
2. Force access token expiration on backend or shorten token TTL.
3. Trigger sync from app UI.
4. Confirm sync still succeeds and no forced logout happens.
5. Confirm backend receives ingest payload after refresh.

## 4. Payload samples

Sample payload files:

- `testdata/ingest-v1/payloads/valid_ble_envelope.json`
- `testdata/ingest-v1/payloads/invalid_future_timestamp_envelope.json`

Notes:

- The script clones and mutates IDs/idempotency keys per run.
- Too-many and oversize payloads are generated dynamically by the script.

## 5. Troubleshooting

- If all tests return 401: verify `E2E_ACCESS_TOKEN`.
- If `413` tests do not fail: backend size/count guard may be disabled or configured differently.
- If invalid timestamp test returns 202: timestamp validation rules are not enforced yet.
