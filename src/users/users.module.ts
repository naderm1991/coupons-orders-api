import { Module } from '@nestjs/common';
import { UsersService } from './users.service';

@Module({
  providers: [UsersService],
  exports: [UsersService], // used by AuthModule (login) and the JWT guard
})
export class UsersModule {}
