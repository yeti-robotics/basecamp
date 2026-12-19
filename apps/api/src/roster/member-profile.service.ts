import { BadRequestException, Injectable } from '@nestjs/common';
import type { MemberProfile } from '@repo/contracts/roster';
import { eq } from 'drizzle-orm';
import { DatabaseService } from '../database/database.service.js';
import { user } from '../database/schema/auth.js';

const profileColumns = {
  name: user.name,
  preferredName: user.preferredName,
  firstName: user.firstName,
  lastName: user.lastName,
};

@Injectable()
export class MemberProfileService {
  constructor(private readonly database: DatabaseService) {}

  async profile(userId: string): Promise<MemberProfile | null> {
    const [profile] = await this.database.db
      .select(profileColumns)
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return profile ?? null;
  }

  async setPreferredName(
    userId: string,
    first: unknown,
    last: unknown,
  ): Promise<MemberProfile | null> {
    const clean = (value: unknown) =>
      typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
    const firstName = clean(first);
    const lastName = clean(last);
    if (!firstName || !lastName) {
      throw new BadRequestException('Enter both your first and last name.');
    }
    const preferredName = `${firstName} ${lastName}`;
    if (preferredName.length > 80) {
      throw new BadRequestException('Use 80 characters or fewer for your full name.');
    }
    const [updated] = await this.database.db
      .update(user)
      .set({ firstName, lastName, preferredName })
      .where(eq(user.id, userId))
      .returning(profileColumns);
    return updated ?? null;
  }
}
