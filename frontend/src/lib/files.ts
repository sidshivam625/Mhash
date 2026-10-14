export const MAX_SCREENSHOT_BYTES = 3 * 1024 * 1024;

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

interface BarcodeDetectorLike {
  detect: (image: ImageBitmap) => Promise<{ rawValue: string }[]>;
}
type BarcodeDetectorConstructor = new (options: { formats: string[] }) => BarcodeDetectorLike;

/**
 * Our share cards carry a QR code to /c/FF-XXXXXXXX. Where the browser can read QR codes itself, the code is found on
 * the device, so recognising our own card does not depend on any model. Returns undefined when unsupported or absent.
 */
export async function scanCardCode(file: File): Promise<string | undefined> {
  const Detector = (window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
  if (!Detector) return undefined;
  try {
    const found = await new Detector({ formats: ['qr_code'] }).detect(await createImageBitmap(file));
    return found.map(f => /\/c\/(FF-[A-Z0-9]{8})/i.exec(f.rawValue)?.[1]).find(Boolean);
  } catch {
    return undefined;
  }
}
