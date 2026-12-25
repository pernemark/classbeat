/** The front page's one chunk of its own; apart, so that a test can hold it back or let it fail. */
export const loadReader = () => import('../../lib/rideReader')
