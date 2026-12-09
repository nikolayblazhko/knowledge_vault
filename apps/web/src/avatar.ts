/** Avatars are square and small, so every image is cropped and downscaled before upload. */
const AVATAR_SIZE = 256;
const AVATAR_QUALITY = 0.88;

/**
 * Downscales and re-encodes a picked image so the API receives a small, square
 * JPEG regardless of what the user selected.
 */
export async function prepareAvatar(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.max(AVATAR_SIZE / bitmap.width, AVATAR_SIZE / bitmap.height);
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Не удалось обработать изображение');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (AVATAR_SIZE - width) / 2, (AVATAR_SIZE - height) / 2, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', AVATAR_QUALITY),
    );
    if (!blob) throw new Error('Не удалось обработать изображение');
    return blob;
  } finally {
    bitmap.close();
  }
}

/**
 * Avatar URLs are versioned by `avatarUpdatedAt` so a fresh upload bypasses the
 * browser cache that the avatar endpoint asks for.
 */
export function avatarUrl(
  subject: { id?: string; userId?: string; avatarUpdatedAt?: string | null },
): string | null {
  const id = subject.id ?? subject.userId;
  if (!id || !subject.avatarUpdatedAt) return null;
  const updated = Date.parse(subject.avatarUpdatedAt);
  const version = Number.isNaN(updated) ? '1' : String(updated);
  return `/api/users/${id}/avatar?v=${version}`;
}
