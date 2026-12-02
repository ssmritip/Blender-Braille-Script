export const downloadBlob = (blob: Blob, filename: string) => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

/** File name from the typed text: first line, without characters that break file names. */
export const filenameFromText = (text: string) =>
  text
    .split("\n")[0]
    .replace(/[\\/:*?"<>|]/g, "")
    .trim()
    .slice(0, 60);
