import { createContext } from 'react'

/**
 * A page that already draws the class's own ride says so here (#1665): the job's card under it then
 * draws no placeholder ride, only the song slots. A page never shows two rides.
 */
export const RideShown = createContext(false)
