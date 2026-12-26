import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { MongooseModule } from '@nestjs/mongoose';
import { AuthSession, AuthSessionSchema } from '../database/schemas/auth-session.schema';
import { User, UserSchema } from '../database/schemas/user.schema';
import { JwtAuthGuard } from '../common/guards/auth.guards';
import { MfaController } from './mfa.controller';
import { MfaService } from './mfa.service';

/** Kept separate from AuthModule so AuthService can depend on MfaService without a module cycle. */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: AuthSession.name, schema: AuthSessionSchema },
    ]),
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        secret: config.get<string>('jwtAccessSecret'),
        signOptions: { expiresIn: config.get<string>('jwtAccessExpiresIn', '15m') },
      }),
    }),
  ],
  controllers: [MfaController],
  providers: [MfaService, JwtAuthGuard],
  exports: [MfaService],
})
export class MfaModule {}
