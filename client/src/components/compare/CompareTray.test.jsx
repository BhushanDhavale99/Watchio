import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import { CompareTray } from '@/components/compare/CompareTray'
import { ROUTES, STORAGE_KEYS } from '@/config/constants'

const authValue = { status: 'authenticated', isAuthenticated: true, user: { id: 'user-a' }, profile: null }
const PRELOADED = [{ uid: 'movie:99', id: '99', contentType: 'Movie', title: 'Preloaded' }]

function renderTrayAt(path) {
  return render(
    <AuthContext.Provider value={authValue}>
      <CompareSelectionProvider>
        <MemoryRouter initialEntries={[path]}>
          <CompareTray />
        </MemoryRouter>
      </CompareSelectionProvider>
    </AuthContext.Provider>
  )
}

describe('CompareTray', () => {
  beforeEach(() => {
    sessionStorage.clear()
  })
  afterEach(() => cleanup())

  it('shows on other pages when titles are selected', () => {
    sessionStorage.setItem(STORAGE_KEYS.compareSelection, JSON.stringify(PRELOADED))
    renderTrayAt(ROUTES.DISCOVER)
    expect(screen.getByLabelText('Compare selection tray')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Open Compare' })).toBeTruthy()
  })

  it('is hidden on the Compare page itself (it would only cover the arena)', () => {
    sessionStorage.setItem(STORAGE_KEYS.compareSelection, JSON.stringify(PRELOADED))
    renderTrayAt(ROUTES.COMPARE)
    expect(screen.queryByLabelText('Compare selection tray')).toBeNull()
  })

  it('is hidden when nothing is selected', () => {
    renderTrayAt(ROUTES.DISCOVER)
    expect(screen.queryByLabelText('Compare selection tray')).toBeNull()
  })
})
