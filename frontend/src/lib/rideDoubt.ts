// Known signs of doubt. A clause with one reads nothing, not even a number. The list matters
// because a number tied to its field is read from a clause with words the reader does not know: so a
// way of leaving out, comparing or hedging that is missing here can be read the wrong way round.
// Data only, grouped by the kind of doubt. ("No sprints", a plain refusal, is `rideClause`'s.)

const words = (list: string): string[] => list.split(' ')

/** Negation (contractions in "n't" are matched by their ending). */
const NEGATION = words('not never cannot cant dont nor neither none nothing nej nope nada inte ej aldrig varken ikke intet hverken')

/** Leaving out, changing or calling off. */
const LEAVE_OUT = words(
  'drop dropping skip skipping skipped remove removing avoid avoiding leave leaving cut cutting scrap scrapping knock ditch bin axe delete exclude omit ' +
    'forget lose ban stop quit reduce halve lower limit minus spare swap swapping replace change cancel cancelled canceled off away ' +
    'stryk skrota skippa hoppa bort strunta slipp slippa undvik undvika spar spara byt byta ersätt sluta ställ inställt inställd glöm minska ' +
    'stryg skrot spring fjern undgå glem undlad udelad skift erstat aflyst aflys stop',
)

/** More forms of leaving out, as they stand with "them" or "it": "we'll omit them", "vi hoppar över dem". */
const LEAVE_OUT_FORMS = words(
  'drops dropped skips removes removed avoids avoided leaves cuts scraps scrapped nix nixed ditching ditched binned axed deletes deleted deleting excludes excluded excluding ' +
    'omits omitted omitting forgetting banned scratch undo ignore ignores ignoring disregard discard erase refuse reject rid wont doesnt didnt shouldnt wouldnt nah ' +
    'stryker stryks skrotar skippar skippas hoppar slopa slopar slopas droppa droppar struntar slipper undviker sparar byter ersätter glömmer radera raderar ångra ångrar ' +
    'utesluta utesluter uteslut lämna lämnar avstå avstår ignorera ignorerar utgå utgår nix nä icke ingenting ' +
    'stryger stryge stryges skrotter skrotte skipper skippe dropper droppe droppes fjerner fjerne fjernes undgår glemmer glemme udelader udelade ' +
    'undlader undlade skifter erstatter ignorer ignorere fortryder udgår væk aflyser',
)

/** What people dislike or are done with. */
const DISLIKE = words(
  'hate hates hated dislike moan moaned complain complained bored tired sick fed struggle hatar avskyr klagar klagade trött trötta orkar hader brokker brokkede træt trætte orker',
)

/** Comparisons and bounds. */
const COMPARISON = words(
  'than less fewer more longer shorter under below over above beyond between least most max maximum instead rather either or twice double same usual normal ' +
    'än mindre mer färre längre kortare över mellan minst högst max istället hellre eller dubbelt samma vanliga normala normalt gånger ' +
    'mindre mere færre længere kortere mellem mindst højst stedet hellere dobbelt samme sædvanlige normale gange',
)

/** Hedges and conditions. */
const HEDGE = words(
  'maybe perhaps might if whether unsure sure almost nearly about around approximately roughly shy too possibly unless ' +
    'kanske om ifall osäker nästan knappt strax cirka ungefär eventuellt möjligen ' +
    'måske hvis usikker næsten knap circa omtrent eventuelt muligvis',
)

/** Another class or another time. */
const ELSEWHERE = words(
  'last previous yesterday other another old ago next was were did had used starts earlier later before after early late ' +
    'förra sist sista igår annan annat andra gammal gamla nästa hade körde gjorde blev börjar före efter innan senare tidigare ' +
    'forrige sidste går anden andet gamle næste havde kørte lavede blev starter inden tidligere senere',
)

/** Each and every: a count or a length of one of many. ("Each harder" is taken before this.) */
const EACH = words('each every varje hver hvert')

/** A sign of refusal: with "it" or "them" beside it, it takes back what stands before (`rideRetract`). */
export const REFUSALS: ReadonlySet<string> = new Set([...NEGATION, ...LEAVE_OUT, ...LEAVE_OUT_FORMS, ...DISLIKE])

export const DOUBT_SIGNS: ReadonlySet<string> = new Set([...REFUSALS, ...COMPARISON, ...HEDGE, ...ELSEWHERE, ...EACH])
