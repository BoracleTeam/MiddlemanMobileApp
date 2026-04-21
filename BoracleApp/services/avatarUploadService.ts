import { File } from 'expo-file-system';

type UploadAvatarResult = {
  secureUrl: string;
  publicId?: string;
};

type UploadAvatarOptions = {
  onProgress?: (progressPercent: number) => void;
  maxSizeBytes?: number;
};

const DEFAULT_MAX_AVATAR_SIZE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif']);

function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function inferMimeType(uri: string): string {
  const lower = uri.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.heic') || lower.endsWith('.heif')) return 'image/heic';
  return 'image/jpeg';
}

function getExtension(uri: string): string {
  const clean = uri.split('?')[0].split('#')[0] || '';
  const fileName = clean.split('/').pop() || '';
  const index = fileName.lastIndexOf('.');
  if (index < 0) return '';
  return fileName.slice(index + 1).toLowerCase();
}

export async function validateAvatarFileOrThrow(uri: string, maxSizeBytes = DEFAULT_MAX_AVATAR_SIZE_BYTES): Promise<void> {
  if (!uri || isHttpUrl(uri)) {
    return;
  }

  const ext = getExtension(uri);
  // Some picker URIs (for example `ph://` or `content://`) do not expose filename extensions.
  // In that case we validate by existence + size instead of hard-failing by extension.
  if (ext && !ALLOWED_IMAGE_EXTENSIONS.has(ext)) {
    throw new Error('Invalid avatar format. Allowed formats: jpg, jpeg, png, webp, heic, heif.');
  }

  let info: { exists: boolean; size?: number };
  try {
    const file = new File(uri);
    info = file.info();
  } catch {
    throw new Error('Unable to read avatar file. Please choose another image.');
  }

  if (!info.exists) {
    throw new Error('Avatar file not found on device.');
  }

  const size = typeof info.size === 'number' ? info.size : 0;
  if (!size) {
    throw new Error('Avatar file is empty. Please choose another image.');
  }

  if (size > maxSizeBytes) {
    const maxMb = (maxSizeBytes / (1024 * 1024)).toFixed(1);
    throw new Error(`Avatar file is too large. Maximum allowed size is ${maxMb}MB.`);
  }
}

function getCloudinaryConfig() {
  const cloudName = process.env.EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME?.trim() || '';
  const uploadPreset = process.env.EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET?.trim() || '';
  return { cloudName, uploadPreset };
}

export function canUploadAvatarToCloudinary(): boolean {
  const { cloudName, uploadPreset } = getCloudinaryConfig();
  return !!cloudName && !!uploadPreset;
}

export async function uploadAvatarToCloudinary(localUri: string, options: UploadAvatarOptions = {}): Promise<UploadAvatarResult> {
  if (!localUri || isHttpUrl(localUri)) {
    return { secureUrl: localUri };
  }

  await validateAvatarFileOrThrow(localUri, options.maxSizeBytes ?? DEFAULT_MAX_AVATAR_SIZE_BYTES);

  const { cloudName, uploadPreset } = getCloudinaryConfig();
  if (!cloudName || !uploadPreset) {
    throw new Error('Missing Cloudinary config. Set EXPO_PUBLIC_CLOUDINARY_CLOUD_NAME and EXPO_PUBLIC_CLOUDINARY_UPLOAD_PRESET.');
  }

  const endpoint = `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`;

  const fileName = `avatar-${Date.now()}.jpg`;
  const fileType = inferMimeType(localUri);

  const formData = new FormData();
  formData.append('upload_preset', uploadPreset);
  formData.append(
    'file',
    {
      uri: localUri,
      name: fileName,
      type: fileType,
    } as any
  );

  options.onProgress?.(0);

  const result = await new Promise<UploadAvatarResult>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', endpoint);
    xhr.timeout = 60000;

    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable || !event.total) return;
      const percent = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
      options.onProgress?.(percent);
    };

    xhr.onload = () => {
      const status = xhr.status;
      const body = xhr.responseText || '';

      if (status < 200 || status >= 300) {
        let detail = `HTTP ${status}`;
        try {
          const payload = JSON.parse(body) as { error?: { message?: string }; message?: string };
          detail = payload?.error?.message || payload?.message || detail;
        } catch {
          // keep fallback detail
        }
        reject(new Error(`Avatar upload failed: ${detail}`));
        return;
      }

      try {
        const json = JSON.parse(body) as { secure_url?: string; public_id?: string };
        if (!json.secure_url) {
          reject(new Error('Avatar upload failed: missing secure_url in response.'));
          return;
        }
        options.onProgress?.(100);
        resolve({
          secureUrl: json.secure_url,
          publicId: json.public_id,
        });
      } catch {
        reject(new Error('Avatar upload failed: invalid response payload.'));
      }
    };

    xhr.onerror = () => reject(new Error('Avatar upload failed: network error.'));
    xhr.ontimeout = () => reject(new Error('Avatar upload failed: request timeout.'));
    xhr.send(formData);
  });

  return result;
}
