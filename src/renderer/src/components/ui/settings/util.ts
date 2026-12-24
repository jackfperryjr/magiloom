// Short random id for new alias/trigger/rule rows.
export function uid() {
  return Math.random().toString(36).slice(2, 9)
}

/** One editable variable row. `id` only lives while the Settings window is open: it
 *  keys the row (an index would shift focus and typing to the next row on delete) and
 *  is dropped when the variables are saved back as a name → value record. */
export interface VarRow {
  id: string
  name: string
  value: string
}
export const varRows = (vars: Record<string, string>): VarRow[] => Object.entries(vars).map(([name, value]) => ({ id: uid(), name, value }))
