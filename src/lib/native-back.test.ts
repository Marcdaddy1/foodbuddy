import { describe, expect, it, vi } from 'vitest'
import { handleBack, onBackClose, type BackActions } from './native-back'

function press(over: Partial<BackActions>) {
  const actions = { pathname: '/history', canGoBack: true, goBack: vi.fn(), goHome: vi.fn(), leaveApp: vi.fn(), ...over }
  handleBack(actions)
  return actions
}

describe('the phone Back button', () => {
  it('closes only the top pop-up, and goes nowhere', () => {
    const lower = vi.fn()
    const upper = vi.fn()
    const stopLower = onBackClose(lower)
    const stopUpper = onBackClose(upper)
    const first = press({})
    expect(upper).toHaveBeenCalledOnce()
    expect(lower).not.toHaveBeenCalled()
    expect(first.goBack).not.toHaveBeenCalled()
    stopUpper()
    press({})
    expect(lower).toHaveBeenCalledOnce()
    stopLower()
    expect(press({}).goBack).toHaveBeenCalledOnce()
  })

  it('goes Home when there is nowhere to go back to, and leaves the app from Home', () => {
    expect(press({ canGoBack: false }).goHome).toHaveBeenCalledOnce()
    const home = press({ pathname: '/' })
    expect(home.leaveApp).toHaveBeenCalledOnce()
    expect(home.goBack).not.toHaveBeenCalled()
  })
})
