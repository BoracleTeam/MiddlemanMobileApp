# Boracle Notifications Backend Fix Report

Date: 2026-05-19

This report is for applying backend-side fixes on the BoraclePlatform machine. The mobile frontend has been wired to call the existing notification APIs and register FCM tokens, but several backend changes are still recommended for notifications to work end-to-end reliably.

## Current Backend State

User-service already exposes:

- `GET /api/users/notifications`
- `GET /api/users/notifications/unread-count`
- `PATCH /api/users/notifications/{id}/read`
- `PATCH /api/users/notifications/read-all`
- `DELETE /api/users/notifications/{id}`
- `POST /api/users/me/fcm-tokens`
- `DELETE /api/users/me/fcm-tokens/{deviceId}`

Notification-service already has:

- RabbitMQ consumer on `notification.send.queue`
- Firebase Admin SDK sender
- User-service client for FCM tokens and notification persistence
- Admin push flow via `POST /api/admin/push`

## Backend Gaps To Fix

### 1. Persist in-app notifications even when push cannot be sent

File:

- `notification-service/src/main/java/com/boracle/notification/consumer/NotificationMessageConsumer.java`
- `notification-service/src/main/java/com/boracle/notification/service/NotificationSenderService.java`

Current issue:

- If a message has `userId` but no FCM tokens, `NotificationMessageConsumer` returns early and never calls `NotificationSenderService`.
- Result: users without registered FCM tokens do not get an in-app notification history either.

Recommended behavior:

- Always persist the notification to user-service when `message.userId` exists.
- Push delivery should be best effort and independent from DB persistence.
- If no FCM tokens exist, skip push only, not notification persistence.

Suggested approach:

- Move persistence before token-dependent return, or let `NotificationSenderService.sendPush()` persist even when `to` is blank.
- Example behavior:
  - Save DB notification.
  - Fetch tokens.
  - If tokens empty, log and return.
  - If tokens exist, send FCM.

### 2. Sync FCM token entity with migration

Files:

- `user-service/src/main/java/com/boracle/user/entity/FcmDeviceToken.java`
- `user-service/src/main/java/com/boracle/user/dto/FcmTokenRegisterRequest.java`
- `user-service/src/main/java/com/boracle/user/service/FcmTokenService.java`
- `user-service/src/main/resources/db/migration/V9__Add_Fcm_Tokens_And_Ble_Devices.sql`

Current issue:

- Migration uses `fcm_token VARCHAR(4096)` and includes `platform VARCHAR(20)`.
- Entity uses `@Column(length = 500)` and has no `platform` field.
- DTO accepts only `deviceId` and `token`.

Recommended behavior:

- Set entity token length to `4096`.
- Add `platform` field to entity and DTO.
- Store `ANDROID`, `IOS`, or `UNKNOWN`.

Suggested entity changes:

```java
@Column(name = "fcm_token", nullable = false, length = 4096)
private String fcmToken;

@Column(name = "platform", nullable = false, length = 20)
private String platform = "UNKNOWN";
```

Suggested DTO field:

```java
private String platform;
```

Suggested service logic:

```java
deviceToken.setPlatform(
    request.getPlatform() == null || request.getPlatform().isBlank()
        ? "UNKNOWN"
        : request.getPlatform().trim().toUpperCase()
);
```

### 3. Deactivate invalid FCM tokens after Firebase send failures

Files:

- `notification-service/src/main/java/com/boracle/notification/service/FcmPushSenderService.java`
- `user-service/src/main/java/com/boracle/user/service/FcmTokenService.java`
- `user-service/src/main/java/com/boracle/user/controller/InternalNotificationController.java`

Current issue:

- `FcmPushSenderService` logs individual token failures but does not deactivate invalid/unregistered tokens.
- Stale tokens can keep failing forever.

Recommended behavior:

- When Firebase returns invalid token errors, call user-service internal endpoint to deactivate by token.
- Add an internal endpoint, for example:
  - `POST /internal/fcm-tokens/deactivate`
  - body: `{ "token": "..." }`

Firebase errors worth handling:

- `UNREGISTERED`
- `INVALID_ARGUMENT` when caused by invalid token
- equivalent `MessagingErrorCode` values in Firebase Admin SDK

### 4. Protect internal endpoints

Files:

- `user-service/src/main/java/com/boracle/user/config/SecurityConfig.java`
- `user-service/src/main/java/com/boracle/user/controller/InternalNotificationController.java`
- `notification-service/src/main/java/com/boracle/notification/service/UserServiceClient.java`

Current issue:

- `/internal/**` is currently `permitAll`.
- In docker-compose user-service is exposed on host port `9081`, so internal APIs are reachable if the port is accessible.

Recommended behavior:

- Require an internal shared secret header, for example `X-Boracle-Internal-Secret`.
- Configure the secret with env var in both user-service and notification-service.

Suggested flow:

- User-service rejects `/internal/**` without the correct header.
- Notification-service adds the header in `UserServiceClient`.

### 5. Confirm Firebase Admin credentials in Docker

Files:

- `BoraclePlatform/docker-compose.yml`
- `notification-service/src/main/resources/application.yml`
- `notification-service/src/main/java/com/boracle/notification/config/FirebaseConfig.java`

Current issue:

- `notification-service` reads `FIREBASE_SERVICE_ACCOUNT_PATH`.
- Compose currently does not mount Firebase Admin credentials for notification-service.
- If no classpath `firebase-service-account.json` exists, FCM push is disabled.

Recommended behavior:

- Mount the Firebase Admin SDK JSON into notification-service.
- Set:

```yaml
FIREBASE_SERVICE_ACCOUNT_PATH=/app/secrets/firebase-adminsdk.json
```

### 6. Optional: Add a smoke-test endpoint or script

Recommended test:

1. Login mobile user.
2. Mobile calls `POST /api/users/me/fcm-tokens`.
3. Admin calls `POST /api/admin/push` with:

```json
{
  "userIds": [1],
  "title": "Test notification",
  "body": "Boracle notification smoke test",
  "data": {
    "type": "SYSTEM",
    "screen": "Notifications",
    "params": "{}"
  }
}
```

Expected result:

- Row appears in `notifications` table.
- `GET /api/users/notifications` returns it.
- `GET /api/users/notifications/unread-count` increments.
- If Firebase is configured and the app has registered a token, the phone receives a push.

## Frontend Assumptions After This Change

The mobile app now expects these backend routes to keep working:

- `POST /api/users/me/fcm-tokens`
- `DELETE /api/users/me/fcm-tokens/{deviceId}`
- `GET /api/users/notifications`
- `GET /api/users/notifications/unread-count`
- `PATCH /api/users/notifications/{id}/read`
- `PATCH /api/users/notifications/read-all`
- `DELETE /api/users/notifications/{id}`

The mobile app sends FCM token registration with this shape:

```json
{
  "deviceId": "ios-...",
  "token": "fcm-token"
}
```

If backend adds `platform`, mobile can be updated to send:

```json
{
  "deviceId": "ios-...",
  "token": "fcm-token",
  "platform": "IOS"
}
```

