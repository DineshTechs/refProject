// Starter content: category tree, homepage layout, menus and legal pages.
// Legal pages use {{siteName}}, {{contactEmail}} and {{siteUrl}} tokens that are
// replaced at render time from Website Settings. Review them with a lawyer
// before going live; they are a sensible starting point, not legal advice.

export const CATEGORY_TREE: {
  name: string;
  slug: string;
  description: string;
  keywords: string[];
  featured?: boolean;
  children?: { name: string; slug: string; description: string; keywords: string[] }[];
}[] = [
  {
    name: "Electronics",
    slug: "electronics",
    featured: true,
    description: "Phones, laptops, audio, cameras and other consumer electronics available on Amazon India.",
    keywords: ["electronics", "gadget", "device"],
    children: [
      { name: "Mobile Phones", slug: "mobile-phones", description: "Smartphones and feature phones.", keywords: ["smartphone", "mobile", "phone", "5g"] },
      { name: "Laptops", slug: "laptops", description: "Laptops for study, work, creators and gaming.", keywords: ["laptop", "notebook", "ultrabook", "macbook", "chromebook"] },
      { name: "Headphones & Earbuds", slug: "headphones", description: "Wired and wireless headphones, earbuds and neckbands.", keywords: ["headphone", "earbuds", "earphone", "tws", "neckband"] },
      { name: "Smartwatches & Wearables", slug: "wearables", description: "Smartwatches, fitness bands and other wearables.", keywords: ["smartwatch", "fitness band", "wearable"] },
      { name: "Cameras", slug: "cameras", description: "Mirrorless, DSLR, action and security cameras.", keywords: ["camera", "dslr", "mirrorless", "gopro"] },
      { name: "Televisions", slug: "televisions", description: "Smart TVs and displays.", keywords: ["tv", "television", "smart tv", "oled", "qled"] },
    ],
  },
  {
    name: "Computer Accessories",
    slug: "computer-accessories",
    featured: true,
    description: "Keyboards, mice, monitors, storage and networking gear.",
    keywords: ["keyboard", "mouse", "monitor", "ssd", "router", "webcam"],
  },
  {
    name: "Home Appliances",
    slug: "home-appliances",
    featured: true,
    description: "Large and small appliances for Indian homes.",
    keywords: ["appliance", "washing machine", "refrigerator", "air conditioner", "air purifier", "water purifier"],
  },
  {
    name: "Kitchen",
    slug: "kitchen",
    featured: true,
    description: "Kitchen appliances, cookware and tools.",
    keywords: ["kitchen", "mixer grinder", "cookware", "air fryer", "microwave", "induction"],
  },
  { name: "Fashion", slug: "fashion", description: "Clothing, footwear and accessories.", keywords: ["shirt", "shoes", "watch", "bag", "fashion"] },
  { name: "Beauty", slug: "beauty", description: "Skincare, haircare and grooming.", keywords: ["skincare", "trimmer", "hair dryer", "beauty", "grooming"] },
  { name: "Fitness", slug: "fitness", featured: true, description: "Home gym, sports and outdoor fitness equipment.", keywords: ["fitness", "dumbbell", "treadmill", "yoga", "cycle"] },
  { name: "Books", slug: "books", description: "Books and e-readers.", keywords: ["book", "kindle", "novel", "paperback"] },
  { name: "Gaming", slug: "gaming", featured: true, description: "Consoles, gaming accessories and PC gaming gear.", keywords: ["gaming", "console", "playstation", "xbox", "controller"] },
  { name: "Smart Home", slug: "smart-home", featured: true, description: "Smart speakers, plugs, lights and security.", keywords: ["smart plug", "alexa", "echo", "smart bulb", "smart home"] },
];

export const HOMEPAGE_SECTIONS = [
  { type: "HERO", title: "Find the right product, faster", subtitle: "Clear research, verified specifications and honest buying guides for shoppers in India.", position: 0, limit: 0 },
  { type: "FEATURED_CATEGORIES", title: "Shop by category", subtitle: null, position: 1, limit: 8 },
  { type: "TRENDING_PRODUCTS", title: "Featured products", subtitle: null, position: 2, limit: 8 },
  { type: "RECENT_PRODUCTS", title: "Recently added", subtitle: null, position: 3, limit: 8 },
  { type: "RECOMMENDED_PRODUCTS", title: "Editor's picks", subtitle: "Hand-picked by our editors", position: 4, limit: 8 },
  { type: "LATEST_GUIDES", title: "Latest buying guides", subtitle: null, position: 5, limit: 6 },
  { type: "POPULAR_COMPARISONS", title: "Popular comparisons", subtitle: null, position: 6, limit: 6 },
  { type: "NEWSLETTER", title: "Get new guides in your inbox", subtitle: "One email when we publish something useful. Unsubscribe anytime.", position: 7, limit: 0 },
] as const;

export const MENU_ITEMS = [
  { location: "HEADER", label: "Categories", href: "/categories", position: 0 },
  { location: "HEADER", label: "Buying Guides", href: "/guides", position: 1 },
  { location: "HEADER", label: "Compare", href: "/compare", position: 2 },
  { location: "HEADER", label: "Blog", href: "/blog", position: 3 },
  { location: "FOOTER", label: "About", href: "/about", position: 0 },
  { location: "FOOTER", label: "Contact", href: "/contact", position: 1 },
  { location: "FOOTER", label: "Affiliate Disclosure", href: "/affiliate-disclosure", position: 2 },
  { location: "FOOTER", label: "Privacy Policy", href: "/privacy-policy", position: 3 },
  { location: "FOOTER", label: "Terms & Conditions", href: "/terms", position: 4 },
] as const;

export const LEGAL_PAGES = [
  {
    slug: "about",
    title: "About {{siteName}}",
    type: "STANDARD",
    content: `## Who we are

{{siteName}} helps shoppers in India research products before buying on Amazon.in, Flipkart and Myntra. We organise product information, explain specifications in plain language and publish buying guides that compare options.

## How we create content

- Product facts such as titles, specifications and images come from the product's public listing on Amazon.in, Flipkart or Myntra, or from the manufacturer's published information.
- Descriptions, pros and cons, and guides are written with the help of AI tools, based on those facts. Some pages are published after automated checks rather than after a person has read them. [How we research](/how-we-research) explains this in more detail.
- We do not invent ratings, reviews, test results or personal experiences. Unless a page explicitly says so, we have not physically tested the product.

## How we make money

We are a participant in the Amazon Associates Programme. As an Amazon Associate I earn from qualifying purchases. We may also earn a commission when you buy from Flipkart or Myntra through our links. This never changes the price you pay. We are not owned, operated, sponsored or endorsed by any of these stores.

## Contact

Questions or corrections? Write to us via the [contact page](/contact).`,
  },
  {
    slug: "how-we-research",
    title: "How We Research Products",
    type: "STANDARD",
    content: `This page explains where the information on {{siteName}} comes from and how we keep it honest.

## Where product facts come from

- Titles, specifications and images come from the product's public listing on Amazon.in, Flipkart or Myntra, or from the manufacturer's published information.
- Listings can be incomplete or wrong. Please check the details that matter to you on the store's page before you buy.
- Prices and availability change often. We show a price only when we have a recent one from the store, with the date and time. Otherwise we link you to the store for today's price.

## How we write

- Product pages, buying guides, comparisons and gift ideas are written with the help of AI tools, based on the facts above. Some pages are published after automated checks rather than after a person has read them.
- Pros, cons and verdicts are opinions based on published specifications. We explain those specifications in plain language.
- We do not invent ratings, reviews, test results or personal experiences. Unless a page says otherwise, we have not physically tested the product.

## Independence

We earn a commission from qualifying purchases through our store links (see our [affiliate disclosure](/affiliate-disclosure)). Commissions do not decide which products we include or how we describe them, and we never show fake discounts or countdowns.

## Corrections

If you spot a mistake, please tell us through the [contact page](/contact) and we will check and fix it.`,
  },
  {
    slug: "affiliate-disclosure",
    title: "Affiliate Disclosure",
    type: "LEGAL",
    content: `**As an Amazon Associate I earn from qualifying purchases.**

{{siteName}} is a participant in the Amazon Associates Programme, an affiliate advertising programme designed to provide a means for sites to earn advertising fees by advertising and linking to Amazon.in.

When you click a "Check Price on Amazon" button or another product link on this website and then make a qualifying purchase, we may receive a commission. You do not pay anything extra.

- Affiliate links are labelled near each purchase button.
- Commissions do not influence which products we include or how we describe them.
- Prices and availability are set by Amazon and its sellers and can change at any time. Where we show a price, we show the date and time it was retrieved.
- {{siteName}} is independent and is not owned, operated, sponsored or endorsed by Amazon. Amazon and the Amazon logo are trademarks of Amazon.com, Inc. or its affiliates.`,
  },
  {
    slug: "privacy-policy",
    title: "Privacy Policy",
    type: "LEGAL",
    content: `_Last updated: {{today}}_

This policy explains what information {{siteName}} ({{siteUrl}}) collects and how it is used. It is written to align with India's Digital Personal Data Protection Act, 2023.

## Information we collect

- **Usage data (first-party analytics):** pages viewed, the referring website, device type (mobile/tablet/desktop) and, where our hosting provider supplies it, the country. We do not store IP addresses for analytics; we use a daily-rotating, one-way hashed identifier to count unique visits.
- **Affiliate link clicks:** when you click a link to Amazon we record the product, the page you clicked from and the time. We do not know what you buy unless Amazon reports aggregated commission data to us.
- **Newsletter:** your email address, if you subscribe.
- **Contact form:** your name, email and message.
- **Google Analytics (optional):** if enabled and you consent, Google Analytics 4 may set cookies. See Google's privacy policy.

## How we use information

To operate and improve the website, understand which content is useful, respond to messages and send newsletters you asked for.

## Cookies

Essential cookies keep the admin area secure. Analytics cookies are only set after you accept them in the cookie banner. You can change your choice at any time from the "Cookie settings" link in the footer.

## Amazon

When you follow a link to Amazon.in, Amazon's own privacy notice applies on their website.

## Your rights

You may request access to, correction of or deletion of your personal data, and withdraw consent at any time, by contacting {{contactEmail}}.

## Retention

Analytics and click records are kept for a limited period (configurable by the site owner) and then deleted. Newsletter data is kept until you unsubscribe.

## Contact

{{contactEmail}}`,
  },
  {
    slug: "terms",
    title: "Terms & Conditions",
    type: "LEGAL",
    content: `_Last updated: {{today}}_

By using {{siteName}} you agree to these terms.

## Information only

Content on this website is for general information. We try to keep product information accurate, but specifications, prices and availability can change and errors can happen. Always check the details on Amazon.in before buying.

## Affiliate relationship

We earn commissions from qualifying purchases made through our Amazon links. As an Amazon Associate I earn from qualifying purchases. Purchases are made on Amazon.in and are governed by Amazon's terms.

## Prices and availability

Prices and availability shown on this website are accurate as of the date/time indicated and are subject to change. Any price and availability information displayed on Amazon.in at the time of purchase will apply to the purchase of the product.

## Intellectual property

Product images and certain product data are provided by Amazon and remain the property of their owners. Our original text may not be republished without permission.

## Limitation of liability

To the extent permitted by law, {{siteName}} is not liable for losses arising from the use of this website or from purchases made on third-party websites.

## Contact

{{contactEmail}}`,
  },
] as const;

/**
 * Starter gift idea pages, created as empty drafts. They stay hidden until the
 * owner adds 2+ published products, writes or generates the text and publishes.
 */
export const GIFT_PAGES: { title: string; slug: string; giftType: "RECIPIENT" | "OCCASION" | "INTEREST" }[] = [
  // By recipient
  { title: "Gift ideas for her", slug: "gifts-for-her", giftType: "RECIPIENT" },
  { title: "Gift ideas for him", slug: "gifts-for-him", giftType: "RECIPIENT" },
  { title: "Gift ideas for mom", slug: "gifts-for-mom", giftType: "RECIPIENT" },
  { title: "Gift ideas for dad", slug: "gifts-for-dad", giftType: "RECIPIENT" },
  { title: "Gift ideas for wife", slug: "gifts-for-wife", giftType: "RECIPIENT" },
  { title: "Gift ideas for husband", slug: "gifts-for-husband", giftType: "RECIPIENT" },
  { title: "Gift ideas for girlfriend", slug: "gifts-for-girlfriend", giftType: "RECIPIENT" },
  { title: "Gift ideas for boyfriend", slug: "gifts-for-boyfriend", giftType: "RECIPIENT" },
  { title: "Gift ideas for sister", slug: "gifts-for-sister", giftType: "RECIPIENT" },
  { title: "Gift ideas for brother", slug: "gifts-for-brother", giftType: "RECIPIENT" },
  { title: "Gift ideas for kids", slug: "gifts-for-kids", giftType: "RECIPIENT" },
  { title: "Gift ideas for teenagers", slug: "gifts-for-teenagers", giftType: "RECIPIENT" },
  { title: "Gift ideas for grandparents", slug: "gifts-for-grandparents", giftType: "RECIPIENT" },
  { title: "Gift ideas for friends", slug: "gifts-for-friends", giftType: "RECIPIENT" },
  { title: "Gift ideas for coworkers", slug: "gifts-for-coworkers", giftType: "RECIPIENT" },
  { title: "Gift ideas for couples", slug: "gifts-for-couples", giftType: "RECIPIENT" },
  // By occasion
  { title: "Birthday gift ideas", slug: "birthday-gifts", giftType: "OCCASION" },
  { title: "Anniversary gift ideas", slug: "anniversary-gifts", giftType: "OCCASION" },
  { title: "Wedding gift ideas", slug: "wedding-gifts", giftType: "OCCASION" },
  { title: "Housewarming gift ideas", slug: "housewarming-gifts", giftType: "OCCASION" },
  { title: "Diwali gift ideas", slug: "diwali-gifts", giftType: "OCCASION" },
  { title: "Raksha Bandhan gift ideas for sister", slug: "raksha-bandhan-gifts", giftType: "OCCASION" },
  { title: "Valentine's Day gift ideas", slug: "valentines-day-gifts", giftType: "OCCASION" },
  { title: "Mother's Day gift ideas", slug: "mothers-day-gifts", giftType: "OCCASION" },
  { title: "Father's Day gift ideas", slug: "fathers-day-gifts", giftType: "OCCASION" },
  { title: "Christmas gift ideas", slug: "christmas-gifts", giftType: "OCCASION" },
  { title: "Graduation gift ideas", slug: "graduation-gifts", giftType: "OCCASION" },
  { title: "Baby shower gift ideas", slug: "baby-shower-gifts", giftType: "OCCASION" },
  { title: "Retirement gift ideas", slug: "retirement-gifts", giftType: "OCCASION" },
  { title: "Corporate gift ideas", slug: "corporate-gifts", giftType: "OCCASION" },
  // By interest
  { title: "Gift ideas for tech lovers", slug: "gifts-for-tech-lovers", giftType: "INTEREST" },
  { title: "Gift ideas for fitness lovers", slug: "gifts-for-fitness-lovers", giftType: "INTEREST" },
  { title: "Gift ideas for home cooks", slug: "gifts-for-home-cooks", giftType: "INTEREST" },
  { title: "Gift ideas for gamers", slug: "gifts-for-gamers", giftType: "INTEREST" },
  { title: "Gift ideas for book lovers", slug: "gifts-for-book-lovers", giftType: "INTEREST" },
  { title: "Gift ideas for travellers", slug: "gifts-for-travellers", giftType: "INTEREST" },
  { title: "Gift ideas for music lovers", slug: "gifts-for-music-lovers", giftType: "INTEREST" },
  { title: "Gift ideas for gardeners", slug: "gifts-for-gardeners", giftType: "INTEREST" },
];
