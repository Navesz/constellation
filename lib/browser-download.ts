export function downloadBlob(blob: Blob, filename: string) {
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 0);
}

export function downloadTextFile(
  contents: string,
  mimeType: string,
  filename: string,
) {
  downloadBlob(new Blob([contents], { type: mimeType }), filename);
}
