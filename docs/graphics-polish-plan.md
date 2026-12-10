# Graphics polish plan (from the concept render)

Inspiration: a concept render of the store (warm lamp-lit diorama, deep green beadboard, long
honey-brown planks, lush plants, glowing sconces). The game already has the same layout and most
of the same objects, so this is a polish pass, one item at a time. Each item: change, screenshot
(`?solo`), compare with the concept, run `pnpm lint && pnpm test && pnpm build && pnpm format`,
commit.

Rendering only: no sim, net or save changes. Colours stay in `src/render/palette.ts`; new art
goes through the kit (`art/kit.ts`, `art/materials.ts`).

## Items

- [x] 1. **Wainscot → deep green beadboard.** Concept: forest-green vertical tongue-and-groove
      boards about a quarter of the wall's height, with a cream cap rail and a dark skirting.
      Game: a short teal tile band. Raise it, make it vertical boards in deep green.
- [x] 2. **Counter bodies match the beadboard.** Concept counters are the same deep green with
      vertical board lines under the marble tops. Game: glossy teal. Retint `counterBody`, give
      the gloss sides board grooves.
- [x] 3. **Wall sconces that glow.** Concept: dark shade on a gooseneck arm, a lit bulb visible
      under the rim, and a fan of warm light washing _down_ the wall below the lamp. Game: round
      glow centred above the lamp. Move the wall glow under the shade and shape it as a downward
      cone; brighter rim/bulb.
- [x] 4. **Wood floor: longer, richer planks.** Concept: long boards, honey-to-chestnut tones,
      fewer joints, a soft sheen. Game: short, saturated orange planks with many joints.
      Deepen the tones, lengthen the boards (joints every ~2 tiles), add subtle sheen streaks.
- [x] 5. **Stone floor: calmer large tiles.** Concept: big pale cream tiles with thin grout and
      a polished sheen. Game: busy small tiles with blotches. Larger tiles (one per floor tile),
      thinner grout, gentle gloss.
- [x] 6. **Window.** Concept: bigger window, green mullions in a grid, deep sill, greenery
      outside, sun through it in dappled patches. Game: small teal window, sky only. Green
      frame matching the beadboard, foliage and sky outside, more panes.
- [x] 7. **Dappled sunlight.** Concept: sun patches on the floor broken up by leaf shadows. Game:
      flat patches. Mask the sun patches with a leaf-shadow pattern.
- [x] 8. **Lusher plants.** Concept: hanging pothos is big and spills down; floor plants have
      broad glossy tropical leaves. Game: small sparse vines, spiky leaves. More, rounder
      leaves with highlights; fuller hanging plant.
- [x] 9. **Contact shadows / ambient occlusion.** Concept: everything sits in a soft dark pool,
      and the wall-floor seam is shaded. Strengthen the wall foot shadow; check every station
      and character has a soft contact shadow.
- [x] 10. **Characters: softer shading.** Concept: a soft shadow side on the head and body, rosy
      cheeks, a contact shadow. Add a light/shade split and cheeks without changing their
      silhouettes.
- [x] 11. **Wall top cap and skirting.** Concept: a thick pale cap along the top of the tall
      walls, lit on top; a baseboard at the floor. Thicken/brighten the cap edge.
- [x] 12. **Posters.** Concept posters: "PRIMLY Interior · Low VOC · Durable" with a paint swatch
      motif, "EXTERIOR" with a house. Refresh the primer poster; add an exterior-paint poster.
- [x] 13. **Light grade and floor reflections.** Concept: warm, contrasty, lamp pools reflected
      as soft streaks on the glossy wood. Tune the open-phase grade, add faint reflection
      streaks under lamps on wood.
- [x] 14. **HUD polish.** Concept: the clock pill is dark teal with a shop icon and white text;
      key hints have dark key caps; a thin day-progress line beside "Day 1"; panels have
      softer, deeper shadows. CSS-only where possible.
- [x] 15. **Swatch display cubbies.** Concept: cubbies full of bright colour cards. Check and
      brighten the retail shelf fronts.

## Stretch items (after the main list)

- [x] 16. **Machines get more detail.** Concept: the tinting machine has a lit control screen and
      panel seams; the shaker has a vent grille. Add panel lines, screen glow, small knobs.
- [x] 17. ~~**Stocked-looking shelves.**~~ Skipped on purpose: the wooden shelf and racks are
      working stations whose contents are real stock (or empty slots to fill), so decorative pails
      would mislead players.
- [x] 18. **Front door and mat.** Concept: green-framed glass doors with a hanging sign on a
      chain; a red doormat with a darker border. Match the door frame to the beadboard green.
- [x] 19. **Front ledge.** Concept: a thick pale stone ledge with a lit top edge and a shaded
      front. Give the ledge depth (a bevel, a shadow line under the cap).
- [x] 20. **Night and after-hours mood.** Check each day phase's grade still looks good with the
      new colours; tune lamp strength for lights out (a few emergency glows?).
- [x] 21. **Subtle bloom on lights.** Fake bloom: a blurred additive copy of the lamp bulbs and
      bright window panes.
- [x] 22. **Customers' variety.** (Checked: six distinct looks already; the number of looks is a
      sim config value, left alone.) Concept customers are simple but varied; check the customer
      looks are distinct and match the softened player shading.
- [x] 23. **Order bubbles and pills.** (See 27.) Match the HUD's new look (cream, soft shadow) in-world.
- [x] 24. **Final pass.** (Done: every day phase, the menu, and a DPR-2 shot for retina; no seams or artefacts.) Full screenshots of every phase side by side with the concept; fix
      whatever stands out most; update this file with what's left.

## More items (added after the stretch list)

- [x] 25. **Menu backdrop: the shop wall.** The menus are plain cream. Give every non-game
      screen the store's wall as a backdrop: cream subway tiles, a strip of deep green beadboard
      along the bottom, a warm lamp glow from the top. CSS only; off in high contrast.
- [x] 26. **Title like the shop sign.** "PAINT CO." under the title and the sign's brush strokes
      in paint colours; the heading's text (and accessible name) stays "Hue And Me".
- [x] 27. **Order bubbles (item 23).** Nothing to change: order bubbles are off by design
      (`BUBBLE_CONFIG.showOrders`, after a playtest), and the mood badges that show instead
      already match the HUD (paper ring, ink outline). Drive a player to the register in the screenshot script
      to see an order bubble, then match it to the HUD's look.

## Notes

- Screenshots: a headless Chrome script against `vite --port 5310` with `?solo&daylen=600`
  (scratch only, not in the repo).
