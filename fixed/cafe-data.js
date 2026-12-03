// One source of truth for every fact on the site.
// The pages and the server both read this file, so a price changed here
// changes what people see and what they are charged.
globalThis.CAFE = {
  name: "BTech Cafe Walla",
  location: "Near UPES campus, Bidholi, Dehradun",
  hours: "Every day, 8 AM to 11 PM",
  open: "08:00",
  lastOrder: "22:45",
  menu: [
    {
      section: "Chai & coffee",
      items: [
        { id: "cutting", name: "Cutting chai", price: 15, veg: true, contains: ["milk"] },
        { id: "masala", name: "Masala chai", price: 25, veg: true, contains: ["milk"] },
        { id: "black", name: "Black coffee", price: 40, veg: true, contains: [] },
        { id: "cold", name: "Cold coffee", price: 70, veg: true, contains: ["milk"] },
      ],
    },
    {
      section: "Maggi & snacks",
      items: [
        { id: "maggi", name: "Plain Maggi", price: 40, veg: true, contains: ["gluten"] },
        { id: "cheesemaggi", name: "Cheese Maggi", price: 60, veg: true, contains: ["gluten", "milk"] },
        { id: "momos", name: "Veg momos (6)", price: 60, veg: true, contains: ["gluten", "soy"] },
        { id: "bunmaska", name: "Bun maska", price: 30, veg: true, contains: ["gluten", "milk"] },
      ],
    },
    {
      section: "Sandwiches",
      items: [
        { id: "vegsand", name: "Veg grilled sandwich", price: 60, veg: true, contains: ["gluten", "milk"] },
        { id: "paneer", name: "Paneer tikka sandwich", price: 90, veg: true, contains: ["gluten", "milk"] },
        { id: "egg", name: "Egg bhurji sandwich", price: 70, veg: false, contains: ["gluten", "egg", "milk"] },
      ],
    },
    {
      section: "Something sweet",
      items: [
        { id: "brownie", name: "Walnut brownie", price: 60, veg: false, contains: ["gluten", "milk", "egg", "tree nuts"] },
        { id: "hotchoc", name: "Hot chocolate", price: 80, veg: true, contains: ["milk"] },
      ],
    },
  ],
  // Rooms we deliver to: Blocks 1 to 11, floors 1 to 4, rooms 01 to 05 on each floor.
  // Room numbers are samples; the real list can replace this.
  // Seats run front to back in rows A, B, C..., and 1, 2, 3... from the door side.
  classrooms: [],
};

for (let block = 1; block <= 11; block++) {
  for (let floor = 1; floor <= 4; floor++) {
    for (let n = 1; n <= 5; n++) {
      const room = `${floor}0${n}`;
      // Room 01 on each floor is a lecture hall; the rest are ordinary classrooms.
      const size = n === 1 ? { rows: 10, seats: 12 } : { rows: 8, seats: 10 };
      globalThis.CAFE.classrooms.push({ id: `b${block}-${room}`, block: `Block ${block}`, room, ...size });
    }
  }
}
