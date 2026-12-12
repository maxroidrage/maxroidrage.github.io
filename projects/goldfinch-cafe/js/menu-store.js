// The regular menu for The Goldfinch demo.
// Regular-menu items and edits are saved in this browser only (localStorage),
// because the shared demo database only lets visitors add specials and change a special's status.
// Marking an item "Today's special" publishes a copy to the shared daily_specials board.

export const REGULAR_MENU_KEY = "gf-regular-menu-v1";
export const REGULAR_MENU_EVENT = "gf-regular-menu-changed";

export const DEFAULT_MENU = [
  { id: "chicory-salad", name: "Chicory salad", description: "Bitter greens, toasted pecans, shaved apple, and a sorghum vinaigrette.", price: "$13", category: "starter" },
  { id: "cast-iron-cornbread", name: "Cast-iron cornbread", description: "Whipped honey butter and a pinch of smoked salt.", price: "$8", category: "starter" },
  { id: "boiled-peanuts", name: "Boiled peanuts", description: "Chili oil, lime, and plenty of napkins.", price: "$7", category: "starter" },
  { id: "seared-trout", name: "Seared trout", description: "Brown-butter potatoes, lemon, and wilted greens.", price: "$26", category: "main" },
  { id: "goldfinch-burger", name: "Goldfinch burger", description: "Chuck blend, house pickle, aged cheddar, and a toasted potato bun.", price: "$18", category: "main" },
  { id: "farro-bowl", name: "Farro bowl", description: "Roasted squash, herb yogurt, and a soft egg. Vegetarian.", price: "$17", category: "main" },
  { id: "roast-pork-shoulder", name: "Roast pork shoulder", description: "Carolina gold rice, pan juices, and a vinegar slaw.", price: "$24", category: "main" },
  { id: "buttermilk-pie", name: "Buttermilk pie", description: "A thin slice, a little nutmeg, and unsweetened cream.", price: "$10", category: "dessert" },
  { id: "chocolate-rye-cookie", name: "Chocolate rye cookie", description: "Sea salt on top, still a little warm if the timing is kind.", price: "$5", category: "dessert" },
  { id: "drip-coffee-or-house-cola", name: "Drip coffee or house cola", description: "Bottomless coffee until 2pm. Cola made with citrus peel and warm spice.", price: "$4", category: "drink" },
  { id: "sparkling-tea-or-cider", name: "Sparkling tea or cider", description: "Jasmine spritz or a dry natural cider from the cooler.", price: "$5–9", category: "drink" },
];

const CATS = ["starter", "main", "dessert", "drink"];

export function newMenuId() {
  return "m-" + ((crypto.randomUUID && crypto.randomUUID()) || (Date.now() + "-" + Math.random().toString(16).slice(2)));
}

function cleanItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name ?? "").trim().slice(0, 80);
  if (!name) return null;
  return {
    id: String(raw.id || newMenuId()).slice(0, 60),
    name,
    description: String(raw.description ?? "").trim().slice(0, 280),
    price: String(raw.price ?? "").trim().slice(0, 20),
    category: CATS.includes(raw.category) ? raw.category : "main",
    specialId: typeof raw.specialId === "string" ? raw.specialId : null,
    specialDate: typeof raw.specialDate === "string" ? raw.specialDate : null,
    specialName: typeof raw.specialName === "string" ? raw.specialName : null,
  };
}

export function loadMenu() {
  try {
    const raw = localStorage.getItem(REGULAR_MENU_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map(cleanItem).filter(Boolean);
    }
  } catch (err) {
    // Fall back to the default menu.
  }
  return DEFAULT_MENU.map((item) => cleanItem(item));
}

export function hasCustomMenu() {
  try {
    return localStorage.getItem(REGULAR_MENU_KEY) !== null;
  } catch (err) {
    return false;
  }
}

export function saveMenu(items) {
  try {
    localStorage.setItem(REGULAR_MENU_KEY, JSON.stringify(items));
  } catch (err) {
    return false;
  }
  window.dispatchEvent(new CustomEvent(REGULAR_MENU_EVENT));
  return true;
}

export function resetMenu() {
  try {
    localStorage.removeItem(REGULAR_MENU_KEY);
  } catch (err) {
    return false;
  }
  window.dispatchEvent(new CustomEvent(REGULAR_MENU_EVENT));
  return true;
}

// First number in a price like "$5–9" -> 5. Returns NaN if there is none.
export function priceNumber(price) {
  const m = String(price ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : NaN;
}

export function priceLabel(price) {
  const s = String(price ?? "").trim();
  if (!s) return "";
  return /^\d/.test(s) ? "$" + s : s;
}
