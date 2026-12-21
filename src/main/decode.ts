/** Turns file bytes into text, or returns null when the file is not text. */
export function decodeText(bytes: Buffer, truncated: boolean): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  if (bytes.subarray(0, 8192).includes(0)) return null;

  let end = bytes.length;
  if (truncated) {
    // Stop at a line break so a cut never lands in the middle of a character.
    const lastBreak = bytes.lastIndexOf(0x0a);
    if (lastBreak > 0) end = lastBreak + 1;
  }
  const slice = bytes.subarray(0, end);
  try {
    // `stream` keeps a character that was cut at the very end from counting as invalid.
    return new TextDecoder('utf-8', { fatal: true }).decode(slice, { stream: truncated });
  } catch {
    return new TextDecoder('windows-1252').decode(slice);
  }
}
