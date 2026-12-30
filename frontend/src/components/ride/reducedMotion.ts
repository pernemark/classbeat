/** Whether the visitor asks for less motion: then nothing on the ride glides. */
export const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
