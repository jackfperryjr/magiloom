import { describe, expect, it } from 'vitest'
import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AliasesTab } from './AliasesTab'
import { varRows, type VarRow } from './util'

function Harness({ initial }: { initial: Record<string, string> }) {
  const [vars, setVars] = useState<VarRow[]>(() => varRows(initial))
  return (
    <AliasesTab
      aliases={[]}
      setAliases={() => {}}
      vars={vars}
      setVars={setVars}
      classes={{}}
      toggleClass={() => {}}
      importGenie={() => {}}
      importMsg=""
    />
  )
}

describe('AliasesTab variables', () => {
  it('keeps typing in the same row when an earlier row is deleted', async () => {
    const user = userEvent.setup()
    render(<Harness initial={{ alpha: '1', bravo: '2', charlie: '3' }} />)

    const third = screen.getByDisplayValue('charlie')
    await user.click(third)
    await user.click(screen.getAllByRole('button', { name: 'Delete variable' })[0]!)

    // The row that was being edited is the same element, still holding its own name.
    expect(screen.queryByDisplayValue('alpha')).toBeNull()
    expect(third).toBeInTheDocument()
    expect(third).toHaveValue('charlie')
    await user.type(third, 'X')
    expect(screen.getByDisplayValue('charlieX')).toBe(third)
    expect(screen.getByDisplayValue('bravo')).toBeInTheDocument()
  })
})
