// scripts/seed-walls.ts
import 'dotenv/config';
import { adminDb } from '../src/lib/firebase-admin';
import { WALL_CATEGORIES_COLLECTION } from '../src/lib/constants';
import slugify from 'slugify';

// Category definitions
const categories = [
  { name: 'Trail Living', emoji: '🌲', description: 'Hiking to birdwatching.' },
  { name: 'Nature Escapes', emoji: '⛺', description: 'Camping to bonfires.'},
  { name: 'Aqua Adventures', emoji: '⚓', description: 'Kayaking to swimming.' },
  { name: 'Pet Playdates', emoji: '🐾', description: 'Furriest and not-so-furry.' },
  { name: 'Festivals and Raves', emoji: '🎵', description: 'Music, lights, action.' },
  { name: 'Motor Meets', emoji: '🏎️', description: 'Car meets to bike rides.' },
  { name: 'Fitness', emoji: '🏋️', description: 'Gym & active lifestyle.' },
  { name: 'Sports', emoji: '🏐', description: 'Anything-ball, sport enthusiasts.' },
  { name: 'Social Circle', emoji: '🍷', description: 'Coffee chats to fine dining.' },
  { name: 'Accessible', emoji: '♿', description: 'All abilities welcome.' },
  { name: 'Networking', emoji: '🤝', description: 'Careers and entrepreneurship.' },
  { name: 'Everything Else', emoji: '🧩', description: 'Can’t fit anywhere else — yet.' },
];

async function seedWallCategories() {
  if (!adminDb) {
    console.error('❌ Firebase Admin SDK not initialized. Exiting.');
    return;
  }

  const collectionRef = adminDb.collection(WALL_CATEGORIES_COLLECTION);
  console.log('🚀 Starting to seed wall categories...');

  for (const category of categories) {
    try {
      const slug = slugify(category.name, { lower: true }); // ✅ Use slugify for cleaner URLs
      const categoryWithSlug = { ...category, slug };

      await collectionRef.doc(slug).set(categoryWithSlug);
      console.log(`✅ Seeded: ${category.name}`);
    } catch (error) {
      console.error(`❌ Error seeding ${category.name}:`, error);
    }
  }

  console.log('🌱 Seeding complete.');
}

seedWallCategories().catch(console.error);
