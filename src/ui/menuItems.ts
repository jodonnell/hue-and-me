/** The screens reachable from the main menu, plus the menu itself. */
export type ScreenId = 'menu' | 'host' | 'join' | 'continue' | 'tutorial' | 'settings' | 'howToPlay'

export interface MenuItem {
  id: Exclude<ScreenId, 'menu'>
  label: string
  blurb: string
}

/** Main menu entries, in display order. */
export const MENU_ITEMS: readonly MenuItem[] = [
  { id: 'host', label: 'Host Game', blurb: 'Open a store and invite a partner with a room code.' },
  { id: 'join', label: 'Join Game', blurb: "Enter a partner's room code to help run their store." },
  { id: 'continue', label: 'Continue', blurb: 'Pick up a saved campaign or import a save code.' },
  {
    id: 'tutorial',
    label: 'Tutorial',
    blurb: 'Learn the job step by step, on your own. (To learn it together, host a game.)',
  },
  { id: 'settings', label: 'Settings', blurb: 'Controls, volume, UI scale and motion.' },
  { id: 'howToPlay', label: 'How to Play', blurb: 'The basics of running the shop together.' },
]
