/** Where the selected option's pill sits inside its group, in CSS px from the group's edges. */
export interface PillBox {
  left: number
  right: number
  top: number
  height: number
}

/** Which edge leads: the pill glides `left` or `right`, or `jump`s there with no motion. */
export type PillMove = 'left' | 'right' | 'jump'

/**
 * The pill glides only when the selection moves along one row. The first placement, another row
 * (the group wraps) and a layout change under the same selection jump.
 */
export function pillMove(from: PillBox | null, to: PillBox, selectionChanged: boolean): PillMove {
  // Half a row's tolerance: sub-pixel differences are not another row.
  if (!from || !selectionChanged || Math.abs(from.top - to.top) > to.height / 2 || from.left === to.left) return 'jump'
  return to.left > from.left ? 'right' : 'left'
}

export function samePill(a: PillBox, b: PillBox): boolean {
  return a.left === b.left && a.right === b.right && a.top === b.top && a.height === b.height
}
