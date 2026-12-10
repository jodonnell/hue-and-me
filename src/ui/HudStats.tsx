import { memo, type ReactNode } from 'react'
import type { DayHud } from '@/src/session'
import { moneyText } from './dayText'
import { hudStyle, topLayout } from './hudLayout'
import { useHudFrame } from './useHudFrame'

/*
 * The HUD's frame (the UI spec's layout, see `hudLayout.ts`) and the figures in its top corners:
 * top left the day, the shared cash and today's revenue; top right today's customers served and
 * lost and their satisfaction, live. A word labels every figure.
 */

/** Top left: the day, shared cash and today's revenue (sales and tips). */
export const DayStats = memo(function DayStats({ day, cash }: { day: DayHud; cash: number }) {
  return (
    <dl className="hud-figures day-stats" role="group" aria-label="Day and money">
      <div className="hud-figure hud-day">
        <dt className="visually-hidden">Day</dt>
        <dd>Day {day.number}</dd>
        {/* How far through the open day: a line from dawn teal to sunset red, filled so far. */}
        <span className="day-progress" aria-hidden="true">
          <span style={{ width: `${Math.round(day.dayProgress * 100)}%` }} />
        </span>
      </div>
      <div className="hud-figure hud-cash">
        <dt>Cash</dt>
        <dd>{moneyText(cash)}</dd>
      </div>
      <div className="hud-figure hud-revenue">
        <dt>
          Today<span className="visually-hidden">'s revenue</span>
        </dt>
        <dd>{moneyText(day.today.revenue)}</dd>
      </div>
    </dl>
  )
})

/** Top right: today's customers served and lost, and satisfaction so far. */
export const ServiceStats = memo(function ServiceStats({ day }: { day: DayHud }) {
  const { served, lost, satisfactionPercent } = day.today
  return (
    <dl className="hud-figures service-stats" role="group" aria-label="Today's customers">
      <div className="hud-figure hud-served">
        <dt>Served</dt>
        <dd>{served}</dd>
      </div>
      <div className="hud-figure hud-lost">
        <dt>Lost</dt>
        <dd>{lost}</dd>
      </div>
      <div className="hud-figure hud-satisfaction">
        <dt>Satisfaction</dt>
        <dd>{satisfactionPercent === null ? '–' : `${satisfactionPercent}%`}</dd>
      </div>
    </dl>
  )
})

interface GameHudProps {
  topLeft: ReactNode
  topCentre: ReactNode
  topRight: ReactNode
  bottomLeft: ReactNode
  bottomRight: ReactNode
}

/**
 * The HUD's five places (the UI spec): each a box at its edge of the screen, sized by
 * `hudLayout.ts`, letting clicks through to the store wherever nothing is drawn.
 */
export function GameHud({ topLeft, topCentre, topRight, bottomLeft, bottomRight }: GameHudProps) {
  const { ref, frame } = useHudFrame<HTMLDivElement>()
  const stacked = topLayout(frame.width, frame.rem).stacked
  return (
    <div
      ref={ref}
      className={stacked ? 'game-hud hud-stacked' : 'game-hud'}
      style={hudStyle(frame, frame.rem)}
    >
      <div className="hud-box hud-top-left">{topLeft}</div>
      <div className="hud-box hud-top-centre">{topCentre}</div>
      <div className="hud-box hud-top-right">{topRight}</div>
      <div className="hud-box hud-bottom-left">{bottomLeft}</div>
      <div className="hud-box hud-bottom-right">{bottomRight}</div>
    </div>
  )
}
