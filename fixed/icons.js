// One icon per menu item, drawn the way CrackGATE draws its subject icons:
// a face in the item's ink, the same shape again behind it in a deeper shade
// of that ink, then dark details and pale highlights. Original artwork on a 32px grid.

(() => {
  const DARK = 'fill="none" stroke="#0f1720" stroke-opacity="0.55" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
  const DARK_FILL = 'fill="#0f1720" fill-opacity="0.5"';
  // Highlights are a pale tint of the ink, not plain white, so each icon stays in its hue.
  const LIGHT = 'fill="none" style="stroke:color-mix(in srgb, currentColor 35%, #fff)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';

  const circle = (cx, cy, r) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

  // Shapes shared by more than one item.
  const MUG = "M5 9h17v12.5a6.5 6.5 0 0 1-6.5 6.5h-4A6.5 6.5 0 0 1 5 21.5Z";
  const MUG_HANDLE = "M22 12.5h2.5a3.5 3.5 0 0 1 0 7H22";
  const STEAM = "M11 2.5c-1.2 1.2 1.2 2.3 0 3.8M16 2.5c-1.2 1.2 1.2 2.3 0 3.8";
  const BOWL = "M3 15h26c0 7-5.8 12.5-13 12.5S3 22 3 15Z";
  const NOODLES = "M5.5 14c1.6-3.4 3.2-3.4 4.8 0s3.2 3.4 4.8 0 3.2-3.4 4.8 0 3.2 3.4 4.8 0";
  const SLICE = "M5.2 27h21.6a2 2 0 0 0 1.75-2.95L17.75 5.3a2 2 0 0 0-3.5 0L3.45 24.05A2 2 0 0 0 5.2 27Z";

  const ART = {
    // A cutting glass: tapered, ribbed, tea to the brim.
    cutting: {
      ink: "#edc471",
      face: "M7.5 6h17l-2.3 20.3a2 2 0 0 1-2 1.7h-8.4a2 2 0 0 1-2-1.7Z",
      detail: `<path d="M12 11.5l.9 12.5M16 11.5v12.5M20 11.5l-.9 12.5" ${DARK} stroke-width="1.5"/><path d="M8.3 8.8h15.4" ${LIGHT}/>`,
    },
    // A clay kulhad with steam.
    masala: {
      ink: "#ee9d82",
      face: "M5.5 9h21l-2.6 16.4a3 3 0 0 1-3 2.6h-9.8a3 3 0 0 1-3-2.6Z",
      line: STEAM + "M21 2.5c-1.2 1.2 1.2 2.3 0 3.8", lineWidth: 1.8,
      detail: `<path d="M6.2 13h19.6" ${DARK} stroke-width="1.6"/><path d="M9.5 16.5l1 7" ${LIGHT}/>`,
    },
    // A mug of black coffee.
    black: {
      ink: "#c9a27e",
      face: MUG,
      line: MUG_HANDLE + STEAM, lineWidth: 2.4,
      detail: `<path d="M5 9h17v3.2H5Z" ${DARK_FILL}/><path d="M8.5 16v5" ${LIGHT}/>`,
    },
    // A tall glass with ice and a straw.
    cold: {
      ink: "#78cfc8",
      face: "M8.5 8h15l-1.7 18.3a2 2 0 0 1-2 1.7h-7.6a2 2 0 0 1-2-1.7Z",
      line: "M17.5 8 21.5 2.5", lineWidth: 2.4,
      detail: `<path d="M11.5 12.5h4v4h-4ZM16.5 17h4v4h-4Z" ${LIGHT}/><path d="M9.2 11h13.6" ${DARK} stroke-width="1.4"/>`,
    },
    // A bowl of noodles.
    maggi: {
      ink: "#86bfff",
      face: BOWL,
      detail: `<path d="${NOODLES}" fill="none" stroke="#f3d36b" stroke-width="2.4" stroke-linecap="round"/><path d="M8 19.5a9 9 0 0 0 3.5 4" ${LIGHT}/>`,
    },
    // The same bowl, with a slice of cheese melting over the noodles.
    cheesemaggi: {
      ink: "#df8ce0",
      face: BOWL,
      detail: `<path d="${NOODLES}" fill="none" stroke="#f3d36b" stroke-width="2.4" stroke-linecap="round"/><path d="M15 5.5h9.5l-1.8 9.5h-5.4Z" fill="#ffe27a"/><path d="M19.5 9.5h.1" ${DARK} stroke-width="2.2"/><path d="M8 19.5a9 9 0 0 0 3.5 4" ${LIGHT}/>`,
    },
    // A pleated momo.
    momos: {
      ink: "#e6dccb",
      face: "M3 22.5C3 15.5 8.8 9.5 16 9.5s13 6 13 13c0 1.8-1.4 3-3.2 3H6.2C4.4 25.5 3 24.3 3 22.5Z" + circle(16, 8.5, 2.2),
      detail: `<path d="M16 11.5v5M11 12.8l2.2 4.2M21 12.8l-2.2 4.2M7 16.5l3 2.5M25 16.5l-3 2.5" ${DARK} stroke-width="1.5"/><path d="M7 21a8 8 0 0 1 1.5-3" ${LIGHT}/>`,
    },
    // A split bun with a slab of butter.
    bunmaska: {
      ink: "#e2a868",
      face: "M4 18.5C4 12 9.4 7 16 7s12 5 12 11.5ZM4 21.5h24v1.5a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3Z",
      detail: `<path d="M8.5 17.2h15v4.8h-15Z" fill="#ffe9a0"/><path d="M9.5 12.5a7 7 0 0 1 3.5-3" ${LIGHT}/><path d="M13 13h.1M18 11.5h.1M21 14h.1" ${DARK} stroke-width="1.8"/>`,
    },
    // Toast triangles: grill marks, paneer cubes, scrambled egg.
    vegsand: {
      ink: "#e2a868",
      face: SLICE,
      detail: `<path d="M9.5 23.5 17 16M14.5 25 21 18.5M11 18.5l5-5" ${DARK} stroke-width="1.8"/><path d="M4.5 24.5h23" fill="none" stroke="#8fd18a" stroke-width="2" stroke-linecap="round"/>`,
    },
    paneer: {
      ink: "#ee9d82",
      face: SLICE,
      detail: `<path d="M14 13h4v4h-4ZM9.5 19.5h4v4h-4ZM18.5 19.5h4v4h-4Z" fill="#fff4e6" fill-opacity="0.9"/><path d="M14 13h4v4h-4ZM9.5 19.5h4v4h-4ZM18.5 19.5h4v4h-4Z" ${DARK} stroke-width="1"/>`,
    },
    egg: {
      ink: "#f3d36b",
      face: SLICE,
      detail: `<path d="M15 12.5h.1M18 16h.1M12.5 17.5h.1M16 20.5h.1M10 22.5h.1M21 22h.1" ${DARK} stroke-width="2.6"/><path d="M14.8 8.8l-3.5 6.5" ${LIGHT}/>`,
    },
    // A brownie square with walnuts on top.
    brownie: {
      ink: "#b98a6a",
      face: "M5 8h22a2.5 2.5 0 0 1 2.5 2.5v14A2.5 2.5 0 0 1 27 27H5a2.5 2.5 0 0 1-2.5-2.5v-14A2.5 2.5 0 0 1 5 8Z",
      detail: `<path d="M2.5 13h27" ${DARK} stroke-width="1.6"/><path d="M5 8h22a2.5 2.5 0 0 1 2.5 2.5V13h-27v-2.5A2.5 2.5 0 0 1 5 8Z" fill="#fff" fill-opacity="0.22"/><path d="M9 18.5h.1M16 21h.1M22.5 17.5h.1M12 23.5h.1M21 23h.1" ${DARK} stroke-width="2.4"/>`,
    },
    // A mug with marshmallows.
    hotchoc: {
      ink: "#df8ce0",
      face: MUG,
      line: MUG_HANDLE, lineWidth: 2.4,
      detail: `<path d="M5 9h17v3.2H5Z" ${DARK_FILL}/><path d="M8.5 4.5l3.2.8-.8 3.2-3.2-.8ZM14.5 4l3.2.3-.3 3.2-3.2-.3Z" fill="#fff" fill-opacity="0.9"/><path d="M8.5 16v5" ${LIGHT}/>`,
    },
  };

  // Anything not drawn yet gets a plain cup.
  const FALLBACK = { ink: "#abaabd", face: MUG, line: MUG_HANDLE, lineWidth: 2.4, detail: "" };

  // Returns the icon as SVG markup. It is decorative: the item's name is always next to it.
  globalThis.itemIcon = (id, size = 32) => {
    const { ink, face = "", line = "", lineWidth = 3, detail = "" } = ART[id] || FALLBACK;
    const stroke = `fill="none" stroke="currentColor" stroke-width="${lineWidth}" stroke-linecap="round" stroke-linejoin="round"`;
    const layer = (face ? `<path d="${face}" fill="currentColor" fill-rule="evenodd"/>` : "");
    const lines = line ? `<path d="${line}" ${stroke}/>` : "";
    return `<svg class="item-icon" width="${size}" height="${size}" viewBox="0 0 32 32" style="color:${ink}" aria-hidden="true" focusable="false">`
      + `<g transform="translate(1.4 1.4)" style="color:color-mix(in srgb, ${ink} 48%, #0b1118)">${layer}${lines}</g>`
      + lines + layer + detail + `</svg>`;
  };

  // Static pages mark where an icon goes with <span data-icon="masala" data-size="48">.
  document.querySelectorAll("[data-icon]").forEach((el) => {
    el.outerHTML = itemIcon(el.dataset.icon, Number(el.dataset.size) || 32);
  });
})();
