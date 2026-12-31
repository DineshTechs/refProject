import "server-only";
import { saveGuide } from "@/lib/content/editorial";
import { db } from "@/lib/db";

/**
 * The first buying guides (budget earbuds), researched by hand from brand pages and
 * published reviews, which each guide links. They are added once, as drafts, for the
 * owner to read, change and publish. A draft the owner deletes does not come back.
 */

const T310 = "realme-buds-t310-true-wireless-earbuds";
const NORD3R = "oneplus-nord-buds-3r-tws-earbuds-54-hours";
const Z40 = "goboult-z40-pro-v2-0-anc-wireless-earbuds";
const WUKONG = "triggr-wukong-gaming-wireless-earbuds";
const TRUCLIPS = "truke-truclips-ows-earbuds-12mm-customized-drivers";
const ZIG = "mivi-duopods-zig-tws-earbuds-13mm-drivers-70h";

const SRC = {
  t310: "https://www.ixbt.com/ds/realme-buds-t310-review.html",
  t310b: "https://gadgetpilipinas.net/realme-buds-t310-review",
  nordFone: "https://www.fonearena.com/blog/463506/oneplus-nord-buds-3r-review.html",
  nordSmart: "https://www.smartprix.com/bytes/oneplus-nord-buds-3r-review-is-bass-heavy-sound-excellent-battery-life-enough/",
  nordDigit: "https://www.digit.in/reviews/headphones/oneplus-nord-buds-3r-review-affordable-tws-buds-that-dont-compromise-on-quality.html",
  z40: "https://goboult.co.in/products/z40-pro-v2-0-cloud-blue",
  wukong: "https://us.smartprix.com/mobile_headphones/triggr-wukong-true-wireless-earbuds-ppd1fbztg974",
  truclips: "https://www.mymobileindia.com/truke-launches-indias-first-premium-clip-on-ows-earbuds-under-rs-2000-with-truclips/",
  zig: "https://www.smartprix.com/mobile_headphones/mivi_duopods_i6_true_wireless__vs_mivi_duopods_zig_true_wireless-cpd1vhsjeutd_pd11s2e9t5w.php",
};

export type StarterGuide = {
  slug: string;
  title: string;
  metaTitle: string;
  metaDescription: string;
  intro: string;
  howToChoose: string;
  body: string;
  items: { product: string; label: string; summary: string }[];
  faqs: { question: string; answer: string }[];
};

export const AUDIO_GUIDES: StarterGuide[] = [
  {
    slug: "best-budget-anc-earbuds-india",
    title: "Best budget earbuds with noise cancellation in India",
    metaTitle: "Best Budget ANC Earbuds in India: 3 Picks Compared",
    metaDescription: "Three budget earbuds with real active noise cancellation, compared on ANC, battery and water resistance. See who should buy which, and who should skip.",
    intro: `**The realme Buds T310 is the budget ANC pair we would look at first.** It is the only one of these three with detailed independent test results, and those results back up most of what realme claims.

Choose the GOBOULT Z40 Pro v2.0 if long gaps between charges matter more than the strongest noise cancellation. Consider the TRIGGR Wukong if you mainly play mobile games and like its look.

We have not tested these earbuds ourselves. We compared brand specifications with published reviews, and we link each source so you can check it.`,
    howToChoose: `## ANC and ENC are not the same thing

This is the most common mistake when buying cheap earbuds. **ANC** (active noise cancellation) lowers the noise *you* hear. **ENC** (environmental noise cancellation) cleans up your voice for the person you are *calling*. Many budget listings print "noise cancellation" in large letters and mean only ENC. All three picks here have both.

## Read the battery number with ANC on

The large number on the box is nearly always the total with the case and with ANC off. ANC uses power. In [iXBT's test](${SRC.t310}), the realme Buds T310 ran for 9 hours 6 minutes with ANC off, and 5 hours 56 minutes with it on. Expect a similar drop on other earbuds.

## Do not compare brands by decibels alone

A higher dB figure sounds better, but each brand measures it in its own way, usually at the one frequency where the result is best. Use the number as a rough guide. ANC works best on steady, low sounds such as an AC, a fan or a metro. Voices and horns still come through on any budget pair.

## Get the ear tips right first

ANC needs a good seal. Try every tip size in the box before you decide that the noise cancellation is weak.`,
    items: [
      {
        product: T310,
        label: "Best for most people",
        summary: "realme claims up to 46dB ANC with three levels, IP55 dust and water resistance, and 40 hours with the case. In iXBT's test the earbuds lasted almost exactly as long as claimed. Skip it if you want strong bass without touching the equaliser, or if pressure from ANC bothers you.",
      },
      {
        product: Z40,
        label: "Best for battery",
        summary: "GOBOULT claims 100 hours in total with ANC off and up to 80 hours with it on, both including the case. ANC is rated at up to 32dB, and the earbuds are IPX5 water resistant. Skip it if strong noise cancellation is your main reason to buy.",
      },
      {
        product: WUKONG,
        label: "For mobile gaming",
        summary: "Listed with 35dB ANC, a 40ms gaming mode, Bluetooth 6.0 and 60 hours in total with ANC off. We found no detailed independent review, and no exact water resistance rating. Skip it if you want proven results or plan to use it for workouts.",
      },
    ],
    body: `## The three compared

| | realme Buds T310 | GOBOULT Z40 Pro v2.0 | TRIGGR Wukong |
| --- | --- | --- | --- |
| Claimed ANC | Up to 46dB | Up to 32dB | 35dB |
| Total battery, ANC off | 40 hours | 100 hours | 60 hours |
| Battery with ANC on | About 6 hours per charge (tested) | Up to 80 hours with case (claimed) | Not stated |
| Water resistance | IP55 | IPX5 | Yes, rating not stated |
| Gaming mode | 45ms claimed | 45ms claimed | 40ms claimed |
| Two devices at once | Yes | Yes | Yes |

Sources: [iXBT (in Russian)](${SRC.t310}) and [Gadget Pilipinas](${SRC.t310b}) for the T310, [GOBOULT](${SRC.z40}) for the Z40 Pro v2.0, and [Smartprix](${SRC.wukong}) for the Wukong.

## What reviewers found with the realme Buds T310

iXBT found that the noise cancellation worked better than expected for a budget model, though not as well as flagship earbuds. It suited the metro at the highest level, and cafés and offices at the lowest.

The same review lists real weaknesses. The microphones distort easily at normal speaking volume. ANC caused a feeling of pressure after about 30 minutes. The earbuds could also loosen during hard exercise.

## Who should not buy budget ANC earbuds

If you listen mostly at home in a quiet room, ANC adds cost and uses battery for little benefit. A pair with good passive isolation, such as the [OnePlus Nord Buds 3r](/product/${NORD3R}), may suit you better. It has no ANC, and reviewers praised its battery life.

If you walk or cycle near traffic, blocking outside sound is a safety risk. Use transparency mode if your pair has it, or look at an open-ear design such as the [truke Truclips](/product/${TRUCLIPS}).`,
    faqs: [
      { question: "Is ANC worth it on budget earbuds?", answer: "It is worth it if you often hear steady noise, such as on a metro, a bus or near an AC. It lowers that kind of noise noticeably. It does not silence voices, horns or sudden sounds, and it shortens battery life." },
      { question: "Which has the strongest ANC, the T310, Z40 Pro v2.0 or Wukong?", answer: "The realme Buds T310 has the highest claimed figure, at up to 46dB. Brands measure this differently, so the figures are not directly comparable. The T310 is also the only one of the three for which we found a detailed independent test." },
      { question: "Can I use these earbuds in the rain?", answer: "The T310 is rated IP55 and the Z40 Pro v2.0 is rated IPX5, so light rain and sweat should be fine. No exact rating is listed for the Wukong. Charging cases are usually not water resistant." },
    ],
  },
  {
    slug: "best-budget-earbuds-for-calls-india",
    title: "Best budget earbuds for phone calls in India",
    metaTitle: "Best Budget Earbuds for Calls in India (3 Picks)",
    metaDescription: "Which budget earbuds keep your voice clear on calls? We compare what reviewers found indoors and in traffic, and why microphone counts mislead.",
    intro: `**For calls at home or in the office, start with the OnePlus Nord Buds 3r.** Three reviews found its calls clear in quiet places, and it lasted about 11 to 12 hours per charge when playing music.

For streets and markets, no budget pair is reliable. One review found that the realme Buds T310 removes most low street noise, but makes your voice sound less natural. The truke Truclips suit people who need to hear the room while they talk.

We have not tested these earbuds ourselves. This guide compares published reviews and brand specifications, with links to each.`,
    howToChoose: `## Ignore the microphone count

"Quad mic" means four microphones in total, or two in each earbud. The OnePlus Nord Buds 3r also has two in each earbud, but is described as "2-mic". What matters more is the software that separates your voice from the noise, and only a call will show you that.

## Look for ENC, not ANC

ENC, sometimes called AI call noise reduction, cleans up what the other person hears. ANC changes only what you hear. A pair can have excellent ANC and still sound poor to your caller.

## Think about where you call from

- **Desk or home:** almost any decent pair works. Choose by comfort and battery.
- **Street, market or bus stop:** expect some noise to get through. Hold the phone to your ear for calls that matter.
- **Windy places:** wind is the hardest noise to remove. Turn your back to it.

## Check for dual connection

If you take calls on a phone and a laptop, choose a pair that stays connected to both. The Nord Buds 3r and the T310 both do.

## Test your pair on the first day

Record a voice note indoors and another beside a busy road, then listen to both. Do it while you can still return the earbuds.`,
    items: [
      {
        product: NORD3R,
        label: "Best for indoor calls",
        summary: "FoneArena, Digit and Smartprix all found calls clear in quiet places. They disagreed about noisy ones. It connects to two devices and is comfortable for long sessions. Skip it if most of your calls happen in traffic, or if you want ANC.",
      },
      {
        product: T310,
        label: "Best for noisy streets",
        summary: "iXBT found that its call noise reduction removed most low street noise and kept speech understandable, at the cost of a less natural voice. Skip it if you speak loudly, because the microphones distorted easily in that test.",
      },
      {
        product: TRUCLIPS,
        label: "Best for hearing your surroundings",
        summary: "An open-ear clip design with four microphones, so you still hear a doorbell or a colleague. truke claims 55 hours with the case and IPX5 water resistance. Skip it for loud places, because nothing blocks the noise around you.",
      },
    ],
    body: `## What reviewers heard on calls

| Earbuds | Quiet places | Noisy places |
| --- | --- | --- |
| OnePlus Nord Buds 3r | Clear in all three reviews | Mixed: [FoneArena](${SRC.nordFone}) found wind and traffic well controlled, while [Smartprix](${SRC.nordSmart}) and [Digit](${SRC.nordDigit}) said background sound reached the caller |
| realme Buds T310 | Understandable, slightly boomy | [iXBT (in Russian)](${SRC.t310}) found most low street noise removed, with a less natural voice |
| truke Truclips | No detailed review found | No detailed review found. [truke claims](${SRC.truclips}) four microphones with ENC |

When reviewers disagree like this, the likely reason is the place and the wind on the day. Treat any claim of "crystal clear calls anywhere" with doubt, including from us.

## Battery on calls is shorter than on music

Brands quote battery life for music. Calls use the microphones and the noise reduction as well, so they drain the earbuds faster. FoneArena noted this with the Nord Buds 3r. If you spend most of the day on calls, plan to put the earbuds in the case at lunch.

## If calls are your job

For several hours of calls a day, consider a wired headset with a microphone close to your mouth. It often costs less than earbuds, never runs out of battery, and usually sounds clearer to the other person.

## A note on riding

Do not take calls on earbuds while riding or driving. They block sounds you need to hear, and using a phone on the road can lead to a fine. Stop first, then call.`,
    faqs: [
      { question: "Does ANC make my voice clearer to the caller?", answer: "No. ANC lowers the noise you hear. The feature that helps your caller is ENC, also called AI call noise reduction. Check that a pair has ENC if calls matter to you." },
      { question: "Are four microphones better than two?", answer: "Not always. Brands count differently: four microphones usually means two in each earbud. The software that separates your voice from the noise matters more than the count." },
      { question: "Can I use one earbud for calls?", answer: "Most true wireless earbuds let you use one at a time, which also lets you charge the other. Check the product page for mono mode before you buy if you need this." },
    ],
  },
  {
    slug: "earbuds-with-longest-battery-life-india",
    title: "Budget earbuds with the longest battery life, compared",
    metaTitle: "Longest Battery Life Budget Earbuds in India",
    metaDescription: "100 hours, 70 hours, 54 hours: what do earbud battery claims mean? We compare total and per-charge battery life on four budget earbuds, with tested figures.",
    intro: `**The GOBOULT Z40 Pro v2.0 has the biggest claim, at 100 hours. The OnePlus Nord Buds 3r has the best proof.** Three reviewers got about 11 to 12 hours from a single charge of the Nord Buds 3r.

The difference matters. The big number on the box includes several recharges from the case. The hours you get before the earbuds go quiet are a separate, much smaller number, and many brands do not print it.

We have not tested these earbuds ourselves. We say below which figures were tested by reviewers and which are only claims.`,
    howToChoose: `## Two numbers, not one

- **Per charge:** how long the earbuds play before they must go back in the case. This decides whether they last through a long train journey or a workday.
- **Total with case:** how long before you need to plug the case in. This decides whether you charge weekly or every few days.

A pair can have a huge total and an ordinary per-charge time. If a listing shows only one number, it is the total.

## Work out what you need

If you listen for 2 hours a day, 50 hours in total is over three weeks between charges on paper. Going from 50 to 100 hours changes how often you find a cable, and little else. For most people, 9 hours or more per charge is the more useful goal.

## Expect less than the claim

Brands test at about half volume with ANC off. Louder music, ANC and calls all shorten the time. The batteries also hold less after a year or two of use.

## Check fast charging

Ten minutes in the case is often enough for the trip home. The claims vary widely, from 2 hours on the Z40 Pro v2.0 to 8 hours on the Nord Buds 3r.`,
    items: [
      {
        product: NORD3R,
        label: "Best proven battery",
        summary: "OnePlus claims 12 hours per charge and 54 hours in total. Digit got about 12 hours, while FoneArena and Smartprix got about 11. Skip it if you want noise cancellation, because it has none.",
      },
      {
        product: Z40,
        label: "Longest claimed total",
        summary: "GOBOULT claims 100 hours in total with ANC off, or up to 80 hours with it on. It does not say how long one charge lasts. Skip it if you need a known per-charge time for long journeys.",
      },
      {
        product: ZIG,
        label: "Simple and long lasting",
        summary: "Mivi claims 70 hours in total with the case. It has ENC for calls but no ANC. Skip it if you need a stated IP rating for workouts, because we could not find one.",
      },
      {
        product: T310,
        label: "Best with ANC on",
        summary: "The total of 40 hours is the lowest here, but the per-charge time is proven: iXBT measured 9 hours 6 minutes with ANC off and 5 hours 56 minutes with it on. Skip it if you hate charging the case.",
      },
    ],
    body: `## Claimed and tested battery life

| Earbuds | Total with case (claimed) | Per charge | Tested by reviewers? |
| --- | --- | --- | --- |
| GOBOULT Z40 Pro v2.0 | 100 hours, 80 with ANC | Not stated | No test found |
| Mivi DuoPods Zig | 70 hours | Not stated | No test found |
| OnePlus Nord Buds 3r | 54 hours | 12 hours claimed | Yes, about 11 to 12 hours |
| realme Buds T310 | 40 hours | 9 hours claimed, 6 with ANC | Yes, 9h 6m and 5h 56m |

Sources: [GOBOULT](${SRC.z40}), [Smartprix on the DuoPods Zig](${SRC.zig}), [FoneArena](${SRC.nordFone}), [Digit](${SRC.nordDigit}) and [Smartprix](${SRC.nordSmart}) on the Nord Buds 3r, and [iXBT (in Russian)](${SRC.t310}) on the T310.

## Fast charging claims need care too

OnePlus says that 10 minutes of charging gives 8 hours of playback. Smartprix reported about 4 hours in its review. realme claims 5 hours from 10 minutes for the T310, and iXBT got about 4. Both are still plenty, but the pattern is clear: treat the claim as the best case.

## Which one should you buy?

- **You travel for many hours at a time:** OnePlus Nord Buds 3r, for its tested time per charge.
- **You forget to charge things:** GOBOULT Z40 Pro v2.0, for the largest claimed total.
- **You want ANC on the metro:** realme Buds T310, because its time with ANC on has been measured.
- **You want something basic:** Mivi DuoPods Zig.

## Make the battery last longer

Keep the volume near half and turn ANC off in quiet places. Do not leave the case in a hot car, because heat ages these small batteries quickly. If you will not use the earbuds for weeks, store them partly charged.`,
    faqs: [
      { question: "Do 100-hour earbuds really play for 100 hours?", answer: "Not in one go. The figure adds up the earbuds and every recharge from the case, with ANC off. The earbuds themselves need to go back into the case many times before you reach that total." },
      { question: "How many hours per charge is good?", answer: "Nine hours or more covers a full workday or a long train journey for most people. Six hours is enough for commuting. Check the figure with ANC on if you plan to use it." },
      { question: "Why do my earbuds last less than the claim?", answer: "Brands usually test at about half volume with ANC off. Higher volume, ANC, calls and an ageing battery all reduce the time." },
    ],
  },
  {
    slug: "realme-buds-t310-vs-oneplus-nord-buds-3r",
    title: "realme Buds T310 vs OnePlus Nord Buds 3r: which should you buy?",
    metaTitle: "realme Buds T310 vs OnePlus Nord Buds 3r Compared",
    metaDescription: "ANC or longer battery? We compare the realme Buds T310 and OnePlus Nord Buds 3r on noise cancellation, tested battery life, calls, sound and fit, using reviews.",
    intro: `**Buy the realme Buds T310 if you travel by metro, bus or train, because it has noise cancellation. Buy the OnePlus Nord Buds 3r if you want longer listening on one charge.** The two are close in most other ways.

Both have 12.4mm drivers, Bluetooth 5.4, an IP55 rating, a low-delay gaming mode and connection to two devices at once. The choice comes down to noise cancellation against battery life.

We have not tested either pair ourselves. This comparison uses published reviews, linked below.`,
    howToChoose: `## Start with where you listen

On a metro or in a shared office, the T310's noise cancellation lets you listen at a lower volume. At home, it adds little, and the longer battery of the Nord Buds 3r is more useful.

## Then check your phone

Both work with any Android phone or iPhone. Some features of the Nord Buds 3r, such as 3D Audio and AI Translate, need a supported OnePlus phone. Do not pay extra for them if you use another brand.

## Compare today's prices

Sales can change the gap between these two from one week to the next. If it is large on the day you buy, let the price decide, unless you need ANC.`,
    items: [
      {
        product: T310,
        label: "Buy for noise cancellation",
        summary: "Up to 46dB claimed ANC with three levels, which iXBT found better than expected for the price. It measured about 6 hours per charge with ANC on and 9 with it off. Skip it if ANC gives you a feeling of pressure.",
      },
      {
        product: NORD3R,
        label: "Buy for battery life",
        summary: "About 11 to 12 hours per charge in three separate reviews, and 54 hours claimed in total. The sound is strong in bass. Skip it if you want noise cancellation or clear, forward vocals.",
      },
    ],
    body: `## Side by side

| | realme Buds T310 | OnePlus Nord Buds 3r |
| --- | --- | --- |
| Active noise cancellation | Yes, up to 46dB claimed | No |
| Tested battery per charge | 9h 6m, or 5h 56m with ANC | About 11 to 12 hours |
| Total with case (claimed) | 40 hours | 54 hours |
| Water and dust resistance | IP55 | IP55, earbuds only |
| Claimed gaming delay | 45ms | 47ms |
| Audio codecs | SBC, AAC | SBC, AAC |
| Pauses when removed | No | No |

Sources: [iXBT (in Russian)](${SRC.t310}) for the T310. [FoneArena](${SRC.nordFone}), [Digit](${SRC.nordDigit}) and [Smartprix](${SRC.nordSmart}) for the Nord Buds 3r.

## Noise

This is the biggest difference. The T310 has ANC and the Nord Buds 3r does not. Digit and Smartprix both said the Nord Buds 3r blocks a fair amount of noise through its snug fit alone. That helps with chatter, but less with the low rumble of a train.

## Sound

Both lean towards bass. Reviewers found the Nord Buds 3r fun for pop, hip-hop and EDM, with vocals pushed back. FoneArena called its default setting boomy, and suggested other equaliser settings. The T310 has slightly recessed vocals too, but Gadget Pilipinas found its Balanced mode [close to a neutral target](${SRC.t310b}).

## Calls

Both are fine indoors. Outside, reviews of the Nord Buds 3r disagree: FoneArena was happy with it in traffic, while Digit and Smartprix said background noise reached the caller. iXBT found that the T310 cut most low street noise, but its microphones distorted easily and voices sounded less natural.

## Comfort

Both weigh between 4 and 5 grams per earbud. Digit found the Nord Buds 3r comfortable for long sessions. iXBT said the T310 could loosen during intense exercise, so runners should try the tips carefully.

## Our verdict

For commuters, we would choose the T310. For everyone else, the Nord Buds 3r is the simpler pick, because its battery life is longer and well proven.`,
    faqs: [
      { question: "Does the OnePlus Nord Buds 3r have ANC?", answer: "No. It has noise reduction for calls, which helps the person you are speaking to. It does not cancel the noise you hear. The realme Buds T310 has active noise cancellation." },
      { question: "Which is better for gaming?", answer: "They are nearly equal. realme claims 45ms and OnePlus claims 47ms in gaming mode, a difference you are unlikely to notice. iXBT measured roughly 50ms for the T310." },
      { question: "Which is better for the gym?", answer: "Both are rated IP55, so sweat is not a problem. Fit matters more. FoneArena found that the Nord Buds 3r stayed in place outdoors, while iXBT found that the T310 could loosen during hard exercise." },
    ],
  },
];

const DONE_KEY = "starter-guides";

/** Adds the guides above as drafts, each one once. Waits until all products of a guide are on the site. */
export async function addAudioGuideDrafts() {
  const row = await db.websiteSettings.findUnique({ where: { key: DONE_KEY } });
  const done = new Set((row?.value as { added?: string[] } | null)?.added ?? []);
  const todo = AUDIO_GUIDES.filter((g) => !done.has(g.slug));
  if (!todo.length) return 0;

  const [products, category] = await Promise.all([
    db.product.findMany({ where: { slug: { in: [...new Set(todo.flatMap((g) => g.items.map((i) => i.product)))] } }, select: { id: true, slug: true } }),
    db.category.findUnique({ where: { slug: "headphones" }, select: { id: true } }),
  ]);
  const idOf = new Map(products.map((p) => [p.slug, p.id]));
  let added = 0;
  for (const { items, metaTitle, metaDescription, ...g } of todo) {
    if (!items.every((i) => idOf.has(i.product))) continue;
    if (!(await db.buyingGuide.findUnique({ where: { slug: g.slug }, select: { id: true } }))) {
      await saveGuide(null, {
        ...g,
        categoryId: category?.id ?? null,
        items: items.map(({ product, ...i }) => ({ ...i, productId: idOf.get(product)! })),
        seo: { metaTitle, metaDescription, noindex: false },
      });
      added++;
    }
    done.add(g.slug);
    const value = { added: [...done] };
    await db.websiteSettings.upsert({ where: { key: DONE_KEY }, create: { key: DONE_KEY, value }, update: { value } });
  }
  return added;
}
