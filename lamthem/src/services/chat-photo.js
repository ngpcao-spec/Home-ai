const MAX_SOURCE_BYTES = 16 * 1024 * 1024;
const MAX_WIDTH = 1200;
const TARGET_BYTES = 420 * 1024;

function loadImage(blob) {
  const url = URL.createObjectURL(blob);
  const image = new Image();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve({ image, drop: () => URL.revokeObjectURL(url) });
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('PHOTO_INVALID'));
    };
    image.src = url;
  });
}

export async function compressChatPhoto(file) {
  if (!file || file.size === 0) throw new Error('PHOTO_INVALID');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('PHOTO_TOO_LARGE');
  if (file.type && !/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type)) throw new Error('PHOTO_INVALID');
  const source = await loadImage(file);
  try {
    const canvas = document.createElement('canvas');
    const { naturalWidth: width, naturalHeight: height } = source.image;
    if (!width || !height) throw new Error('PHOTO_INVALID');
    const scale = Math.min(1, MAX_WIDTH / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source.image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.65, 0.5]) {
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob?.type === 'image/jpeg' && blob.size <= TARGET_BYTES) return blob;
    }
    throw new Error('PHOTO_TOO_LARGE');
  } finally {
    source.drop();
  }
}
