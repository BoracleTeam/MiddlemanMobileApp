# Bao Cao Luong Tich Hop Apple HealthKit

## 1. Muc tieu
Tai lieu nay mo ta luong tich hop Apple HealthKit trong ung dung Boracle theo huong chuan hoa du lieu de dong bo len backend. Luong nay chuyen trong tam tu bai toan ket noi thiet bi (BLE) sang bai toan truy xuat du lieu he dieu hanh (HealthKit API).

## 2. Tong quan kien truc
HealthKit duoc xem nhu kho du lieu suc khoe tap trung tren iPhone. Du lieu co the den tu Apple Watch va cac ung dung/thiet bi ben thu ba (neu da dong bo vao Health app). Vai tro cua Boracle la:

1. Xin quyen truy cap du lieu suc khoe.
2. Truy xuat du lieu theo cua so thoi gian.
3. Chuan hoa du lieu theo Unified Ingest Contract.
4. Luu vao bo dem noi bo (SQLite/DataBuffer) de dong bo len server.

## 3. Luong xu ly theo giai doan

### Phase 1: Setup va Permissions
Day la giai doan bat buoc de dam bao tuan thu chinh sach bao mat cua Apple.

Buoc thuc hien:

1. Khai bao cac key trong Info.plist:
   - NSHealthShareUsageDescription: mo ta ly do doc du lieu.
   - NSHealthUpdateUsageDescription: mo ta ly do ghi du lieu (neu co).
2. Xay dung danh sach quyen theo metric can su dung (vi du: heart rate, blood pressure, steps).
3. Goi ham khoi tao HealthKit (vi du initHealthKit/requestAuthorization) de hien thi popup xin quyen.

Ket qua mong doi:

1. Nguoi dung cap quyen thanh cong.
2. Ung dung san sang truy xuat du lieu HealthKit.

### Phase 2: Fetching Data
Sau khi duoc cap quyen, ung dung truy van du lieu theo khung thoi gian.

Buoc thuc hien:

1. Xac dinh time window (vi du: tu 00:00 hom nay den hien tai).
2. Goi API tu thu vien React Native HealthKit (vi du AppleHealthKit.getHeartRateSamples(options)).
3. Nhan danh sach ban ghi goc tu iOS.

Ket qua mong doi:

1. Co du lieu tho (raw records) cho tung metric trong khoang thoi gian yeu cau.

### Phase 3: Normalization va Dong goi Envelope (quan trong)
Du lieu goc tu Apple khong dong nhat voi contract ingest cua Boracle, do do can adapter de chuan hoa.

Muc tieu chuan hoa:

1. Chuyen doi dinh danh nguon du lieu (source) sang gia tri he thong noi bo.
2. Chuan hoa timestamp ve Unix time (milliseconds).
3. Dong goi vao cau truc envelope metadata + raw payload.

Vi du du lieu goc tu Apple:

```json
{
  "value": 85,
  "startDate": "2024-04-12T10:00:00.000-0400",
  "endDate": "2024-04-12T10:00:00.000-0400",
  "metadata": {
    "HKWasUserEntered": false
  },
  "sourceName": "Apple Watch",
  "sourceId": "com.apple.health.8ABC..."
}
```

Sau khi qua HealthKitAdapter:

```json
{
  "envelope_metadata": {
    "source_system": "APPLE_HEALTHKIT",
    "device_id": "com.apple.health.8ABC...",
    "sync_timestamp": 1713000000000
  },
  "raw_payload": {
    "metric_type": "HEART_RATE",
    "value": 85,
    "unit": "bpm",
    "timestamp": 1712930400000
  }
}
```

Du lieu sau chuan hoa se duoc ghi vao SQLite (DataBuffer). Co che SyncManager co the tai su dung tu luong BLE de day du lieu len backend.

### Phase 4: Background Delivery
Muc tieu cua giai doan nay la tu dong cap nhat du lieu ma khong phu thuoc thao tac mo app thu cong cua nguoi dung.

Buoc thuc hien:

1. Dang ky background delivery cho cac metric can theo doi.
2. Khi HealthKit co du lieu moi, iOS kich hoat ung dung trong khoang thoi gian ngan de xu ly.
3. Ung dung thuc hien chu trinh: lay data -> chuan hoa -> luu DataBuffer -> ket thuc.

Ket qua mong doi:

1. Du lieu duoc cap nhat dinh ky/gan realtime tuy theo chinh sach cua iOS.
2. Giam phu thuoc vao hanh vi mo app cua nguoi dung.

## 4. Checklist trien khai de xuat

1. Xac nhan Info.plist co day du usage descriptions cho HealthKit.
2. Xac nhan permissions map khop voi metric ingest v1.
3. Hoan thien adapter mapping metric -> envelope contract.
4. Ghi buffer SQLite va kiem tra kha nang retry dong bo.
5. Bat background delivery va kiem thu tren thiet bi that.

## 5. Rui ro va luu y

1. Thieu hoac mo ta khong ro usage description co the gay fail khi review App Store.
2. Khong kiem soat time window co the dan den duplicate/bo sot du lieu.
3. Background execution tren iOS khong dam bao tan suat co dinh; can thiet ke he thong theo huong eventually consistent.

## 6. Ket luan
Luong Apple HealthKit cua Boracle nen duoc trien khai theo 4 phase: xin quyen, lay du lieu, chuan hoa envelope, va giao hang nen. Trong do, adapter chuan hoa la thanh phan trong yeu de ket noi on dinh giua he sinh thai Apple va ingest contract cua backend.