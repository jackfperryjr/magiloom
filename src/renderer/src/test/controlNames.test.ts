// Static checks over every renderer component's JSX, so the two easy-to-miss
// accessibility rules stay fixed once fixed:
//
//  1. A clickable control whose content is only a glyph or an icon (×, ↻, 🗑, <IconCog/>)
//     needs a name a screen reader can say. `aria-label` (or aria-labelledby) gives one;
//     so does sitting directly inside <Tooltip>, which copies its text onto an unnamed
//     child (Tooltip.tsx). A `data-tooltip` alone does not: it only shows on hover.
//  2. No native `title` attribute. Lantern's tooltips are custom (data-tooltip /
//     <Tooltip>); the browser's own pops up late, unstyled and on top of ours.
//
// Content written as an expression ({label}) can't be judged without rendering, so it
// passes; the cases that matter are literal glyphs, which is where the misses were.
import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

const ROOT = path.resolve(__dirname, '..')
const ROLES = /^(button|menuitem|menuitemradio|menuitemcheckbox|tab|option|radio|switch|checkbox|link)$/

function sources(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const p = path.join(dir, d.name)
    if (d.isDirectory()) return sources(p)
    return p.endsWith('.tsx') && !p.includes('.test.') ? [p] : []
  })
}

type Attrs = Map<string, ts.JsxAttributeValue | undefined>
const attrsOf = (el: ts.JsxOpeningLikeElement): Attrs => {
  const m: Attrs = new Map()
  for (const a of el.attributes.properties) if (ts.isJsxAttribute(a)) m.set(a.name.getText(), a.initializer)
  return m
}
const literal = (v: ts.JsxAttributeValue | undefined): string | null => {
  if (!v) return null
  if (ts.isStringLiteral(v)) return v.text
  if (ts.isJsxExpression(v) && v.expression && ts.isStringLiteral(v.expression)) return v.expression.text
  return null
}
const words = (s: string): boolean => /[\p{L}\p{N}]/u.test(s)

/** 'text' has words, 'icon' is glyphs/elements only, 'unknown' has an expression we can't see into. */
function content(kids: ts.NodeArray<ts.JsxChild>): 'text' | 'icon' | 'unknown' {
  let kind: 'icon' | 'unknown' = 'icon'
  for (const k of kids) {
    if (ts.isJsxText(k)) {
      if (words(k.text)) return 'text'
      continue
    }
    if (ts.isJsxExpression(k)) {
      const e = k.expression
      if (!e) continue
      if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
        if (words(e.text)) return 'text'
        continue
      }
      kind = 'unknown'
      continue
    }
    const open = ts.isJsxElement(k) ? k.openingElement : ts.isJsxSelfClosingElement(k) ? k : null
    if (!open) continue
    const tag = open.tagName.getText()
    const a = attrsOf(open)
    if (tag === 'img') {
      const alt = a.get('alt')
      if (alt && (literal(alt) === null || words(literal(alt)!))) return 'text'
      continue
    }
    if (a.has('aria-label')) return 'text'
    if (!/^[a-z]/.test(tag) || tag === 'svg' || !ts.isJsxElement(k)) continue
    const inner = content(k.children)
    if (inner === 'text') return 'text'
    if (inner === 'unknown') kind = 'unknown'
  }
  return kind
}

function scan(): { unnamed: string[]; titles: string[] } {
  const unnamed: string[] = [],
    titles: string[] = []
  for (const file of sources(ROOT)) {
    const sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const where = (n: ts.Node): string =>
      `${path.relative(ROOT, file).replace(/\\/g, '/')}:${sf.getLineAndCharacterOfPosition(n.getStart()).line + 1}`
    const visit = (n: ts.Node): void => {
      const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null
      if (open && /^[a-z]/.test(open.tagName.getText())) {
        const tag = open.tagName.getText()
        const a = attrsOf(open)
        if (a.has('title') && tag !== 'svg') titles.push(where(open))
        const role = literal(a.get('role'))
        const control = tag === 'button' || (role !== null && ROLES.test(role))
        const named = a.has('aria-label') || a.has('aria-labelledby')
        const parent = n.parent
        const inTooltip = !!parent && ts.isJsxElement(parent) && parent.openingElement.tagName.getText() === 'Tooltip'
        if (control && !named && !inTooltip && a.get('aria-hidden') === undefined) {
          const kids = ts.isJsxElement(n) ? n.children : ts.factory.createNodeArray<ts.JsxChild>()
          if (content(kids) === 'icon') unnamed.push(`${where(open)}  ${open.getText().replace(/\s+/g, ' ').slice(0, 80)}`)
        }
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
  }
  return { unnamed, titles }
}

describe('control names', () => {
  const { unnamed, titles } = scan()

  it('every icon-only control has an accessible name', () => {
    expect(unnamed, 'add aria-label, or wrap it in <Tooltip>').toEqual([])
  })

  it('no native title tooltips', () => {
    expect(titles, 'use data-tooltip or <Tooltip>').toEqual([])
  })
})
