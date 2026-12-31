# ADR 0043: The ride is the page: only effort has colour, and one ride from first word to saved

Status: Accepted (owner decisions 2026-12-24, roadmap Amendment 41). Milestone RP.

Amends:
- [ADR 0013](0013-ui-design-night-studio.md): §2 with its Afterburn amendment (A1 tokens, heat line, type, logo; A2 on a composer class
  page; A3's screens where they show the heat line or violet; A4's "violet or the heat gradient" for our own controls); the sentence of
  §3 that our controls stay violet; §4 on a composer class page; §5 where it describes those screens; §7's charcoal stage; and §12's
  answer that dark is the default. The rest of §3 (brand boundaries), §6 (wording), the zone values, the motion rules and §10
  (accessibility) stay.
- [ADR 0028](0028-ui-refresh.md): owner decision 1 (violet accent, the stage, wide titles).
- [ADR 0030](0030-public-pages-prerender.md): what Landing shows, and the takeover matrix's "no light first visit". Its mechanism and its
  other rules stay.
- [ADR 0038](0038-composer-flow.md) §7 and §10: where the approval stands on the page, not what it does.
- [ADR 0005](0005-jobs-and-leases.md) §6: one more event kind (§7 below). What a payload may hold does not change.
- Roadmap Amendment 25 ("MOWL stays required") and [ADR 0007](0007-classes-revisions-and-saving.md) (a job input names the MOWL connection,
  also for a class with no music): only for the job kinds of §6 below.

Related: [ADR 0042](0042-class-preview-and-editor.md).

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
  carries the 3:1 contrast that grey (2.9), blue (2.9), green (2.2) and yellow (1.3) lack on white. Zones stay told by height, number and markers too.
  *2026-12-25 (#1658):* the outline is 3 px on the class chart and 2 px on the small drawings (profiles, sketch, placeholders, reading
  timeline, editor): 3 px covers too much of a low drawing. One rule holds for every line on a part's sides (the chosen part's edge, the ink
  with its casing, the seam between neighbours of one zone): after them at least half of the part's width, and no less than 3 px, shows its
  colour. What does not fit is left out in that order; the cap on the part's top always stays. It is decided for each container width.
  *2026-12-25 (#1660), an accepted exception:* the 3 px line of the ride's place (§4) may cover a very short part on a 320 px screen while the
  place is on it, since it marks where the viewer is, moves away, and the light above the ride says the part's colour, zone, name and times.
- **Type:** Archivo set narrow (`font-stretch` 68 %) at weight 800 for titles and large numbers, Inter for everything else. Both are
  already served by us.
- **Theme:** a visitor with no stored choice gets the device's theme. A stored choice stays. A light first visit is
  now possible, so the takeover matrix gains that cell.
- **Pictures** of the public pages are shown without colour, by CSS, until better ones exist.
- **Logo:** the ride's outline and the wordmark, in ink.
- **One release.** The parts merge one after another and no release is tagged between the first and the last, so no user meets half
  a look. There is no switch.

### 3. One bottom bar on a class page (#1656)

On a phone a composer class page has one fixed bar: the message box and the class's next step. The tab bar is not shown there; the link
to My classes at the top is the way out. **Approve and save** opens a sheet that lists what will be written, and only the sheet's button
approves. The approval, its revision, its `content_hash` and every reason to refuse it are those of ADR 0038 §7. It is
disabled while a message is pending (ADR 0038 §8), and what was not done as asked is shown before it (Amendment 36). A sheet open over
a list that changes cannot approve the old one.

### 4. Rehearse and change (#1660, #1661)

- The ride has one **place**. It sets the page's top (part, zone, cadence, cue, time left, song), which takes the zone's colour, and it is
  the part the controls change.
- **Rehearse** runs the class past in about a minute. **Hear the beat** is a click made in the browser at the song's BPM. Neither plays
  a recording or makes a request.
- **Limits of this ADR.** ADR 0042 says that classbeat has no class-performance mode. To stay clear of one, Rehearse and the class page get no
  real-time run, no full screen and no wake lock. This does not touch ADR 0042's editor, whose transports do run in real time to audition
  a class. Whether the ride may be used on the bike is an open question to the owner, and nothing is built towards it.
- The controls are built from ADR 0042's edits and keep its rules: one press is one revision, `base_revision_id` on every write. The
  composer flow has no direct edit before approval (ADR 0042 §4), on a sketch as well as on a waiting list. There the controls write a
  sentence in the message box, and the instructor sends it as an ordinary change (ADR 0038 §4 and §6).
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
  used once and removed on use and on sign-out. They only fill the box: they never start a job, and the
  instructor presses the button. The rule that a link cannot pre-fill text (PP6) stays.
- The 24 hours is checked when the text is next read, since nothing runs while the site is closed. Until then the next person at a shared
  browser could see it, so the page says that the text is kept on this device and offers to clear it. The privacy page gets the entry.
- **MOWL later, for three kinds of work only:** `interpret_request`, `design_draft` in mode `sketch`, and `revise_draft` on a sketch. Their input
  may leave out `mowl_connection_id`. If it names one, that connection is checked exactly as today.
  *(2026-12-25, #1664: of the three only the reading used the connection, to list the names of the user's playlists and mixes so
  that one named in the words could be matched. Without a connection it is made without those names. Who may start without
  one is a setting, `CLASSBEAT_SKETCH_WITHOUT_MOWL`: `invite_only` by default. See the notes at the end.)*
- Everything else keeps "MOWL stays required" and fails closed without it: `design_with_songs` in every mode, a design on a MOWL
  playlist, a class with no music (its first design is the class itself), phase 2, saving and updating. The page asks for MOWL and Spotify
  before the song search, and the sketch is kept meanwhile.
- Credits, plan limits, rate limits and the invite gate are those of today for these kinds. #1664 lists every admission path with its
  test. If the code shows that one of the three does need MOWL, that kind keeps it and this ADR is amended.

### 7. Songs that land one by one (#1665)

A song search has no songs in places until the whole list is chosen: `find_songs` checks candidates without a place, and `choose_songs`
submits the list at once. After that the songs are analysed one by one, each at its position in the list (`pick_analyse_batch.analyse_tracks`),
and that is the longest wait. So a mark lands when a chosen song has been **timed**, not when it is found.

- **The event** is `song_timed {position, of}`: the song's 1-based position in the chosen list and the list's length, whole numbers, `extra="forbid"`. ADR
  0005 §6 keeps titles, artists, ids of others and model text out of payloads, and that does not change.
- **Written** by the run that holds the lease, through the fence, during the analysis of the chosen list, as each song's outcome is decided.
  A song that ends without timing writes nothing. A write that fails for another reason than the lease costs that mark, not the run.
- **Kept songs:** a swap or a "Change songs" analyses only its new songs. A kept song whose timing is carried from the list before gets its event
  when the analysis starts, so it counts as ready from then on and `of` is always the whole list. A kept song that is untimed gets none. A change
  that keeps every song has no analysis of a chosen list and sends no event.
- **Bounds:** at most one for each position and claim (`lease_version`; a hand-back gives the attempt number back). `of` is at most the list's own cap. A new `claimed` event starts the count again, so a retry
  never shows more songs than there are. A replaced song keeps its position and its mark.
- **Migration first:** `job_events` has a CHECK on its kinds (`job_events_kind`, migration 0004). The migration that adds the kind is deployed
  before a worker that writes it, in the usual order. #1665 shows what an older web process does with a row of a kind it does not know, and
  an older page ignores it.
- The page shows a mark on the ride and "5 of 11". Titles appear with the stored list. With no such event the page behaves as today.

**Note, 2026-12-25 (the page, #1665): slots under the ride, not marks on it.** A mark on the ride's outline says that a song plays at that
minute, which the page does not know: an event carries only the song's number in the list. The page shows a row of `of` equal slots under
the ride and as wide as it; a song that is ready fills its slot. When the stage ends the empty slots fade away, so none looks failed.
Motion (ADR 0013's amendments hold): a note falls a short way from the ride into its slot, at most 300 ms, one at a time when several
arrive together; a kept song is full from the start; under `prefers-reduced-motion` nothing moves. A page never shows two rides: where the
class's ride is already drawn, the job's card adds only the slots. On the composer's page a search is drawn at the class's own ride: its place,
light, Rehearse and the controls of its parts go on, and the place stays when the list arrives. The light keeps the line of the song free
meanwhile, so that the ride does not move. On a short phone (320 x 568 to 375 x 667) the slots and
the status can be below the first screen, so the count is seen in that line of the light instead of in the status, which still reads it out.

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

## Notes of 2026-12-25 (the switch, #1658)

Section 2 named colours, type and theme. These were settled when it was built.

- **Shape.** Controls have 10 px corners, not pills; cards 14 px; small labels 7 px; cover art keeps ADR 0013's radius. The edge of a
  control is 2 px of ink (`edge-control`); `line` only separates. Targets stay 44 px. There are no soft shadows: surfaces are told apart
  by `raised` and lines.
- **Labels.** The small tracked capitals are ordinary sentence-case labels.
- **Sizes.** Page titles run from 44 px on a phone to 92 px on a wide screen; line height about 1. Narrow type reads smaller, so the
  other display steps are larger than the text steps of the same name (`styles/type.css`).
- **States.** Selected is ink with ground text (with a tick where there is room) or a strong border. The primary button is ink, a shade
  lighter or darker under the pointer (`#3A3A38` light, `#D9D9D5` dark). Disabled is `raised`, `muted` text and a `line` edge. The focus
  ring is 3 px of ink. A destructive button is outlined and has a warning icon.
- **Status weights.** Ok: a 1 to 2 px edge. Warning: 2 px. Error: 3 px. Each with its words and an icon.
- **Gradients.** None as decoration. One stays because it is not one: the hatching of a crossfade on the Spotify timeline.
- **Word space.** Narrow Archivo runs its words together at large sizes: display type has no negative tracking and 0.1em of word spacing.
- **Landing.** The hero photo and the flywheel are removed. The first screen is the title, the lead and the button on plain ground, and
  under them the example ride in full colour with its outline, off both edges of the screen, still (no motion to start again at takeover).
- **Layout.** Signed out, the brand, Sign in and Sign up share a row from 376 px. On a phone the account tabs are two rows of equal
  cells. On a class page the title has its own line, with the state and the actions under it; on a phone "More" is an icon there. A class
  card's delete is a quiet icon in its top right corner.
- **Mails and favicon.** The mail logo stands on a white plate and the ink button has its own edge, so that a client that forces dark
  mode keeps both. The favicon is a white mark on an ink square, which works on light and dark tabs without a media query.
- **The sweep (the same day).** Signed out on a phone the header is one row and the language picker is at the foot of the page, with a
  globe. The Landing's example keeps its songs and not a second drawing; the hero's ride has a text alternative. Below 360 px the
  account tabs are two columns. In forced colours the chosen, current and filled things take the system's highlight. Paper gets the
  light colours and no site chrome.

## Notes of 2026-12-25 (the controls under the ride, #1661)

- **The message with Undo** stands under the controls, in the page, and stays until the next press. When the bar at
  the bottom of a phone covers it, the page moves just enough to show it, and the focus stays on the pressed button. A toast would lie over the controls
  on a phone and go away by itself.
- **Length** keeps the class's length: the time moves between the part and the next one, so later parts stay on their music. The prototype
  made the class longer instead (ADR 0042, notes of #1661).
- **The ride before a change** is part of `rideShape`: its dotted top is always drawn, and a side of it inside a part of the new ride only
  where that part keeps its colour with every line on it counted (section 2's rule).
- **A wish** is one sentence for each part, replaced where it stands by the next press. Once the instructor changes it by hand it is
  theirs, and the next press adds a new sentence after it. While a wish is unsent, the next step and the approval sheet say that it would
  be left out.
- **Another song** is offered where the page has a swap: the song at the place on a waiting list, or the way to Change songs.
- **No controls** on a running class, a class with no music and a draft the server does not edit: one sentence says why.

## Notes of 2026-12-25 (the front page's box, #1663)

Section 6 said what the visitor's words may do. These were settled when it was built.

- **When they are written.** Not while typing. They are kept at the moment the visitor opens a link that leads to sign-in or sign-up, on
  the page or in its header: with the left button or the keyboard, with or without Ctrl, Shift or Meta, or with the middle button. A
  right-click keeps nothing, so "Open in new tab" in the browser's own menu arrives without them. Someone who writes and walks away leaves nothing. The key is `classbeat.words` in local storage, since the
  link in a sign-up mail opens another tab.
- **Who can see them.** After such a press, whoever signs in next in the same browser within 24 hours gets them in the box; that cannot be
  told from the visitor who wrote them. So: the front page says that words are kept, never which, and deletes them on one press; the box
  has no form memory of the browser's own; a page that the browser brings back, or that stayed open in another tab, is emptied when the words it kept have been used or removed; the start
  page says that they were written on the front page and clears them on one press; nothing starts by itself. Signing out and deleting the
  account remove them. After a deletion with no answer they go as soon as the browser is found signed out, however that is found.
  A page that finds another account signed in (`api/pageOwner.ts`) forgets the kept example but not these words.
- **Used** means that the start page has put them in its box and its button can be pressed. While MOWL or Spotify must be connected first,
  they stay for the way back.
- **Order on the start page.** The instructor's own draft ("Try again"), then an example just asked for by its link, then the words, then
  an example kept earlier. What is not used stays kept for its day.
- **A change of language** on the front page loads a new document. The words are kept by the same rules as at a sign-in press, never in the
  URL, and the new page puts them back in the box and removes them. This is the only time the front page reads them: a mark in session
  storage (`classbeat.words-language`, a time and no text) says that this tab did it within the last minute.
  - What the visitor has already typed in the new page stays in the box instead, and the carried words are dropped.
  - If the new page fails or takes more than a minute, the words wait like other kept words: 24 hours, and the page says so and deletes
    them on one press.
  - Words kept by an earlier sign-in press (sign-up may be open in another tab) travel in the same entry and are put back as they were, with
    their old time. If the new page never comes, the newer words stand, as after a second press. The next page load after the minute
    then removes the earlier ones from the entry.
- **Age.** Every page load removes words that are more than a day old, that carry a time in the future or that are not what the box can hold.
- **After sign-in** the start page opens when words wait and the link asked for no other page. `return_to` then holds `/classes/new` alone.
- **Before the scripts run** the box can be written in. The takeover (ADR 0030 section 5) carries the text, the focus and the caret over. A
  press on the button before then goes to sign-up without the words.
- **The first screen** is the title, one line, the box, what was read, the button and the ride. "Private beta" is no longer a badge: the
  button and the line under it say that sign-up is by invite.
- **Loading.** The box, its state, the button and the drawing are in the first script. The reader with its word lists is a chunk of its own,
  asked for after the first paint, or at the first focus or key when that comes first; the start page uses the same chunk. Until it is there
  the box works and the example stands; when it arrives it reads what is in the box, and nothing is mounted anew. If it fails nothing is said,
  it is tried once more at the next key, and the words are kept on the press all the same. First load is 236 kB gzip (230 without this page), and the budget is now 237.5 kB
  (ADR 0013 section 11 allowed 250). The build fails when the reader is in the first load or in two chunks.
- **Chunks that do not load.** The page reloads once by itself, as before; only the reader's own failure is no reason to (`ownChunk`, told by
  the error itself). When a reload does not help, or is not allowed, `ChunkBoundary` says "This could not be loaded" with "Try again" in the
  page's place and the frame stays: no page is blank. Words in the box go over such a reload as over a change of language.
- **Signed in already.** The front page stands until the session is read. If the visitor is signed in, what was written meanwhile waits for the
  start page like other kept words, whether Home then loads or not.
- **No API client**, checked for the Landing on everything it imports, directly or not. The walk stops at the session that the router shares
  with the shell.

## Notes of 2026-12-25 (a class before MOWL, #1664)

- **The reading's one use of MOWL** was the list of the user's playlist and mix names. With no connection it gets an empty list, as a
  user with no playlists does. The reader's instructions already say that a playlist it cannot find in the list is no hint, so the music is
  asked about and never guessed. If the words seem to name a playlist or a mix, the confirm screen says once that the user's
  own playlists come with MOWL. The sketch and its change made no call to MOWL.
- **Fixed at admission.** A job admitted without a connection stays without one, also if the user connects before it is claimed.
- **Who may.** `CLASSBEAT_SKETCH_WITHOUT_MOWL`, checked at every admission together with "the composer is available to the user" (without it
  there is no sketch): `invite_only` (the default) while the effective sign-up mode needs an invite, `always`, `never`. A MOWL account was a
  barrier in front of every model call without being counted as one. So opening sign-up does not open model calls to everyone; that is
  the owner's decision. Credits, plan gates, the cost cap and the job, revise and chat limits do not depend on the connection.
- **The allowlist** is `jobs.without_mowl_policy`, used by the input models and by the one check every create passes, and the database's
  `jobs_mowl_connection` (migration 0087). The check also accepts a discarded first creation, whose input ADR 0039 empties.
- **The class waits.** A design that needs MOWL (no music, or running, which has no sketch) is refused `needs_mowl` after the confirmation.
  That is never stored. The hand-off then uses the user's current connection, only where the reading had none. A reading that named a
  connection that is gone keeps today's `not_connected`.
- **The song search of such a class** starts only on a press (`press_needed`), also after a reload. Every other class starts it as before.
- **The connect step** is the class's next step (section 3): one line why and "Connect MOWL", in the bottom bar on a phone and in the title line
  on a wide screen, then "Find songs" (or "Design this class") in the same place. A missing Spotify connection uses the same place. The
  consent for the working playlist stays a card in the chat, since its text must be read. The dialog is the account page's own, opened
  on the class page, so nothing on the page is lost.
  While a wish is unsent (#1661), "Find songs" says as the approval does that it would be left out.
- **Never two next steps.** A list that waits for approval comes first. Then nothing is asked while a job runs, or while a message is being
  sent, waits or is not yet known: the message may change the sketch. Then the missing connection or the press, and else Save or Update.
- **On the start page** a user with no MOWL is asked for nothing before the reading, running included: the server does not need it. One muted
  line by Start says what is connected later and for what: for the songs (cycling with music) or for the design (running, or "No music",
  which have no sketch), with Spotify named only when it is missing and needed. No line while something stops Start. A user with MOWL
  and no Spotify is still asked for it before a running class, since that reading would be refused for good at its design.
- **The focus follows once**, for the change that the sign-in itself made, and never out of a field, a selection or an open dialog
  (`useFocusAnswer`). A step that gets a new meaning is a new button, so a key meant for the old one never does the new thing.
- **A MOWL sign-in that has expired** counts as none for a class begun without MOWL: the step says so and offers to connect again. A
  design on it would fail, and a failed first design discards its class (ADR 0039). Reading the request again treats it the same way.
- **MOWL disconnected halfway:** a sketch stays, and can be changed while the setting allows it. A running song search ends `not_connected`, asks MOWL for nothing more and leaves the sketch; "Find
  songs again" works after connecting. It may still finish writing to the Spotify working playlist, which has its own consent. A list
  waiting for approval stays, and its approval is refused `not_connected`, also after connecting again: that is another connection, so the
  user sends a change or searches again.
