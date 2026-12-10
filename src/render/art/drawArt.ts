import { Container, Graphics } from 'pixi.js'
import type { CanState } from '@/src/sim'
import {
  parseStationKey,
  type ArtKey,
  type CharacterLook,
  type CharacterPart,
  type CharacterView,
  type DecorFace,
  type DecorKind,
  type DoorSign,
  type WallRun,
} from '../artKeys'
import { ART_HEIGHTS } from '../artHeights'
import { withLettering } from './kit'
import { drawCan } from './cans'
import { drawCharacter, drawCharacterPart, drawCustomer, drawCustomerPart } from './characters'
import { drawDecor, drawPottedPlant, enlargeDecor } from './decor'
import { STATION_ART, shelfFrame } from './stations'
import {
  drawBackWall,
  drawDoorLeaf,
  drawFloor,
  drawLedge,
  drawLowWarehouseDoor,
  drawWarehouseDoor,
} from './structure'

/*
 * The store's art drawn in code: rounded, outlined, softly shaded shapes in the spirit of the
 * Store spec. Each image is drawn around its anchor at (0, 0): floor tiles, walls and stations
 * around the north corner of their footprint on the floor, characters around their feet. The
 * drawings are in this folder by subject (`structure.ts`, `stations.ts`, `characters.ts`,
 * `decor.ts`, `cans.ts`, `symbols.ts`, built from `kit.ts` and `materials.ts`); `atlas.ts`
 * renders them into textures, and `supplyArt.ts` uses their pieces for the stock drawn on the
 * supplies (6.5).
 */

/**
 * Draws the image for `key` into a new container (shapes, and any lettering over them),
 * anchored at (0, 0).
 */
export function drawArt(key: ArtKey): Container {
  const root = new Container()
  const g = new Graphics()
  const words = new Container()
  const holder = new Container()
  holder.addChild(g, words)
  root.addChild(holder)
  enlargeDecor(holder, key)
  withLettering(words, () => drawInto(g, key))
  return root
}

function drawInto(g: Graphics, key: ArtKey): void {
  if (key.startsWith('floor/')) {
    const [, kind, variant] = key.split('/')
    drawFloor(g, kind, Number(variant))
  } else if (key.startsWith('wall/back/'))
    drawBackWall(g, key.slice('wall/back/'.length) as WallRun)
  else if (key === 'wall/front') drawLedge(g, ART_HEIGHTS.frontWall)
  else if (key === 'wall/front/plant') {
    drawLedge(g, ART_HEIGHTS.frontWall)
    drawPottedPlant(g, ART_HEIGHTS.frontWall)
  } else if (key === 'door/warehouse') drawWarehouseDoor(g)
  else if (key === 'door/warehouseLow') drawLowWarehouseDoor(g)
  else if (key.startsWith('decor/')) {
    const [, kind, face] = key.split('/') as [string, DecorKind, DecorFace]
    drawDecor(g, kind, face)
  } else if (key.startsWith('door/front/'))
    drawDoorLeaf(g, key.slice('door/front/'.length) as DoorSign | 'plain')
  else if (key.startsWith('can/')) {
    const [, state, look] = key.split('/')
    drawCan(g, state as CanState, look)
  } else if (key.startsWith('customer/')) {
    const [, look, view, part] = key.split('/') as [string, string, CharacterView, CharacterPart?]
    if (part) drawCustomerPart(g, Number(look), view, part)
    else drawCustomer(g, Number(look), view)
  } else if (key.startsWith('player/')) {
    const [, look, view, part] = key.split('/') as [
      string,
      CharacterLook,
      CharacterView,
      CharacterPart?,
    ]
    if (part) drawCharacterPart(g, look, view, part)
    else drawCharacter(g, look, view)
  } else if (key.startsWith('stationFront/')) {
    const station = parseStationKey(key, 'stationFront')
    if (station?.type === 'shelf' || station?.type === 'tallShelf')
      shelfFrame(
        g,
        station.width,
        station.height,
        station.facing,
        'front',
        station.type === 'tallShelf'
      )
  } else if (key.startsWith('stationMid/')) {
    const station = parseStationKey(key, 'stationMid')
    if (station?.type === 'tallShelf')
      shelfFrame(g, station.width, station.height, station.facing, 'middle', true)
  } else {
    const station = parseStationKey(key)
    if (station) STATION_ART[station.type](g, station.width, station.height, station.facing)
  }
}
