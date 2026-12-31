import { Anchor, Lock, Pencil } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { useT } from '../../i18n/I18n'
import type { EditorBlock } from '../../lib/editor/blocks'
import { actionsFor, dragRange } from '../../lib/editor/blockActions'
import { LEFT, PLOT_W, SONG_STEP, VIEW_W, pxToDeltaSec, songLane, widthOf, xOf } from '../../lib/editor/geometry'
import { GRIP_PX, gripTargets } from '../../lib/editor/gripTargets'
import type { BlockMarks } from '../../lib/editor/overlayMarks'
import { useBoxWidth } from '../../hooks/useBoxWidth'
import { heightShare } from '../../lib/profile'
import { NARROWEST_PX, rideShape } from '../../lib/rideShape'
import { clock } from '../../lib/workout'
import type { StudioClip } from '../../preview/timeModel'
import { isFaintZone, zoneFill } from '../classes/zoneClasses'
import { RideDrawing } from '../ride/RideDrawing'
import { BoundaryGrip } from './BoundaryGrip'

// The class as the profile chart draws it (x is time, bar height is the zone, `RideDrawing`), with
// the song lane under it. Blocks are selected here or in the list under the chart; a boundary is
// dragged with the pointer or moved with the keyboard (arrow keys choose, Enter moves, Escape
// cancels). The cursor is drawn ONLY from the transport's observed state (`cursorMs`).

const PLOT_H = 110
const TOP = 22
const AXIS_Y = TOP + PLOT_H

export interface EditorTimelineProps {
  blocks: EditorBlock[]
  /** The class length in ms the drawing spans: the workout, or the music when it is longer. */
  totalMs: number
  marks: BlockMarks[]
  clips: StudioClip[]
  selected: number | null
  onSelect: (index: number | null) => void
  /** A boundary moved by whole seconds (the page clamps it and sends the edit). */
  onDrag: (index: number, deltaSec: number) => void
  /** The cursor's class time, from the transport's observed state; null: none. */
  cursorMs: number | null
  onAudition: (classMs: number) => void
  focusPiece: number | null
  onFocusPiece: (piece: number | null) => void
  disabled: boolean
}

interface Drag {
  index: number
  deltaSec: number
  /** The pointer that began it, and the only one that moves or ends it; null: the keyboard. */
  pointer: number | null
}

export function EditorTimeline(props: EditorTimelineProps) {
  const { blocks, totalMs, marks, clips, selected, onSelect, onDrag, cursorMs, onAudition, focusPiece, onFocusPiece, disabled } = props
  const t = useT()
  const svg = useRef<SVGSVGElement>(null)
  const start = useRef(0)
  const [drag, setDrag] = useState<Drag | null>(null)
  if (disabled && drag !== null) setDrag(null) // the grips are gone, so nothing would end it
  const box = useRef<HTMLDivElement>(null)
  const boxPx = useBoxWidth(box, true)
  // Drawing units to a screen px, so that a grip's target is 44 px at any width.
  const unit = boxPx > 0 ? VIEW_W / boxPx : 1
  // Room under the axis for the grips, kept while the page is busy so that nothing jumps.
  const movable = blocks.slice(0, -1).filter((block) => actionsFor(blocks, marks, block.index).drag)
  const LANE_Y = AXIS_Y + (movable.length > 0 ? GRIP_PX * unit + 4 : Math.max(8, 8 * unit + 2))
  const lane = songLane(boxPx)
  const H = LANE_Y + lane.height + 8
  const totalSec = totalMs / 1000
  const clamp = (index: number, deltaSec: number) => {
    const { earlier, later } = dragRange(blocks, index)
    return Math.max(-earlier, Math.min(later, deltaSec))
  }
  const finish = (commit: boolean) => {
    if (drag !== null && commit && drag.deltaSec !== 0) onDrag(drag.index, drag.deltaSec)
    setDrag(null)
  }
  const keys = (index: number, event: KeyboardEvent) => {
    if (drag !== null && drag.pointer !== null && event.key !== 'Escape') return
    const step = event.shiftKey ? 5 : 1
    const now = drag?.index === index ? drag.deltaSec : 0
    if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') setDrag({ index, deltaSec: clamp(index, now - step), pointer: null })
    else if (event.key === 'ArrowRight' || event.key === 'ArrowUp') setDrag({ index, deltaSec: clamp(index, now + step), pointer: null })
    else if (event.key === 'Enter' || event.key === ' ') finish(true)
    else if (event.key === 'Escape') finish(false)
    else return
    event.preventDefault()
  }
  const pointerDown = (index: number, event: PointerEvent<SVGGElement>) => {
    if (drag !== null && drag.pointer !== null) return
    event.currentTarget.setPointerCapture(event.pointerId)
    start.current = event.clientX
    setDrag({ index, deltaSec: 0, pointer: event.pointerId })
  }
  const pointerMove = (index: number, event: PointerEvent<SVGGElement>) => {
    if (drag?.index !== index || drag.pointer !== event.pointerId) return
    const width = svg.current?.getBoundingClientRect().width ?? 0
    setDrag({ ...drag, deltaSec: clamp(index, pxToDeltaSec(event.clientX - start.current, width, totalSec)) })
  }
  const pointerEnd = (event: PointerEvent<SVGGElement>, commit: boolean) => {
    if (drag?.pointer === event.pointerId) finish(commit)
  }
  const shownDelta = (index: number) => (drag?.index === index ? drag.deltaSec : 0)
  const targets = gripTargets(
    movable.map((block) => xOf(totalMs, block.endMs + shownDelta(block.index) * 1000)),
    unit,
    VIEW_W,
  )
  // The status is in the label too: the live line under the chart is aria-live="off", so it is never announced.
  const songLabel = (clip: StudioClip) => {
    const base = t('editor.tl.song', { n: clip.piece + 1, title: clip.label })
    return cursorMs !== null && cursorMs >= clip.startMs && cursorMs < clip.endMs ? `${base} ${t('editor.tl.songCursor')}` : base
  }
  // A block ends where the next begins, so the ride is the blocks' lengths on the time axis.
  const shape = rideShape(
    blocks.map((block) => ({ length: block.endMs - block.startMs, level: heightShare(block.zone), zone: block.zone })),
    { x: LEFT, width: PLOT_W, view: VIEW_W, total: totalMs, base: AXIS_Y, rise: PLOT_H, slant: 2, narrowest: NARROWEST_PX.editor, chosen: blocks.findIndex((block) => block.index === selected) },
  )
  return (
    <div ref={box} className="@container">
      <svg
        ref={svg}
        viewBox={`0 0 ${String(VIEW_W)} ${String(H)}`}
        role="group"
        aria-label={t('editor.tl.label')}
        // A finger's sideways drag is the grip's, not the page's (the browser would cancel it). It is
        // set here because Chromium ignores `touch-action` inside an <svg>.
        className="block h-auto w-full touch-pan-y touch-pinch-zoom rounded-lg bg-ride-ground text-ride-ink"
        data-testid="editor-timeline"
      >
        <RideDrawing
          shape={shape}
          faint={(i) => isFaintZone(blocks[i]?.zone ?? 1)}
          fill={(i) => `${zoneFill(blocks[i]?.zone ?? 1)} cursor-pointer`}
          barProps={(i) => ({
            'data-block': blocks[i]?.index,
            'data-zone': blocks[i]?.zone,
            onClick: () => {
              onSelect(blocks[i]?.index ?? null)
            },
          })}
        />
        {blocks.map((block) => {
          const x = xOf(totalMs, block.startMs)
          const mark = marks[block.index]
          return (
            <g key={block.index} className="stroke-ride-ink" fill="none" aria-hidden="true">
              {mark?.lock !== null && mark?.lock !== undefined ? <Lock x={x + 2} y={4} width={14} height={14} data-testid="mark-lock" /> : null}
              {mark?.anchors.start !== undefined || mark?.anchors.end !== undefined ? <Anchor x={x + 17} y={4} width={14} height={14} data-testid="mark-anchor" /> : null}
              {Object.keys(mark?.overrides ?? {}).length > 0 ? <Pencil x={x + 32} y={4} width={14} height={14} data-testid="mark-override" /> : null}
              {selected === block.index ? (
                <circle data-testid="block-chosen" cx={x + widthOf(totalMs, block.endMs - block.startMs) / 2} cy={AXIS_Y + 4 * unit} r={4 * unit} className="fill-ride-ink stroke-none" />
              ) : null}
            </g>
          )
        })}
        <line x1={LEFT} x2={LEFT + PLOT_W} y1={AXIS_Y} y2={AXIS_Y} className="stroke-ride-label" strokeWidth={1} />
        {movable.map((block, i) => {
          const target = targets[i]
          if (disabled || target === undefined) return null
          const shown = shownDelta(block.index)
          const x = target.x
          const range = dragRange(blocks, block.index)
          const label = t('editor.tl.boundary', { n: block.index + 1, time: clock(block.endMs / 1000 + shown) })
          return (
            <g key={`edge-${String(block.index)}`}>
              {drag?.index === block.index ? <line x1={x} x2={x} y1={TOP - 6} y2={AXIS_Y} className="stroke-ride-ink" strokeWidth={2} strokeDasharray="4 3" /> : null}
              <BoundaryGrip
                press={target}
                top={TOP}
                axisY={AXIS_Y}
                unit={unit}
                data-handle={block.index}
                aria-label={label}
                aria-valuemin={block.endMs / 1000 - range.earlier}
                aria-valuemax={block.endMs / 1000 + range.later}
                aria-valuenow={block.endMs / 1000 + shown}
                aria-valuetext={clock(block.endMs / 1000 + shown)}
                onKeyDown={(event) => {
                  keys(block.index, event)
                }}
                onBlur={() => {
                  if (drag?.index === block.index && drag.pointer === null) finish(false)
                }}
                onPointerDown={(event) => {
                  pointerDown(block.index, event)
                }}
                onPointerMove={(event) => {
                  pointerMove(block.index, event)
                }}
                onPointerUp={(event) => {
                  pointerEnd(event, true)
                }}
                onPointerCancel={(event) => {
                  pointerEnd(event, false)
                }}
                onLostPointerCapture={(event) => {
                  pointerEnd(event, false)
                }}
              />
            </g>
          )
        })}
        {clips.map((clip) => (
          <g key={clip.piece}>
            <rect
              data-piece={clip.piece}
              tabIndex={0}
              role="button"
              aria-label={songLabel(clip)}
              x={xOf(totalMs, clip.startMs)}
              y={LANE_Y + (clip.piece % 2 === 0 ? 0 : SONG_STEP)}
              width={Math.max(widthOf(totalMs, clip.endMs - clip.startMs), 1)}
              height={lane.height - SONG_STEP}
              rx={3}
              // The hovered or focused song is turned over, filled whole, so that its number stays readable.
              className={`${focusPiece === clip.piece ? 'fill-ride-label' : 'fill-ride-grid'} stroke-ride-label`}
              strokeWidth={1}
              fillOpacity={focusPiece === clip.piece ? 1 : 0.8}
              onMouseEnter={() => {
                onFocusPiece(clip.piece)
              }}
              onMouseLeave={() => {
                onFocusPiece(null)
              }}
              onFocus={() => {
                onFocusPiece(clip.piece)
              }}
              onBlur={() => {
                onFocusPiece(null)
              }}
              onClick={() => {
                onAudition(clip.startMs)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onAudition(clip.startMs)
                }
              }}
            />
            <text x={xOf(totalMs, clip.startMs) + 4} y={LANE_Y + (lane.height - SONG_STEP) / 2 + lane.fontSize * 0.36 + (clip.piece % 2 === 0 ? 0 : SONG_STEP)} fontSize={lane.fontSize} className={`pointer-events-none ${focusPiece === clip.piece ? 'fill-ride-ground' : 'fill-ride-ink'}`}>
              {clip.piece + 1}
            </text>
          </g>
        ))}
        {cursorMs !== null ? (
          <line
            data-testid="cursor"
            data-cursor-ms={Math.round(cursorMs)}
            x1={xOf(totalMs, cursorMs)}
            x2={xOf(totalMs, cursorMs)}
            y1={TOP - 8}
            y2={LANE_Y + lane.height}
            className="pointer-events-none stroke-ride-ink"
            strokeWidth={2}
          />
        ) : null}
      </svg>
    </div>
  )
}
