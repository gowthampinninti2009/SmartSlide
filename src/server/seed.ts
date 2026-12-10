import { count, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  categories,
  embeddings,
  items,
  locations,
  matches,
  reportImages,
  reports,
  users,
} from '../db/schema.ts';
import {
  computeLocationScore,
  computeMissingAwareScore,
  computeTimeScore,
  cosineSimilarity,
  deterministicTextVector,
  lexicalSimilarityScore,
} from './matching.ts';
import { recordWorkflowStage } from './workflow.ts';

let seedPromise: Promise<void> | null = null;

export async function seedCampusDataIfEmpty(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = runSeed().catch((err) => {
    seedPromise = null;
    console.error('Seed error:', err);
  });
  return seedPromise;
}

async function runSeed(): Promise<void> {
  const existingCats = await db.select({ total: count() }).from(categories);
  if (Number(existingCats[0]?.total ?? 0) > 0) {
    return;
  }

  // 1. Seed 8 high-frequency institutional categories (Blueprint Section 6 Step 2 & Appendix B)
  const insertedCategories = await db
    .insert(categories)
    .values([
      {
        name: 'Bags & Backpacks',
        slug: 'bags-backpacks',
        description: 'Backpacks, messenger bags, totes, and laptop sleeves',
        promptHints: ['Contents inside front zippered pocket', 'Keychain or enamel pin attachment', 'Inside lining color or wear'],
        threshold: 55,
      },
      {
        name: 'Headphones & Earbuds',
        slug: 'headphones-earbuds',
        description: 'Over-ear headphones, wireless earbuds, and charging cases',
        promptHints: ['Case sticker or engraving', 'Bluetooth pairing name', 'Ear cushion condition or replacement color'],
        threshold: 58,
      },
      {
        name: 'Water Bottles',
        slug: 'water-bottles',
        description: 'Insulated flasks, tumblers, and reusable bottles',
        promptHints: ['Sticker placement or artwork', 'Dent location on base', 'Lid type or straw color'],
        threshold: 52,
      },
      {
        name: 'ID Cards & Wallets',
        slug: 'id-cards-wallets',
        description: 'Campus IDs, leather wallets, and cardholders (no card numbers)',
        promptHints: ['First name or card issuer type', 'Non-sensitive transit/library card inside', 'Stitching wear or photo slot'],
        threshold: 62,
      },
      {
        name: 'Keys',
        slug: 'keys',
        description: 'Dorm keys, vehicle fobs, lanyards, and keyrings',
        promptHints: ['Keychain fob or tag color', 'Number of keys on ring', 'Lanyard print or text'],
        threshold: 58,
      },
      {
        name: 'Books & Notebooks',
        slug: 'books-notebooks',
        description: 'Textbooks, lab notebooks, and planners',
        promptHints: ['Name written inside front cover', 'Bookmark or sticky tab colors', 'Course code handwritten on spine'],
        threshold: 54,
      },
      {
        name: 'Chargers & Cables',
        slug: 'chargers-cables',
        description: 'Laptop power bricks, USB-C cables, and power banks',
        promptHints: ['Tape or initials on adapter brick', 'Cable tie or Velcro wrap color', 'Wattage or port configuration'],
        threshold: 52,
      },
      {
        name: 'Glasses & Umbrellas',
        slug: 'glasses-umbrellas',
        description: 'Prescription eyewear, sunglasses, cases, and compact umbrellas',
        promptHints: ['Hard case color or brand inside', 'Frame temple pattern or nosepad tint', 'Umbrella handle strap material'],
        threshold: 54,
      },
    ])
    .returning();

  const catBySlug = Object.fromEntries(insertedCategories.map((c) => [c.slug, c]));

  // 2. Seed 10 campus location zones (Appendix B)
  const insertedZones = await db
    .insert(locations)
    .values([
      {
        venueId: 'northbridge-campus',
        name: 'Main Library Atrium & Desk',
        zoneCode: 'LIB-01',
        latitude: 37.4275,
        longitude: -122.1697,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Mon–Fri 08:00–21:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Student Union Central Reception',
        zoneCode: 'UNION-01',
        latitude: 37.4262,
        longitude: -122.1704,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Daily 07:30–22:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Science Hall Lobby',
        zoneCode: 'SCI-02',
        latitude: 37.4281,
        longitude: -122.1721,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Mon–Fri 08:00–18:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Engineering Courtyard',
        zoneCode: 'ENG-01',
        latitude: 37.4284,
        longitude: -122.1731,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: '24/7 Campus Security Drop',
      },
      {
        venueId: 'northbridge-campus',
        name: 'North Dining Commons',
        zoneCode: 'DIN-01',
        latitude: 37.4292,
        longitude: -122.1689,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Daily 07:00–21:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Athletics Center Front Desk',
        zoneCode: 'ATH-01',
        latitude: 37.4251,
        longitude: -122.1672,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Daily 06:00–22:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Campus Security & Lost Property Office',
        zoneCode: 'SEC-HQ',
        latitude: 37.4268,
        longitude: -122.1691,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: '24/7 Verified Handover Desk',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Fine Arts Studio Wing',
        zoneCode: 'ART-01',
        latitude: 37.4257,
        longitude: -122.1718,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Mon–Sat 09:00–19:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'West Residence Commons',
        zoneCode: 'RES-W1',
        latitude: 37.4246,
        longitude: -122.1742,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: 'Daily 08:00–23:00',
      },
      {
        venueId: 'northbridge-campus',
        name: 'Campus Transit Hub',
        zoneCode: 'TRN-01',
        latitude: 37.4301,
        longitude: -122.1705,
        visibilityLevel: 'PUBLIC_ZONE',
        deskHours: '24/7 Security Pickup via SEC-HQ',
      },
    ])
    .returning();

  const zoneByCode = Object.fromEntries(insertedZones.map((z) => [z.zoneCode, z]));

  // Set parent zone grouping for adjacent buildings (Science/Engineering, Library/Union)
  await db
    .update(locations)
    .set({ parentZoneId: zoneByCode['LIB-01'].id })
    .where(eq(locations.id, zoneByCode['UNION-01'].id));
  await db
    .update(locations)
    .set({ parentZoneId: zoneByCode['SCI-02'].id })
    .where(eq(locations.id, zoneByCode['ENG-01'].id));

  // 3. Seed non-login synthetic campus reporter accounts (no passwords stored)
  const [syntheticClaimant, syntheticFinder, syntheticStaff] = await db
    .insert(users)
    .values([
      {
        uid: 'synthetic:claimant-1',
        name: 'Maya Lin (Campus Student)',
        email: 'maya.lin.synthetic@northbridge.edu',
        role: 'USER',
        department: 'Computer Science',
      },
      {
        uid: 'synthetic:finder-1',
        name: 'Jordan Patel (Campus Finder)',
        email: 'jordan.patel.synthetic@northbridge.edu',
        role: 'USER',
        department: 'Mechanical Engineering',
      },
      {
        uid: 'synthetic:staff-1',
        name: 'Elena Vance (Campus Desk Officer)',
        email: 'elena.vance.synthetic@northbridge.edu',
        role: 'STAFF',
        department: 'Campus Security & Reception',
      },
    ])
    .returning();

  const now = Date.now();
  const hoursAgo = (h: number) => new Date(now - h * 3600 * 1000);

  interface SeedReportSpec {
    type: 'LOST' | 'FOUND';
    catSlug: string;
    zoneCode: string;
    title: string;
    desc: string;
    brand: string;
    colour: string;
    privateAttrs: Array<{ label: string; value: string }>;
    custodyStatus: string;
    hoursAgo: number;
    imageAsset?: string;
    evalPairKey?: string;
  }

  // 25 synthetic reports across 8 categories (Appendix B: 5 positive pairs + 5 hard negative pairs including missing-image case + remaining active inventory)
  const specs: SeedReportSpec[] = [
    // Positive Pair 1 (Backpack with photo on found, missing photo on lost!)
    {
      type: 'LOST',
      catSlug: 'bags-backpacks',
      zoneCode: 'LIB-01',
      title: 'Matte black nylon commuter backpack',
      desc: 'Black canvas commuter backpack left near the second floor quiet study carrels in Main Library. Has dual side mesh pockets and compression strap.',
      brand: 'Timbuk2',
      colour: 'Black',
      privateAttrs: [
        { label: 'Front pocket item', value: 'Green TI-84 calculator with initials M.L.' },
        { label: 'Keychain attachment', value: 'Brass compass keyring on left zipper' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 26,
      evalPairKey: 'POS-1',
    },
    {
      type: 'FOUND',
      catSlug: 'bags-backpacks',
      zoneCode: 'LIB-01',
      title: 'Black everyday commuter backpack',
      desc: 'Found matte black nylon backpack with mesh side bottle pocket under a desk on the second floor of Main Library.',
      brand: 'Timbuk2',
      colour: 'Black',
      privateAttrs: [
        { label: 'Front pocket item', value: 'Green TI-84 graphing calculator marked M.L.' },
        { label: 'Keychain attachment', value: 'Small brass compass charm on left zipper pull' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 22,
      imageAsset: '/src/assets/images/item_black_backpack_1796881553760.jpg',
      evalPairKey: 'POS-1',
    },

    // Positive Pair 2 (Silver wireless headphones — both with image)
    {
      type: 'LOST',
      catSlug: 'headphones-earbuds',
      zoneCode: 'SCI-02',
      title: 'Matte silver wireless over-ear headphones',
      desc: 'Lost brushed aluminum silver wireless headphones near Science Hall Room 204 seminar tables.',
      brand: 'SoundCore',
      colour: 'Silver',
      privateAttrs: [
        { label: 'Bluetooth pairing name', value: 'Maya-Studio-ANC' },
        { label: 'Ear cushion detail', value: 'Tiny scratch on right aluminum cup edge' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 18,
      imageAsset: '/src/assets/images/item_silver_headphones_1796881553907.jpg',
      evalPairKey: 'POS-2',
    },
    {
      type: 'FOUND',
      catSlug: 'headphones-earbuds',
      zoneCode: 'ENG-01',
      title: 'Silver wireless over-ear headphones',
      desc: 'Turned in matte silver wireless headphones found on a bench between Science Hall and Engineering Courtyard.',
      brand: 'SoundCore',
      colour: 'Silver',
      privateAttrs: [
        { label: 'Bluetooth pairing name', value: 'Maya-Studio-ANC' },
        { label: 'Ear cushion detail', value: 'Small nick on right ear cup aluminum rim' },
      ],
      custodyStatus: 'SECURITY',
      hoursAgo: 15,
      imageAsset: '/src/assets/images/item_silver_headphones_1796881553907.jpg',
      evalPairKey: 'POS-2',
    },

    // Positive Pair 3 (Navy insulated water bottle)
    {
      type: 'LOST',
      catSlug: 'water-bottles',
      zoneCode: 'ATH-01',
      title: 'Navy blue stainless steel water bottle',
      desc: 'Brushed navy insulated steel bottle with dark metallic screw cap left on Athletics Center hydration bench.',
      brand: 'HydroFlask',
      colour: 'Navy Blue',
      privateAttrs: [
        { label: 'Base dent', value: 'Dented rim on bottom left side' },
        { label: 'Cap underside', value: 'Yellow silicone gasket inside cap' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 32,
      imageAsset: '/src/assets/images/item_steel_bottle_1796881553640.jpg',
      evalPairKey: 'POS-3',
    },
    {
      type: 'FOUND',
      catSlug: 'water-bottles',
      zoneCode: 'ATH-01',
      title: 'Brushed navy insulated metal flask',
      desc: 'Found navy blue insulated steel water bottle with brushed metal screw cap near Athletics Center court entrance.',
      brand: 'HydroFlask',
      colour: 'Navy Blue',
      privateAttrs: [
        { label: 'Base dent', value: 'Noticeable dent along lower base rim' },
        { label: 'Cap underside', value: 'Bright yellow inner seal ring' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 29,
      imageAsset: '/src/assets/images/item_steel_bottle_1796881553640.jpg',
      evalPairKey: 'POS-3',
    },

    // Positive Pair 4 (Dark brown leather bifold wallet)
    {
      type: 'LOST',
      catSlug: 'id-cards-wallets',
      zoneCode: 'DIN-01',
      title: 'Dark brown pebbled leather bifold wallet',
      desc: 'Dropped espresso brown leather bifold wallet near North Dining Commons espresso counter.',
      brand: 'Bellroy',
      colour: 'Dark Brown',
      privateAttrs: [
        { label: 'First name on library card', value: 'Maya Lin' },
        { label: 'Inner pocket receipt', value: 'Folded campus bookstore receipt for Linear Algebra' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 12,
      imageAsset: '/src/assets/images/item_leather_wallet_1796881553830.jpg',
      evalPairKey: 'POS-4',
    },
    {
      type: 'FOUND',
      catSlug: 'id-cards-wallets',
      zoneCode: 'DIN-01',
      title: 'Brown textured leather wallet',
      desc: 'Found dark brown leather bifold wallet under a booth in North Dining Commons and handed to desk.',
      brand: 'Bellroy',
      colour: 'Dark Brown',
      privateAttrs: [
        { label: 'First name on library card', value: 'Maya Lin' },
        { label: 'Inner pocket receipt', value: 'Bookstore receipt for Linear Algebra textbook' },
      ],
      custodyStatus: 'SECURITY',
      hoursAgo: 10,
      imageAsset: '/src/assets/images/item_leather_wallet_1796881553830.jpg',
      evalPairKey: 'POS-4',
    },

    // Positive Pair 5 (Text-only Keys pair — tests missing-image renormalization!)
    {
      type: 'LOST',
      catSlug: 'keys',
      zoneCode: 'RES-W1',
      title: 'Set of 3 brass keys on blue woven lanyard',
      desc: 'Lost dorm and mailbox key set attached to a cobalt blue woven lanyard near West Residence courtyard.',
      brand: 'Generic',
      colour: 'Blue / Brass',
      privateAttrs: [
        { label: 'Keychain tag text', value: 'Red plastic tag reading Oak-412' },
        { label: 'Extra charm', value: 'Mini silver carabiner clip' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 40,
      evalPairKey: 'POS-5',
    },
    {
      type: 'FOUND',
      catSlug: 'keys',
      zoneCode: 'RES-W1',
      title: 'Three keys on blue fabric lanyard',
      desc: 'Found 3 keys with a blue woven neck lanyard outside West Residence Hall bike racks.',
      brand: 'Generic',
      colour: 'Blue',
      privateAttrs: [
        { label: 'Keychain tag text', value: 'Red tag labelled Oak-412' },
        { label: 'Extra charm', value: 'Small silver carabiner' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 36,
      evalPairKey: 'POS-5',
    },

    // Hard Negative Pair 1 (Similar black backpack, completely different pockets & campus zone)
    {
      type: 'FOUND',
      catSlug: 'bags-backpacks',
      zoneCode: 'TRN-01',
      title: 'Plain black canvas school backpack',
      desc: 'Black nylon backpack left on Transit Hub shuttle bench. Heavy wear on shoulder straps.',
      brand: 'JanSport',
      colour: 'Black',
      privateAttrs: [
        { label: 'Front pocket item', value: 'Orange mechanical pencil pouch' },
        { label: 'Inside lining', value: 'Red plaid inner lining' },
      ],
      custodyStatus: 'SECURITY',
      hoursAgo: 72,
      imageAsset: '/src/assets/images/item_black_backpack_1796881553760.jpg',
      evalPairKey: 'NEG-1',
    },
    {
      type: 'LOST',
      catSlug: 'bags-backpacks',
      zoneCode: 'ART-01',
      title: 'Black minimalist backpack with laptop sleeve',
      desc: 'Lost black commuter bag in Fine Arts Studio Wing ceramics room.',
      brand: 'Incase',
      colour: 'Black',
      privateAttrs: [
        { label: 'Front pocket item', value: 'Charcoal sketching pencils in tin box' },
        { label: 'Inside lining', value: 'Fleece-lined gray laptop pocket' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 8,
      evalPairKey: 'NEG-1',
    },

    // Hard Negative Pair 2 (Vague charger descriptions)
    {
      type: 'LOST',
      catSlug: 'chargers-cables',
      zoneCode: 'UNION-01',
      title: 'White USB-C laptop charger',
      desc: 'Lost white 65W USB-C power adapter in Student Union lounge.',
      brand: 'Apple',
      colour: 'White',
      privateAttrs: [
        { label: 'Adapter marking', value: 'Blue electrical tape wrapped near plug' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 48,
      evalPairKey: 'NEG-2',
    },
    {
      type: 'FOUND',
      catSlug: 'chargers-cables',
      zoneCode: 'DIN-01',
      title: 'White USB-C power brick and braided cable',
      desc: 'Found white USB-C charger plugged into wall outlet at North Dining Commons.',
      brand: 'Anker',
      colour: 'White',
      privateAttrs: [
        { label: 'Adapter marking', value: 'Initials D.K. written in black marker' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 50,
      evalPairKey: 'NEG-2',
    },

    // Hard Negative Pair 3 (Missing-image book pair with wrong edition/subject)
    {
      type: 'LOST',
      catSlug: 'books-notebooks',
      zoneCode: 'SCI-02',
      title: 'Spiral bound organic chemistry lab notebook',
      desc: 'Lost green spiral lab notebook with graph paper in Science Hall.',
      brand: 'Mead',
      colour: 'Green',
      privateAttrs: [
        { label: 'Inside cover name', value: 'Alex Rivera CHEM-201' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 60,
      evalPairKey: 'NEG-3',
    },
    {
      type: 'FOUND',
      catSlug: 'books-notebooks',
      zoneCode: 'LIB-01',
      title: 'Green hardcover engineering calculus notebook',
      desc: 'Found green hardcover notebook left on Main Library printer table.',
      brand: 'Moleskine',
      colour: 'Green',
      privateAttrs: [
        { label: 'Inside cover name', value: 'Samira Okafor MATH-152' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 14,
      evalPairKey: 'NEG-3',
    },

    // Hard Negative Pair 4 (Glasses vs Sunglasses)
    {
      type: 'LOST',
      catSlug: 'glasses-umbrellas',
      zoneCode: 'ENG-01',
      title: 'Tortoiseshell prescription eyeglasses in black case',
      desc: 'Left reading glasses in matte black clamshell case at Engineering Courtyard table.',
      brand: 'Warby Parker',
      colour: 'Tortoiseshell',
      privateAttrs: [
        { label: 'Cleaning cloth pattern', value: 'Teal geometric microfiber cloth' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 20,
      evalPairKey: 'NEG-4',
    },
    {
      type: 'FOUND',
      catSlug: 'glasses-umbrellas',
      zoneCode: 'ATH-01',
      title: 'Black polarized sport sunglasses',
      desc: 'Found matte black wraparound sunglasses near Athletics Center track bleachers.',
      brand: 'Oakley',
      colour: 'Black',
      privateAttrs: [
        { label: 'Temple marking', value: 'Silver hinge pin missing on left arm' },
      ],
      custodyStatus: 'WITH_FINDER',
      hoursAgo: 19,
      evalPairKey: 'NEG-4',
    },

    // Hard Negative Pair 5 (Different water bottle color/zone)
    {
      type: 'FOUND',
      catSlug: 'water-bottles',
      zoneCode: 'ART-01',
      title: 'Clear plastic Nalgene bottle with stickers',
      desc: 'Found wide-mouth clear blue-tint plastic bottle in Fine Arts Studio.',
      brand: 'Nalgene',
      colour: 'Clear Blue',
      privateAttrs: [
        { label: 'Sticker detail', value: 'National Parks mountain sticker on side' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 44,
      evalPairKey: 'NEG-5',
    },
    {
      type: 'LOST',
      catSlug: 'water-bottles',
      zoneCode: 'TRN-01',
      title: 'Matte olive green insulated tumbler',
      desc: 'Left olive green tumbler with flip lid at Campus Transit Hub shelter.',
      brand: 'Yeti',
      colour: 'Olive Green',
      privateAttrs: [
        { label: 'Base engraving', value: 'Small owl icon laser-etched on base' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 42,
      evalPairKey: 'NEG-5',
    },

    // Additional 5 synthetic campus inventory reports to reach 25 total across all 8 categories
    {
      type: 'FOUND',
      catSlug: 'headphones-earbuds',
      zoneCode: 'UNION-01',
      title: 'White wireless earbuds charging case',
      desc: 'Found white compact wireless earbuds case on Student Union second floor sofa.',
      brand: 'AirPods',
      colour: 'White',
      privateAttrs: [
        { label: 'Inside lid engraving', value: 'Tiny clover symbol engraved inside' },
      ],
      custodyStatus: 'SECURITY',
      hoursAgo: 9,
    },
    {
      type: 'LOST',
      catSlug: 'id-cards-wallets',
      zoneCode: 'LIB-01',
      title: 'Slim gray fabric cardholder sleeve',
      desc: 'Lost minimalist gray woven card sleeve in Main Library basement stacks.',
      brand: 'Herschel',
      colour: 'Gray',
      privateAttrs: [
        { label: 'Transit card color', value: 'Clipper blue transit card in center slot' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 16,
    },
    {
      type: 'FOUND',
      catSlug: 'glasses-umbrellas',
      zoneCode: 'SCI-02',
      title: 'Compact folding burgundy rain umbrella',
      desc: 'Found burgundy folding umbrella in Science Hall vestibule umbrella stand.',
      brand: 'Totes',
      colour: 'Burgundy',
      privateAttrs: [
        { label: 'Handle detail', value: 'Wooden knob handle with wrist cord' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 5,
    },
    {
      type: 'FOUND',
      catSlug: 'chargers-cables',
      zoneCode: 'LIB-01',
      title: 'Black 20,000mAh portable power bank',
      desc: 'Turned in black textured portable battery pack with attached short USB-C cord.',
      brand: 'Anker',
      colour: 'Black',
      privateAttrs: [
        { label: 'Back label sticker', value: 'Small white barcode sticker ending in 884' },
      ],
      custodyStatus: 'RECEPTION',
      hoursAgo: 11,
    },
    {
      type: 'LOST',
      catSlug: 'keys',
      zoneCode: 'SEC-HQ',
      title: 'Black car key fob with single silver house key',
      desc: 'Dropped remote car key fob near Main Quad footpath heading toward Security Office.',
      brand: 'Honda',
      colour: 'Black',
      privateAttrs: [
        { label: 'Fob back sticker', value: 'Small yellow smiley sticker on battery cover' },
      ],
      custodyStatus: 'NOT_APPLICABLE',
      hoursAgo: 7,
    },
  ];

  const insertedReports: Array<{
    reportId: number;
    type: 'LOST' | 'FOUND';
    catId: number;
    locId: number;
    title: string;
    desc: string;
    brand: string;
    colour: string;
    incidentAt: Date;
    hasImage: boolean;
    imageAsset?: string;
    evalPairKey?: string;
    textVec: number[];
  }> = [];

  for (const s of specs) {
    const cat = catBySlug[s.catSlug];
    const zone = zoneByCode[s.zoneCode];
    const reporter =
      s.type === 'LOST'
        ? syntheticClaimant
        : s.custodyStatus === 'SECURITY'
          ? syntheticStaff
          : syntheticFinder;

    const [createdItem] = await db
      .insert(items)
      .values({
        categoryId: cat.id,
        title: s.title,
        publicDescription: s.desc,
        brand: s.brand,
        colour: s.colour,
        privateAttributes: s.privateAttrs,
      })
      .returning();

    const incidentAt = hoursAgo(s.hoursAgo);
    const [createdReport] = await db
      .insert(reports)
      .values({
        reporterId: reporter.id,
        itemId: createdItem.id,
        reportType: s.type,
        locationId: zone.id,
        custodyStatus: s.custodyStatus,
        contactPreference: 'IN_APP',
        incidentAt,
        status: 'ACTIVE',
        isSyntheticEval: true,
        evalPairKey: s.evalPairKey ?? null,
      })
      .returning();

    if (s.imageAsset) {
      await db.insert(reportImages).values({
        reportId: createdReport.id,
        storageKey: s.imageAsset,
        mimeType: 'image/jpeg',
        fileSize: 184320,
        accessLevel: s.type === 'FOUND' ? 'STAFF_ONLY' : 'PRIVATE',
        exifStripped: true,
      });
    }

    const fullText = `${s.title} ${s.desc} ${s.brand} ${s.colour} ${cat.name}`;
    const textVec = deterministicTextVector(fullText);
    await db.insert(embeddings).values({
      reportId: createdReport.id,
      modelName: 'deterministic-tfidf-64',
      modelVersion: '1.1',
      modality: 'TEXT',
      vector: textVec,
    });

    insertedReports.push({
      reportId: createdReport.id,
      type: s.type,
      catId: cat.id,
      locId: zone.id,
      title: s.title,
      desc: s.desc,
      brand: s.brand,
      colour: s.colour,
      incidentAt,
      hasImage: Boolean(s.imageAsset),
      imageAsset: s.imageAsset,
      evalPairKey: s.evalPairKey,
      textVec,
    });
  }

  // 4. Generate candidate matches for the seeded reports so Staff & Claimants immediately see ranked matches
  const lostList = insertedReports.filter((r) => r.type === 'LOST');
  const foundList = insertedReports.filter((r) => r.type === 'FOUND');
  const zoneById = Object.fromEntries(insertedZones.map((z) => [z.id, z]));

  for (const lost of lostList) {
    for (const found of foundList) {
      if (lost.catId !== found.catId) continue;

      const textScore = Math.max(
        lexicalSimilarityScore(
          `${lost.title} ${lost.desc} ${lost.brand} ${lost.colour}`,
          `${found.title} ${found.desc} ${found.brand} ${found.colour}`,
        ),
        Number((cosineSimilarity(lost.textVec, found.textVec) * 100).toFixed(2)),
      );

      let imageScore: number | null = null;
      if (lost.hasImage && found.hasImage) {
        imageScore =
          lost.imageAsset === found.imageAsset ? 96.4 : 42.5;
      }

      const categoryScore = 100;
      const locationScore = computeLocationScore(
        zoneById[lost.locId],
        zoneById[found.locId],
      );
      const timeScore = computeTimeScore(lost.incidentAt, found.incidentAt);

      const scored = computeMissingAwareScore(
        imageScore,
        textScore,
        categoryScore,
        locationScore,
        timeScore,
      );

      if (scored.totalScore >= 45) {
        const reasons: string[] = [];
        reasons.push(`Category match (${categoryScore}%)`);
        if (imageScore !== null) {
          reasons.push(`Visual similarity ${imageScore.toFixed(1)}% across uploaded photos`);
        } else {
          reasons.push('Missing photo on one or both reports — weights dynamically renormalized');
        }
        reasons.push(`Text similarity ${textScore.toFixed(1)}% across item attributes`);
        reasons.push(
          locationScore >= 75
            ? 'Same or adjacent campus location zone'
            : 'Same campus venue within zone radius',
        );

        const [matchRow] = await db
          .insert(matches)
          .values({
            lostReportId: lost.reportId,
            foundReportId: found.reportId,
            imageScore: scored.componentScores.image,
            textScore: scored.componentScores.text,
            categoryScore: scored.componentScores.category,
            locationScore: scored.componentScores.location,
            timeScore: scored.componentScores.time,
            availableSignals: scored.availableSignals,
            appliedWeights: scored.appliedWeights,
            totalScore: scored.totalScore,
            confidenceTier: scored.confidenceTier,
            matchReasons: reasons,
            modelName: 'hybrid-missing-aware-v1',
            modelVersion: '1.1',
            status: 'SUGGESTED',
          })
          .onConflictDoNothing()
          .returning();

        if (matchRow && lost.evalPairKey === 'POS-1') {
          await recordWorkflowStage({
            triggerType: 'SEED_EVALUATION',
            entityType: 'MATCH',
            entityId: matchRow.id,
            currentStage: '2. Candidate Matching',
            stagesCompleted: ['1. Report Intake', '2. Candidate Matching'],
            requiresHumanGate: true,
            gateStatus: 'WAITING_HUMAN',
            summary: `Missing-image match ranked at ${scored.totalScore}% via renormalized weights (${scored.availableSignals.join(', ')}). Awaiting Staff review.`,
          });
        }
      }
    }
  }
}
