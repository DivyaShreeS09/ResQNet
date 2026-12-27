/** The fragments of a message that the scorer weighs: 3 to 5 letters in a row and whole words, so that near spellings and Tamil endings still overlap. */
export const SIZE = 1 << 15;
/** Tamil typed in Latin letters is spelt many ways; this makes the common ones the same. */
export const sound = (s: string) =>
  s
    .replace(/zh/g, 'l')
    .replace(/([kgcjtdpb])h/g, '$1')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/d/g, 't')
    .replace(/b/g, 'p')
    .replace(/g/g, 'k')
    .replace(/([a-z])\1+/g, '$1');
export function features(message: string): number[] {
  const words = sound(message.normalize('NFKC').toLowerCase())
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .split(' ');
  const out = new Set<number>();
  const add = (s: string) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    out.add((h >>> 0) % SIZE);
  };
  words.forEach((w, i) => {
    add(`w:${w}`);
    if (i) add(`p:${words[i - 1]} ${w}`);
    const c = ` ${w} `;
    for (let n = 3; n <= 5; n++) for (let j = 0; j + n <= c.length; j++) add(c.slice(j, j + n));
  });
  return [...out];
}
