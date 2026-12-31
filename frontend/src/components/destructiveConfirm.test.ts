import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// ADR 0043 section 2: the button that confirms a loss is the outlined `danger` one, with its warning
// icon (ui.test.tsx), never the filled primary. Every such confirmation in the app.
const srcDir = join(import.meta.dirname, '..')

/** File, then the catalogue keys on the buttons that confirm a loss there. */
const CONFIRMS: [string, string[]][] = [
  ['components/classes/DeleteClass.tsx', ['class.delete.confirm', 'class.delete.anyway']],
  ['components/account/Spotify.tsx', ['spot.continue', 'spot.disconnectYes']],
  ['components/account/SpotifyWizard.tsx', ['spot.confirmSwitch']],
  ['components/account/TwoFactor.tsx', ['mfa.yesRemove']],
  ['components/account/ConfirmLoss.tsx', ['{yes}']],
  ['components/account/ConsentSwitch.tsx', ['consent.yesRevoke']],
  ['components/account/DeleteAccount.tsx', ['delete.button', 'delete.confirm']],
  ['components/account/connections/ConfirmDisconnect.tsx', ['{yes}']],
  // Not a deletion, but it may leave the user with two of something, or write over what they changed.
  ['components/classes/UncertainAttach.tsx', ['class.attach.addAgain']],
  ['components/classes/UncertainWrite.tsx', ['class.write.notSaved']],
  ['components/player/UncertainPlayer.tsx', ['player.write.yes.']],
  ['components/songs/UncertainPlaylist.tsx', ['songs.uncertain.confirmYes']],
  ['components/studio/StudioOutputStates.tsx', ['studio.os.createAnotherConfirm']],
  ['components/editor/EditorToolbar.tsx', ['editor.clear.yes']],
  ['components/editor/BlockStructure.tsx', ['editor.timing.mergeYes']],
  // Admin is English only, so its buttons are named by their words.
  ['pages/admin/InviteRequests.tsx', ['Yes, decline']],
  ['pages/admin/DeleteUser.tsx', ['Delete for good']],
  ['pages/admin/Credits.tsx', ['Confirm refund']],
]

/** The `variant` of every `Button` that holds `text`; a plain element is reported by its tag. */
function buttons(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(join(srcDir, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isJsxElement(node)) {
      const tag = node.openingElement.tagName.getText()
      if ((tag === 'Button' || tag === 'button') && node.children.some((child) => child.getText().includes(text))) {
        const variant = node.openingElement.attributes.properties.find((p) => ts.isJsxAttribute(p) && p.name.getText() === 'variant')
        found.push(tag === 'button' ? 'button element' : (/"(\w+)"/.exec(variant?.getText() ?? '')?.[1] ?? 'primary'))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
}

describe('a destructive confirmation', () => {
  it.each(CONFIRMS.flatMap(([file, keys]) => keys.map((key) => [file, key] as const)))('%s: %s is a danger button', (file, key) => {
    const found = buttons(file, key)
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((variant) => variant === 'danger'), found.join()).toBe(true)
  })

  it('replacing what was changed in MOWL is a danger button', () => {
    const source = (file: string) => readFileSync(join(srcDir, 'components/classes', file), 'utf8')
    expect(source('SavePanel.tsx')).toMatch(/<ConfirmButtons\s+danger\s+label=\{t\('class\.save\.replace'\)\}/)
    expect(source('SaveProgress.tsx')).toContain("variant={danger ? 'danger' : 'primary'}")
  })

  it('the prompts have a danger button for an action that is marked destructive (which are: guardCallers.test.tsx)', () => {
    const source = (file: string) => readFileSync(join(srcDir, file), 'utf8')
    expect(source('auth/GuardPrompts.tsx')).toContain("variant={asked.destructive === true ? 'danger' : 'primary'}")
    expect(source('auth/GuardPrompts.tsx').match(/<GoOn asked=/g)).toHaveLength(3)
    expect(source('auth/GuardPrompts.tsx')).not.toMatch(/type="submit" (?!variant=\{asked)/)
    expect(source('components/auth/PasskeyReauth.tsx')).toContain("variant={destructive ? 'danger' : 'secondary'}")
  })

  it('the class deletion is a warning, not an error', () => {
    const source = readFileSync(join(srcDir, 'components/classes/DeleteClass.tsx'), 'utf8')
    expect(source).toContain("<Notice kind=\"warning\">\n        {t('class.delete.warning')}")
  })
})
