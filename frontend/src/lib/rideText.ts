// One way to write each letter and sign, before the words are read: phones, Macs and word
// processors write the same text in several. Pure.

/** Letters composed: "a" and a combining ring are "å". */
export const composed = (text: string) => text.normalize('NFC')

/** The signs people's keyboards replace, as the plain ones: apostrophes, dashes and "×". */
export function plainSigns(text: string): string {
  return text
    .replace(/[\u2018\u2019\u02BC\u2032\u00B4`]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\u00D7/g, ' x ')
}

/**
 * A word without its grave, acute or circumflex: da "én" is "en". The marks of å, ä and ö are
 * letters of their own and stay, as do æ and ø. "Á" and "â" are "à" ("3 sæt á 4"), not the article "a".
 */
export function unaccented(word: string): string {
  const bare = composed(word.normalize('NFD').replace(/[\u0300-\u0302]/g, ''))
  return bare === 'a' && word !== 'a' ? 'à' : bare
}
