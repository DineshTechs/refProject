import "server-only";
import { db } from "@/lib/db";
import { slugify, uniqueSlug } from "@/lib/slug";
import { findSimilar } from "@/lib/categories/verify";

type Cat = { name: string; description: string; keywords: string[]; children?: Omit<Cat, "children">[] };

const c = (name: string, description: string, keywords: string[], children?: Omit<Cat, "children">[]): Cat => ({ name, description, keywords, children });

/**
 * The main shopping departments of Amazon.in and Flipkart, for "Add missing
 * categories". Existing categories with the same or a near-same name are kept
 * as they are; only what is missing is added. Empty categories stay out of
 * search engines until they hold a published product.
 */
export const STANDARD_CATEGORIES: Cat[] = [
  c("Electronics", "Phones, laptops, audio, cameras, TVs and other consumer electronics.", ["electronics", "gadget"], [
    c("Mobile Phones", "Smartphones and feature phones.", ["smartphone", "mobile", "5g phone"]),
    c("Mobile Accessories", "Chargers, cables, power banks, cases and screen guards.", ["charger", "power bank", "cable", "phone case", "screen guard"]),
    c("Laptops", "Laptops for study, work and gaming.", ["laptop", "notebook", "macbook", "chromebook"]),
    c("Tablets", "Android tablets, iPads and e-readers.", ["tablet", "ipad", "tab"]),
    c("Headphones & Earbuds", "Wired and wireless headphones, earbuds and neckbands.", ["headphone", "earbuds", "earphone", "tws", "neckband"]),
    c("Speakers", "Bluetooth, smart and home theatre speakers and soundbars.", ["speaker", "soundbar", "home theatre"]),
    c("Smartwatches & Wearables", "Smartwatches, fitness bands and other wearables.", ["smartwatch", "fitness band", "wearable"]),
    c("Cameras", "Mirrorless, DSLR, action and security cameras.", ["camera", "dslr", "mirrorless", "action camera"]),
    c("Televisions", "Smart TVs and displays.", ["tv", "television", "smart tv"]),
  ]),
  c("Computer Accessories", "Keyboards, mice, monitors, storage, printers and networking.", ["keyboard", "mouse", "monitor", "ssd", "router", "printer", "pendrive"]),
  c("Home Appliances", "Large and small appliances for Indian homes.", ["appliance"], [
    c("Washing Machines", "Front load, top load and semi-automatic washing machines.", ["washing machine"]),
    c("Refrigerators", "Single door, double door and side-by-side fridges.", ["refrigerator", "fridge"]),
    c("Air Conditioners", "Split, window and portable ACs.", ["air conditioner", "split ac", "window ac"]),
    c("Fans & Coolers", "Ceiling, table and pedestal fans, and air coolers.", ["fan", "air cooler", "ceiling fan"]),
    c("Water Purifiers", "RO, UV and gravity water purifiers.", ["water purifier", "ro purifier"]),
    c("Vacuum Cleaners", "Robot, handheld and canister vacuum cleaners.", ["vacuum cleaner", "robot vacuum"]),
    c("Air Purifiers", "Air purifiers and humidifiers.", ["air purifier", "humidifier"]),
    c("Geysers & Heaters", "Water heaters and room heaters.", ["geyser", "water heater", "room heater"]),
  ]),
  c("Kitchen", "Kitchen appliances, cookware, storage and dining.", ["kitchen"], [
    c("Kitchen Appliances", "Mixer grinders, air fryers, microwaves, kettles and more.", ["mixer grinder", "air fryer", "microwave", "induction", "kettle", "toaster"]),
    c("Cookware", "Pans, pressure cookers, kadhais and tawas.", ["cookware", "pressure cooker", "kadhai", "tawa", "non stick"]),
    c("Kitchen Storage", "Containers, lunch boxes and bottles.", ["container", "lunch box", "water bottle", "flask"]),
    c("Dining & Serving", "Dinner sets, cutlery and glassware.", ["dinner set", "cutlery", "glass", "mug"]),
  ]),
  c("Grocery & Gourmet Foods", "Everyday groceries, snacks, drinks and gourmet food.", ["grocery", "food"], [
    c("Staples", "Atta, rice, dal, oil, sugar and spices.", ["atta", "rice", "dal", "cooking oil", "masala", "spices"]),
    c("Snacks & Namkeen", "Chips, namkeen, biscuits and ready snacks.", ["snacks", "namkeen", "biscuit", "chips", "cookies"]),
    c("Beverages", "Juices, soft drinks, energy and health drinks.", ["juice", "soft drink", "health drink", "energy drink"]),
    c("Tea & Coffee", "Tea leaves, green tea, instant and filter coffee.", ["tea", "green tea", "coffee"]),
    c("Dry Fruits & Nuts", "Almonds, cashews, raisins, seeds and trail mixes.", ["dry fruits", "almonds", "cashew", "nuts", "seeds"]),
    c("Breakfast & Cereals", "Oats, muesli, cornflakes and spreads.", ["oats", "muesli", "cornflakes", "cereal", "peanut butter"]),
    c("Chocolates & Sweets", "Chocolates, mithai and confectionery.", ["chocolate", "sweets", "mithai", "candy"]),
  ]),
  c("Health & Personal Care", "Health devices, supplements and personal care.", ["health", "personal care"], [
    c("Health Devices", "BP monitors, oximeters, thermometers and weighing scales.", ["bp monitor", "oximeter", "thermometer", "weighing scale", "glucometer"]),
    c("Vitamins & Supplements", "Vitamins, protein and nutrition supplements.", ["vitamin", "supplement", "protein powder", "whey"]),
    c("Personal Care", "Oral care, shaving, bath and hygiene.", ["toothbrush", "razor", "soap", "shampoo", "sanitary"]),
  ]),
  c("Beauty", "Skincare, haircare, makeup, fragrances and grooming.", ["beauty"], [
    c("Skincare", "Face wash, moisturisers, serums and sunscreen.", ["skincare", "face wash", "moisturizer", "serum", "sunscreen"]),
    c("Haircare", "Shampoo, conditioner, hair oil and styling tools.", ["haircare", "hair oil", "conditioner", "hair dryer", "straightener"]),
    c("Makeup", "Lipstick, foundation, kajal and nail care.", ["makeup", "lipstick", "foundation", "kajal"]),
    c("Fragrances", "Perfumes, deodorants and body mists.", ["perfume", "deodorant", "fragrance"]),
    c("Men's Grooming", "Trimmers, shavers and beard care.", ["trimmer", "shaver", "beard"]),
  ]),
  c("Fashion", "Clothing, footwear, watches, bags and jewellery.", ["fashion"], [
    c("Men's Clothing", "Shirts, t-shirts, jeans and ethnic wear for men.", ["men shirt", "t-shirt", "jeans", "kurta"]),
    c("Women's Clothing", "Kurtis, sarees, dresses and western wear for women.", ["kurti", "saree", "dress", "women top"]),
    c("Kids' Clothing", "Clothing for boys, girls and babies.", ["kids clothing", "boys", "girls"]),
    c("Footwear", "Shoes, sandals, sneakers and slippers.", ["shoes", "sneakers", "sandals", "slippers"]),
    c("Watches", "Analog and digital watches.", ["watch", "analog watch"]),
    c("Bags & Luggage", "Backpacks, handbags, wallets and suitcases.", ["backpack", "handbag", "wallet", "suitcase", "trolley bag"]),
    c("Jewellery", "Fashion, gold and silver jewellery.", ["jewellery", "earrings", "necklace", "ring"]),
    c("Sunglasses & Eyewear", "Sunglasses and spectacle frames.", ["sunglasses", "eyewear"]),
  ]),
  c("Home & Furniture", "Furniture, decor, furnishing and storage.", ["home"], [
    c("Furniture", "Beds, sofas, chairs, tables and wardrobes.", ["furniture", "sofa", "bed", "office chair", "table"]),
    c("Home Decor", "Wall decor, clocks, showpieces and plants.", ["home decor", "wall clock", "showpiece", "artificial plant"]),
    c("Bedding & Furnishing", "Bedsheets, pillows, curtains and mattresses.", ["bedsheet", "pillow", "curtain", "mattress", "blanket"]),
    c("Lighting", "LED bulbs, lamps and decorative lights.", ["led bulb", "lamp", "light"]),
    c("Home Storage", "Organisers, racks and laundry baskets.", ["organizer", "rack", "storage box"]),
    c("Cleaning Supplies", "Detergents, mops and cleaning tools.", ["detergent", "mop", "cleaner", "dishwash"]),
  ]),
  c("Tools & Home Improvement", "Power tools, hand tools, electricals and hardware.", ["tools", "drill", "screwdriver", "hardware", "home improvement"]),
  c("Baby Products", "Diapers, baby care, feeding and gear.", ["baby", "diaper", "feeding bottle", "stroller"]),
  c("Toys & Games", "Toys, board games, puzzles and learning toys.", ["toy", "board game", "puzzle", "lego", "kids toy"]),
  c("Fitness", "Home gym, sports gear, cycling and outdoor equipment.", ["fitness", "sports"], [
    c("Exercise & Fitness", "Dumbbells, treadmills, yoga mats and resistance bands.", ["dumbbell", "treadmill", "yoga mat", "resistance band"]),
    c("Cycling", "Cycles and cycling accessories.", ["cycle", "bicycle", "helmet"]),
    c("Sports Equipment", "Cricket, badminton, football and other sports gear.", ["cricket bat", "badminton", "football", "racket"]),
    c("Camping & Outdoors", "Tents, trekking and travel gear.", ["tent", "camping", "trekking"]),
  ]),
  c("Car & Motorbike", "Car and bike accessories, care and helmets.", ["car accessories", "bike accessories", "helmet", "dash cam", "tyre inflator"]),
  c("Books", "Books, e-books and e-readers.", ["book", "kindle", "novel", "paperback"]),
  c("Gaming", "Consoles, games and gaming accessories.", ["gaming", "console", "playstation", "xbox", "controller"]),
  c("Smart Home", "Smart speakers, plugs, lights and security.", ["smart plug", "alexa", "echo", "smart bulb", "smart home", "cctv"]),
  c("Office Products & Stationery", "Pens, notebooks, art supplies and office essentials.", ["stationery", "pen", "notebook", "office supplies", "art supplies"]),
  c("Pet Supplies", "Pet food, grooming and accessories for dogs and cats.", ["pet food", "dog", "cat", "pet"]),
  c("Musical Instruments", "Guitars, keyboards and audio recording gear.", ["guitar", "keyboard piano", "microphone", "musical instrument"]),
  c("Garden & Outdoors", "Plants, seeds, gardening tools and outdoor decor.", ["garden", "gardening", "plant", "seeds", "planter"]),
];

/** Adds the standard categories the site does not have yet. Returns what was added. */
export async function addStandardCategories(): Promise<{ added: string[]; kept: number }> {
  const all = await db.category.findMany({ select: { id: true, name: true, slug: true, parentId: true } });
  const added: string[] = [];
  let kept = 0;
  const slugTaken = async (s: string) => !!(await db.category.findUnique({ where: { slug: s }, select: { id: true } }));
  const ensure = async (cat: Omit<Cat, "children">, parentId: string | null, position: number) => {
    const same = findSimilar(cat.name, all) ?? all.find((x) => x.slug === slugify(cat.name))?.id ?? null;
    if (same) {
      kept++;
      return same;
    }
    const slug = await uniqueSlug(slugify(cat.name), slugTaken);
    const created = await db.category.create({
      data: { name: cat.name, slug, description: cat.description, keywords: cat.keywords.map((k) => k.toLowerCase()), parentId, position, isActive: true },
    });
    all.push({ id: created.id, name: created.name, slug, parentId });
    added.push(cat.name);
    return created.id;
  };
  let pos = all.filter((x) => !x.parentId).length;
  for (const top of STANDARD_CATEGORIES) {
    const id = await ensure(top, null, pos++);
    let childPos = all.filter((x) => x.parentId === id).length;
    for (const child of top.children ?? []) await ensure(child, id, childPos++);
  }
  return { added, kept };
}
