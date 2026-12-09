import type { KeyBindings, KeyLayoutMap } from '@/src/session'
import {
  CONFIG,
  INGREDIENT_IDS,
  colorByCode,
  formatOunces,
  recipeOunces,
  type CatalogColor,
  type Config,
  type IngredientId,
  type TutorialStepId,
  shakeTicks,
} from '@/src/sim'
import { choiceKeyLabel } from './panelKeys'
import { ingredientName, mainKeyLabel, movementKeysText, partsText, sheenName } from './prompts'

/*
 * The tutorial's instruction cards (5.5): a title and a few lines per step, naming keys by the
 * player's own bindings and keyboard layout. Keys are parts of their own (`{ key }`) so the card
 * can draw them as keycaps.
 */

/** Text, or a key to draw as a keycap. */
export type TutorialPart = string | { key: string }

export interface TutorialCardText {
  title: string
  lines: TutorialPart[][]
}

/** Ounces as a card shows them: ¼, ½ and ¾ as fractions. */
function ouncesText(oz: number): string {
  const whole = Math.floor(oz)
  const frac = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[oz - whole]
  if (frac) return whole > 0 ? `${whole}${frac}` : frac
  return String(oz)
}

function colorText(code: string, config: Config): string {
  const color = colorByCode(code, config)
  return color ? `${color.name} (${color.code})` : code
}

/**
 * The card for `step`. `solo`: playing alone (no partner to wait for, and the player opens the
 * store themselves); `host`: this player confirms in the shop.
 */
export function tutorialCardText(
  step: TutorialStepId,
  bindings: KeyBindings,
  layout: KeyLayoutMap,
  { solo, host, skippedAll }: { solo: boolean; host: boolean; skippedAll: boolean },
  config: Config = CONFIG
): TutorialCardText {
  const interact = { key: mainKeyLabel(bindings, 'interact', layout) }
  const book = { key: mainKeyLabel(bindings, 'recipeBook', layout) }
  const t = config.tutorial
  const first = colorText(t.firstOrder.color, config)
  const firstSheen = sheenName(t.firstOrder.sheen)
  /** The canister key for an ingredient: the mixer numbers the unlocked ones in catalog order. */
  const canisterKey = (id: IngredientId, unlocked: readonly IngredientId[]) => ({
    key: choiceKeyLabel(INGREDIENT_IDS.filter((i) => unlocked.includes(i)).indexOf(id), layout),
  })
  const firstColor = colorByCode(t.firstOrder.color, config)
  const firstIngredient: IngredientId =
    INGREDIENT_IDS.find((id) => (firstColor?.recipe[id] ?? 0) > 0) ?? t.ingredients[0]
  const mixUnlocked = [...t.ingredients, t.mixIngredient]
  const can = config.canSizeOunces
  const shakeSeconds = Math.round(shakeTicks(config) / config.tickRate)
  switch (step) {
    case 'move':
      return {
        title: 'Walk around',
        lines: [
          ['Walk with ', { key: movementKeysText(bindings, layout) }, '.'],
          [solo ? 'The store is yours.' : 'Each of you takes a few steps.'],
        ],
      }
    case 'takeOrder':
      return {
        title: 'Take an order',
        lines: [
          ['A customer is queueing at the register (the blue arrow).'],
          ['Stand behind the register and press ', interact, ' to take their order.'],
          ['It shows on a ticket at the top of the screen.'],
        ],
      }
    case 'colorBook':
      return {
        title: 'Look up the color',
        lines: [
          ['Press ', book, ' to open your color book, and find ', first, '.'],
          [
            `Recipes are in parts: pour them in that ratio to fill a ${config.canSizeOunces} oz can. The book never pauses the game.`,
          ],
          solo ? [] : ['Each of you opens your own book.'],
        ],
      }
    case 'canAndSheen':
      return {
        title: 'A can and its sheen',
        lines: [
          ['Take an empty can from the can supply (', interact, ').'],
          [
            'Then press ',
            interact,
            ` at the sheen supply and choose ${firstSheen}, as the ticket says.`,
          ],
        ],
      }
    case 'pour':
      return {
        title: 'Pour the paint',
        lines: [
          ['Put the can in the mixer (', interact, ').'],
          [
            'Hold ',
            canisterKey(firstIngredient, t.ingredients),
            ` (${ingredientName(firstIngredient)}) to pour up to the ${can} oz line, and let go.`,
          ],
          [
            'Then Take the can (',
            { key: 'Enter' },
            `). Within ${ouncesText(config.mixing.perfectToleranceOunces)} oz of the recipe is a perfect mix; `,
            `within ${ouncesText(config.mixing.saleToleranceOunces)} oz still sells.`,
          ],
        ],
      }
    case 'lid':
      return {
        title: 'Lid and hammer',
        lines: [
          ['Put the can on the lid station and hold ', interact, ':'],
          ['the lid goes on and you hammer it shut.'],
          [
            solo
              ? 'Letting go keeps the progress.'
              : 'Letting go keeps the progress, and either of you can finish it.',
          ],
        ],
      }
    case 'shake':
      return {
        title: 'Shake it',
        lines: [
          [
            'Put the sealed can in the shaker (',
            interact,
            `). It runs for ${shakeSeconds} s on its own.`,
          ],
          ['Take it out with ', interact, ' once it says Done.'],
        ],
      }
    case 'deliver':
      return {
        title: 'Deliver it',
        lines: [
          ['Set the finished can on the front counter: the customer walks up, takes it and pays.'],
          ['You can also hand it over with ', interact, ', or walk out to them for an extra tip.'],
        ],
      }
    case 'storage':
      return {
        title: 'The shelf',
        lines: [
          [
            `Someone left ${colorText(t.leftover.color, config)} ${sheenName(t.leftover.sheen)} `,
            'on the front counter.',
          ],
          ['Put it on the shelf: shelf paint keeps overnight and can go to a later order.'],
        ],
      }
    case 'shop':
      return {
        title: 'The shop',
        lines: [
          [
            'Before each day you buy supplies here. Put something in the cart (try + on Empty cans).',
          ],
          [
            'What you buy lands on the warehouse shelves (through the east door). The Arrange tab moves and turns anything but the desk, into the warehouse too.',
          ],
          [
            solo
              ? 'Then press Open the store.'
              : host
                ? 'Then both press Ready, and you open the store.'
                : 'Then both press Ready, and the host opens the store.',
          ],
        ],
      }
    case 'case':
      return {
        title: 'Fetch a case',
        lines: [
          [
            `The can supply up front only holds ${config.front.emptyCans} empty cans, and it's low.`,
          ],
          [
            'Walk back to the warehouse, press ',
            interact,
            ' at the can case shelf, and carry the case to the can supply (',
            interact,
            ').',
          ],
          ['A case fills the front supply; sheens come in cases the same way.'],
        ],
      }
    case 'cartridge': {
      const mixName = ingredientName(t.mixIngredient)
      return {
        title: 'Fill a canister',
        lines: [
          [
            `Each mixer's canisters hold ${config.front.canisterOunces} oz. Its ${mixName} one is empty.`,
          ],
          [
            'Take a ',
            mixName,
            ' cartridge from the rack in the warehouse (',
            interact,
            ', then choose it), and press ',
            interact,
            ' at the mixer to install it.',
          ],
          ['Installing a cartridge throws away whatever was left, so wait until one runs low.'],
        ],
      }
    }
    case 'mixing': {
      const mix = colorByCode(t.mixOrder.color, config)
      return {
        title: 'Mix a color',
        lines: [
          [
            `This customer wants ${colorText(t.mixOrder.color, config)} `,
            `${sheenName(t.mixOrder.sheen)}: ${mix ? recipeText(mix) : ''}.`,
          ],
          ['Take the order, check the book (', book, '), and make and deliver it as before.'],
          [
            'Hold each canister in turn:',
            ...(mix
              ? INGREDIENT_IDS.filter((id) => (mix.recipe[id] ?? 0) > 0).flatMap((id, i) => [
                  i === 0 ? ' ' : ', ',
                  canisterKey(id, mixUnlocked),
                  ` ${ingredientName(id)}`,
                ])
              : []),
            '.',
          ],
          mix ? [`In a ${can} oz can that's ${fillLines(mix, config)}.`] : [],
        ],
      }
    }
    case 'done':
      return skippedAll
        ? {
            title: 'Tutorial skipped',
            lines: [['Keep looking around, or head back to the menu to start a campaign.']],
          }
        : {
            title: 'Tutorial complete!',
            lines: [
              [
                "That's the whole job: orders, mixing, lids, shaking, delivering, the shelf, the shop and the warehouse.",
              ],
              [
                solo
                  ? 'Host Game on the main menu starts a campaign with a partner.'
                  : 'Back on the main menu, Host Game starts a campaign.',
              ],
            ],
          }
  }
}

/**
 * Where each ingredient of a recipe reaches in a full can, poured in ingredient order: "White up
 * to the 3 oz line, then Yellow up to 4".
 */
function fillLines(color: Readonly<CatalogColor>, config: Config): string {
  const ounces = recipeOunces(color, config)
  let reached = 0
  return INGREDIENT_IDS.filter((id) => ounces[id] > 0)
    .map((id, i) => {
      reached += ounces[id]
      const at = formatOunces(reached)
      return i === 0
        ? `${ingredientName(id)} up to the ${at} oz line`
        : `then ${ingredientName(id)} up to ${at}`
    })
    .join(', ')
}

/** "3 parts White + 1 part Yellow" (7.1: recipes are in parts). */
function recipeText(color: Readonly<CatalogColor>): string {
  return INGREDIENT_IDS.filter((id) => (color.recipe[id] ?? 0) > 0)
    .map((id) => `${partsText(color.recipe[id] ?? 0)} ${ingredientName(id)}`)
    .join(' + ')
}
