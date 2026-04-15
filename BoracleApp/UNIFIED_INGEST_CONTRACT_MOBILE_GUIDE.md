# Unified Ingest Contract - Mobile Implementation Guide

## 1. Muc tieu

Tai lieu nay mo ta cach mobile app map du lieu tu BLE, Apple HealthKit, va Google Health Connect sang contract ingest chuan cua backend.

Nguon chuan chinh thuc:

- ../../BoraclePlatform/UNIFIED_INGEST_CONTRACT_V1.md

Nguyen tac:

- Backend dinh nghia contract.
- Mobile la producer tuan thu contract.

## 2. Vi sao khong de contract chinh o mobile

- Backend la noi xu ly ETL va luu tru lau dai.
- Can mot source of truth duy nhat de tranh lech schema FE/BE.
- De versioning/deprecation theo release backend.

## 3. Trach nhiem map cua mobile

Mobile phai map 3 nguon du lieu ve cung mot envelope:

- BLE -> observations[] + rawPayload BLE
- HealthKit -> observations[] + rawPayload HealthKit
- Health Connect -> observations[] + rawPayload Health Connect

Bat buoc:

- Luon gui schemaVersion, envelopeId, idempotencyKey, source, userId.
- Moi metric la mot observation.
- metricKey dung snake_case theo metric catalog.
- unit phai dung theo metric.
- confidenceScore neu co phai nam trong [0,1].
- Co sentAt; capturedAt nen co o ca envelope va observation.
- Du lieu goc nen giu trong rawPayload de audit/debug.

## 4. Goi y to chuc code mobile

- Tao mapper rieng theo source:
  - mapBleToIngestEnvelopeV1(...)
  - mapHealthKitToIngestEnvelopeV1(...)
  - mapHealthConnectToIngestEnvelopeV1(...)
- Tao adapter hop nhat truoc khi sync:
  - buildUnifiedIngestEnvelopeV1(sourcePayload)
- SyncManager chi POST envelope chuan len endpoint ingest v1.

## 5. Mapping guideline theo tung nguon

### BLE

- source = BLE
- metricKey lay tu GATT decode mapping
- serviceUuid, characteristicUuid dat trong observation
- raw frame/base64 dat trong rawPayload.payload
- decodeTrace dat trong rawPayload.decodeTrace

### HealthKit

- source = HEALTH_KIT
- map quantity type -> metricKey
- map sample time -> capturedAt
- map unit goc -> unit chuan
- giu unit/meta goc trong rawPayload

### Health Connect

- source = HEALTH_CONNECT
- map record type -> metricKey
- map time field theo loai record -> capturedAt
- giu metadata/dataOrigin trong rawPayload

## 6. Checklist truoc production

- Da map du metadata device + syncContext.
- Da map observations cho metric cot loi.
- Da dinh kem raw payload (khong chua PII khong can thiet).
- Da co idempotency key on dinh cho retry.
- Da validate schema cuc bo truoc khi POST.
- Da test retry/replay voi cung idempotencyKey.

## 7. Link tham chieu

- Canonical contract: ../../BoraclePlatform/UNIFIED_INGEST_CONTRACT_V1.md
- Mobile overview: README.md
