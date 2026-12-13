const AUDIO_MIME_BY_EXT: Record<string, string> = {
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  mp3: 'audio/mpeg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
};

export function audioMimeForPath(filePath: string): string | null {
  if (typeof filePath !== 'string') return null;
  const match = /\.([a-z0-9]+)$/i.exec(filePath.trim());
  if (!match) return null;
  return AUDIO_MIME_BY_EXT[match[1].toLowerCase()] || null;
}

export function isAudioFilePath(filePath: string): boolean {
  return audioMimeForPath(filePath) !== null;
}

export function isPdfFilePath(filePath: string): boolean {
  return typeof filePath === 'string' && /\.pdf$/i.test(filePath.trim());
}
