// The regular menu for The Goldfinch demo, shared through Supabase.
// Reads come straight from the goldfinch_menu_items table (public read-only).
// Every change goes through a security-definer RPC, so there are no open write policies.
// If the database can't be reached, the original 11 menu items are shown instead.

export const MENU_TABLE = "goldfinch_menu_items";

export const DEFAULT_MENU = [
  { id: "default-1", name: "Chicory salad", description: "Bitter greens, toasted pecans, shaved apple, and a sorghum vinaigrette.", price: "$13", category: "starter" },
  { id: "default-2", name: "Cast-iron cornbread", description: "Whipped honey butter and a pinch of smoked salt.", price: "$8", category: "starter" },
  { id: "default-3", name: "Boiled peanuts", description: "Chili oil, lime, and plenty of napkins.", price: "$7", category: "starter" },
  { id: "default-4", name: "Seared trout", description: "Brown-butter potatoes, lemon, and wilted greens.", price: "$26", category: "main" },
  { id: "default-5", name: "Goldfinch burger", description: "Chuck blend, house pickle, aged cheddar, and a toasted potato bun.", price: "$18", category: "main" },
  { id: "default-6", name: "Farro bowl", description: "Roasted squash, herb yogurt, and a soft egg. Vegetarian.", price: "$17", category: "main" },
  { id: "default-7", name: "Roast pork shoulder", description: "Carolina gold rice, pan juices, and a vinegar slaw.", price: "$24", category: "main" },
  { id: "default-8", name: "Buttermilk pie", description: "A thin slice, a little nutmeg, and unsweetened cream.", price: "$10", category: "dessert" },
  { id: "default-9", name: "Chocolate rye cookie", description: "Sea salt on top, still a little warm if the timing is kind.", price: "$5", category: "dessert" },
  { id: "default-10", name: "Drip coffee or house cola", description: "Bottomless coffee until 2pm. Cola made with citrus peel and warm spice.", price: "$4", category: "drink" },
  { id: "default-11", name: "Sparkling tea or cider", description: "Jasmine spritz or a dry natural cider from the cooler.", price: "$5–9", category: "drink" },
];

// Returns { items, ok }. ok is false when the defaults are shown because the database couldn't be read.
export async function fetchMenu(db) {
  try {
    const { data, error } = await db
      .from(MENU_TABLE)
      .select("id, name, description, price, category, sort_order")
      .order("sort_order", { ascending: true });
    if (error || !Array.isArray(data) || !data.length) throw error || new Error("empty");
    return { items: data, ok: true };
  } catch (err) {
    return { items: DEFAULT_MENU.slice(), ok: false };
  }
}

export function menuError(error) {
  const msg = String((error && error.message) || "");
  if (error && error.code === "P0001" && msg) return msg;
  return "Could not save that to the shared menu. Check the fields and try again.";
}

export async function addMenuItem(db, v) {
  const { data, error } = await db.rpc("goldfinch_menu_add", {
    p_name: v.name, p_description: v.description, p_price: v.price, p_category: v.category,
  });
  return { data, error: error ? menuError(error) : null };
}

export async function updateMenuItem(db, id, v) {
  const { data, error } = await db.rpc("goldfinch_menu_update", {
    p_id: id, p_name: v.name, p_description: v.description, p_price: v.price, p_category: v.category,
  });
  return { data, error: error ? menuError(error) : null };
}

export async function deleteMenuItem(db, id) {
  const { error } = await db.rpc("goldfinch_menu_delete", { p_id: id });
  return error ? menuError(error) : null;
}

export async function resetMenu(db) {
  const { error } = await db.rpc("goldfinch_menu_reset");
  return error ? menuError(error) : null;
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
