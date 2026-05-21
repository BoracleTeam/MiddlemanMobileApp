import { getApiBaseUrl } from '../config/api';

// Ngrok yêu cầu header này để bypass warning page
const NGROK_SKIP_HEADER = { 'ngrok-skip-browser-warning': 'true' };

export type RegisterRequestPayload = {
  fullName: string;
  email: string;
  phoneNumber: string;
  password: string;
};

export type RegisterInitiateResponse = {
  message: string;
  email: string;
  otpExpiresInMinutes: number;
};

export type VerifyOtpPayload = {
  email: string;
  otpCode: string;
};

export type UserResponse = {
  id: string; // usually number from backend, but mapped as string in some TS contexts, better keep as defined
  email: string;
  fullName: string;
  phoneNumber?: string;
  birthDate?: string; // ISO date string "yyyy-MM-dd" from backend (LocalDate serialized)
  gender?: string;
  height?: number;
  weight?: number;
  goal?: string;
  avatarUrl?: string;
  active?: boolean;
  createdAt?: string;
};

export type AuthResponse = {
  token: string;
  refreshToken?: string;
  type: string;
  user: UserResponse;
};

export type ResendOtpResponse = {
  message: string;
  otpExpiresInMinutes: number;
};

export type RefreshTokenRequest = {
  refreshToken: string;
};

export type RefreshTokenResponse = {
  token: string;
  refreshToken: string;
  type: string;
};

export type ForgotPasswordRequest = {
  email: string;
};

export type ResetPasswordWithOtpRequest = {
  email: string;
  otpCode: string;
  newPassword: string;
};

export type ActionMessageResponse = {
  message: string;
};

export type SignInPayload = {
  email: string;
  password: string;
};

export type GooglePlatform = 'WEB' | 'ANDROID' | 'IOS';

export type GoogleSignInPayload = {
  idToken: string;
  platform: GooglePlatform;
  deviceId?: string;
  deviceName?: string;
  deviceType?: string;
};

async function parseErrorMessage(response: Response) {
  try {
    const data = await response.json();
    return data?.message || data?.error || 'Unable to process request.';
  } catch {
    return 'Unable to process request.';
  }
}

export async function registerUser(payload: RegisterRequestPayload): Promise<RegisterInitiateResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

export async function verifyOtp(payload: VerifyOtpPayload): Promise<AuthResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/register/verify-otp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

export async function resendOtp(email: string): Promise<ResendOtpResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/register/resend-otp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify({ email }),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

export async function requestForgotPasswordOtp(payload: ForgotPasswordRequest): Promise<RegisterInitiateResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/forgot-password/request-otp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

export async function resetPasswordWithOtp(payload: ResetPasswordWithOtpRequest): Promise<ActionMessageResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/forgot-password/reset`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * Refresh access token khi hết hạn
 * Server sẽ xác thực refreshToken và trả access token + refresh token mới
 */
export async function refreshAccessToken(payload: RefreshTokenRequest): Promise<RefreshTokenResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/refresh`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * Sign in with email and password
 */
export async function signIn(payload: SignInPayload): Promise<AuthResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    throw new Error(await parseErrorMessage(response));
  }

  return response.json();
}

/**
 * Sign in with Google idToken
 */
export async function signInWithGoogle(payload: GoogleSignInPayload): Promise<AuthResponse> {
  const response = await fetch(`${getApiBaseUrl()}/users/auth/google`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...NGROK_SKIP_HEADER,
    },
    body: JSON.stringify(payload),
  });

  console.log('[AuthService] signInWithGoogle status:', response.status, response.statusText);

  if (!response.ok) {
    const errorText = await response.text();
    console.log('[AuthService] signInWithGoogle error body:', errorText);
    throw new Error(errorText || `HTTP ${response.status}`);
  }

  const resultText = await response.text();
  console.log('[AuthService] signInWithGoogle response received');
  return JSON.parse(resultText) as AuthResponse;
}
