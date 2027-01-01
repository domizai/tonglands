/** How many Tonglings a new world can begin with (as most_founders in src/tonglands/host.py): half as many as it has cells along each side,
 *  so that there is land for them, and none too many for the sky, which strikes above `most`. */
export const mostFounders = (side: number, most: number): number => Math.max(1, Math.min(Math.floor(side / 2), most));

/** The nearest number that is possible to what somebody has typed. */
export const founders = (wish: number, side: number, most: number): number => Math.max(1, Math.min(mostFounders(side, most), Math.round(wish) || 1));
