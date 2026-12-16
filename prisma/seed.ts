// Creates (or updates) the first admin from ADMIN_EMAIL / ADMIN_PASSWORD in .env.
// Run: npx prisma db seed
// Registration always creates normal users, so this is the only way to get an admin.
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const BCRYPT_ROUNDS = 10; // same as AuthService

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 8) {
    throw new Error(
      'Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) in .env',
    );
  }

  const prisma = new PrismaClient();
  try {
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const admin = await prisma.user.upsert({
      where: { email },
      update: { passwordHash, isAdmin: true },
      create: { email, passwordHash, isAdmin: true },
    });
    console.log(`Admin ready: ${admin.email} (id ${admin.id})`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
