import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { UserRole } from '@atp/types';
import { FeatureFlag, FeatureFlagDocument } from '../database/schemas/feature-flag.schema';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/guards/auth.guards';

const CACHE_MS = 10_000;

interface CachedFlag {
  enabled: boolean;
  allowRoles: UserRole[];
}

@Injectable()
export class FeatureFlagsService {
  private readonly cache = new Map<string, { at: number; flag: CachedFlag | null }>();

  constructor(
    @InjectModel(FeatureFlag.name) private readonly flagModel: Model<FeatureFlagDocument>,
    private readonly audit: AuditService,
  ) {}

  clearCache(): void {
    this.cache.clear();
  }

  private async load(key: string): Promise<CachedFlag | null> {
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.flag;
    const doc = await this.flagModel.findOne({ key }).lean();
    const flag = doc ? { enabled: doc.enabled, allowRoles: doc.allowRoles ?? [] } : null;
    this.cache.set(key, { at: Date.now(), flag });
    return flag;
  }

  /** Missing or disabled is off. Otherwise on for every role, or only for the roles listed. */
  async isEnabled(key: string, role: UserRole | undefined): Promise<boolean> {
    const flag = await this.load(key);
    if (!flag || !flag.enabled) return false;
    return flag.allowRoles.length === 0 || (role !== undefined && flag.allowRoles.includes(role));
  }

  /** Public view: key and enabled only. */
  async listPublic(): Promise<Array<{ key: string; enabled: boolean }>> {
    const docs = await this.flagModel.find({}, { key: 1, enabled: 1, _id: 0 }).lean();
    return docs.map((d) => ({ key: d.key, enabled: d.enabled }));
  }

  async setFlag(
    actor: AuthenticatedUser,
    key: string,
    enabled: boolean,
    allowRoles: UserRole[],
  ): Promise<{ key: string; enabled: boolean; allowRoles: UserRole[] }> {
    await this.flagModel.updateOne({ key }, { $set: { enabled, allowRoles } }, { upsert: true });
    this.cache.delete(key);
    await this.audit.record({
      actorId: actor.sub,
      action: 'FEATURE_FLAG_UPDATED',
      targetType: 'FeatureFlag',
      targetId: key,
      metadata: { enabled, allowRoles },
    });
    return { key, enabled, allowRoles };
  }
}
