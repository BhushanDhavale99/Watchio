import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// React.lazy(() => import('@/pages/X')) needs X to have a DEFAULT export. A page that only has a named
// export passes its own unit tests (which import the name) but crashes the real app on that route.
const pageModules = import.meta.glob('../pages/*.jsx')
const routerSource = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'AppRouter.jsx'), 'utf8')
const lazyPages = [...routerSource.matchAll(/lazy\(\(\) => import\('@\/pages\/(\w+)'\)\)/g)].map((m) => m[1])

describe('AppRouter lazy pages', () => {
  it('finds the lazily loaded pages in AppRouter.jsx', () => {
    expect(lazyPages.length).toBeGreaterThanOrEqual(13)
    expect(lazyPages).toContain('ComparePage')
  })

  for (const name of lazyPages) {
    it(`${name} default-exports a component`, async () => {
      const loader = pageModules[`../pages/${name}.jsx`]
      expect(loader, `${name}.jsx not found`).toBeTypeOf('function')
      const mod = await loader()
      expect(mod.default, `${name} must have a default export for React.lazy`).toBeTypeOf('function')
    })
  }
})
