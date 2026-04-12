# Authentication Report - Sign In / Sign Up Module

## 1. Executive Summary

Tai lieu nay mo ta day du thiet ke va implementation cho module xac thuc trong ung dung mobile, bao gom:

- Dang ky tai khoan (Sign Up)
- Xac minh OTP sau dang ky
- Dang nhap (Sign In)
- Luu tru token an toan
- Tu dong refresh token khi access token het han

Muc tieu chinh la dam bao user co the dang nhap nhanh, an toan va lien tuc, dong thoi de mo rong cho route protection va logout flow trong cac phase tiep theo.

## 2. Scope va Objective

### 2.1 Scope hien tai

- Hoan thanh luong Sign Up -> Verify OTP -> Auto Login.
- Hoan thanh luong Sign In bang backend that.
- Luu tru `access token` + `refresh token` trong secure storage.
- Cung cap API client co co che retry khi bi `401 Unauthorized`.
- Cung cap Auth Context de quan ly trang thai dang nhap toan app.

## 3. Kien truc xac thuc

Module auth su dung mo hinh sau:

1. UI layer (`app/*.tsx`) thu thap input va dieu huong.
2. Service layer (`services/authService.ts`) goi endpoint auth.
3. Token layer (`services/tokenManager.ts`) luu va truy xuat credentials an toan.
4. HTTP wrapper (`services/apiClient.ts`) gan Authorization header va xu ly refresh token.
5. Global state (`contexts/AuthContext.tsx`) dong bo trang thai dang nhap.

## 4. End-to-End Flows

### 4.1 Sign Up + Verify OTP + Auto Login

1. User nhap thong tin o man hinh Sign Up.
2. App goi `POST /users/auth/register`.
3. Backend gui OTP qua email.
4. User nhap OTP o man hinh Verify OTP.
5. App goi `POST /users/auth/register/verify-otp`.
6. Backend tra ve `token`, `refreshToken`, `type`, `user`.
7. App luu credentials vao SecureStore qua `saveAuthCredentials()`.
8. App cap nhat `AuthContext` va dieu huong den `/(tabs)`.

### 4.2 Sign In

1. User nhap email + password.
2. App goi `POST /users/auth/login`.
3. Backend tra ve `token`, `refreshToken`, `type`, `user`.
4. App luu credentials vao SecureStore qua `saveAuthCredentials()`.
5. App dieu huong den `/(tabs)`.

### 4.3 API call sau khi da dang nhap

1. `apiCall()` lay access token tu SecureStore.
2. Gan header `Authorization: Bearer <token>`.
3. Neu response `401`, app thu refresh token:
4. Goi `POST /users/auth/refresh` voi refresh token.
5. Luu token moi qua `updateAuthTokens()`.
6. Retry request ban dau.
7. Neu refresh that bai, xoa credentials va buoc user dang nhap lai.

## 5. Token Storage Strategy

Ung dung da standardize vao mot implementation duy nhat: `tokenManager.ts`.

### 5.1 Vi tri luu tru

- iOS: Keychain (thong qua `expo-secure-store`)
- Android: EncryptedSharedPreferences (thong qua `expo-secure-store`)

### 5.2 Du lieu duoc luu

- Access token (`auth_token`)
- Refresh token (`refresh_token`)
- Token type (`token_type`)
- User id (`user_id`)
- User email (`user_email`)

### 5.3 API chinh cua token manager

- `saveAuthCredentials(credentials)`
- `getAuthCredentials()`
- `getAccessToken()`
- `getRefreshToken()`
- `updateAccessToken(newToken)`
- `updateAuthTokens(accessToken, refreshToken)`
- `clearAuthCredentials()`
- `isUserLoggedIn()`

## 6. API Contract (Backend)

### 6.1 Dang ky

`POST /users/auth/register`

Request body:

```json
{
   "fullName": "string",
   "email": "string",
   "phoneNumber": "string",
   "password": "string"
}
```

Response (example):

```json
{
   "message": "OTP sent",
   "email": "user@example.com",
   "otpExpiresInMinutes": 5
}
```

### 6.2 Verify OTP

`POST /users/auth/register/verify-otp`

Request body:

```json
{
   "email": "user@example.com",
   "otpCode": "123456"
}
```

Response (example):

```json
{
   "token": "<access_token>",
   "refreshToken": "<refresh_token>",
   "type": "Bearer",
   "user": {
      "id": 22,
      "email": "user@example.com"
   }
}
```

### 6.3 Dang nhap

`POST /users/auth/login`

Request body:

```json
{
   "email": "user@example.com",
   "password": "password"
}
```

Response: giong contract cua Verify OTP.

### 6.4 Refresh token

`POST /users/auth/refresh`

Request body:

```json
{
   "refreshToken": "<refresh_token>"
}
```

Response (example):

```json
{
   "token": "<new_access_token>",
   "refreshToken": "<new_refresh_token>",
   "type": "Bearer"
}
```

## 7. Source Code Structure

```
BoracleApp/
├─ app/
│  ├─ _layout.tsx                 # register routes + wrap AuthProvider
│  ├─ signin.tsx                  # UI + validation + login API call
│  ├─ signup.tsx                  # UI + validation + register API call
│  ├─ verify-otp.tsx              # OTP verify + resend + save credentials
│  └─ (tabs)/                     # post-login screens
│
├─ contexts/
│  └─ AuthContext.tsx             # global auth state: isLoggedIn, user, logout
│
└─ services/
    ├─ authService.ts              # auth endpoints (register/login/verify/resend/refresh)
    ├─ tokenManager.ts             # secure token CRUD
    └─ apiClient.ts                # authenticated fetch + refresh + retry
```

## 8. Runtime Behavior Notes

- Verify OTP flow cap nhat `AuthContext` ngay sau khi luu credentials.
- Sign In flow hien tai luu credentials va dieu huong home; context se duoc dong bo khi app re-initialize.
- `apiClient.ts` dang co khung `isRefreshing`, tuy nhien co the nang cap them de queue request dong thoi khi refresh.

## 9. Security Considerations

- Khong luu token vao AsyncStorage plain text.
- Luon xoa credentials khi refresh fail hoac logout.
- Khuyen nghi backend dat access token short-lived va rotate refresh token.
- Khuyen nghi bo sung rate-limit cho resend OTP va lockout policy cho login.

## 10. Operational Checklist

### 10.1 Da hoan thanh

- [x] Sign Up voi validation va call backend that
- [x] Verify OTP voi timer resend
- [x] Auto login sau verify OTP thanh cong
- [x] Sign In voi call backend that
- [x] Secure token persistence bang `expo-secure-store`
- [x] API client ho tro refresh token va retry
- [x] Auth context tai startup

### 10.2 De xuat tiep theo

- [ ] Route guard trung tam de chan truy cap khi chua login
- [ ] Dong bo ngay `AuthContext` trong Sign In (goi `setUser` sau login)
- [ ] UI logout tai man hinh profile/settings
- [ ] Test cases cho cac nhanh loi: OTP sai, token het han, refresh fail

## 11. Quick Verification Scenario

1. Dang ky tai khoan moi -> nhan OTP.
2. Nhap OTP dung -> vao duoc `/(tabs)`.
3. Dong app, mo lai -> van nhan dang da login.
4. Goi API can auth -> request co Bearer token.
5. Gia lap token het han -> refresh token thanh cong va retry request.
6. Gia lap refresh fail -> app clear credentials va yeu cau login lai.
