import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { createPublicKey } from 'node:crypto';
import { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { MASTER_APP_KEY, scopeOf } from './manifest';
import { createVerifier, MasterAuthError, MasterClaims } from './signing';

/**
 * MASTER_CONSOLE_KEYS: "<key id>=<public key>", comma-separated (two while a key is being replaced). The public key is
 * the line between BEGIN and END of the key the Master Console shows. Nothing set means the connection is off.
 */
export function masterKeys(setting: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const entry of (setting ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const [, id, key] = /^([\w-]+)=([A-Za-z0-9+/]+=*)$/.exec(entry) ?? [];
    if (!id || !key) throw new Error('each entry must look like k_1a2b3c=MCowBQYDK2VwAyEA...');
    const pem = `-----BEGIN PUBLIC KEY-----\n${key}\n-----END PUBLIC KEY-----\n`;
    if (createPublicKey(pem).asymmetricKeyType !== 'ed25519') throw new Error(`${id} is not an Ed25519 public key`);
    out[id] = pem;
  }
  return out;
}

export type MasterRequest = Request & { rawBody?: Buffer; master?: MasterClaims };

/**
 * Lets in only requests the Master Samp Console signed for SampTrek, this exact route and this minute, each once. While
 * the connection is off every route answers 404, as if it did not exist.
 */
@Injectable()
export class MasterGuard implements CanActivate {
  private readonly verify: ReturnType<typeof createVerifier> | null = null;
  private nextPrune = 0;

  constructor(private readonly prisma: PrismaService) {
    try {
      const publicKeys = masterKeys(process.env.MASTER_CONSOLE_KEYS);
      if (Object.keys(publicKeys).length) this.verify = createVerifier({ app: MASTER_APP_KEY, publicKeys, rememberOnce: (jti, until) => this.once(jti, until) });
    } catch (e) {
      // A mistake here must not stop SampTrek itself: the connection stays off.
      new Logger('MasterConsole').error(`MASTER_CONSOLE_KEYS is not valid, so the Master Console connection is off: ${(e as Error).message}`);
    }
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.verify) throw new NotFoundException();
    const req = ctx.switchToHttp().getRequest<MasterRequest>();
    const claims = await this.verify({ authorization: req.headers.authorization, method: req.method, path: req.originalUrl, body: req.rawBody ?? '' }).catch((e: unknown) => {
      throw e instanceof MasterAuthError ? new UnauthorizedException(e.message) : e;
    });
    const needed = scopeOf(req.method, req.path.replace(/^.*\/master\/v1\//, ''), req.body);
    if (!needed) throw new NotFoundException();
    if (claims.scope !== needed) throw new ForbiddenException('The request was signed for another scope');
    req.master = claims;
    return true;
  }

  /** Kept in the database, so a request cannot be repeated against another API server either. */
  private async once(jti: string, expiresAt: Date): Promise<boolean> {
    try {
      await this.prisma.masterRequestId.create({ data: { id: jti, expiresAt } });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') return false;
      throw e;
    }
    if (Date.now() > this.nextPrune) {
      this.nextPrune = Date.now() + 3_600_000;
      await this.prisma.masterRequestId.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    }
    return true;
  }
}
