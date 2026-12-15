const alphabets = {
  cyrillic: ['ЙЦУКЕНГШЩЗХЪ', 'ФЫВАПРОЛДЖЭ', 'ЯЧСМИТЬБЮЁ'],
  latin: ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
};

export const FIGHT_DELAY = 3000;

export function makeRound([word, hint]) {
  const keys = [...(/[А-ЯЁ]/.test(word) ? alphabets.cyrillic : alphabets.latin)];
  if (/\d/.test(word)) keys.unshift('1234567890');
  return {word, hint, keys};
}

export function publicRound(round, guessed) {
  return {
    hint: round.hint,
    keys: round.keys,
    cells: Array.from(round.word, letter => {
      if (' -/'.includes(letter)) return {separator: letter};
      return {letter: guessed.has(letter) ? letter : ''};
    }),
  };
}

export function guessLetter(round, guessed, letter) {
  if (typeof letter === 'string' && letter.length === 1 && round.keys.some(row => row.includes(letter))) {
    guessed.add(letter);
  }
  return publicRound(round, guessed);
}
