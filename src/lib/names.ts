const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** The first user-perceived character, so letters with combining marks stay whole. */
function firstGrapheme(word: string): string {
  return graphemes.segment(word)[Symbol.iterator]().next().value?.segment ?? '';
}

/** Up to two initials: "Arjun Kumar" → "AK", "bea" → "B". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return letters
    .map((w) => firstGrapheme(w ?? ''))
    .join('')
    .toUpperCase();
}

/** How a person on a bill is shown: the phone's owner is "You". */
export function displayName(person: { name: string; isSelf: boolean }): string {
  return person.isSelf ? 'You' : person.name;
}
