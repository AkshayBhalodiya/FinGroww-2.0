import { ConflictException } from '@nestjs/common';
import { Types } from 'mongoose';
import { UsersService } from './users.service';

const userId = new Types.ObjectId().toString();

function build(stored: Record<string, unknown> = {}) {
  const user = { _id: new Types.ObjectId(userId), email: 'owner@example.test', displayName: 'Owner', mobileVerified: true, ...stored };
  const users = { findById: jest.fn().mockResolvedValue(user), findByIdAndUpdate: jest.fn().mockResolvedValue(user) };
  const none = {} as never;
  const service = new UsersService(users as never, none, none, none, none, none, none, none, none, none, none);
  const change = () => users.findByIdAndUpdate.mock.calls.at(-1)![1];
  return { service, users, change };
}

describe('profile phone and job title', () => {
  it('returns both', async () => {
    const { service } = build({ mobile: '+919800000000', jobTitle: 'Analyst' });

    expect(await service.getMe(userId)).toMatchObject({ mobile: '+919800000000', jobTitle: 'Analyst' });
  });

  it('marks a changed number as not verified', async () => {
    const { service, change } = build({ mobile: '+919800000000' });

    await service.updateMe(userId, { mobile: '+919811111111', jobTitle: '  Trader  ' });

    expect(change()).toEqual({ $set: { mobile: '+919811111111', mobileVerified: false, jobTitle: 'Trader' } });
  });

  it('keeps the verification when the number is the same', async () => {
    const { service, change } = build({ mobile: '+919800000000' });

    await service.updateMe(userId, { mobile: '+919800000000', displayName: 'New' });

    expect(change()).toEqual({ $set: { displayName: 'New' } });
  });

  it('removes the field for an empty number, so two users without one do not clash', async () => {
    const { service, change } = build({ mobile: '+919800000000' });

    await service.updateMe(userId, { mobile: '' });

    expect(change()).toEqual({ $set: { mobileVerified: false }, $unset: { mobile: 1 } });
  });

  it('says so when another account has the number', async () => {
    const { service, users } = build();
    users.findByIdAndUpdate.mockRejectedValue(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));

    await expect(service.updateMe(userId, { mobile: '+919811111111' })).rejects.toBeInstanceOf(ConflictException);
  });
});
