import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

// Database access for users. Password hashing and login rules live in AuthService.
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  // A duplicate email throws Prisma P2002 → the global filter returns 409.
  create(data: { email: string; passwordHash: string }) {
    return this.prisma.user.create({ data });
  }

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: number) {
    return this.prisma.user.findUnique({ where: { id } });
  }
}
