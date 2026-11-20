/**
 * ABI-encodes a tuple of strings, as the data of an attestation on an
 * all-string schema holds them: one offset word per string, then each string
 * as its byte length and its UTF-8 bytes padded to a whole word.
 */
export function encodeStrings(values: string[]): string {
  const word = (n: number) => n.toString(16).padStart(64, '0');
  const tails = values.map((value) => {
    const bytes = Buffer.from(value, 'utf8');
    return word(bytes.length) + bytes.toString('hex').padEnd(Math.ceil(bytes.length / 32) * 64, '0');
  });
  let offset = values.length * 32;
  const heads = tails.map((tail) => {
    const head = word(offset);
    offset += tail.length / 2;
    return head;
  });
  return `0x${heads.join('')}${tails.join('')}`;
}
