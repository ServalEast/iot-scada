export function safeFileName(name: string, extension: string): string {
  const sanitized = name.replace(/[\\/:*?"<>|]/g, '-').trim() || 'download';
  return `${sanitized}${extension}`;
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
