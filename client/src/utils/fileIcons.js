import { File, FileImage, FileText } from 'lucide-react';

export function iconForMime(mimeType) {
  if (!mimeType) return File;
  if (mimeType === 'application/pdf') return FileText;
  if (mimeType.startsWith('image/')) return FileImage;
  return File;
}
