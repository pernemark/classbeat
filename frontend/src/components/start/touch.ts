/**
 * A 36 px control answers a finger on 44 px: an area nobody sees reaches 4 px over and under it (6 from inside
 * its 2 px edge), so rows of them stand at least 8 px apart (`gap-y-2`). `TOUCH_WIDE` reaches to its sides too,
 * for one that is narrower than 44 px; the 6 px beside it hold that.
 */
export const TOUCH = "relative after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']"
export const TOUCH_WIDE = 'after:-inset-x-1.5!'
