import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { User } from '@prisma/client';
import { Exclude } from 'class-transformer';

// The shape of a user in API responses. passwordHash is never sent:
// @Exclude() removes it in ClassSerializerInterceptor, @ApiHideProperty() hides it in Swagger.
export class UserEntity implements User {
  @ApiProperty({ example: 1 })
  id: number;

  @ApiProperty({ example: 'jane@example.com' })
  email: string;

  @ApiHideProperty()
  @Exclude()
  passwordHash: string;

  @ApiProperty({ example: false })
  isAdmin: boolean;

  @ApiProperty({
    nullable: true,
    type: Date,
    description: 'Last time the user opened New Arrivals (null = never)',
  })
  newProductsSeenAt: Date | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  constructor(user: User) {
    Object.assign(this, user);
  }
}
