# ADR 0043: The ride is the page: only effort has colour, and one ride from first word to saved

Status: Accepted (owner decisions 2026-12-24, roadmap Amendment 41). Milestone RP.

Amends:
- [ADR 0013](0013-ui-design-night-studio.md): §2 with its Afterburn amendment (tokens A1, the heat line, type, logo, the dark
  default), and §4 on a composer class page. §3 (brand boundaries), §6 (wording), the zone values, the motion rules of 2026-11-11
  and the accessibility rules stay.
- [ADR 0028](0028-ui-refresh.md): owner decision 1 (violet accent, wide titles).
- [ADR 0038](0038-composer-flow.md) §7 and §10: where the approval stands on the page, not what it does.
- [ADR 0030](0030-public-pages-prerender.md): what Landing shows. Its mechanism and its rules stay.

Related: [ADR 0005](0005-jobs-and-leases.md) §6, [ADR 0042](0042-class-preview-and-editor.md).

## Context

The owner asked for a redesign with free hands and saw a clickable proposal on 2026-12-24. On the real frontend with a faked API at
390 x 844, the start button began at y = 845, "Approve and save" at y = 1777, and the ride's chart was 101 px tall. The strongest colour
on every screen was the violet to pink heat line, on screens whose subject is the effort colours.

The owner then said "Drop the violet", "Start with step 1", and "I want you to do all seven steps then, do not stop and ask for each,
just do them".

## Decision

### 1. The idea

A class is one ride, drawn large, that is written, watched, rehearsed, changed and saved in one place. The drawing is the control, not an
illustration beside the controls.

### 2. The look (#1658)

- **Only effort has colour.** Everything else is ink on ground. The zone values of ADR 0013 do not change and are used for effort only.

  | Token | Light | Dark |
  |---|---|---|
  | `bg`, `surface` | `#FFFFFF` | `#151515` |
  | `raised` | `#EFEFEC` | `#262626` |
  | `line` | `#C9C9C4` | `#444441` |
  | `text`, `brand` | `#141414` | `#F7F7F5` |
  | `on-brand` | `#FFFFFF` | `#141414` |
  | `muted` | `#585855` | `#B8B8B4` |

  `line` only separates; it is 1.7:1 on white. The edge of a control is `text`, so that it has at least 3:1.
  Text on a zone colour is always `#141414`, at least 4.5:1 on all seven. The heat gradient, the glow and the violet are removed, not
  renamed: a test refuses them.
- **Status has no colour of its own.** Ok, warning and error are told by a word, an icon and the weight of the border. An error keeps
  `role="alert"` and the strongest border. Colour was never the only sign (ADR 0013), so nothing is lost for a reader who cannot see it.
- **Marks of others keep their rules:** Spotify's logo and cover art unaltered, and the sign-in providers' own buttons.
- **The ride stands on the page's ground**, not on a charcoal stage, with an ink outline along its top of at least 3 px. The outline
  carries the 3:1 contrast that yellow lacks on white. Zones stay told by height, number and markers too.
- **Type:** Archivo set narrow (`font-stretch` 68 %) at weight 800 for titles and large numbers, Inter for everything else. Both are
  already served by us.
- **Theme:** a visitor with no stored choice gets the device's theme. A stored choice stays.
- **Pictures** of the public pages are shown without colour, by CSS, until better ones exist.
- **Logo:** the ride's outline and the wordmark, in ink.
- **One release.** The parts merge one after another and no release is tagged between the first and the last, so no user meets half
  a look. There is no switch.

### 3. One bottom bar on a class page (#1656)

On a phone a composer class page has one fixed bar: the message box and the class's next step. The tab bar is not shown there; the link
to My classes at the top is the way out. **Approve and save** opens a sheet that lists what will be written, and only the sheet's button
approves. The approval, its revision, its `content_hash` and every reason to refuse it are those of ADR 0038 §7. A sheet open over a list
that changes cannot approve the old one.

### 4. Rehearse and change (#1660, #1661)

- The ride has one **place**. It sets the page's top (part, zone, cadence, cue, time left, song), which takes the zone's colour, and it is
  the part the controls change.
- **Rehearse** runs the class past in about a minute. **Hear the beat** is a click made in the browser at the song's BPM. Neither plays
  a recording or makes a request.
- **No class-performance mode.** ADR 0042's limit stands: no real-time run, no full screen, no wake lock. Whether the ride may be used on the
  bike is an open question to the owner, and nothing is built towards it.
- The controls are built from ADR 0042's edits and keep its rules: one press is one revision, `base_revision_id` on every write. While a
  composer list waits for approval ADR 0042 §4 offers no direct edit. There the controls write a sentence in the message box, and the
  instructor sends it.
- The full editor stays as **Fine-tune**.

### 5. The ride draws itself (#1662)

A pure module in the browser reads the words (en, sv, da) and draws a rough shape, dashed and called rough. It is a picture of the
request, not a reading: it is never sent, and `interpret_request` decides. **The owner's rules of 2026-11-26 stay:** nothing is designed
before the instructor confirms the reading, and music is never guessed. The proposal suggested that pressing the button could be that
yes; that is not adopted, since the browser's reading and the model's can differ.

### 6. Try before signing up (#1663, #1664)

- Landing holds the box and the ride and stays a prerendered page with no API client. No model is called before sign-in, so there is no
  new cost and no new abuse surface on the server.
- The visitor's words are personal text. They are kept in this browser only, for at most 24 hours, never in a URL, `return_to` or a log,
  used once and removed on use and on sign-out. The rule that a link cannot pre-fill text (PP6) stays.
- After sign-in, connections are asked for when a step needs them, not before the first word. Which admissions can do without MOWL is
  settled in #1664 from the code. No job that needs a connection starts without one.

### 7. Songs that land one by one (#1665)

One new closed event kind says that the part at a place in the class has a verified song. Its payload is whole numbers only: ADR 0005 §6 keeps titles, ids
and model text out of events, and this ADR does not change that. The page shows a mark on the ride. Titles appear with the stored list. An
older worker sends no such event and the page then behaves as today.

## Alternatives

- **Polish the violet look.** Rejected: the order of the page is the larger problem, and the accent competes with the effort colours.
- **A chat as the whole interface.** Rejected: a ride is a shape, and pointing is faster than describing.
- **A full timeline editor for everyone.** Rejected as the main way in: it needs a desk. It stays as Fine-tune.
- **Keep colour for status.** Rejected: red and green would then mean both effort and outcome on the same screen.
- **A switch for the new look.** Rejected: two token sets, two sets of screenshots and two contrast tests for a site in private beta.
- **Song titles in events.** Rejected: it would widen ADR 0005 §6 for an effect of a few seconds.

## Consequences

- Every screenshot, the takeover gate, the contrast tests and the mails change with #1658.
- "Colour means effort" binds later work: a new accent needs an amendment here.
- An approval takes one tap more, and in return the consequences are read at the moment of approving.
- Reading three languages by rules will miss things. The page says "rough" and the words are never changed by it.
