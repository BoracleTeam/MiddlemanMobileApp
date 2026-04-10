# GATT Registry Architecture (BoracleApp)

This document describes the GATT registry architecture, coding conventions, and the complete service inventory used in BoracleApp.

Primary goals:
- Standardize Bluetooth GATT mapping into 6 domain groups.
- Separate concerns between constants/types, decoders, and service routing rules.
- Make future BLE service extension safer and faster.
- Keep public imports stable via domains/ble/adapters/GattRegistry.ts.

## 1) Folder Structure

Current structure:

- shared.ts
  - Single source of truth for UUID constants, payload/type contracts, and shared helpers.
- decoders.ts
  - All payload decoder logic for characteristics.
- 01-system-security.ts
  - Group 1: System, Security, and Device Management.
- 02-basic-vitals-body-metrics.ts
  - Group 2: Basic Vitals and Body Metrics.
- 03-clinical-drug-delivery.ts
  - Group 3: Clinical and Drug Delivery.
- 04-sports-fitness-machines.ts
  - Group 4: Sports and Fitness Machines.
- 05-profiles-alerts.ts
  - Group 5: Profiles and Alerts.
- 06-logging-telemedicine.ts
  - Group 6: Logging and Telemedicine.
- index.ts
  - Barrel exports for the full gatt module.
- README.md
  - Language index and entrypoint.
- README.vi.md
  - Vietnamese full documentation.
- README.en.md
  - English full documentation.

## 2) Barrel Pattern 

A barrel pattern means exporting module APIs through a single entry file.

In BoracleApp:
- gatt/index.ts is the barrel for the gatt module.
- domains/ble/adapters/GattRegistry.ts imports from ./gatt instead of deep file paths.

Benefits:
- Cleaner import paths.
- Lower refactor impact when internal files are renamed/moved.
- Easier API discovery for the team.

## 3) Layer Responsibilities

### 3.1 shared.ts

Contains:
- UUID constants for services and characteristics.
- Core contracts:
  - BoracleMetricType
  - BoraclePayload
  - DecoderContext
  - CharacteristicRule
  - ServiceRule
- Shared helpers:
  - normalizeUuid
  - makePayload
  - decodeUint8
  - decodeUtf8
  - decodeRawHex
  - makeRawStubPayload

Rules:
- Add new service/characteristic UUIDs here first.
- Add new metric categories to BoracleMetricType.
- Add new unit literals to BoraclePayload unit union.

### 3.2 decoders.ts

Contains:
- Decoder factories:
  - createRawStubDecoder
  - createStringStubDecoder
- Concrete decoders for mapped services.

Rules:
- Keep service routing out of this file.
- Always output normalized BoraclePayload.
- Prefer conservative raw-stub decoding for incomplete, medical-grade, or vendor-fragmented frames.

### 3.3 01..06 group files

Contains:
- ServiceRule[] for one architecture group per file.
- Routing map: serviceUUID -> characteristic -> mode -> decoder.

Rules:
- Declarative routing only.
- Reuse decoders from decoders.ts.

### 3.4 Discovery strategy

The scan flow is not limited to Heart Rate devices.

Discovery rules:
- Use the full set of mapped registry service UUIDs as the primary scan filter.
- If a peripheral does not advertise service UUIDs clearly, the app falls back to a broad scan.
- After connection, the app discovers all services/characteristics and maps them through UniversalGattAdapter.

Practical meaning:
- A Heart Rate sensor is a common case, not the only supported device class.
- Any peripheral advertising one of the mapped registry services can be discovered.
- Devices that do not advertise UUIDs still have a chance to be found through the broad fallback.

## 4) Full GATT Service Inventory (6 groups)

Status meaning:
- implemented: partially or fully parsed decoder exists.
- conservative-stub: route is ready, payload kept raw/stub to avoid unsafe decoding.
- mapping-only: service is mapped for discovery/routing with no practical payload parsing yet.

### 4.1 Group 1: System, Security, and Device Management

| Service UUID | Service Name | Main Metrics | Core Function | Status |
| --- | --- | --- | --- | --- |
| 0x180A | Device Information | Manufacturer, Model, Firmware | Hardware identity and OTA eligibility metadata | implemented |
| 0x180F | Battery Service | Battery % | Power monitoring and low-battery UX | implemented |
| 0x181E | Bond Management | Authentication/Bond feature | Secure pairing/bond capability management | conservative-stub |
| 0x1843 | Central Address Resolution | Address resolution/privacy | BLE privacy and resolvable address support | mapping-only |

### 4.2 Group 2: Basic Vitals and Body Metrics

| Service UUID | Service Name | Main Metrics | Core Function | Status |
| --- | --- | --- | --- | --- |
| 0x180D | Heart Rate | BPM, RR-Intervals | Real-time HR, HRV foundation | implemented |
| 0x1809 | Health Thermometer | Temperature C/F | Spot-check body temperature | implemented |
| 0x1822 | Pulse Oximeter | SpO2, pulse-related fields | Blood oxygen tracking | conservative-stub |
| 0x1827 | Respiration Rate | br/min | Breathing rate monitoring | conservative-stub |
| 0x181D | Weight Scale | kg/lbs | Body weight tracking | implemented |
| 0x181B | Body Composition | Fat %, water %, muscle | Body composition analysis | conservative-stub |

### 4.3 Group 3: Clinical and Drug Delivery

| Service UUID | Service Name | Main Metrics | Core Function | Status |
| --- | --- | --- | --- | --- |
| 0x1810 | Blood Pressure | Systolic, Diastolic, MAP | Clinical blood pressure monitoring | conservative-stub |
| 0x1808 | Blood Glucose | mg/dL, mmol/L | Finger-stick glucose monitoring | conservative-stub |
| 0x183A | Continuous Glucose Monitoring | Real-time glucose, trend | Continuous glucose tracking | conservative-stub |
| 0x183B | Insulin Delivery | Bolus, basal | Insulin pump telemetry | conservative-stub |
| 0x183F | Medication Delivery | Dose, timestamp | Medication/infusion telemetry | conservative-stub |

### 4.4 Group 4: Sports and Fitness Machines

| Service UUID | Service Name | Main Metrics | Core Function | Status |
| --- | --- | --- | --- | --- |
| 0x1814 | Running Speed & Cadence | Speed, run cadence | Running form and cadence telemetry | conservative-stub |
| 0x1816 | Cycling Speed & Cadence | RPM/cadence | Outdoor cycling cadence sensors | conservative-stub |
| 0x1818 | Cycling Power | Watts, torque/vector | Real cycling power and performance analysis | implemented + stub fields |
| 0x1819 | Location & Navigation | Lat/Long, altitude | Positioning and route telemetry | conservative-stub |
| 0x1826 | Fitness Machine | Speed, incline, calories | Treadmill/bike/rower integration | conservative-stub |
| 0x1828 | Indoor Cycling Speed & Cadence | Indoor cadence metrics | Indoor bike cadence analytics | conservative-stub |

### 4.5 Group 5: Profiles and Alerts

| Service UUID | Service Name | Main Metrics | Core Function | Status |
| --- | --- | --- | --- | --- |
| 0x181C | User Data | Age, sex, height, profile fields | User profile context on-device | conservative-stub |
| 0x1811 | Alert Notification | Alert status, category | Safety/medical alert channel | conservative-stub |
| 0x181F | User Data Advertising | Advertising profile payload | Controlled profile broadcasting | conservative-stub |

Note:
- In broader BLE contexts, 0x181F can appear with different semantics.
- In this project mapping, 0x181F is used as User Data Advertising per product requirement.

### 4.6 Group 6: Logging and Telemedicine

| Service UUID | Service Name | Main Metrics | Core Function | Status |
| --- | --- | --- | --- | --- |
| 0x1823 | Temperature Logger | Logged temperature records | Long-term temperature archive | conservative-stub |
| 0x1840 | Generic Health Sensor | Sample arrays, bundled observations | Multi-sensor data bundles | conservative-stub |
| 0x1824 | HTTP Proxy | Header/body chunks, transfer status | Large telemedicine transfer over BLE | conservative-stub |
| 0x1829 | HTTP Proxy Legacy | Legacy transfer frames | Backward compatibility transport | conservative-stub |

## 5) Domain-to-File Mapping

| Group | File |
| --- | --- |
| Group 01 | 01-system-security.ts |
| Group 02 | 02-basic-vitals-body-metrics.ts |
| Group 03 | 03-clinical-drug-delivery.ts |
| Group 04 | 04-sports-fitness-machines.ts |
| Group 05 | 05-profiles-alerts.ts |
| Group 06 | 06-logging-telemedicine.ts |

Final registry composition is in domains/ble/adapters/GattRegistry.ts.

## 6) Unified Comment Style

All group files follow one consistent style:

1. File header includes:
   - Group number (NN)
   - Purpose sentence
2. Each service block has one short line comment:
   - Service name
   - Service UUID
   - One-line role summary
3. Keep parsing logic out of group files.
4. Keep decode-specific notes in decoders.ts.

## 7) Adding a New Service (Workflow)

1. Add service/characteristic UUIDs in shared.ts.
2. Extend BoracleMetricType if needed.
3. Extend payload unit union if needed.
4. Implement decoder in decoders.ts.
5. Wire rules in the correct domain group file.
6. If vendor-specific, consider gateway composition in GattRegistry.ts.
7. Validate:
   - npx tsc --noEmit
   - runtime BLE verification on real devices.

## 8) Capability Tags

Capability tags are the UI and classification layer at service scope, mapped directly from the full GATT registry.

Purpose:
- Show what capabilities a device actually carries, not just a coarse device family label.
- Cover all 6 configured GATT groups plus the Polar vendor stream.
- Support the scan list UI, catalog legend, and peripheral inspection workflows.

Rules:
- One tag maps to one primary mapped service.
- Devices advertising multiple service UUIDs will receive multiple tags.
- If a device does not advertise any matching service UUIDs, its capability tag set is empty.

Capability groups:
- System / Security
- Basic Vitals / Body Metrics
- Clinical / Drug Delivery
- Sports / Fitness Machines
- Profiles / Alerts
- Logging / Telemedicine
- Vendor / Polar
